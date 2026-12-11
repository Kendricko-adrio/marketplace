import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  orders,
  orderGroups,
  orderItems,
  productVariants,
  products,
  branches,
} from "@/db";
import { eq, desc, inArray } from "drizzle-orm";
import { requireOnboardedApiSession } from "@/lib/route-access";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { deriveOrderGroupStatus } from "@/lib/order-finalize";
import {
  formatCustomerPaymentFailureReason,
  sanitizeCustomerBlockedReason,
} from "@/lib/customer-order-errors";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis.
 */
const log = createModuleLogger("store-orders");

/**
 * Proyeksi teknis statis untuk jalur kegagalan tak terduga. Nilai yang
 * tertangkap tidak pernah masuk log; kontrak HTTP tetap sama.
 */
class OrdersListLogError extends Error {
  constructor() {
    super("store orders: gagal memuat daftar order");
    this.name = "OrdersListLogError";
  }
}

async function listOrders(): Promise<Response> {
  try {
    const access = await requireOnboardedApiSession();
    if (!access.ok) return access.response;
    const { session } = access;

    const userOrders = await db
      .select({
        order: orders,
        branch: {
          id: branches.id,
          name: branches.name,
          city: branches.city,
          address: branches.address,
        },
      })
      .from(orders)
      .leftJoin(branches, eq(orders.branchId, branches.id))
      .where(eq(orders.userId, session.user.id))
      .orderBy(desc(orders.createdAt));

    if (userOrders.length === 0) {
      log.info(`orders list served: user ${session.user.id}, entries 0`);
      return NextResponse.json({ success: true, data: [] });
    }

    const orderIds = userOrders.map((row) => row.order.id);
    const groupIds = Array.from(
      new Set(
        userOrders
          .map((row) => row.order.orderGroupId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const [allItems, groupRows] = await Promise.all([
      db
        .select({
          id: orderItems.id,
          orderId: orderItems.orderId,
          variantId: orderItems.variantId,
          productName: orderItems.productName,
          variantInfo: orderItems.variantInfo,
          price: orderItems.price,
          quantity: orderItems.quantity,
          createdAt: orderItems.createdAt,
          productId: productVariants.productId,
          thumbnail: products.thumbnail,
        })
        .from(orderItems)
        .innerJoin(
          productVariants,
          eq(orderItems.variantId, productVariants.id)
        )
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(inArray(orderItems.orderId, orderIds)),
      groupIds.length > 0
        ? db
            .select()
            .from(orderGroups)
            .where(inArray(orderGroups.id, groupIds))
        : Promise.resolve([]),
    ]);

    const itemsByOrderId = new Map<string, Array<(typeof allItems)[number] & { imageUrl: string | null }>>();
    for (const item of allItems) {
      const list = itemsByOrderId.get(item.orderId) ?? [];
      list.push({ ...item, imageUrl: item.thumbnail ?? null });
      itemsByOrderId.set(item.orderId, list);
    }

    const groupById = new Map(groupRows.map((g) => [g.id, g]));

    // Preserve newest-first ordering while grouping orders sharing orderGroupId.
    const groupedOrderBuckets = new Map<
      string,
      Array<(typeof userOrders)[number]>
    >();
    const orderedKeys: string[] = [];

    for (const row of userOrders) {
      const key = row.order.orderGroupId
        ? `group:${row.order.orderGroupId}`
        : `order:${row.order.id}`;
      const existing = groupedOrderBuckets.get(key);
      if (existing) {
        existing.push(row);
      } else {
        groupedOrderBuckets.set(key, [row]);
        orderedKeys.push(key);
      }
    }

    const entries = orderedKeys.map((key) => {
      const rows = groupedOrderBuckets.get(key)!;
      const first = rows[0];
      const group = first.order.orderGroupId
        ? groupById.get(first.order.orderGroupId) ?? null
        : null;

      const branchSummaries = rows.map(({ order, branch }) => {
        const items = itemsByOrderId.get(order.id) ?? [];
        return {
          orderId: order.id,
          branchId: order.branchId,
          branchName: branch?.name ?? "Cabang",
          city: branch?.city ?? null,
          status: order.status,
          fulfillmentMethod: order.fulfillmentMethod,
          fulfillmentBlockedReason: sanitizeCustomerBlockedReason(
            order.fulfillmentBlockedReason
          ),
          itemCount: items.reduce((sum, it) => sum + it.quantity, 0),
          total: order.total,
          items,
        };
      });

      const flattenedItems = branchSummaries.flatMap((b) => b.items);

      if (group) {
        const derivedStatus = deriveOrderGroupStatus(
          group.paymentStatus as "pending" | "paid" | "failed",
          rows.map((r) => r.order.status),
          rows.some((r) => Boolean(r.order.fulfillmentBlockedReason))
        );
        return {
          id: group.id,
          orderGroupId: group.id,
          isOrderGroup: true,
          userId: group.userId,
          status: derivedStatus,
          paymentMethod: group.paymentMethod,
          paymentStatus: group.paymentStatus,
          subtotal: group.subtotal,
          shippingCost: group.shippingCost,
          discount: group.discount,
          serviceFee: group.serviceFee,
          total: group.total,
          snapRedirectUrl: group.snapRedirectUrl,
          createdAt: group.createdAt,
          branches: branchSummaries,
          items: flattenedItems,
        };
      }

      const legacy = first.order;
      return {
        ...legacy,
        fulfillmentBlockedReason: sanitizeCustomerBlockedReason(
          legacy.fulfillmentBlockedReason
        ),
        paymentFailureReason: formatCustomerPaymentFailureReason(
          legacy.paymentFailureReason
        ),
        orderGroupId: null,
        isOrderGroup: false,
        deliveryManualReason: undefined,
        deliveryManualAt: undefined,
        deliveryManualBy: undefined,
        deliveryFailureBy: undefined,
        branch: first.branch,
        branches: branchSummaries,
        items: flattenedItems,
      };
    });

    log.info(
      `orders list served: user ${session.user.id}, entries ${entries.length}`
    );

    return NextResponse.json({
      success: true,
      data: entries,
    });
  } catch {
    log.error(
      "Daftar order gagal dimuat (outcome error)",
      new OrdersListLogError()
    );
    return NextResponse.json(
      { success: false, error: "Gagal memuat data pesanan." },
      { status: 500 }
    );
  }
}

export const GET = withRequestContext(listOrders, "store-orders");
