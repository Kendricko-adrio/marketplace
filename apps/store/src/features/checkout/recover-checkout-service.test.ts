import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(), confirmed: vi.fn(), rejected: vi.fn(), review: vi.fn(), persist: vi.fn(),
  hold: vi.fn(), legacyHold: vi.fn(), manual: vi.fn(), create: vi.fn(), legacyDispatch: vi.fn(),
}));
vi.mock("@/lib/jubelio-sales-operations", () => ({
  claimJubelioSalesOperationForDispatch: mocks.claim,
  markJubelioSalesOperationConfirmed: mocks.confirmed,
  markJubelioSalesOperationRejectedAfterClaim: mocks.rejected,
  markJubelioSalesOperationManualReview: mocks.review,
  persistJubelioSalesOrderId: mocks.persist,
  getJubelioSalesOperation: vi.fn(),
}));
vi.mock("@/lib/jubelio-sales-lifecycle", () => ({
  dispatchJubelioSalesCreate: mocks.legacyDispatch,
  getDefaultJubelioSalesGateway: () => ({ createSalesOrder: mocks.create }),
}));
vi.mock("@/lib/jubelio-request-scheduler", () => ({
  getSharedJubelioRequestScheduler: () => ({ schedule: (fn: () => unknown) => fn() }),
}));
vi.mock("./checkout-attempt-repository", () => ({
  accountConfirmedAttemptBranchCreateHold: mocks.hold,
  accountConfirmedAttemptCreateHold: mocks.legacyHold,
  accountConfirmedAttemptCancelHold: vi.fn(),
  finalizeExpiredCheckoutAttempt: vi.fn(),
  markCheckoutAttemptForManualReview: mocks.manual,
  promoteCheckoutAttempt: vi.fn(),
}));

import { recoverCheckoutAttempts } from "./recover-checkout-service";
import { JubelioSalesGatewayError } from "@/lib/jubelio-sales-client";

const branches = [
  { reservedBranchOrderId: "order-1", createRequest: { note: "first", locationId: 1 } },
  { reservedBranchOrderId: "order-2", createRequest: { note: "second", locationId: 2 } },
];
const attempt = {
  id: "attempt-1", state: "preparing", paymentState: "none", stockHoldState: "held",
  expiresAt: new Date("2040-01-02T00:00:00Z"), snapshot: { version: 2, addressToSave: null, branches },
};
function makeDatabase(operations: Array<Record<string, unknown>>) {
  let selections = 0;
  const tx = { select: () => ({ from: () => ({ where: () => {
    if (selections++ === 0) return { orderBy: () => ({ limit: async () => [attempt] }) };
    return Promise.resolve(operations);
  } }) }) };
  return { transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) } as unknown as NonNullable<Parameters<typeof recoverCheckoutAttempts>[1]>;
}
const operation = (id: string, reservedOrderId: string, status = "intent") => ({
  id, reservedOrderId, status, dispatchedAt: status === "intent" ? null : new Date(), salesOrderId: null,
});

describe("recoverCheckoutAttempts branch create recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.claim.mockResolvedValue({ claimed: true });
    mocks.confirmed.mockResolvedValue({ id: "confirmed" });
    mocks.persist.mockResolvedValue(true);
    mocks.create.mockImplementation(async ({ operationId }: { operationId: string }) => ({
      salesOrderId: operationId === "op-1" ? 101 : 102, order: { channelStatus: "Belum Bayar" },
    }));
  });
  it("dispatches each never-sent branch request and accounts its own hold", async () => {
    const database = makeDatabase([operation("op-1", "order-1"), operation("op-2", "order-2")]);
    const result = await recoverCheckoutAttempts({ limit: 10, cutoff: new Date("2040-01-01T00:00:00Z"), now: new Date("2040-01-01T00:00:00Z") }, database);
    expect(result).toEqual({ scanned: 1, promoted: 0, rejected: 0, held: 1 });
    expect(mocks.claim.mock.calls.map((call) => call[1])).toEqual(["op-1", "op-2"]);
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create).toHaveBeenNthCalledWith(1, expect.objectContaining({ ...branches[0].createRequest, operationId: "op-1" }));
    expect(mocks.create).toHaveBeenNthCalledWith(2, expect.objectContaining({ ...branches[1].createRequest, operationId: "op-2" }));
    expect(mocks.hold).toHaveBeenNthCalledWith(1, "attempt-1", "order-1", database);
    expect(mocks.hold).toHaveBeenNthCalledWith(2, "attempt-1", "order-2", database);
    expect(mocks.legacyHold).not.toHaveBeenCalled();
    expect(mocks.legacyDispatch).not.toHaveBeenCalled();
  });
  it.each(["dispatched_unknown", "confirmed", "manual_review", "rejected"])("never re-dispatches %s", async (status) => {
    const database = makeDatabase([operation("op-1", "order-1", status), operation("op-2", "order-2")]);
    await recoverCheckoutAttempts({ limit: 10, cutoff: new Date("2040-01-01T00:00:00Z"), now: new Date("2040-01-01T00:00:00Z") }, database);
    expect(mocks.claim.mock.calls.map((call) => call[1])).toEqual(["op-2"]);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ operationId: "op-2", note: "second" }));
    expect(mocks.hold).toHaveBeenCalledWith("attempt-1", "order-2", database);
  });
  it.each([
    { ambiguous: false, expected: "rejected" },
    { ambiguous: true, expected: "review" },
  ])("records a $expected provider outcome without accounting a hold", async ({ ambiguous, expected }) => {
    mocks.create.mockRejectedValue(new JubelioSalesGatewayError("provider detail", { ambiguous, retryable: false }));
    const database = makeDatabase([operation("op-1", "order-1")]);
    await recoverCheckoutAttempts({ limit: 10, cutoff: new Date("2040-01-01T00:00:00Z"), now: new Date("2040-01-01T00:00:00Z") }, database);
    expect(expected === "rejected" ? mocks.rejected : mocks.review).toHaveBeenCalledWith(expect.anything(), "op-1", { message: expect.any(String) });
    expect(mocks.confirmed).not.toHaveBeenCalled();
    expect(mocks.hold).not.toHaveBeenCalled();
  });
  it("does not POST when another worker wins the claim", async () => {
    mocks.claim.mockResolvedValue({ claimed: false });
    const database = makeDatabase([operation("op-1", "order-1"), operation("op-2", "order-2")]);
    await recoverCheckoutAttempts({ limit: 10, cutoff: new Date("2040-01-01T00:00:00Z"), now: new Date("2040-01-01T00:00:00Z") }, database);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.hold).not.toHaveBeenCalled();
  });
});
