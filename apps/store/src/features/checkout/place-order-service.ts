import { db, jubelioSalesOperations } from "@/db";
import { and, eq } from "drizzle-orm";
import { JubelioSalesGatewayError, type JubelioSalesGateway } from "@/lib/jubelio-sales-client";
import { getDefaultJubelioSalesGateway, dispatchJubelioSalesCancel, dispatchJubelioSalesCreate } from "@/lib/jubelio-sales-lifecycle";
import {
  claimJubelioSalesOperationForDispatch,
  getJubelioSalesOperation,
  markJubelioSalesOperationConfirmed,
  markJubelioSalesOperationManualReview,
  markJubelioSalesOperationRejectedAfterClaim,
  persistJubelioSalesOrderId,
} from "@/lib/jubelio-sales-operations";
import { getSharedJubelioRequestScheduler } from "@/lib/jubelio-request-scheduler";
import { createCheckoutPayment } from "@/lib/midtrans";
import { buildPaymentItemDetails } from "@/lib/payment-item-details";
import { createModuleLogger } from "@/lib/logger";
import {
  accountConfirmedAttemptBranchCreateHold,
  claimCheckoutPayment,
  accountConfirmedAttemptCancelHold,
  finalizeRejectedCheckoutAttempt,
  findCheckoutAttemptIdentity,
  loadResumableCheckoutAttempt,
  markCheckoutAttemptForManualReview,
  promoteCheckoutAttempt,
  readCheckoutAttemptProgress,
  readOwnedCheckoutAttempt,
  recordCheckoutPaymentEvidence,
  reserveCheckoutAttempt,
  type WriteDatabase,
} from "./checkout-attempt-repository";
import { CheckoutAttemptReservationError } from "./checkout-attempt";
import type {
  CheckoutAttemptResult, CheckoutAttemptSnapshot, CheckoutAttemptSnapshotV2, CheckoutPaymentOutcome, ReserveCheckoutAttemptInput,
} from "./checkout-attempt";

/**
 * One new-checkout use case: reserve → confirmed SO → ready payment → promotion.
 * Provider calls stay outside transactions; no order exists before promotion.
 */
const log = createModuleLogger("checkout-place-order");

export interface PlaceCheckoutDependencies {
  database?: WriteDatabase;
  salesGateway?: Pick<JubelioSalesGateway, "createSalesOrder" | "cancelSalesOrder">;
  initializePayment?: (input: Parameters<typeof createCheckoutPayment>[0]) => Promise<CheckoutPaymentOutcome>;
}

export type PlaceCheckoutResult = CheckoutAttemptResult & {
  /** HTTP-only: tells the route whether this call created the order or replayed it. */
  replayed: boolean;
};

interface AttemptWork {
  attemptId: string;
  clientId: string;
  requestKey: string;
  snapshot: CheckoutAttemptSnapshot | CheckoutAttemptSnapshotV2;
  paymentStartedAt: Date;
  expiresAt: Date;
}

type BranchSoCreateOutcome =
  | { status: "confirmed"; reservedOrderId: string; salesOrderId: number }
  | { status: "rejected"; reservedOrderId: string }
  | { status: "in_flight"; reservedOrderId: string }
  | { status: "manual_review"; reservedOrderId: string };

async function compensateConfirmedBranchSalesOrders(
  attemptId: string,
  confirmedBranches: ReadonlyArray<{ reservedOrderId: string; salesOrderId: number; reference: string }>,
  dependencies: PlaceCheckoutDependencies,
  database: WriteDatabase,
): Promise<boolean> {
  if (confirmedBranches.length === 0) return true;
  const gateway = dependencies.salesGateway ?? getDefaultJubelioSalesGateway();
  const scheduler = getSharedJubelioRequestScheduler({
    key: "jubelio-sales-checkout",
    maxConcurrent: 10,
    maxRequestsPerMinute: 450,
  });
  const opsDb = database as unknown as typeof db;
  const existingOps = (await opsDb.select().from(jubelioSalesOperations)
    .where(and(eq(jubelioSalesOperations.checkoutAttemptId, attemptId), eq(jubelioSalesOperations.type, "cancel"))))
    .filter((op) => op.type === "cancel");

  const results = await Promise.all(
    confirmedBranches.map(async (branch) => {
      let cancelOp: { id: string; status: string } | undefined = existingOps.find(
        (op) => op.reservedOrderId === branch.reservedOrderId
      );
      if (cancelOp?.status === "confirmed") return true;
      if (!cancelOp) {
        const opId = crypto.randomUUID();
        const now = new Date();
        await opsDb.insert(jubelioSalesOperations).values({
          id: opId,
          checkoutAttemptId: attemptId,
          reservedOrderId: branch.reservedOrderId,
          type: "cancel",
          status: "intent",
          reference: `${branch.reference}:cancel`,
          salesOrderId: branch.salesOrderId,
          payload: { type: "cancel", cancel: { salesOrderId: branch.salesOrderId } },
          createdAt: now,
          updatedAt: now,
        });
        cancelOp = { id: opId, status: "intent" };
      }
      if (cancelOp!.status !== "intent") return false;
      const claimed = await claimJubelioSalesOperationForDispatch(opsDb as never, cancelOp!.id);
      if (!claimed.claimed) return false;
      try {
        await scheduler.schedule(() =>
          gateway.cancelSalesOrder({ salesOrderId: branch.salesOrderId, operationId: cancelOp!.id })
        );
        await markJubelioSalesOperationConfirmed(opsDb as never, cancelOp!.id, {
          salesOrderId: branch.salesOrderId,
        });
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Cancel SO failed";
        await markJubelioSalesOperationManualReview(opsDb as never, cancelOp!.id, { message });
        return false;
      }
    })
  );
  return results.every(Boolean);
}

async function continueMultiBranchPlacement(
  work: AttemptWork & { snapshot: CheckoutAttemptSnapshotV2 },
  dependencies: PlaceCheckoutDependencies,
  database: WriteDatabase,
  replayed: boolean,
  read: () => Promise<CheckoutAttemptResult>,
  settled: (ms?: number) => Promise<CheckoutAttemptResult>,
): Promise<PlaceCheckoutResult> {
  const opsDb = database as unknown as typeof db;
  const gateway = dependencies.salesGateway ?? getDefaultJubelioSalesGateway();
  const scheduler = getSharedJubelioRequestScheduler({
    key: "jubelio-sales-checkout",
    maxConcurrent: 10,
    maxRequestsPerMinute: 450,
  });

  const existingCreates = (await opsDb.select().from(jubelioSalesOperations).where(
    and(eq(jubelioSalesOperations.checkoutAttemptId, work.attemptId), eq(jubelioSalesOperations.type, "create"))
  )).filter((op) => op.type === "create");

  const outcomes: BranchSoCreateOutcome[] = await Promise.all(
    work.snapshot.branches.map(async (bSnap): Promise<BranchSoCreateOutcome> => {
      const op = existingCreates.find((row) => row.reservedOrderId === bSnap.reservedBranchOrderId);
      if (!op) {
        return { status: "manual_review", reservedOrderId: bSnap.reservedBranchOrderId };
      }
      if (op.status === "confirmed" && op.salesOrderId != null) {
        if (!op.holdAccountedAt) {
          await accountConfirmedAttemptBranchCreateHold(work.attemptId, bSnap.reservedBranchOrderId, database);
        }
        return { status: "confirmed", reservedOrderId: bSnap.reservedBranchOrderId, salesOrderId: op.salesOrderId };
      }
      if (op.status === "rejected") {
        return { status: "rejected", reservedOrderId: bSnap.reservedBranchOrderId };
      }
      if (op.status === "dispatched_unknown" && op.dispatchedAt && Date.now() - op.dispatchedAt.getTime() < 60_000) {
        return { status: "in_flight", reservedOrderId: bSnap.reservedBranchOrderId };
      }
      if (op.status === "manual_review" || op.status === "dispatched_unknown") {
        return { status: "manual_review", reservedOrderId: bSnap.reservedBranchOrderId };
      }
      const claimed = await claimJubelioSalesOperationForDispatch(opsDb as never, op.id);
      if (!claimed.claimed) {
        return { status: "in_flight", reservedOrderId: bSnap.reservedBranchOrderId };
      }
      try {
        const result = await scheduler.schedule(() =>
          gateway.createSalesOrder({
            ...bSnap.createRequest,
            operationId: op.id,
            onSalesOrderId: async (salesOrderId) => {
              const ok = await persistJubelioSalesOrderId(opsDb as never, op.id, salesOrderId);
              if (!ok) throw new Error("Failed to persist SO id");
            },
          })
        );
        await markJubelioSalesOperationConfirmed(opsDb as never, op.id, {
          salesOrderId: result.salesOrderId,
        });
        await accountConfirmedAttemptBranchCreateHold(work.attemptId, bSnap.reservedBranchOrderId, database);
        return { status: "confirmed", reservedOrderId: bSnap.reservedBranchOrderId, salesOrderId: result.salesOrderId };
      } catch (error) {
        const isDefinitiveRejection =
          error instanceof JubelioSalesGatewayError && !error.options.ambiguous;
        const message = error instanceof Error ? error.message : "Sales order dispatch failed";
        if (isDefinitiveRejection) {
          await markJubelioSalesOperationRejectedAfterClaim(opsDb as never, op.id, { message });
          return { status: "rejected", reservedOrderId: bSnap.reservedBranchOrderId };
        }
        await markJubelioSalesOperationManualReview(opsDb as never, op.id, { message });
        return { status: "manual_review", reservedOrderId: bSnap.reservedBranchOrderId };
      }
    })
  );

  if (outcomes.some((o) => o.status === "in_flight")) {
    return { ...(await settled()), replayed };
  }
  if (outcomes.some((o) => o.status === "manual_review")) {
    await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
    return { ...(await read()), replayed };
  }
  if (outcomes.some((o) => o.status === "rejected")) {
    const confirmedToCancel = outcomes
      .filter((o): o is Extract<BranchSoCreateOutcome, { status: "confirmed" }> => o.status === "confirmed")
      .map((o) => {
        const bSnap = work.snapshot.branches.find((b) => b.reservedBranchOrderId === o.reservedOrderId)!;
        return {
          reservedOrderId: o.reservedOrderId,
          salesOrderId: o.salesOrderId,
          reference: bSnap.createRequest.note,
        };
      });
    const allCancelled = await compensateConfirmedBranchSalesOrders(
      work.attemptId,
      confirmedToCancel,
      dependencies,
      database,
    );
    if (allCancelled) {
      await finalizeRejectedCheckoutAttempt({ attemptId: work.attemptId, reason: "SALES_ORDER_REJECTED" }, database);
    } else {
      await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
    }
    return { ...(await read()), replayed };
  }

  const progress = await readCheckoutAttemptProgress({ clientId: work.clientId, requestKey: work.requestKey }, database as never);
  if (progress?.paymentState === "ready") {
    try { await promoteCheckoutAttempt({ attemptId: work.attemptId }, database); }
    catch { log.warn(`Checkout attempt ${work.attemptId}: promotion still pending recovery`); }
    return { ...(await read()), replayed };
  }
  if (progress?.paymentState === "dispatched_unknown") return { ...(await settled()), replayed };

  const snap = work.snapshot;
  const itemDetails = buildPaymentItemDetails({
    items: snap.branches.flatMap((bSnap) =>
      bSnap.items.map((item) => ({
        id: item.variantId,
        branchId: bSnap.branchId,
        name: item.productName,
        price: item.price,
        quantity: item.quantity,
      }))
    ),
    discount: snap.group.discount,
    shippingCost: snap.group.shippingCost,
    serviceFee: snap.group.serviceFee,
    ppnRatePercent: snap.group.ppnRate,
    ppnAmount: snap.group.ppnAmount,
    total: snap.group.total,
  });

  const claim = await claimCheckoutPayment({ attemptId: work.attemptId }, database);
  if (!claim.claimed) {
    log.warn(`Checkout attempt ${work.attemptId}: payment dispatch not claimed (${claim.reason})`);
    return { ...(await settled()), replayed };
  }
  const expiryMinutes = Math.max(1, Math.ceil((claim.expiresAt.getTime() - claim.paymentStartedAt.getTime()) / 60_000));
  const initialize = dependencies.initializePayment ?? createCheckoutPayment;
  const payment = await initialize({
    orderId: claim.reference,
    grossAmount: Number(snap.group.total),
    customerDetails: {
      first_name: snap.branches[0]?.createRequest.customerName ?? "Customer",
      email: snap.group.contactEmail,
      phone: snap.group.contactPhone,
    },
    itemDetails,
    expiryMinutes,
    paymentStartedAt: claim.paymentStartedAt,
  });
  await recordCheckoutPaymentEvidence({ attemptId: work.attemptId, outcome: payment }, database);
  if (payment.kind !== "ready") {
    if (payment.kind === "definitive_rejection") {
      const confirmedToCancel = outcomes
        .filter((o): o is Extract<BranchSoCreateOutcome, { status: "confirmed" }> => o.status === "confirmed")
        .map((o) => {
          const bSnap = snap.branches.find((b) => b.reservedBranchOrderId === o.reservedOrderId)!;
          return {
            reservedOrderId: o.reservedOrderId,
            salesOrderId: o.salesOrderId,
            reference: bSnap.createRequest.note,
          };
        });
      const allCancelled = await compensateConfirmedBranchSalesOrders(
        work.attemptId,
        confirmedToCancel,
        dependencies,
        database,
      );
      if (allCancelled) {
        await accountConfirmedAttemptCancelHold(work.attemptId, database);
      } else {
        await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
      }
    }
    return { ...(await read()), replayed };
  }

  try {
    await promoteCheckoutAttempt({ attemptId: work.attemptId }, database);
  } catch {
    log.error(`Checkout attempt ${work.attemptId}: promotion interrupted; retained for recovery`);
  }
  return { ...(await read()), replayed };
}

/** Shared pipeline after the reservation exists (new placement, replay, recovery). */
async function continuePlacement(
  work: AttemptWork,
  dependencies: PlaceCheckoutDependencies,
  database: WriteDatabase,
  replayed: boolean,
): Promise<PlaceCheckoutResult> {
  const owner = { kind: "attempt" as const, attemptId: work.attemptId };
  const read = async () => {
    const result = await readOwnedCheckoutAttempt({ clientId: work.clientId, requestKey: work.requestKey }, database as never);
    if (!result) throw new Error("Checkout attempt disappeared during placement");
    return result;
  };
  // Bounded wait: a concurrent caller may be the one holding the payment claim.
  const settled = async (ms = 1500) => {
    const deadline = Date.now() + ms;
    let result = await read();
    while (!["promoted", "rejected", "manual_review"].includes(result.state) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      result = await read();
    }
    return result;
  };
  const current = await read();
  if (["rejected", "manual_review", "promoted"].includes(current.state)) {
    return { ...current, replayed };
  }

  // Fail closed BEFORE any provider/recovery/promotion work: a snapshot that
  // still carries a legacy checkout address save-intent may only be finished by
  // the previous version. Nothing is written to the address book here, and the
  // attempt is kept (manual review) instead of being silently ignored.
  if (work.snapshot.addressToSave) {
    log.warn(`Checkout attempt ${work.attemptId}: legacy address save-intent blocks placement`);
    await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
    return { ...(await read()), replayed };
  }

  if (work.snapshot.version === 2) {
    return continueMultiBranchPlacement(
      { ...work, snapshot: work.snapshot },
      dependencies,
      database,
      replayed,
      read,
      settled,
    );
  }

  // ===== SO create: never a second POST once a claim exists =====
  const createOp = await getJubelioSalesOperation(database as never, { owner, type: "create" });
  if (createOp?.status === "rejected") {
    await finalizeRejectedCheckoutAttempt({ attemptId: work.attemptId, reason: "SALES_ORDER_REJECTED" }, database);
    return { ...(await read()), replayed };
  }
  if (createOp?.status === "dispatched_unknown" && createOp.dispatchedAt &&
    Date.now() - createOp.dispatchedAt.getTime() < 60_000) {
    // A fresh claim belongs to a concurrent caller still awaiting the provider;
    // only an AGED unknown outcome needs an operator.
    return { ...(await settled()), replayed };
  }
  if (createOp?.status === "manual_review" || createOp?.status === "dispatched_unknown") {
    await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
    return { ...(await read()), replayed };
  }
  if (createOp?.status !== "confirmed") {
    let outcome: Awaited<ReturnType<typeof dispatchJubelioSalesCreate>>;
    try {
      outcome = await dispatchJubelioSalesCreate({ orderId: work.attemptId, owner,
        create: work.snapshot.createRequest, gateway: dependencies.salesGateway });
    } catch {
      // The local claim failed before any provider call: retryable, never an order.
      log.error(`Checkout attempt ${work.attemptId}: Sales Order dispatch could not start`);
      return { ...(await read()), replayed };
    }
    if (outcome.status === "rejected") {
      await finalizeRejectedCheckoutAttempt({ attemptId: work.attemptId, reason: "SALES_ORDER_REJECTED" }, database);
      return { ...(await read()), replayed };
    }
    if (outcome.status !== "confirmed") {
      if (outcome.status === "manual_review") await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
      return { ...(await read()), replayed };
    }
  }

  // A previously persisted ready session only needs the local promotion; never
  // claim or create a second payment session for it.
  const progress = await readCheckoutAttemptProgress({ clientId: work.clientId, requestKey: work.requestKey }, database as never);
  if (progress?.paymentState === "ready") {
    try { await promoteCheckoutAttempt({ attemptId: work.attemptId }, database); }
    catch { log.warn(`Checkout attempt ${work.attemptId}: promotion still pending recovery`); }
    return { ...(await read()), replayed };
  }
  if (progress?.paymentState === "dispatched_unknown") return { ...(await settled()), replayed };

  // ===== Payment session: claim first, classify the outcome honestly =====
  const itemDetails = buildPaymentItemDetails({
    items: work.snapshot.items.map((item) => ({ id: item.variantId, name: item.productName,
      price: item.price, quantity: item.quantity })),
    discount: work.snapshot.order.discount ?? "0",
    shippingCost: work.snapshot.order.shippingCost ?? "0",
    serviceFee: work.snapshot.order.serviceFee ?? "0",
    ppnRatePercent: work.snapshot.order.ppnRate ?? "0",
    ppnAmount: work.snapshot.order.ppnAmount ?? "0",
    total: work.snapshot.order.total,
  });
  const claim = await claimCheckoutPayment({ attemptId: work.attemptId }, database);
  if (!claim.claimed) {
    log.warn(`Checkout attempt ${work.attemptId}: payment dispatch not claimed (${claim.reason})`);
    return { ...(await settled()), replayed };
  }
  const expiryMinutes = Math.max(1, Math.ceil((claim.expiresAt.getTime() - claim.paymentStartedAt.getTime()) / 60_000));
  const initialize = dependencies.initializePayment ?? createCheckoutPayment;
  const payment = await initialize({
    orderId: claim.reference, grossAmount: Number(work.snapshot.order.total),
    customerDetails: { first_name: work.snapshot.createRequest.customerName,
      email: String(work.snapshot.order.contactEmail), phone: String(work.snapshot.order.contactPhone) },
    itemDetails, expiryMinutes, paymentStartedAt: claim.paymentStartedAt,
  });
  await recordCheckoutPaymentEvidence({ attemptId: work.attemptId, outcome: payment }, database);
  if (payment.kind !== "ready") {
    if (payment.kind === "definitive_rejection") {
      const cancel = await dispatchJubelioSalesCancel({ orderId: work.attemptId, owner,
        reason: "Payment initialization definitively rejected before any session existed",
        gateway: dependencies.salesGateway });
      if (cancel.status === "confirmed") await accountConfirmedAttemptCancelHold(work.attemptId, database);
      else {
        log.warn(`Checkout attempt ${work.attemptId}: SO compensation not confirmed (${cancel.status})`);
        await markCheckoutAttemptForManualReview({ attemptId: work.attemptId }, database);
      }
    }
    return { ...(await read()), replayed };
  }

  try {
    await promoteCheckoutAttempt({ attemptId: work.attemptId }, database);
  } catch {
    // External success already exists. Never claim failure: keep the attempt
    // under recovery so the local commit can finish without a second write.
    log.error(`Checkout attempt ${work.attemptId}: promotion interrupted; retained for recovery`);
  }
  return { ...(await read()), replayed };
}

export async function placeCheckout(
  input: ReserveCheckoutAttemptInput,
  dependencies: PlaceCheckoutDependencies = {},
): Promise<PlaceCheckoutResult> {
  const database = dependencies.database ?? db;
  let reserved: { attemptId: string; created: boolean };
  try {
    reserved = await reserveCheckoutAttempt(input, database);
  } catch (error) {
    // Concurrent same-key race: the competing caller may still be committing
    // its attempt, so look for it briefly before treating this as stale input.
    let identity = await findCheckoutAttemptIdentity({ clientId: input.clientId, requestKey: input.requestKey }, database as never);
    for (let attempt = 0; !identity && attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      identity = await findCheckoutAttemptIdentity({ clientId: input.clientId, requestKey: input.requestKey }, database as never);
    }
    if (!identity) throw error;
    if (identity.fingerprint !== input.fingerprint) throw new CheckoutAttemptReservationError("REQUEST_KEY_CONFLICT");
    reserved = { attemptId: identity.attemptId, created: false };
  }
  log.info(`Checkout attempt ${reserved.attemptId}: placement started (new ${reserved.created})`);
  return continuePlacement({
    attemptId: reserved.attemptId, clientId: input.clientId, requestKey: input.requestKey,
    snapshot: input.snapshot, paymentStartedAt: input.paymentStartedAt, expiresAt: input.expiresAt,
  }, dependencies, database, !reserved.created);
}

/**
 * Answers a replay BEFORE stock/pricing re-checks: the retained attempt is the
 * authority, so an already-consumed hold cannot turn a success into a failure.
 */
export async function replayCheckoutAttempt(
  input: { clientId: string; requestKey: string; fingerprint: string; database?: WriteDatabase },
  dependencies: Omit<PlaceCheckoutDependencies, "database"> = {},
): Promise<PlaceCheckoutResult | null> {
  const database = input.database ?? db;
  const identity = await findCheckoutAttemptIdentity({ clientId: input.clientId, requestKey: input.requestKey }, database as never);
  if (!identity) return null;
  if (identity.fingerprint !== input.fingerprint) throw new CheckoutAttemptReservationError("REQUEST_KEY_CONFLICT");
  const resumable = await loadResumableCheckoutAttempt({ clientId: input.clientId, requestKey: input.requestKey }, database as never);
  if (!resumable) {
    const result = await readOwnedCheckoutAttempt({ clientId: input.clientId, requestKey: input.requestKey }, database as never);
    if (!result) throw new Error("Checkout attempt disappeared during replay");
    return { ...result, replayed: true };
  }
  return continuePlacement(resumable, { ...dependencies, database }, database, true);
}
