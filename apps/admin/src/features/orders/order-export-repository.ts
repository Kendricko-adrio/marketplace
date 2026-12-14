import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  branches,
  clients,
  db as appDb,
  deliveryShipments,
  discountBenefits,
  discountCodes,
  discountOfferRevisions,
  discountRedemptions,
  jubelioSalesOperations,
  jubelioStockOperations,
  orderDiscountAllocations,
  orderGroups,
  orderItems,
  orderPaymentSessions,
  orders,
} from "@/db";
import { buildOrderListPredicates } from "./list-orders-repository";
import {
  buildDeliveryDateSqlConditions,
  buildDeliveryWorkSqlConditions,
  evaluateDeliveryWorkRow,
  matchesDeliveryWorkStageAndQueue,
} from "@/lib/delivery-work-list";
import {
  MAX_EXPORT_ITEMS,
  OrderExportCapacityError,
  type OrderExportRow,
} from "./order-export-contract";
import {
  createOrderExportMapperState,
  mapOrderExportRow,
  type OrderExportGroupInfo,
  type OrderExportMapperState,
  type OrderExportPromoInfo,
} from "./order-export-mapper";
import { getPackingWindow } from "@/features/packing-reminders/packing-window";
import type { OrderListFilters } from "./order-list-filters";

type DbClient = typeof appDb;
type TxClient = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

const DEFAULT_BATCH_SIZE = 200;
const MAX_BATCH_SIZE = 1000;

interface BatchItemRef {
  orderId: string;
  itemId: string;
  includedOrderCount: number;
}

interface SqlItemCursor {
  groupMaxCreatedAtText: string;
  entityKey: string;
  orderCreatedAtText: string;
  orderId: string;
  itemCreatedAtText: string;
  itemId: string;
}

interface EntityCursor {
  groupMaxCreatedAtText: string;
  entityKey: string;
}

interface EntityPageRow {
  entityKey: string;
  groupMaxCreatedAtText: string;
}

interface SqlBatchItemRow {
  orderId: string;
  entityKey: string;
  orderCreatedAtText: string;
  groupMaxCreatedAtText: string;
  includedOrderCount: number;
  itemId: string;
  itemCreatedAtText: string;
}

interface CandidateOrderCursor {
  orderCreatedAtText: string;
  entityKey: string;
  orderId: string;
}

interface CandidatePageRow {
  orderId: string;
  entityKey: string;
  orderCreatedAtText: string;
}

function createAbortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const err = new Error("Order export aborted");
  err.name = "AbortError";
  return err;
}

function isPositiveMoney(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return /^\d+(?:\.\d+)?$/.test(trimmed) && /[1-9]/.test(trimmed);
}

/**
 * Predikat bukti pernah lunas (AC3): order atau grup berstatus `paid`, atau
 * memiliki sesi pembayaran otoritatif berstatus `paid`. Tidak memakai
 * `midtransTransactionId`, status pengiriman, atau status batal.
 */
function buildEverPaidPredicate(tx: TxClient): SQL {
  const paidGroupExists = exists(
    tx
      .select({ one: sql`1` })
      .from(orderGroups)
      .where(
        and(
          eq(orderGroups.id, orders.orderGroupId),
          eq(orderGroups.paymentStatus, "paid")
        )
      )
  );
  const paidOrderSessionExists = exists(
    tx
      .select({ one: sql`1` })
      .from(orderPaymentSessions)
      .where(
        and(
          eq(orderPaymentSessions.orderId, orders.id),
          eq(orderPaymentSessions.state, "paid")
        )
      )
  );
  const paidGroupSessionExists = exists(
    tx
      .select({ one: sql`1` })
      .from(orderPaymentSessions)
      .where(
        and(
          eq(orderPaymentSessions.orderGroupId, orders.orderGroupId),
          eq(orderPaymentSessions.state, "paid")
        )
      )
  );
  return or(
    eq(orders.paymentStatus, "paid"),
    and(isNotNull(orders.orderGroupId), paidGroupExists),
    paidOrderSessionExists,
    and(isNotNull(orders.orderGroupId), paidGroupSessionExists)
  )!;
}

function buildSqlFilterWhere(
  tx: TxClient,
  filters: OrderListFilters,
  reminderBefore: Date | null
): SQL {
  const everPaid = buildEverPaidPredicate(tx);
  if (filters.fulfillment === "delivery") {
    return and(
      ...buildDeliveryWorkSqlConditions({
        scope: { mode: "all" },
        branchId: filters.branchId,
        search: filters.search,
        ...(reminderBefore ? { reminderBefore } : {}),
      }),
      ...buildDeliveryDateSqlConditions(filters.from, filters.to),
      everPaid
    )!;
  }
  const { whereClause } = buildOrderListPredicates({
    scope: { mode: "all" },
    fulfillment: filters.fulfillment === "pickup" ? "pickup" : null,
    status: filters.status,
    branchId: filters.branchId,
    from: filters.from,
    to: filters.to,
    pickupFrom: filters.pickupFrom,
    pickupTo: filters.pickupTo,
    search: filters.search,
    issuesOnly: filters.issuesOnly,
  });
  return whereClause ? and(whereClause, everPaid)! : everPaid;
}

async function hydrateAndMapBatch(
  tx: TxClient,
  refs: BatchItemRef[],
  mapperState: OrderExportMapperState,
  emittedCounter: { count: number },
  maxItems: number
): Promise<OrderExportRow[]> {
  if (refs.length === 0) return [];

  const batchOrderIds = Array.from(new Set(refs.map((r) => r.orderId)));
  const batchItemIds = Array.from(new Set(refs.map((r) => r.itemId)));

  const [orderRows, itemRows, allocationRows] = await Promise.all([
    tx
      .select({
        order: orders,
        branchName: branches.name,
      })
      .from(orders)
      .leftJoin(branches, eq(orders.branchId, branches.id))
      .where(inArray(orders.id, batchOrderIds)),
    tx.select().from(orderItems).where(inArray(orderItems.id, batchItemIds)),
    tx
      .select({
        orderId: orderDiscountAllocations.orderId,
        orderItemId: orderDiscountAllocations.orderItemId,
        component: orderDiscountAllocations.component,
        redemptionId: orderDiscountAllocations.redemptionId,
        amount: orderDiscountAllocations.amount,
      })
      .from(orderDiscountAllocations)
      .where(inArray(orderDiscountAllocations.orderId, batchOrderIds)),
  ]);

  const orderMap = new Map(orderRows.map((r) => [r.order.id, r]));
  const itemMap = new Map(itemRows.map((i) => [i.id, i]));
  const batchGroupIds = Array.from(
    new Set(
      orderRows
        .map((r) => r.order.orderGroupId)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );

  const [groupRows, groupCountRows, redemptionRows] = await Promise.all([
    batchGroupIds.length > 0
      ? tx
          .select({
            id: orderGroups.id,
            total: orderGroups.total,
            paymentMethod: orderGroups.paymentMethod,
          })
          .from(orderGroups)
          .where(inArray(orderGroups.id, batchGroupIds))
      : Promise.resolve([]),
    batchGroupIds.length > 0
      ? tx
          .select({
            orderGroupId: orders.orderGroupId,
            totalOrderCount: sql<number>`count(*)::int`,
          })
          .from(orders)
          .where(inArray(orders.orderGroupId, batchGroupIds))
          .groupBy(orders.orderGroupId)
      : Promise.resolve([]),
    tx
      .select({
        id: discountRedemptions.id,
        orderId: discountRedemptions.orderId,
        orderGroupId: discountRedemptions.orderGroupId,
        offerId: discountRedemptions.offerId,
        activationKind: discountRedemptions.activationKind,
        codeId: discountRedemptions.codeId,
        canonicalCode: discountCodes.canonicalCode,
        offerName: discountOfferRevisions.name,
        benefitScope: discountBenefits.scope,
      })
      .from(discountRedemptions)
      .innerJoin(
        discountBenefits,
        and(
          eq(discountBenefits.id, discountRedemptions.benefitId),
          eq(discountBenefits.revisionId, discountRedemptions.revisionId)
        )
      )
      .innerJoin(
        discountOfferRevisions,
        and(
          eq(discountOfferRevisions.id, discountRedemptions.revisionId),
          eq(discountOfferRevisions.offerId, discountRedemptions.offerId)
        )
      )
      .leftJoin(discountCodes, eq(discountCodes.id, discountRedemptions.codeId))
      .where(
        batchGroupIds.length > 0
          ? or(
              inArray(discountRedemptions.orderId, batchOrderIds),
              inArray(discountRedemptions.orderGroupId, batchGroupIds)
            )
          : inArray(discountRedemptions.orderId, batchOrderIds)
      ),
  ]);

  const groupMap = new Map(groupRows.map((g) => [g.id, g]));
  const groupTotalCountMap = new Map(
    groupCountRows
      .filter((r): r is { orderGroupId: string; totalOrderCount: number } => r.orderGroupId !== null)
      .map((r) => [r.orderGroupId, Number(r.totalOrderCount)])
  );

  // Per-item goods allocation & per-order allocation redemption sets
  const itemGoodsAllocMap = new Map<string, string>();
  const orderGoodsRedemptionIds = new Map<string, Set<string>>();
  const orderShippingRedemptionIds = new Map<string, Set<string>>();
  for (const alloc of allocationRows) {
    if (alloc.component === "offer_goods") {
      if (alloc.orderItemId) itemGoodsAllocMap.set(alloc.orderItemId, alloc.amount);
      if (alloc.redemptionId) {
        let set = orderGoodsRedemptionIds.get(alloc.orderId);
        if (!set) {
          set = new Set();
          orderGoodsRedemptionIds.set(alloc.orderId, set);
        }
        set.add(alloc.redemptionId);
      }
    } else if (alloc.component === "offer_shipping" && alloc.redemptionId) {
      let set = orderShippingRedemptionIds.get(alloc.orderId);
      if (!set) {
        set = new Set();
        orderShippingRedemptionIds.set(alloc.orderId, set);
      }
      set.add(alloc.redemptionId);
    }
  }

  const redemptionsByOrder = new Map<string, typeof redemptionRows>();
  const redemptionsByGroup = new Map<string, typeof redemptionRows>();
  for (const red of redemptionRows) {
    if (red.orderId) {
      const list = redemptionsByOrder.get(red.orderId) ?? [];
      list.push(red);
      redemptionsByOrder.set(red.orderId, list);
    }
    if (red.orderGroupId) {
      const list = redemptionsByGroup.get(red.orderGroupId) ?? [];
      list.push(red);
      redemptionsByGroup.set(red.orderGroupId, list);
    }
  }

  const rows: OrderExportRow[] = [];
  for (const ref of refs) {
    if (emittedCounter.count >= maxItems) {
      throw new OrderExportCapacityError(
        `Jumlah item export melebihi batas maksimum ${maxItems}`
      );
    }
    const orderEntry = orderMap.get(ref.orderId);
    const item = itemMap.get(ref.itemId);
    if (!orderEntry || !item) continue;

    const { order, branchName } = orderEntry;
    const rawGroup = order.orderGroupId ? groupMap.get(order.orderGroupId) ?? null : null;
    const group: OrderExportGroupInfo | null = rawGroup
      ? {
          id: rawGroup.id,
          total: rawGroup.total,
          paymentMethod: rawGroup.paymentMethod ?? null,
          includedOrderCount: ref.includedOrderCount,
          totalOrderCount: groupTotalCountMap.get(rawGroup.id) ?? ref.includedOrderCount,
        }
      : null;

    // Resolve goods & shipping promo strictly scoped to this branch order
    const candidateRedemptions = [
      ...(redemptionsByOrder.get(order.id) ?? []),
      ...(order.orderGroupId ? redemptionsByGroup.get(order.orderGroupId) ?? [] : []),
    ];
    let goodsPromo: OrderExportPromoInfo | null = null;
    let shippingPromo: OrderExportPromoInfo | null = null;
    const orderGoodsAllocs = orderGoodsRedemptionIds.get(order.id);
    const orderShippingAllocs = orderShippingRedemptionIds.get(order.id);

    for (const red of candidateRedemptions) {
      const isGroupLevel = red.orderGroupId !== null && red.orderId === null;
      const promoInfo: OrderExportPromoInfo = {
        activationKind: red.activationKind === "manual_only" ? "manual_only" : "public",
        canonicalCode: red.canonicalCode ?? null,
        codeId: red.codeId ?? null,
        offerId: red.offerId,
        offerName: red.offerName ?? null,
      };

      if (red.benefitScope === "goods" && !goodsPromo) {
        const benefited = isGroupLevel
          ? Boolean(orderGoodsAllocs?.has(red.id)) ||
            (!orderGoodsAllocs && isPositiveMoney(order.discount))
          : Boolean(orderGoodsAllocs?.has(red.id)) || isPositiveMoney(order.discount);
        if (benefited) goodsPromo = promoInfo;
      } else if (red.benefitScope === "shipping" && !shippingPromo) {
        const benefited = isGroupLevel
          ? Boolean(orderShippingAllocs?.has(red.id)) ||
            (!orderShippingAllocs && isPositiveMoney(order.shippingSubsidy))
          : Boolean(orderShippingAllocs?.has(red.id)) ||
            isPositiveMoney(order.shippingSubsidy);
        if (benefited) shippingPromo = promoInfo;
      }
    }

    // Repo belum memiliki kolom waktu pembayaran pertama yang otoritatif;
    // jangan memakai verifiedAt/lastVerifiedAt/updatedAt/paymentStartedAt.
    const row = mapOrderExportRow(
      {
        order: {
          id: order.id,
          orderGroupId: order.orderGroupId ?? null,
          createdAt: order.createdAt,
          branchName: branchName ?? null,
          status: order.status,
          paymentStatus: order.paymentStatus,
          paymentMethod: order.paymentMethod ?? null,
          paidAt: null,
          fulfillmentMethod: order.fulfillmentMethod,
          shippingCarrier: order.shippingCarrier ?? null,
          deliveryServiceName: order.deliverySnapshot?.service?.name ?? null,
          pricingContractVersion: order.pricingContractVersion,
          pricingEngineVersion: order.pricingEngineVersion,
          providerContractVersion: order.providerContractVersion,
          pricingSnapshot: order.pricingSnapshot,
          subtotal: order.subtotal,
          discount: order.discount,
          shippingCost: order.shippingCost,
          serviceFee: order.serviceFee,
          ppnRate: order.ppnRate,
          ppnAmount: order.ppnAmount,
          total: order.total,
          sourceGoodsSubtotal: order.sourceGoodsSubtotal ?? null,
          markdownTotal: order.markdownTotal ?? null,
          netGoods: order.netGoods ?? null,
          shippingBeforeSubsidy: order.shippingBeforeSubsidy ?? null,
          shippingSubsidy: order.shippingSubsidy ?? null,
          hasLegacyVoucherId: Boolean(order.voucherId && order.voucherId.trim().length > 0),
        },
        group,
        item: {
          id: item.id,
          variantId: item.variantId,
          productName: item.productName,
          variantInfo: item.variantInfo ?? null,
          quantity: item.quantity,
          price: item.price,
          pricingContractVersion: item.pricingContractVersion,
          sourceUnitPrice: item.sourceUnitPrice ?? null,
          markdownAmount: item.markdownAmount ?? null,
          goodsDiscountAmount: item.goodsDiscountAmount ?? null,
          netLineAmount: item.netLineAmount ?? null,
          allocatedGoodsDiscount: itemGoodsAllocMap.get(item.id) ?? null,
        },
        goodsPromo,
        shippingPromo,
      },
      mapperState
    );

    emittedCounter.count += 1;
    rows.push(row);
  }

  return rows;
}

async function countSqlMatchingItems(tx: TxClient, baseWhere: SQL): Promise<number> {
  const [row] = await tx
    .select({ totalItems: sql<number>`count(*)::int` })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(clients, eq(orders.userId, clients.id))
    .where(baseWhere);
  return Number(row?.totalItems ?? 0);
}

async function preflightDeliveryFilteredCapacity(
  tx: TxClient,
  filters: OrderListFilters,
  baseWhere: SQL,
  maxItems: number,
  shouldStop: () => boolean
): Promise<void> {
  const entityChunkSize = 200;
  let entityCursor: EntityCursor | null = null;
  let matchedItems = 0;

  while (!shouldStop()) {
    const candidateEntities = tx.$with("preflight_entities").as(
      tx
        .select({
          entityKey: sql<string>`coalesce(${orders.orderGroupId}, ${orders.id})`.as(
            "entity_key"
          ),
          groupMaxCreatedAt: sql<Date>`max(${orders.createdAt})`.as(
            "group_max_created_at"
          ),
          groupMaxCreatedAtText: sql<string>`max(${orders.createdAt})::text`.as(
            "group_max_created_at_text"
          ),
        })
        .from(orders)
        .innerJoin(clients, eq(orders.userId, clients.id))
        .where(baseWhere)
        .groupBy(sql`coalesce(${orders.orderGroupId}, ${orders.id})`)
    );

    const cursorCondition: SQL | undefined = entityCursor
      ? sql`(${candidateEntities.groupMaxCreatedAt}, ${candidateEntities.entityKey}) < (${entityCursor.groupMaxCreatedAtText}::timestamptz, ${entityCursor.entityKey})`
      : undefined;

    const entityPage: EntityPageRow[] = await tx
      .with(candidateEntities)
      .select({
        entityKey: candidateEntities.entityKey,
        groupMaxCreatedAtText: candidateEntities.groupMaxCreatedAtText,
      })
      .from(candidateEntities)
      .where(cursorCondition)
      .orderBy(desc(candidateEntities.groupMaxCreatedAt), desc(candidateEntities.entityKey))
      .limit(entityChunkSize);

    if (entityPage.length === 0 || shouldStop()) return;

    const lastEntity = entityPage[entityPage.length - 1];
    entityCursor = {
      groupMaxCreatedAtText: lastEntity.groupMaxCreatedAtText,
      entityKey: lastEntity.entityKey,
    };

    const entityKeys = entityPage.map((e) => e.entityKey);
    const candidateRows = await tx
      .select({
        order: orders,
        shipment: deliveryShipments,
      })
      .from(orders)
      .innerJoin(clients, eq(orders.userId, clients.id))
      .leftJoin(deliveryShipments, eq(deliveryShipments.orderId, orders.id))
      .where(
        and(
          baseWhere,
          sql`coalesce(${orders.orderGroupId}, ${orders.id}) in (${sql.join(
            entityKeys.map((k) => sql`${k}`),
            sql`, `
          )})`
        )
      );

    if (candidateRows.length > 0) {
      const candidateOrderIds = candidateRows.map((r) => r.order.id);
      const [salesOps, stockManualRows] = await Promise.all([
        tx
          .select()
          .from(jubelioSalesOperations)
          .where(inArray(jubelioSalesOperations.orderId, candidateOrderIds)),
        tx
          .select({ orderId: jubelioStockOperations.orderId })
          .from(jubelioStockOperations)
          .where(
            and(
              inArray(jubelioStockOperations.orderId, candidateOrderIds),
              eq(jubelioStockOperations.status, "manual_review")
            )
          ),
      ]);

      const opsByOrder = new Map<string, Array<typeof jubelioSalesOperations.$inferSelect>>();
      for (const op of salesOps) {
        if (!op.orderId) continue;
        const list = opsByOrder.get(op.orderId) ?? [];
        list.push(op);
        opsByOrder.set(op.orderId, list);
      }
      const stockReviewSet = new Set(stockManualRows.map((r) => r.orderId));

      const matchedOrderIds: string[] = [];
      for (const row of candidateRows) {
        const evaluated = evaluateDeliveryWorkRow(
          row.order,
          row.shipment,
          opsByOrder.get(row.order.id) ?? [],
          stockReviewSet.has(row.order.id)
        );
        if (
          matchesDeliveryWorkStageAndQueue(evaluated, {
            stage: filters.stage,
            queue: filters.queue,
            issuesOnly: filters.issuesOnly,
            requireActionable: filters.reminder === "packing",
          })
        ) {
          matchedOrderIds.push(row.order.id);
        }
      }

      if (matchedOrderIds.length > 0) {
        const [chunkCountRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(orderItems)
          .where(inArray(orderItems.orderId, matchedOrderIds));
        matchedItems += Number(chunkCountRow?.count ?? 0);
        if (matchedItems > maxItems) {
          throw new OrderExportCapacityError(
            `Jumlah item export melebihi batas maksimum ${maxItems}`
          );
        }
      }
    }

    if (entityPage.length < entityChunkSize) return;
  }
}

async function produceSqlBatches(
  tx: TxClient,
  filters: OrderListFilters,
  reminderBefore: Date | null,
  batchSize: number,
  maxItems: number,
  shouldStop: () => boolean,
  pushBatch: (rows: OrderExportRow[]) => Promise<boolean>
): Promise<void> {
  const baseWhere = buildSqlFilterWhere(tx, filters, reminderBefore);
  const preflightCount = await countSqlMatchingItems(tx, baseWhere);
  if (preflightCount === 0 || shouldStop()) return;
  if (preflightCount > maxItems) {
    throw new OrderExportCapacityError(
      `Jumlah item export melebihi batas maksimum ${maxItems}`
    );
  }
  const mapperState = createOrderExportMapperState();
  const emittedCounter = { count: 0 };
  let cursor: SqlItemCursor | null = null;

  while (!shouldStop()) {
    const eligibleOrders = tx.$with("eligible_orders").as(
      tx
        .select({
          orderId: orders.id,
          entityKey: sql<string>`coalesce(${orders.orderGroupId}, ${orders.id})`.as(
            "entity_key"
          ),
          orderCreatedAt: orders.createdAt,
          orderCreatedAtText: sql<string>`${orders.createdAt}::text`.as(
            "order_created_at_text"
          ),
          groupMaxCreatedAt: sql<Date>`max(${orders.createdAt}) over (partition by coalesce(${orders.orderGroupId}, ${orders.id}))`.as(
            "group_max_created_at"
          ),
          groupMaxCreatedAtText: sql<string>`(max(${orders.createdAt}) over (partition by coalesce(${orders.orderGroupId}, ${orders.id})))::text`.as(
            "group_max_created_at_text"
          ),
          includedOrderCount: sql<number>`(count(*) over (partition by coalesce(${orders.orderGroupId}, ${orders.id})))::int`.as(
            "included_order_count"
          ),
        })
        .from(orders)
        .innerJoin(clients, eq(orders.userId, clients.id))
        .where(baseWhere)
    );

    const cursorCondition: SQL | undefined = cursor
      ? or(
          and(
            eq(eligibleOrders.orderId, cursor.orderId),
            sql`(${orderItems.createdAt}, ${orderItems.id}) > (${cursor.itemCreatedAtText}::timestamptz, ${cursor.itemId})`
          ),
          sql`(${eligibleOrders.groupMaxCreatedAt}, ${eligibleOrders.entityKey}, ${eligibleOrders.orderCreatedAt}, ${eligibleOrders.orderId}) < (${cursor.groupMaxCreatedAtText}::timestamptz, ${cursor.entityKey}, ${cursor.orderCreatedAtText}::timestamptz, ${cursor.orderId})`
        )
      : undefined;

    const batchItems: SqlBatchItemRow[] = await tx
      .with(eligibleOrders)
      .select({
        orderId: eligibleOrders.orderId,
        entityKey: eligibleOrders.entityKey,
        orderCreatedAtText: eligibleOrders.orderCreatedAtText,
        groupMaxCreatedAtText: eligibleOrders.groupMaxCreatedAtText,
        includedOrderCount: eligibleOrders.includedOrderCount,
        itemId: orderItems.id,
        itemCreatedAtText: sql<string>`${orderItems.createdAt}::text`.as(
          "item_created_at_text"
        ),
      })
      .from(eligibleOrders)
      .innerJoin(orderItems, eq(orderItems.orderId, eligibleOrders.orderId))
      .where(cursorCondition)
      .orderBy(
        desc(eligibleOrders.groupMaxCreatedAt),
        desc(eligibleOrders.entityKey),
        desc(eligibleOrders.orderCreatedAt),
        desc(eligibleOrders.orderId),
        asc(orderItems.createdAt),
        asc(orderItems.id)
      )
      .limit(batchSize);

    if (batchItems.length === 0 || shouldStop()) return;

    const mapped = await hydrateAndMapBatch(
      tx,
      batchItems.map((b) => ({
        orderId: b.orderId,
        itemId: b.itemId,
        includedOrderCount: Number(b.includedOrderCount),
      })),
      mapperState,
      emittedCounter,
      maxItems
    );

    const last = batchItems[batchItems.length - 1];
    cursor = {
      groupMaxCreatedAtText: last.groupMaxCreatedAtText,
      entityKey: last.entityKey,
      orderCreatedAtText: last.orderCreatedAtText,
      orderId: last.orderId,
      itemCreatedAtText: last.itemCreatedAtText,
      itemId: last.itemId,
    };

    const accepted = await pushBatch(mapped);
    if (!accepted || batchItems.length < batchSize) return;
  }
}

async function produceDeliveryFilteredBatches(
  tx: TxClient,
  filters: OrderListFilters,
  reminderBefore: Date | null,
  batchSize: number,
  maxItems: number,
  shouldStop: () => boolean,
  pushBatch: (rows: OrderExportRow[]) => Promise<boolean>
): Promise<void> {
  const baseWhere = buildSqlFilterWhere(tx, filters, reminderBefore);
  const sqlUpperBound = await countSqlMatchingItems(tx, baseWhere);
  if (sqlUpperBound === 0 || shouldStop()) return;
  if (sqlUpperBound > maxItems) {
    await preflightDeliveryFilteredCapacity(tx, filters, baseWhere, maxItems, shouldStop);
    if (shouldStop()) return;
  }
  const mapperState = createOrderExportMapperState();
  const emittedCounter = { count: 0 };
  const orderChunkSize = Math.max(batchSize, 50);
  let orderCursor: CandidateOrderCursor | null = null;

  // Scan keyset per order kandidat (created_at DESC, entity_key DESC, id DESC).
  // Grup hanya di-emit saat order representatif terbaru yang benar-benar lolos
  // filter stage/queue/issues dikunjungi, sehingga urutan antar-grup selalu
  // mengikuti waktu order terbaru yang lolos filter tanpa menyimpan semua ID.
  while (!shouldStop()) {
    const entityKeyExpr = sql<string>`coalesce(${orders.orderGroupId}, ${orders.id})`;
    const cursorCondition: SQL | undefined = orderCursor
      ? sql`(${orders.createdAt}, ${entityKeyExpr}, ${orders.id}) < (${orderCursor.orderCreatedAtText}::timestamptz, ${orderCursor.entityKey}, ${orderCursor.orderId})`
      : undefined;

    const candidatePage: CandidatePageRow[] = await tx
      .select({
        orderId: orders.id,
        entityKey: entityKeyExpr.as("entity_key"),
        orderCreatedAtText: sql<string>`${orders.createdAt}::text`.as(
          "order_created_at_text"
        ),
      })
      .from(orders)
      .innerJoin(clients, eq(orders.userId, clients.id))
      .where(cursorCondition ? and(baseWhere, cursorCondition) : baseWhere)
      .orderBy(desc(orders.createdAt), desc(entityKeyExpr), desc(orders.id))
      .limit(orderChunkSize);

    if (candidatePage.length === 0 || shouldStop()) return;

    const lastCandidate = candidatePage[candidatePage.length - 1];
    orderCursor = {
      orderCreatedAtText: lastCandidate.orderCreatedAtText,
      entityKey: lastCandidate.entityKey,
      orderId: lastCandidate.orderId,
    };

    const entityKeys = Array.from(new Set(candidatePage.map((c) => c.entityKey)));
    const memberRows = await tx
      .select({
        order: orders,
        shipment: deliveryShipments,
      })
      .from(orders)
      .innerJoin(clients, eq(orders.userId, clients.id))
      .leftJoin(deliveryShipments, eq(deliveryShipments.orderId, orders.id))
      .where(
        and(
          baseWhere,
          sql`coalesce(${orders.orderGroupId}, ${orders.id}) in (${sql.join(
            entityKeys.map((k) => sql`${k}`),
            sql`, `
          )})`
        )
      )
      .orderBy(desc(orders.createdAt), desc(orders.id));

    if (memberRows.length === 0) {
      if (candidatePage.length < orderChunkSize) return;
      continue;
    }

    const memberOrderIds = memberRows.map((r) => r.order.id);
    const [salesOps, stockManualRows] = await Promise.all([
      tx
        .select()
        .from(jubelioSalesOperations)
        .where(inArray(jubelioSalesOperations.orderId, memberOrderIds)),
      tx
        .select({ orderId: jubelioStockOperations.orderId })
        .from(jubelioStockOperations)
        .where(
          and(
            inArray(jubelioStockOperations.orderId, memberOrderIds),
            eq(jubelioStockOperations.status, "manual_review")
          )
        ),
    ]);

    const opsByOrder = new Map<string, Array<typeof jubelioSalesOperations.$inferSelect>>();
    for (const op of salesOps) {
      if (!op.orderId) continue;
      const list = opsByOrder.get(op.orderId) ?? [];
      list.push(op);
      opsByOrder.set(op.orderId, list);
    }
    const stockReviewSet = new Set(stockManualRows.map((r) => r.orderId));

    // memberRows sudah urut (createdAt DESC, id DESC), sehingga elemen pertama
    // tiap entity adalah order representatif terbaru yang lolos filter.
    const passingByEntity = new Map<string, Array<typeof orders.$inferSelect>>();
    for (const row of memberRows) {
      const evaluated = evaluateDeliveryWorkRow(
        row.order,
        row.shipment,
        opsByOrder.get(row.order.id) ?? [],
        stockReviewSet.has(row.order.id)
      );
      if (
        matchesDeliveryWorkStageAndQueue(evaluated, {
          stage: filters.stage,
          queue: filters.queue,
          issuesOnly: filters.issuesOnly,
          requireActionable: filters.reminder === "packing",
        })
      ) {
        const entityKey = row.order.orderGroupId ?? row.order.id;
        const list = passingByEntity.get(entityKey) ?? [];
        list.push(row.order);
        passingByEntity.set(entityKey, list);
      }
    }

    const orderedMatching: Array<{ orderId: string; includedOrderCount: number }> = [];
    for (const candidate of candidatePage) {
      const passingOrders = passingByEntity.get(candidate.entityKey);
      if (!passingOrders || passingOrders.length === 0) continue;
      // Emit grup HANYA ketika order representatif terbaru yang lolos ada di posisi ini
      if (passingOrders[0].id !== candidate.orderId) continue;
      for (const order of passingOrders) {
        orderedMatching.push({
          orderId: order.id,
          includedOrderCount: passingOrders.length,
        });
      }
    }

    if (orderedMatching.length === 0) {
      if (candidatePage.length < orderChunkSize) return;
      continue;
    }

    // Muat item dalam batch terbatas per chunk order yang di-emit
    let pendingRefs: BatchItemRef[] = [];
    for (let oIdx = 0; oIdx < orderedMatching.length; oIdx += batchSize) {
      if (shouldStop()) return;
      const orderSlice = orderedMatching.slice(oIdx, oIdx + batchSize);
      const sliceOrderIds = orderSlice.map((entry) => entry.orderId);
      const items = await tx
        .select({
          id: orderItems.id,
          orderId: orderItems.orderId,
          createdAt: orderItems.createdAt,
        })
        .from(orderItems)
        .where(inArray(orderItems.orderId, sliceOrderIds))
        .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

      const itemsByOrder = new Map<string, string[]>();
      for (const item of items) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push(item.id);
        itemsByOrder.set(item.orderId, list);
      }

      for (const entry of orderSlice) {
        const orderItemIds = itemsByOrder.get(entry.orderId) ?? [];
        for (const itemId of orderItemIds) {
          pendingRefs.push({
            orderId: entry.orderId,
            itemId,
            includedOrderCount: entry.includedOrderCount,
          });
          if (pendingRefs.length >= batchSize) {
            const mapped = await hydrateAndMapBatch(
              tx,
              pendingRefs,
              mapperState,
              emittedCounter,
              maxItems
            );
            pendingRefs = [];
            const accepted = await pushBatch(mapped);
            if (!accepted) return;
          }
        }
      }
    }

    if (pendingRefs.length > 0 && !shouldStop()) {
      const mapped = await hydrateAndMapBatch(
        tx,
        pendingRefs,
        mapperState,
        emittedCounter,
        maxItems
      );
      const accepted = await pushBatch(mapped);
      if (!accepted) return;
    }

    if (candidatePage.length < orderChunkSize) return;
  }
}

interface ExportRendezvousChannel {
  shouldStop: () => boolean;
  pushBatch: (rows: OrderExportRow[]) => Promise<boolean>;
  takeBatch: () => OrderExportRow[] | null;
  getProducerError: () => unknown;
  isProducerDone: () => boolean;
  setProducerError: (err: unknown) => void;
  markProducerDone: () => void;
  waitForConsumerUpdate: () => Promise<void>;
  close: () => void;
}

function createExportRendezvousChannel(signal: AbortSignal): ExportRendezvousChannel {
  let closed = false;
  let producerDone = false;
  let producerError: unknown = null;
  let pendingBatch: OrderExportRow[] | null = null;
  let notifyConsumer: (() => void) | null = null;
  let notifyProducer: (() => void) | null = null;

  const wakeConsumer = () => {
    const fn = notifyConsumer;
    notifyConsumer = null;
    fn?.();
  };

  const wakeProducer = () => {
    const fn = notifyProducer;
    notifyProducer = null;
    fn?.();
  };

  const shouldStop = () => closed || signal.aborted;

  return {
    shouldStop,
    pushBatch: async (rows: OrderExportRow[]): Promise<boolean> => {
      if (shouldStop()) return false;
      pendingBatch = rows;
      wakeConsumer();
      await new Promise<void>((resolve) => {
        if (shouldStop() || pendingBatch === null) {
          resolve();
          return;
        }
        notifyProducer = resolve;
      });
      return !shouldStop();
    },
    takeBatch: (): OrderExportRow[] | null => {
      if (pendingBatch === null) return null;
      const batch = pendingBatch;
      pendingBatch = null;
      wakeProducer();
      return batch;
    },
    getProducerError: (): unknown => producerError,
    isProducerDone: (): boolean => producerDone,
    setProducerError: (err: unknown): void => {
      if (!closed) {
        producerError = err;
      }
    },
    markProducerDone: (): void => {
      producerDone = true;
      wakeConsumer();
    },
    waitForConsumerUpdate: async (): Promise<void> => {
      await new Promise<void>((resolve) => {
        if (
          pendingBatch !== null ||
          producerDone ||
          producerError !== null ||
          signal.aborted
        ) {
          resolve();
          return;
        }
        notifyConsumer = resolve;
      });
    },
    close: (): void => {
      closed = true;
      wakeProducer();
      wakeConsumer();
    },
  };
}

/**
 * Membaca baris export pesanan bertahap dalam satu snapshot PostgreSQL
 * `REPEATABLE READ READ ONLY`. Memori terikat pada satu batch (`batchSize`),
 * backpressure mengikuti kecepatan consumer, dan koneksi DB langsung dilepas
 * saat iterator selesai, `iterator.return()`, error, atau `signal` dibatalkan.
 *
 * Filter `reminder=packing` (Fase 7 #6) memakai batas eksklusif 00.00 WIB yang
 * dihitung SERVER dari `now` (default waktu request) — predikat tahap Siapkan
 * barang + antrean actionable sama dengan daftar kerja, dan seluruh pembatas
 * export lain (ever-paid, kapasitas) tetap berlaku.
 */
export async function* readOrderExportRows(
  filters: OrderListFilters,
  signal: AbortSignal,
  batchSize = DEFAULT_BATCH_SIZE,
  database: DbClient = appDb,
  maxItems = MAX_EXPORT_ITEMS,
  now: () => Date = () => new Date()
): AsyncGenerator<OrderExportRow> {
  if (signal.aborted) {
    throw createAbortError(signal);
  }

  const effectiveBatchSize = Math.min(
    MAX_BATCH_SIZE,
    Math.max(1, Math.trunc(batchSize))
  );

  const reminderBefore =
    filters.reminder === "packing" ? getPackingWindow(now()).before : null;

  const channel = createExportRendezvousChannel(signal);
  const onAbort = () => channel.close();
  signal.addEventListener("abort", onAbort, { once: true });

  const needsDeliveryStageFilter =
    filters.fulfillment === "delivery" &&
    (filters.reminder === "packing" ||
      filters.queue !== "all" ||
      Boolean(filters.stage) ||
      filters.issuesOnly);

  const txPromise = database
    .transaction(
      async (tx) => {
        if (needsDeliveryStageFilter) {
          await produceDeliveryFilteredBatches(
            tx,
            filters,
            reminderBefore,
            effectiveBatchSize,
            maxItems,
            channel.shouldStop,
            channel.pushBatch
          );
        } else {
          await produceSqlBatches(
            tx,
            filters,
            reminderBefore,
            effectiveBatchSize,
            maxItems,
            channel.shouldStop,
            channel.pushBatch
          );
        }
      },
      { isolationLevel: "repeatable read", accessMode: "read only" }
    )
    .catch((err) => {
      channel.setProducerError(err);
    })
    .finally(() => {
      channel.markProducerDone();
    });

  try {
    while (true) {
      if (signal.aborted) {
        throw createAbortError(signal);
      }

      const batch = channel.takeBatch();
      if (batch !== null) {
        for (const row of batch) {
          if (signal.aborted) {
            throw createAbortError(signal);
          }
          yield row;
        }
        continue;
      }

      const producerError = channel.getProducerError();
      if (producerError !== null) {
        throw producerError;
      }

      if (channel.isProducerDone()) {
        return;
      }

      await channel.waitForConsumerUpdate();
    }
  } finally {
    channel.close();
    signal.removeEventListener("abort", onAbort);
    await txPromise;
  }
}
