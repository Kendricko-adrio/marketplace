import { db } from "@/db";
import {
  orders,
  orderGroups,
  orderItems,
  branches,
  notifications,
  jubelioSalesOperations,
  discountRedemptions,
  discountRedemptionEvents,
  discountOfferUsage,
  discountClientUsage,
} from "@/db";
import { eq, and, inArray, sql } from "drizzle-orm";
import { sendEmail } from "@/lib/email";
import {
  pickupReadyEmailHTML,
  pickupReadyEmailText,
} from "@/lib/email-templates-order";
import { createModuleLogger } from "@/lib/logger";
import { generatePickupCode } from "@/lib/pickup-code";
import { projectOrderCommunications } from "@/features/order-communications/project-order-communications-service";
import { recordOrderCommunicationEvent } from "@marketplace/db/src/order-communications/order-communication-repository";
import { dispatchJubelioSalesCancel } from "@/lib/jubelio-sales-lifecycle";
import {
  consumeReservedRedemption,
  findRedemptionForOrder,
  lockRedemptionOwners,
  recordLatePaidReview,
  type RedemptionIdentity,
} from "@/lib/discount-lifecycle";
import { failOrderWithEvidence } from "@/features/orders/fail-order-service";
import {
  blockPaidOrderFulfillment,
  readOrderTotal,
} from "@/features/orders/failure-obligation-repository";

export { generatePickupCode } from "@/lib/pickup-code";

/**
 * Module-scope logger: hanya nama module yang diikat di sini. `requestId`
 * dibaca dari scope AsyncLocalStorage saat baris ditulis, jadi membuatnya sekali
 * ketika module dievaluasi (sebelum scope HTTP ada) adalah benar.
 */
const log = createModuleLogger("order-finalize");

/** Bentuk token kode yang boleh diteruskan: uppercase + angka + underscore. */
const SAFE_LOG_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;

/** Proyeksi error statis milik module ini; teks asli provider tidak disalin. */
class OrderFinalizeLogError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "OrderFinalizeLogError";
    this.code = code;
  }
}

/**
 * Error dependency (penyimpanan/transport/notifikasi) diproyeksikan statis:
 * pesan konstan milik module, dan `code` hanya bila bentuknya token aman.
 * `message`, `stack`, `cause`, serta teks hasil provider tidak pernah disalin
 * ke log.
 */
function safeDependencyErrorLog(error: unknown): OrderFinalizeLogError {
  return new OrderFinalizeLogError(
    "Order finalize gagal pada lapisan penyimpanan, transport atau notifikasi",
    knownLogCode(error)
  );
}

function knownLogCode(error: unknown): string | undefined {
  try {
    if (typeof error !== "object" || error === null || !("code" in error)) {
      return undefined;
    }
    const code = error.code;
    return typeof code === "string" && SAFE_LOG_CODE.test(code) ? code : undefined;
  } catch {
    // Nilai hostile (getter/proxy melempar) tidak membawa sinyal aman.
    return undefined;
  }
}

/**
 * Map a Midtrans transaction_status to a human-readable failure reason.
 * Returns null for non-failure statuses. Only used for terminal failures
 * (`expire`); deny/cancel are non-terminal attempt failures in the multi-method
 * Snap flow (the customer may retry with another method on the same order).
 */
export function describeFailureReason(
  transactionStatus: string,
  statusMessage?: string
): string | null {
  switch (transactionStatus) {
    case "expire":
      return "Payment expired — user did not complete payment in time";
    case "deny":
      return statusMessage
        ? `Payment denied by issuer/acquirer (${statusMessage})`
        : "Payment denied by issuer/acquirer";
    case "cancel":
      return "Payment cancelled";
    default:
      return null;
  }
}

/**
 * Classify an authoritative Midtrans transaction status into a webhook action.
 * Pure helper so the multi-attempt semantics are unit-testable.
 *
 * - "finalize" → payment succeeded (settlement, or capture with accepted fraud).
 * - "fail"     → terminal failure (expire): cancel the Sales Order.
 * - "defer"    → non-terminal (pending/deny/cancel/failure): Snap allows the
 *   customer to retry with another method on the same order, so the order must
 *   stay pending_payment until settlement or the TTL sweep.
 */
export function resolvePaymentOutcome(
  transactionStatus: string,
  fraudStatus?: string
): "finalize" | "fail" | "defer" {
  if (transactionStatus === "settlement") return "finalize";
  if (transactionStatus === "capture") {
    return fraudStatus === "accept" ? "finalize" : "defer";
  }
  if (transactionStatus === "expire") return "fail";
  return "defer";
}

export type OrderGroupDerivedStatus =
  | "pending_payment"
  | "processing"
  | "partially_completed"
  | "completed"
  | "failed_payment"
  | "cancelled"
  | "paid_blocked";

/**
 * Menurunkan status gabungan `Order Group` secara deterministik dari
 * `paymentStatus`, daftar status seluruh child `Branch Order`, dan flag
 * `anyFulfillmentBlocked` (tanpa menyimpan kolom status fulfillment redundant).
 */
export function deriveOrderGroupStatus(
  paymentStatus: "pending" | "paid" | "failed",
  branchStatuses: readonly string[],
  anyFulfillmentBlocked: boolean
): OrderGroupDerivedStatus {
  const allCancelled =
    branchStatuses.length > 0 &&
    branchStatuses.every((status) => status === "cancelled");

  if (paymentStatus === "pending") {
    return allCancelled ? "cancelled" : "pending_payment";
  }

  if (paymentStatus === "failed") {
    return allCancelled ? "cancelled" : "failed_payment";
  }

  if (anyFulfillmentBlocked) {
    return "paid_blocked";
  }

  if (allCancelled) {
    return "cancelled";
  }

  if (
    branchStatuses.length > 0 &&
    branchStatuses.every((status) => status === "completed")
  ) {
    return "completed";
  }

  if (branchStatuses.some((status) => status === "completed")) {
    return "partially_completed";
  }

  return "processing";
}

export type FinalizeResult = {
  claimed: boolean;
  pickupCode?: string | null;
};

/**
 * Authoritative payment attributes (from Midtrans GET status, never the raw
 * webhook body) persisted atomically with the finalization claim.
 */
export type PaymentAttributes = {
  paymentType?: string;
  transactionId?: string;
};

/**
 * Minimal view of an order row needed by the finalizer. Callers pass the order
 * they already loaded (webhook) or a freshly loaded one (sweep); the finalizer
 * does not reload it for the claim — the claim-guard UPDATE is the source of
 * truth for who wins the race.
 */
export type OrderView = {
  id: string;
  branchId: string | null;
  contactEmail: string;
  total: string;
  subtotal: string;
  serviceFee: string;
  ppnRate: string;
  ppnAmount: string;
  pickupDate: Date | null;
  pickupTime: string | null;
};

/**
 * Claim a paid order (pending_payment → processing + paid) WITHOUT exposing
 * fulfillment. Sales-Order settlement (invoice → payment verification) gates
 * `ready_for_pickup`: the claim guard serializes the webhook-vs-sweep race,
 * and only a VERIFIED settlement may move the order to ready_for_pickup.
 * If 0 rows are updated, another handler already processed the order.
 */
export async function claimPaidOrder(
  orderId: string,
  paymentAttributes?: PaymentAttributes
): Promise<FinalizeResult> {
  const redemption = await findRedemptionForOrder(orderId);
  const claimed = await db.transaction(async (tx) => {
    // Lock group 3 before group 5: Offer → usage → client usage, then the
    // existing order → Redemption. A concurrent webhook/sweep serializes here.
    if (redemption && redemption.status === "reserved") {
      await lockRedemptionOwners(tx, redemption);
    }
    const [current] = await tx
      .select({ id: orders.id, status: orders.status, paymentStatus: orders.paymentStatus })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update")
      .limit(1);
    if (!current || current.status !== "pending_payment" || current.paymentStatus !== "pending") {
      log.info(
        `Order ${orderId}: paid-order claim lost — already handled by another path`
      );
      return false;
    }
    await tx
      .update(orders)
      .set({
        status: "processing",
        paymentStatus: "paid",
        ...(paymentAttributes?.paymentType
          ? { paymentMethod: paymentAttributes.paymentType }
          : {}),
        ...(paymentAttributes?.transactionId
          ? { midtransTransactionId: paymentAttributes.transactionId }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));
    if (redemption) {
      const consumed = await consumeReservedRedemption(tx, {
        identity: redemption,
        redemptionId: redemption.id,
        source: "midtrans",
        correlation: paymentAttributes?.transactionId ?? null,
      });
      if (!consumed) {
        // Paid authoritative must never lose its evidence: if the hold was
        // already released, keep it released and record ONE review event.
        const reviewed = await recordLatePaidReview(tx, {
          orderId,
          correlation: paymentAttributes?.transactionId ?? null,
          reason: "Paid arrived after the Redemption was released",
        });
        if (reviewed) {
          await tx.update(orders)
            .set({ fulfillmentBlockedReason: "Paid after Redemption release; manual review required", updatedAt: new Date() })
            .where(eq(orders.id, orderId));
          log.warn(
            `Order ${orderId}: paid after Redemption release — late review recorded, fulfillment blocked`
          );
        }
      }
    }
    return true;
  });
  if (!claimed) return { claimed: false };
  log.info(
    `Order ${orderId}: paid → processing (awaiting Sales-Order settlement)`
  );
  return { claimed: true };
}

/**
 * Block fulfillment for a PAID order whose Sales-Order settlement is
 * unverified or ambiguous. Keeps Midtrans's authoritative paid status, never
 * touches paymentStatus, and (together with the absence of a pickup code)
 * keeps the order out of ready_for_pickup until an operator resolves it.
 */
export async function blockOrderFulfillment(
  orderId: string,
  reason: string
): Promise<void> {
  await blockPaidOrderFulfillment(orderId, reason);
}

/**
 * Move a PAID, settlement-verified order to ready_for_pickup: collision-checked
 * pickup code, admin notification, pickup-ready email. Guarded to
 * processing + paid + unblocked, so a paid-but-ambiguous order can never gain
 * a pickup code.
 */
export async function fulfillPaidOrder(
  orderId: string,
  order: OrderView
): Promise<FinalizeResult> {
  if (!order.branchId) {
    log.error(`Order ${orderId}: cannot fulfill — order has no branchId`);
    return { claimed: false };
  }

  let pickupCode: string | null = null;
  let communicationVersion = 0;
  const committed = await db.transaction(async (tx) => {
    // Re-check the settlement gate inside the tx: a blocked order must never
    // surface a pickup code.
    const gate = await tx
      .select({
        id: orders.id,
        orderCommunicationVersion: orders.orderCommunicationVersion,
      })
      .from(orders)
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.status, "processing"),
          eq(orders.paymentStatus, "paid")
        )
      )
      .for("update")
      .limit(1);
    if (gate.length === 0) return null;

    let code = generatePickupCode();
    let attempts = 0;
    while (attempts < 10) {
      const existing = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.pickupCode, code),
            inArray(orders.status, ["ready_for_pickup", "completed"])
          )
        )
        .limit(1);
      if (existing.length === 0) break;
      code = generatePickupCode();
      attempts++;
    }

    await tx
      .update(orders)
      .set({
        status: "ready_for_pickup",
        pickupCode: code,
        fulfillmentBlockedReason: null,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));

    // Fakta komunikasi dicatat pada TRANSAKSI YANG SAMA dengan perubahan
    // bisnis; order versi 0 (baris lama) tidak mendapat fakta baru.
    if (gate[0].orderCommunicationVersion >= 1) {
      await recordOrderCommunicationEvent(tx, {
        orderId,
        kind: "pickup_ready",
        source: "order_finalize",
        occurredAt: null,
        receivedAt: new Date(),
      });
    }

    return { code, communicationVersion: gate[0].orderCommunicationVersion };
  });

  if (!committed) return { claimed: false };
  pickupCode = committed.code;
  communicationVersion = committed.communicationVersion;

  // Create admin notification so branch/HQ staff see the new paid order.
  let notificationId: string | null = null;
  try {
    notificationId = crypto.randomUUID();
    await db.insert(notifications).values({
      id: notificationId,
      type: "order_paid",
      orderId: order.id,
      branchId: order.branchId!,
      title: "Order Paid — Ready for Pickup",
      message: `Order #${order.id.slice(0, 8).toUpperCase()} has been paid (Rp ${parseFloat(
        order.total
      ).toLocaleString("id-ID")}) and is ready for pickup.`,
    });
    // Wake admin long-poll listeners across processes via Postgres NOTIFY.
    await db.execute(
      sql`SELECT pg_notify('new_notification', ${JSON.stringify({ id: notificationId })})`
    );
  } catch (notifyError) {
    log.error(
      `Order ${orderId}: admin notification insert failed`,
      safeDependencyErrorLog(notifyError)
    );
  }

  // Send pickup-ready email:
  //   - order versi komunikasi 1 → job durable + retry diproduksi worker
  //     (spec §5.2); tidak ada direct-send kedua pada jalur fast/late/sweep.
  //   - order versi 0 (baris lama) → perilaku legacy dipertahankan.
  if (communicationVersion >= 1) {
    try {
      const projection = await projectOrderCommunications({
        limit: 1,
        orderId,
        mirror: false,
      });
      log.info(
        `Order ${orderId}: pickup-ready email queued (jobs ${projection.emailJobsCreated})`
      );
    } catch (projectionError) {
      log.error(
        `Order ${orderId}: pickup-ready email queue projection failed`,
        safeDependencyErrorLog(projectionError)
      );
    }
  } else {
    // Legacy (order versi komunikasi 0): direct send, perilaku lama.
    try {
      const [branchData, itemsForEmail] = await Promise.all([
      db
        .select()
        .from(branches)
        .where(eq(branches.id, order.branchId!))
        .limit(1),
      db
        .select({
          productName: orderItems.productName,
          variantInfo: orderItems.variantInfo,
          price: orderItems.price,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId)),
    ]);

    if (branchData.length > 0) {
      const emailOrder = {
        id: order.id,
        total: order.total,
        subtotal: order.subtotal,
        serviceFee: order.serviceFee,
        ppnRate: order.ppnRate,
        ppnAmount: order.ppnAmount,
        pickupDate: order.pickupDate,
        pickupTime: order.pickupTime,
      };
      const branch = {
        name: branchData[0].name,
        address: branchData[0].address,
        city: branchData[0].city,
        operatingHours: branchData[0].operatingHours,
      };
      const html = pickupReadyEmailHTML({
        order: emailOrder,
        pickupCode: pickupCode!,
        branch,
        items: itemsForEmail,
      });
      const text = pickupReadyEmailText({
        order: emailOrder,
        pickupCode: pickupCode!,
        branch,
        items: itemsForEmail,
      });
      await sendEmail({
        to: order.contactEmail,
        subject: `Your Order is Ready for Pickup — #${order.id.slice(0, 8).toUpperCase()}`,
        html,
        text,
      });
    }
    } catch (emailError) {
      log.error(
        `Order ${orderId}: pickup-ready email failed`,
        safeDependencyErrorLog(emailError)
      );
    }
  }

  log.info(
    `Order ${orderId}: paid → ready_for_pickup (pickup code ${pickupCode})`
  );
  return { claimed: true, pickupCode };
}

/**
 * Backwards-compatible alias: legacy callers finalized payment + pickup in one
 * step. The Sales-Order flow splits the claim (paid) from fulfillment
 * (settlement-verified); this helper keeps the old call shape working by
 * claiming the payment and letting the caller run settlement + fulfillment.
 */
export async function claimAndFinalizePaidOrder(
  orderId: string,
  _order: OrderView,
  paymentAttributes?: PaymentAttributes
): Promise<FinalizeResult> {
  return claimPaidOrder(orderId, paymentAttributes);
}

/**
 * Compatibility wrapper: provider-derived failure status → durable evidence.
 *
 * Only an authoritative provider `expire` is durable failure evidence here. A
 * timeout, duplicate-response, generic 4xx or the legacy `initialization_error`
 * marker is NOT proof that no payment session exists (spec TX-01 §7.2, TX-02
 * §8.2, TX-05 §10.3), so it never fails the order through this entry point.
 */
export async function claimAndFailOrder(
  orderId: string,
  reason: string,
  midtransStatus: string,
  paymentAttributes?: PaymentAttributes
): Promise<FinalizeResult> {
  if (midtransStatus !== "expire") {
    log.warn(
      `Order ${orderId}: status ${midtransStatus} is not durable failure evidence — order stays pending_payment`
    );
    return { claimed: false };
  }
  const current = await readOrderTotal(orderId);
  if (!current) return { claimed: false };
  const outcome = await failOrderWithEvidence({
    orderId,
    reasonCode: reason,
    paymentAttributes,
    evidence: {
      kind: "provider_expired",
      reference: orderId,
      amount: current.total,
      verifiedAt: new Date(),
    },
  });
  return { claimed: outcome.kind === "failed" };
}

export type LateSettlementResult = {
  status: "settled" | "manual_review" | "skipped";
  message?: string;
};

/**
 * Late settlement: Midtrans reports payment for a FAILED order.
 *
 * - After a confirmed Sales-Order cancel the stock is already released
 *   remotely: the paid status is kept (Midtrans is authoritative) but the
 *   order is blocked from fulfillment and routed to manual review. No new SO,
 *   invoice, payment or adjustment is ever created automatically.
 * - If the SO cancel never happened (still active), the order can proceed
 *   through the normal settlement pipeline.
 */
export async function processLateSettlement(
  orderId: string,
  paymentAttributes?: PaymentAttributes
): Promise<LateSettlementResult> {
  const orderRows = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  const order = orderRows[0];
  if (!order || order.paymentStatus === "paid") return { status: "skipped" };
  if (order.status !== "failed_payment") return { status: "skipped" };

  const cancelOp = await db
    .select({ status: jubelioSalesOperations.status })
    .from(jubelioSalesOperations)
    .where(
      and(
        eq(jubelioSalesOperations.orderId, orderId),
        eq(jubelioSalesOperations.type, "cancel")
      )
    )
    .limit(1);
  const cancelConfirmed =
    cancelOp.length > 0 &&
    ["confirmed", "dispatched_unknown", "intent", "manual_review"].includes(
      cancelOp[0].status
    );

  if (cancelConfirmed) {
    const message =
      "Late payment arrived after the Sales-Order cancel path started; manual reconciliation required";
    // Keep Midtrans's authoritative paid status, block pickup, surface review.
    // One transaction: order paid attributes + conditional Redemption consume
    // (hold belum dilepas) atau late-review event (sudah released).
    const redemption = await findRedemptionForOrder(orderId);
    await db.transaction(async (tx) => {
      if (redemption && redemption.status === "reserved") {
        await lockRedemptionOwners(tx, redemption);
      }
      const [updated] = await tx
        .update(orders)
        .set({
          status: "processing",
          paymentStatus: "paid",
          fulfillmentBlockedReason: message,
          paymentFailureReason: null,
          ...(paymentAttributes?.paymentType
            ? { paymentMethod: paymentAttributes.paymentType }
            : {}),
          ...(paymentAttributes?.transactionId
            ? { midtransTransactionId: paymentAttributes.transactionId }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(orders.id, orderId),
            eq(orders.status, "failed_payment"),
            eq(orders.paymentStatus, "failed")
          )
        )
        .returning({ id: orders.id });
      if (!updated || !redemption) return;
      const consumed = await consumeReservedRedemption(tx, {
        identity: redemption,
        redemptionId: redemption.id,
        source: "midtrans",
        correlation: paymentAttributes?.transactionId ?? null,
        reason: message,
      });
      if (!consumed) {
        await recordLatePaidReview(tx, {
          orderId,
          correlation: paymentAttributes?.transactionId ?? null,
          reason: message,
        });
      }
    });
    log.warn(`Order ${orderId}: late settlement after cancel → manual review`);
    return { status: "manual_review", message };
  }

  const claimed = await claimLatePaidOrder(orderId, paymentAttributes);
  if (!claimed) return { status: "skipped" };
  log.info(
    `Order ${orderId}: late settlement claimed — settlement pipeline takes over`
  );
  return { status: "settled" };
}

/**
 * Claim a failed_payment order back to processing + paid (late settlement with
 * an active Sales Order). Guarded to failed_payment + failed.
 */
export async function claimLatePaidOrder(
  orderId: string,
  paymentAttributes?: PaymentAttributes
): Promise<boolean> {
  const redemption = await findRedemptionForOrder(orderId);
  const claimed = await db.transaction(async (tx) => {
    // Urutan lock §9.2: Offer/usage (3) → order/Redemption (5).
    if (redemption && redemption.status === "reserved") {
      await lockRedemptionOwners(tx, redemption);
    }
    const [current] = await tx
      .select({ status: orders.status, paymentStatus: orders.paymentStatus })
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update")
      .limit(1);
    if (!current || current.status !== "failed_payment" || current.paymentStatus !== "failed") {
      log.info(`Order ${orderId}: late-paid claim lost — order moved on`);
      return false;
    }
    await tx
      .update(orders)
      .set({
        status: "processing",
        paymentStatus: "paid",
        fulfillmentBlockedReason: null,
        paymentFailureReason: null,
        midtransFailureStatus: null,
        ...(paymentAttributes?.paymentType
          ? { paymentMethod: paymentAttributes.paymentType }
          : {}),
        ...(paymentAttributes?.transactionId
          ? { midtransTransactionId: paymentAttributes.transactionId }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));
    if (redemption) {
      const consumed = await consumeReservedRedemption(tx, {
        identity: redemption,
        redemptionId: redemption.id,
        source: "midtrans",
        correlation: paymentAttributes?.transactionId ?? null,
        reason: "Late payment on active Sales Order",
      });
      if (!consumed) {
        const reviewed = await recordLatePaidReview(tx, {
          orderId,
          correlation: paymentAttributes?.transactionId ?? null,
          reason: "Late payment on active Sales Order with released Redemption",
        });
        if (reviewed) {
          await tx.update(orders)
            .set({ fulfillmentBlockedReason: "Late payment after Redemption release; manual review required", updatedAt: new Date() })
            .where(eq(orders.id, orderId));
        }
      }
    }
    return true;
  });
  return claimed;
}

// ---------------------------------------------------------------------------
// Order Group (multi-cabang) finalization, failure, and late settlement
// ---------------------------------------------------------------------------

type FinalizeTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function findRedemptionForOrderGroup(
  orderGroupId: string
): Promise<RedemptionIdentity | null> {
  const [row] = await db
    .select({
      id: discountRedemptions.id,
      offerId: discountRedemptions.offerId,
      clientId: discountRedemptions.clientId,
      benefitAmount: discountRedemptions.benefitAmount,
      status: discountRedemptions.status,
    })
    .from(discountRedemptions)
    .where(eq(discountRedemptions.orderGroupId, orderGroupId))
    .limit(1);
  return (row as RedemptionIdentity | undefined) ?? null;
}

async function releaseGroupReservedRedemption(
  tx: FinalizeTx,
  redemption: RedemptionIdentity,
  source: string,
  reason: string,
  now: Date
): Promise<boolean> {
  const [updated] = await tx
    .update(discountRedemptions)
    .set({
      status: "released",
      releasedAt: now,
      terminalReason: reason,
      releaseSource: source,
      updatedAt: now,
    })
    .where(
      and(
        eq(discountRedemptions.id, redemption.id),
        eq(discountRedemptions.status, "reserved")
      )
    )
    .returning({
      id: discountRedemptions.id,
      benefitAmount: discountRedemptions.benefitAmount,
    });
  if (!updated) return false;

  await tx
    .insert(discountRedemptionEvents)
    .values({
      id: crypto.randomUUID(),
      redemptionId: updated.id,
      eventKey: `${updated.id}:released`,
      kind: "released",
      previousStatus: "reserved",
      nextStatus: "released",
      amount: updated.benefitAmount,
      source,
      correlation: null,
      reason,
      createdAt: now,
    })
    .onConflictDoNothing({ target: discountRedemptionEvents.eventKey });

  const amount = updated.benefitAmount;
  await tx
    .update(discountOfferUsage)
    .set({
      reservedCount: sql`${discountOfferUsage.reservedCount} - 1`,
      reservedAmount: sql`${discountOfferUsage.reservedAmount} - ${amount}::numeric`,
      version: sql`${discountOfferUsage.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(discountOfferUsage.offerId, redemption.offerId),
        sql`${discountOfferUsage.reservedCount} >= 1`,
        sql`${discountOfferUsage.reservedAmount} >= ${amount}::numeric`
      )
    );

  await tx
    .update(discountClientUsage)
    .set({
      reservedCount: sql`${discountClientUsage.reservedCount} - 1`,
      reservedAmount: sql`${discountClientUsage.reservedAmount} - ${amount}::numeric`,
      version: sql`${discountClientUsage.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(discountClientUsage.offerId, redemption.offerId),
        eq(discountClientUsage.clientId, redemption.clientId),
        sql`${discountClientUsage.reservedCount} >= 1`,
        sql`${discountClientUsage.reservedAmount} >= ${amount}::numeric`
      )
    );

  return true;
}

export async function claimPaidOrderGroup(
  orderGroupId: string,
  paymentAttributes?: PaymentAttributes
): Promise<{ claimed: boolean; childOrderIds: string[] }> {
  const redemption = await findRedemptionForOrderGroup(orderGroupId);
  const result = await db.transaction(async (tx) => {
    if (redemption && redemption.status === "reserved") {
      await lockRedemptionOwners(tx, redemption);
    }
    const [group] = await tx
      .select({
        id: orderGroups.id,
        paymentStatus: orderGroups.paymentStatus,
      })
      .from(orderGroups)
      .where(eq(orderGroups.id, orderGroupId))
      .for("update")
      .limit(1);

    if (!group || group.paymentStatus !== "pending") {
      log.info(
        `OrderGroup ${orderGroupId}: paid claim lost — already handled by another path`
      );
      return { claimed: false, childOrderIds: [] as string[] };
    }

    const childRows = await tx
      .select({
        id: orders.id,
        status: orders.status,
      })
      .from(orders)
      .where(eq(orders.orderGroupId, orderGroupId))
      .for("update");

    const now = new Date();
    const childOrderIds = childRows.map((c) => c.id);

    await tx
      .update(orderGroups)
      .set({
        paymentStatus: "paid",
        ...(paymentAttributes?.paymentType
          ? { paymentMethod: paymentAttributes.paymentType }
          : {}),
        ...(paymentAttributes?.transactionId
          ? { midtransTransactionId: paymentAttributes.transactionId }
          : {}),
        updatedAt: now,
      })
      .where(eq(orderGroups.id, orderGroupId));

    if (childOrderIds.length > 0) {
      await tx
        .update(orders)
        .set({
          status: "processing",
          paymentStatus: "paid",
          ...(paymentAttributes?.paymentType
            ? { paymentMethod: paymentAttributes.paymentType }
            : {}),
          ...(paymentAttributes?.transactionId
            ? { midtransTransactionId: paymentAttributes.transactionId }
            : {}),
          updatedAt: now,
        })
        .where(
          and(
            eq(orders.orderGroupId, orderGroupId),
            eq(orders.status, "pending_payment")
          )
        );
    }

    if (redemption) {
      const consumed = await consumeReservedRedemption(tx, {
        identity: redemption,
        redemptionId: redemption.id,
        source: "midtrans",
        correlation: paymentAttributes?.transactionId ?? null,
      });
      if (!consumed && childOrderIds[0]) {
        const reviewed = await recordLatePaidReview(tx, {
          orderId: childOrderIds[0],
          correlation: paymentAttributes?.transactionId ?? null,
          reason: "Paid arrived after the Redemption was released",
        });
        if (reviewed) {
          await tx
            .update(orders)
            .set({
              fulfillmentBlockedReason:
                "Paid after Redemption release; manual review required",
              updatedAt: now,
            })
            .where(eq(orders.orderGroupId, orderGroupId));
          log.warn(
            `OrderGroup ${orderGroupId}: paid after Redemption release — late review recorded, fulfillment blocked`
          );
        }
      }
    }

    return { claimed: true, childOrderIds };
  });

  if (result.claimed) {
    log.info(
      `OrderGroup ${orderGroupId}: paid → processing (${result.childOrderIds.length} branches awaiting Sales-Order settlement)`
    );
  }
  return result;
}

export async function claimAndFailOrderGroup(
  orderGroupId: string,
  reason: string,
  midtransStatus: string,
  paymentAttributes?: PaymentAttributes
): Promise<{ claimed: boolean; childOrderIds: string[] }> {
  if (midtransStatus !== "expire") {
    log.warn(
      `OrderGroup ${orderGroupId}: status ${midtransStatus} is not durable failure evidence — group stays pending`
    );
    return { claimed: false, childOrderIds: [] };
  }

  const redemption = await findRedemptionForOrderGroup(orderGroupId);
  const now = new Date();

  const commit = await db.transaction(async (tx) => {
    if (redemption && redemption.status === "reserved") {
      await lockRedemptionOwners(tx, redemption);
    }
    const [group] = await tx
      .select({
        id: orderGroups.id,
        paymentStatus: orderGroups.paymentStatus,
      })
      .from(orderGroups)
      .where(eq(orderGroups.id, orderGroupId))
      .for("update")
      .limit(1);

    if (!group || group.paymentStatus !== "pending") {
      return {
        claimed: false,
        childOrderIds: [] as string[],
        cancelOrderIds: [] as string[],
      };
    }

    const childRows = await tx
      .select({
        id: orders.id,
        jubelioSalesOrderId: orders.jubelioSalesOrderId,
        orderCommunicationVersion: orders.orderCommunicationVersion,
      })
      .from(orders)
      .where(eq(orders.orderGroupId, orderGroupId))
      .for("update");

    const childOrderIds = childRows.map((c) => c.id);

    await tx
      .update(orderGroups)
      .set({
        paymentStatus: "failed",
        paymentFailureReason: reason,
        midtransFailureStatus: midtransStatus,
        ...(paymentAttributes?.paymentType
          ? { paymentMethod: paymentAttributes.paymentType }
          : {}),
        ...(paymentAttributes?.transactionId
          ? { midtransTransactionId: paymentAttributes.transactionId }
          : {}),
        updatedAt: now,
      })
      .where(eq(orderGroups.id, orderGroupId));

    if (childOrderIds.length > 0) {
      await tx
        .update(orders)
        .set({
          status: "failed_payment",
          paymentStatus: "failed",
          paymentFailureReason: reason,
          midtransFailureStatus: midtransStatus,
          ...(paymentAttributes?.paymentType
            ? { paymentMethod: paymentAttributes.paymentType }
            : {}),
          ...(paymentAttributes?.transactionId
            ? { midtransTransactionId: paymentAttributes.transactionId }
            : {}),
          updatedAt: now,
        })
        .where(eq(orders.orderGroupId, orderGroupId));
    }

    if (redemption && redemption.status === "reserved") {
      await releaseGroupReservedRedemption(
        tx,
        redemption,
        "midtrans_expire",
        reason,
        now
      );
    }

    const cancelOrderIds: string[] = [];
    for (const child of childRows) {
      if (child.jubelioSalesOrderId != null) {
        await tx
          .insert(jubelioSalesOperations)
          .values({
            id: crypto.randomUUID(),
            orderId: child.id,
            type: "cancel",
            reference: `sales-cancel:${child.id}`,
            status: "intent",
            salesOrderId: child.jubelioSalesOrderId,
            payload: {
              type: "cancel",
              cancel: { salesOrderId: child.jubelioSalesOrderId },
            },
            attemptCount: 0,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
        cancelOrderIds.push(child.id);
      }
    }

    // Konsolidasi: tepat 1 event payment_failed untuk seluruh Order Group.
    await recordOrderCommunicationEvent(tx, {
      orderGroupId,
      kind: "payment_failed",
      source: "payment_failure",
      occurredAt: null,
      receivedAt: now,
    });

    return { claimed: true, childOrderIds, cancelOrderIds };
  });

  if (!commit.claimed) {
    return { claimed: false, childOrderIds: [] };
  }

  for (const childId of commit.cancelOrderIds) {
    try {
      await dispatchJubelioSalesCancel({ orderId: childId, reason });
    } catch (cancelError) {
      log.error(
        `OrderGroup ${orderGroupId}: cancel dispatch failed for child ${childId}`,
        safeDependencyErrorLog(cancelError)
      );
    }
  }

  try {
    await projectOrderCommunications({
      limit: 1,
      orderId: orderGroupId,
      mirror: false,
    });
  } catch (commError) {
    log.error(
      `OrderGroup ${orderGroupId}: payment_failed communication projection failed`,
      safeDependencyErrorLog(commError)
    );
  }

  log.info(
    `OrderGroup ${orderGroupId}: expired → failed_payment (${commit.childOrderIds.length} branches, 1 payment_failed event)`
  );
  return { claimed: true, childOrderIds: commit.childOrderIds };
}

export type LateGroupSettlementResult = {
  status: "settled" | "manual_review" | "skipped";
  childOrderIds: string[];
  settleableOrderIds: string[];
  manualReviewOrderIds: string[];
  message?: string;
};

export async function processLateGroupSettlement(
  orderGroupId: string,
  paymentAttributes?: PaymentAttributes
): Promise<LateGroupSettlementResult> {
  const [group] = await db
    .select({
      id: orderGroups.id,
      paymentStatus: orderGroups.paymentStatus,
    })
    .from(orderGroups)
    .where(eq(orderGroups.id, orderGroupId))
    .limit(1);

  if (!group || group.paymentStatus !== "failed") {
    return {
      status: "skipped",
      childOrderIds: [],
      settleableOrderIds: [],
      manualReviewOrderIds: [],
    };
  }

  const childRows = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(eq(orders.orderGroupId, orderGroupId));
  const childOrderIds = childRows.map((c) => c.id);

  const cancelOps =
    childOrderIds.length > 0
      ? await db
          .select({
            orderId: jubelioSalesOperations.orderId,
            status: jubelioSalesOperations.status,
          })
          .from(jubelioSalesOperations)
          .where(
            and(
              inArray(jubelioSalesOperations.orderId, childOrderIds),
              eq(jubelioSalesOperations.type, "cancel")
            )
          )
      : [];

  const cancelStartedIds = new Set(
    cancelOps
      .filter((op) =>
        ["confirmed", "dispatched_unknown", "intent", "manual_review"].includes(
          op.status
        )
      )
      .map((op) => op.orderId)
      .filter((id): id is string => Boolean(id))
  );

  const settleableOrderIds = childOrderIds.filter(
    (id) => !cancelStartedIds.has(id)
  );
  const manualReviewOrderIds = childOrderIds.filter((id) =>
    cancelStartedIds.has(id)
  );
  const message =
    "Late payment arrived after the Sales-Order cancel path started; manual reconciliation required";

  const redemption = await findRedemptionForOrderGroup(orderGroupId);
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    if (redemption && redemption.status === "reserved") {
      await lockRedemptionOwners(tx, redemption);
    }
    const [claimedGroup] = await tx
      .update(orderGroups)
      .set({
        paymentStatus: "paid",
        paymentFailureReason: null,
        midtransFailureStatus: null,
        ...(paymentAttributes?.paymentType
          ? { paymentMethod: paymentAttributes.paymentType }
          : {}),
        ...(paymentAttributes?.transactionId
          ? { midtransTransactionId: paymentAttributes.transactionId }
          : {}),
        updatedAt: now,
      })
      .where(
        and(
          eq(orderGroups.id, orderGroupId),
          eq(orderGroups.paymentStatus, "failed")
        )
      )
      .returning({ id: orderGroups.id });

    if (!claimedGroup) return false;

    if (settleableOrderIds.length > 0) {
      await tx
        .update(orders)
        .set({
          status: "processing",
          paymentStatus: "paid",
          fulfillmentBlockedReason: null,
          paymentFailureReason: null,
          midtransFailureStatus: null,
          ...(paymentAttributes?.paymentType
            ? { paymentMethod: paymentAttributes.paymentType }
            : {}),
          ...(paymentAttributes?.transactionId
            ? { midtransTransactionId: paymentAttributes.transactionId }
            : {}),
          updatedAt: now,
        })
        .where(inArray(orders.id, settleableOrderIds));
    }

    if (manualReviewOrderIds.length > 0) {
      await tx
        .update(orders)
        .set({
          status: "processing",
          paymentStatus: "paid",
          fulfillmentBlockedReason: message,
          paymentFailureReason: null,
          ...(paymentAttributes?.paymentType
            ? { paymentMethod: paymentAttributes.paymentType }
            : {}),
          ...(paymentAttributes?.transactionId
            ? { midtransTransactionId: paymentAttributes.transactionId }
            : {}),
          updatedAt: now,
        })
        .where(inArray(orders.id, manualReviewOrderIds));
    }

    if (redemption && childOrderIds[0]) {
      const consumed = await consumeReservedRedemption(tx, {
        identity: redemption,
        redemptionId: redemption.id,
        source: "midtrans",
        correlation: paymentAttributes?.transactionId ?? null,
        reason: message,
      });
      if (!consumed) {
        await recordLatePaidReview(tx, {
          orderId: childOrderIds[0],
          correlation: paymentAttributes?.transactionId ?? null,
          reason: message,
        });
      }
    }

    return true;
  });

  if (!updated) {
    return {
      status: "skipped",
      childOrderIds: [],
      settleableOrderIds: [],
      manualReviewOrderIds: [],
    };
  }

  return {
    status: settleableOrderIds.length > 0 ? "settled" : "manual_review",
    childOrderIds,
    settleableOrderIds,
    manualReviewOrderIds,
    ...(manualReviewOrderIds.length > 0 ? { message } : {}),
  };
}