import { and, asc, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { db, checkoutAttempts, jubelioSalesOperations } from "@/db";
import { dispatchJubelioSalesCreate, getDefaultJubelioSalesGateway } from "@/lib/jubelio-sales-lifecycle";
import { JubelioSalesGatewayError } from "@/lib/jubelio-sales-client";
import { getSharedJubelioRequestScheduler } from "@/lib/jubelio-request-scheduler";
import {
  claimJubelioSalesOperationForDispatch, getJubelioSalesOperation,
  markJubelioSalesOperationConfirmed, markJubelioSalesOperationManualReview,
  markJubelioSalesOperationRejectedAfterClaim, persistJubelioSalesOrderId,
} from "@/lib/jubelio-sales-operations";
import {
  accountConfirmedAttemptBranchCreateHold,
  accountConfirmedAttemptCancelHold,
  finalizeExpiredCheckoutAttempt,
  markCheckoutAttemptForManualReview,
  promoteCheckoutAttempt,
} from "./checkout-attempt-repository";
import { createModuleLogger } from "@/lib/logger";

/**
 * Bounded recovery for pre-order attempts. Only never-sent create intents may
 * be dispatched; a possibly-sent operation is never posted again.
 */
const log = createModuleLogger("checkout-attempt-recovery");
type WriteDatabase = Pick<typeof db, "transaction">;

export interface CheckoutRecoverySummary {
  scanned: number;
  promoted: number;
  rejected: number;
  held: number;
}

export async function recoverCheckoutAttempts(
  input: { limit: number; cutoff: Date; now?: Date },
  database: WriteDatabase = db,
): Promise<CheckoutRecoverySummary> {
  const now = input.now ?? new Date();
  const rows = await database.transaction((tx) => tx.select().from(checkoutAttempts)
    .where(and(or(
      and(inArray(checkoutAttempts.state, ["preparing", "compensating", "processing"]),
        lt(checkoutAttempts.updatedAt, input.cutoff)),
      // A never-dispatched reservation is safe to resume immediately (claim).
      and(eq(checkoutAttempts.state, "preparing"), eq(checkoutAttempts.paymentState, "none"),
        eq(checkoutAttempts.stockHoldState, "held")),
    )))
    .orderBy(asc(checkoutAttempts.updatedAt)).limit(Math.min(50, Math.max(1, input.limit))));
  const summary: CheckoutRecoverySummary = { scanned: rows.length, promoted: 0, rejected: 0, held: 0 };
  for (const attempt of rows) {
    try {
      // Fail closed: a legacy snapshot still owes an address-book save that only
      // the previous version may perform. Keep the evidence and hand it to an
      // operator instead of promoting a half-finished checkout.
      if (attempt.snapshot.addressToSave) {
        await markCheckoutAttemptForManualReview({ attemptId: attempt.id }, database);
        summary.held++;
        log.warn(`Checkout attempt ${attempt.id}: recovery held by a legacy address save-intent`);
        continue;
      }
      if (attempt.state === "preparing" && attempt.paymentState === "none" &&
        attempt.stockHoldState === "held" && attempt.expiresAt.getTime() <= now.getTime()) {
        await finalizeExpiredCheckoutAttempt({ attemptId: attempt.id, now }, database);
        summary.rejected++;
        continue;
      }
      if (attempt.state === "processing" && attempt.paymentState === "ready") {
        await promoteCheckoutAttempt({ attemptId: attempt.id }, database);
        summary.promoted++;
        continue;
      }
      if (attempt.state === "compensating" && attempt.paymentState === "rejected") {
        // Only a CONFIRMED cancel may restore stock; the repository enforces it.
        try {
          await accountConfirmedAttemptCancelHold(attempt.id, database);
          summary.rejected++;
        } catch {
          summary.held++;
        }
        continue;
      }
      // Never-sent SO intent: safe to claim and dispatch once, no payment yet.
      if (attempt.state === "preparing" && attempt.paymentState === "none" && attempt.stockHoldState === "held") {
        if (attempt.snapshot.version === 2) {
          const ops = await database.transaction((tx) => tx.select().from(jubelioSalesOperations).where(and(
            eq(jubelioSalesOperations.checkoutAttemptId, attempt.id),
            eq(jubelioSalesOperations.type, "create"),
          )));
          let dispatchedAny = false;
          for (const bSnap of attempt.snapshot.branches) {
            const op = ops.find((row) => row.reservedOrderId === bSnap.reservedBranchOrderId);
            if (op?.status === "intent" && op.dispatchedAt == null && op.salesOrderId == null) {
              await dispatchNeverSentBranchCreate(attempt.id, bSnap.reservedBranchOrderId, op.id, bSnap.createRequest, database);
              dispatchedAny = true;
            }
          }
          if (dispatchedAny) {
            summary.held++;
            continue;
          }
        } else {
          const create = await getJubelioSalesOperation(db, { owner: { kind: "attempt", attemptId: attempt.id }, type: "create" });
          if (create?.status === "intent" && create.dispatchedAt == null && create.salesOrderId == null) {
            await dispatchNeverSentCreate(attempt.id, attempt.snapshot.createRequest);
            summary.held++;
            continue;
          }
        }
      }
      await markCheckoutAttemptForManualReview({ attemptId: attempt.id }, database);
      summary.held++;
    } catch {
      summary.held++;
      log.error(`Checkout attempt ${attempt.id}: recovery held (state ${attempt.state})`);
    }
  }
  if (summary.scanned > 0) {
    log.info(`Checkout attempt recovery scanned ${summary.scanned}: promoted ${summary.promoted}, rejected ${summary.rejected}, held ${summary.held}`);
  }
  return summary;
}

/**
 * Claim + dispatch a create intent that never reached the provider. The ledger
 * claim guarantees at most one POST; the payment session is still created by the
 * customer's next placement for the same request key.
 */
async function dispatchNeverSentCreate(attemptId: string, create: Parameters<typeof dispatchJubelioSalesCreate>[0]["create"]): Promise<boolean> {
  const outcome = await dispatchJubelioSalesCreate({ orderId: attemptId, owner: { kind: "attempt", attemptId }, create });
  log.info(`Checkout attempt ${attemptId}: never-sent Sales Order dispatch resumed (${outcome.status})`);
  return true;
}

/** Claim the exact branch ledger row before sending; never retry an unknown POST. */
async function dispatchNeverSentBranchCreate(
  attemptId: string,
  reservedOrderId: string,
  operationId: string,
  create: Parameters<typeof dispatchJubelioSalesCreate>[0]["create"],
  database: WriteDatabase,
): Promise<void> {
  const claimed = await database.transaction((tx) => claimJubelioSalesOperationForDispatch(tx, operationId));
  if (!claimed.claimed) return;
  const gateway = getDefaultJubelioSalesGateway();
  const scheduler = getSharedJubelioRequestScheduler({ key: "jubelio-sales-checkout", maxConcurrent: 10, maxRequestsPerMinute: 450 });
  let result: Awaited<ReturnType<typeof gateway.createSalesOrder>>;
  try {
    result = await scheduler.schedule(() => gateway.createSalesOrder({
      ...create,
      operationId,
      onSalesOrderId: async (salesOrderId) => {
        const saved = await database.transaction((tx) => persistJubelioSalesOrderId(tx, operationId, salesOrderId));
        if (!saved) throw new Error("Sales Order ID persistence unavailable");
      },
    }));
  } catch (error) {
    const knownSalesOrderId = error instanceof JubelioSalesGatewayError ? error.options.salesOrderId : undefined;
    if (knownSalesOrderId != null) {
      await database.transaction((tx) => persistJubelioSalesOrderId(tx, operationId, knownSalesOrderId));
    }
    const definitive = error instanceof JubelioSalesGatewayError && !error.options.ambiguous && knownSalesOrderId == null;
    const message = definitive ? "Sales Order create rejected" : "Sales Order create outcome unknown";
    await database.transaction((tx) => definitive
      ? markJubelioSalesOperationRejectedAfterClaim(tx, operationId, { message })
      : markJubelioSalesOperationManualReview(tx, operationId, { message }));
    log.warn(`Checkout attempt ${attemptId}: branch create ${definitive ? "rejected" : "requires review"} (operation ${operationId})`);
    return;
  }
  // Local accounting failures must never be classified as provider rejections.
  const confirmed = await database.transaction((tx) => markJubelioSalesOperationConfirmed(tx, operationId, {
    salesOrderId: result.salesOrderId,
    channelStatusMatches: result.order.channelStatus === "Belum Bayar",
  }));
  if (confirmed) await accountConfirmedAttemptBranchCreateHold(attemptId, reservedOrderId, database);
  log.info(`Checkout attempt ${attemptId}: branch create recovery processed (operation ${operationId})`);
}

/** Counts unresolved attempts without loading snapshots (bounded ops view). */
export async function countUnresolvedCheckoutAttempts(database: WriteDatabase = db): Promise<number> {
  const rows = await database.transaction((tx) => tx.select({ id: checkoutAttempts.id }).from(checkoutAttempts)
    .where(and(ne(checkoutAttempts.state, "promoted"), ne(checkoutAttempts.state, "rejected"),
      isNull(checkoutAttempts.orderId), isNull(checkoutAttempts.orderGroupId))).limit(100));
  return rows.length;
}
