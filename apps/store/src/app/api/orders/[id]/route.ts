import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  deliveryShipments,
  deliveryTrackingEvents,
  orders,
  orderGroups,
  orderItems,
  productVariants,
  products,
  branches,
  discountCodes,
  discountRedemptions,
  discountOfferRevisions,
} from "@/db";
import { asc, eq, and } from "drizzle-orm";
import { requireOnboardedApiSession } from "@/lib/route-access";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { readOrderPricing } from "@/lib/versioned-pricing";
import { readOwnedOrderPaymentRecovery, readOwnedOrderGroupPaymentRecovery } from "@/features/payments/order-payment-repository";
import { deriveOrderGroupStatus } from "@/lib/order-finalize";
import {
  formatCustomerPaymentFailureReason,
  sanitizeCustomerBlockedReason,
} from "@/lib/customer-order-errors";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis
 * (`withRequestContext` di export handler membuka scope tersebut).
 */
const log = createModuleLogger("orders-detail");

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli dari DB/Next/provider
 * tidak pernah masuk log, hanya pesan yang ditulis module ini.
 */
class RouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteLogError";
  }
}

async function buildBranchOrderDetail(
  persistedOrder: typeof orders.$inferSelect,
  branchData: typeof branches.$inferSelect | null
) {
  const pricing = readOrderPricing(persistedOrder);
  const orderData = {
    ...persistedOrder,
    subtotal: pricing.subtotal,
    discount:
      pricing.pricingContractVersion === 1
        ? pricing.goodsDiscount
        : pricing.discount,
    shippingCost: pricing.shippingCost,
    serviceFee: pricing.serviceFee,
    ppnRate: pricing.ppnRatePercent,
    ppnAmount: pricing.ppnAmount,
    total: pricing.total,
    pricingSnapshot: pricing.pricingContractVersion === 1 ? pricing : null,
  };

  const pickupCode =
    orderData.status === "ready_for_pickup" || orderData.status === "completed"
      ? orderData.pickupCode
      : null;

  const items = await db
    .select({
      id: orderItems.id,
      orderId: orderItems.orderId,
      variantId: orderItems.variantId,
      productName: orderItems.productName,
      variantInfo: orderItems.variantInfo,
      price: orderItems.price,
      quantity: orderItems.quantity,
      pricingContractVersion: orderItems.pricingContractVersion,
      sourceUnitPrice: orderItems.sourceUnitPrice,
      markdownAmount: orderItems.markdownAmount,
      goodsDiscountAmount: orderItems.goodsDiscountAmount,
      netLineAmount: orderItems.netLineAmount,
      createdAt: orderItems.createdAt,
      productId: productVariants.productId,
      thumbnail: products.thumbnail,
      slug: products.slug,
    })
    .from(orderItems)
    .innerJoin(productVariants, eq(orderItems.variantId, productVariants.id))
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(eq(orderItems.orderId, orderData.id));

  const itemsWithImages = items.map((item) => {
    const line =
      pricing.pricingContractVersion === 1
        ? pricing.lines.find((l) => l.variantId === item.variantId)
        : null;
    if (
      pricing.pricingContractVersion === 1 &&
      (!line || item.pricingContractVersion !== 1)
    ) {
      throw new Error("Order item pricing version mismatch");
    }
    return {
      ...item,
      price: line?.effectiveUnitPrice ?? item.price,
      quantity: line?.quantity ?? item.quantity,
      netLineAmount: line?.netLineAmount ?? item.netLineAmount,
      imageUrl: item.thumbnail ?? null,
    };
  });

  const shipmentRows = await db
    .select({
      id: deliveryShipments.id,
      state: deliveryShipments.state,
      awb: deliveryShipments.awb,
      trackingUrl: deliveryShipments.trackingUrl,
      latestStatus: deliveryShipments.latestStatus,
      deliveredAt: deliveryShipments.deliveredAt,
      podUrl: deliveryShipments.podUrl,
    })
    .from(deliveryShipments)
    .where(eq(deliveryShipments.orderId, orderData.id))
    .limit(1);
  const shipmentStateRow = shipmentRows[0];
  const shipment = shipmentStateRow?.state ? shipmentStateRow : null;
  const trackRows = shipment
    ? await db
        .select({
          latestStatus: deliveryTrackingEvents.latestStatus,
          statusDetail: deliveryTrackingEvents.statusDetail,
          providerEventAt: deliveryTrackingEvents.providerEventAt,
          receivedAt: deliveryTrackingEvents.receivedAt,
        })
        .from(deliveryTrackingEvents)
        .where(
          and(
            eq(deliveryTrackingEvents.shipmentId, shipment.id),
            eq(deliveryTrackingEvents.applied, true)
          )
        )
        .orderBy(asc(deliveryTrackingEvents.receivedAt))
    : [];

  return {
    orderData,
    branchDetail: {
      orderId: orderData.id,
      branchId: orderData.branchId,
      branch: branchData,
      status: orderData.status,
      fulfillmentMethod: orderData.fulfillmentMethod,
      fulfillmentBlockedReason: sanitizeCustomerBlockedReason(
        orderData.fulfillmentBlockedReason
      ),
      pickupCode,
      pickupDate: orderData.pickupDate,
      pickupTime: orderData.pickupTime,
      subtotal: orderData.subtotal,
      shippingCost: orderData.shippingCost,
      discount: orderData.discount,
      total: orderData.total,
      deliverySnapshot: orderData.deliverySnapshot,
      items: itemsWithImages,
      shipment: shipment
        ? {
            awb: shipment.awb,
            trackingUrl: shipment.trackingUrl,
            latestStatus: shipment.latestStatus,
            delivered: shipment.deliveredAt != null,
            deliveredAt: shipment.deliveredAt,
            podUrl: shipment.podUrl,
            timeline: trackRows.map((event) => ({
              status: event.latestStatus,
              detail: event.statusDetail,
              at: event.providerEventAt ?? event.receivedAt,
            })),
          }
        : null,
    },
  };
}

async function readPromoForTarget(input: {
  orderGroupId: string | null;
  orderId: string | null;
}) {
  const condition = input.orderGroupId
    ? eq(discountRedemptions.orderGroupId, input.orderGroupId)
    : input.orderId
      ? eq(discountRedemptions.orderId, input.orderId)
      : null;
  if (!condition) return null;

  const [redemption] = await db
    .select({
      offerName: discountOfferRevisions.name,
      benefitAmount: discountRedemptions.benefitAmount,
      activationKind: discountRedemptions.activationKind,
      canonicalCode: discountCodes.canonicalCode,
      status: discountRedemptions.status,
      consumedAt: discountRedemptions.consumedAt,
      releasedAt: discountRedemptions.releasedAt,
    })
    .from(discountRedemptions)
    .leftJoin(discountCodes, eq(discountCodes.id, discountRedemptions.codeId))
    .innerJoin(
      discountOfferRevisions,
      and(
        eq(discountOfferRevisions.id, discountRedemptions.revisionId),
        eq(discountOfferRevisions.offerId, discountRedemptions.offerId)
      )
    )
    .where(condition)
    .limit(1);

  if (!redemption) return null;
  return {
    name: redemption.offerName,
    benefitAmount: redemption.benefitAmount,
    activationKind: redemption.activationKind,
    code:
      redemption.activationKind === "manual_only"
        ? redemption.canonicalCode
        : null,
    status: redemption.status,
    consumedAt: redemption.consumedAt,
    releasedAt: redemption.releasedAt,
  };
}

async function getOrderDetail(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const access = await requireOnboardedApiSession();
    if (!access.ok) return access.response;
    const { session } = access;

    const { id } = await params;

    // 1. Resolve orderGroupId first (new Order Group transactions).
    const [groupRow] = await db
      .select()
      .from(orderGroups)
      .where(and(eq(orderGroups.id, id), eq(orderGroups.userId, session.user.id)))
      .limit(1);

    if (groupRow) {
      const childOrderRows = await db
        .select({
          order: orders,
          branch: branches,
        })
        .from(orders)
        .leftJoin(branches, eq(orders.branchId, branches.id))
        .where(
          and(
            eq(orders.orderGroupId, groupRow.id),
            eq(orders.userId, session.user.id)
          )
        )
        .orderBy(asc(orders.createdAt));

      if (childOrderRows.length === 0) {
        return NextResponse.json(
          { success: false, error: "Pesanan tidak ditemukan." },
          { status: 404 }
        );
      }

      const builtBranches = await Promise.all(
        childOrderRows.map(({ order, branch }) =>
          buildBranchOrderDetail(order, branch)
        )
      );
      const branchDetails = builtBranches.map((b) => b.branchDetail);
      const firstBranch = branchDetails[0];
      const deliveryBranch = branchDetails.find(
        (b) => b.fulfillmentMethod === "delivery"
      );

      const derivedStatus = deriveOrderGroupStatus(
        groupRow.paymentStatus as "pending" | "paid" | "failed",
        branchDetails.map((b) => b.status),
        branchDetails.some((b) => Boolean(b.fulfillmentBlockedReason))
      );
      const fulfillmentBlockedReason =
        branchDetails.find((b) => b.fulfillmentBlockedReason)
          ?.fulfillmentBlockedReason ?? null;

      const [promo, paymentRecovery] = await Promise.all([
        readPromoForTarget({ orderGroupId: groupRow.id, orderId: null }),
        readOwnedOrderGroupPaymentRecovery({
          orderGroupId: groupRow.id,
          clientId: session.user.id,
          now: new Date(),
        }),
      ]);

      log.info(
        `owned order group detail read: group ${groupRow.id}, branches ${branchDetails.length}`
      );

      return NextResponse.json({
        success: true,
        data: {
          id: groupRow.id,
          orderGroupId: groupRow.id,
          isOrderGroup: true,
          userId: groupRow.userId,
          status: derivedStatus,
          paymentMethod: groupRow.paymentMethod,
          paymentStatus: groupRow.paymentStatus,
          paymentFailureReason: formatCustomerPaymentFailureReason(
            groupRow.paymentFailureReason
          ),
          fulfillmentBlockedReason,
          contactPhone: groupRow.contactPhone,
          contactEmail: groupRow.contactEmail,
          subtotal: groupRow.subtotal,
          shippingCost: groupRow.shippingCost,
          discount: groupRow.discount,
          serviceFee: groupRow.serviceFee,
          ppnRate: groupRow.ppnRate,
          ppnAmount: groupRow.ppnAmount,
          total: groupRow.total,
          createdAt: groupRow.createdAt,
          snapRedirectUrl: groupRow.snapRedirectUrl,
          paymentRecovery,
          promo,
          fulfillmentMethod: firstBranch.fulfillmentMethod,
          deliverySnapshot: deliveryBranch?.deliverySnapshot ?? null,
          pickupCode: firstBranch.pickupCode,
          pickupDate: firstBranch.pickupDate,
          pickupTime: firstBranch.pickupTime,
          branch: firstBranch.branch,
          items: branchDetails.flatMap((b) => b.items),
          shipment: firstBranch.shipment,
          branches: branchDetails,
        },
      });
    }

    // 2. Fallback: lookup by orders.id (legacy orders or direct child lookup).
    const orderRows = await db
      .select({
        order: orders,
        branch: branches,
      })
      .from(orders)
      .leftJoin(branches, eq(orders.branchId, branches.id))
      .where(and(eq(orders.id, id), eq(orders.userId, session.user.id)))
      .limit(1);

    if (orderRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "Pesanan tidak ditemukan." },
        { status: 404 }
      );
    }

    const { orderData, branchDetail } = await buildBranchOrderDetail(
      orderRows[0].order,
      orderRows[0].branch
    );

    log.info(
      `owned order detail read: order ${orderData.id}, shipment ${
        branchDetail.shipment ? "ada" : "tidak ada"
      }`
    );

    const [promo, paymentRecovery] = await Promise.all([
      readPromoForTarget({ orderGroupId: orderData.orderGroupId ?? null, orderId: orderData.id }),
      readOwnedOrderPaymentRecovery({
        orderId: orderData.id,
        clientId: session.user.id,
        now: new Date(),
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        ...orderData,
        fulfillmentBlockedReason: sanitizeCustomerBlockedReason(
          orderData.fulfillmentBlockedReason
        ),
        paymentFailureReason: formatCustomerPaymentFailureReason(
          orderData.paymentFailureReason
        ),
        orderGroupId: orderData.orderGroupId ?? null,
        isOrderGroup: false,
        deliveryManualReason: undefined,
        deliveryManualAt: undefined,
        deliveryManualBy: undefined,
        deliveryFailureBy: undefined,
        pickupCode: branchDetail.pickupCode,
        branch: branchDetail.branch,
        promo,
        paymentRecovery,
        items: branchDetail.items,
        shipment: branchDetail.shipment,
        branches: [branchDetail],
      },
    });
  } catch {
    log.error(
      "order detail read failed",
      new RouteLogError("order detail read failed")
    );
    return NextResponse.json(
      { success: false, error: "Gagal memuat data pesanan." },
      { status: 500 }
    );
  }
}

/** HTTP entry: wrapper menambahkan `x-request-id` kanonik + satu baris completion. */
export const GET = withRequestContext(getOrderDetail, "orders-detail");
