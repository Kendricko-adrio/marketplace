import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  context: vi.fn(), claim: vi.fn(), initialize: vi.fn(), create: vi.fn(),
}));
vi.mock("@/lib/route-access", () => ({ requireOnboardedApiSession: async () => ({ ok: true, session: { user: { id: "client" } } }) }));
vi.mock("@/features/payments/order-payment-repository", () => ({
  loadRepaymentOrderContext: mocks.context,
  claimOrderGroupPaymentInitialization: mocks.claim,
  recordOrderPaymentOutcome: vi.fn(),
  loadSnapSessionRequest: vi.fn(),
  readOwnedOrderPaymentRecovery: vi.fn(),
}));
vi.mock("@/features/payments/initialize-order-payment-service", () => ({ initializeOrderPayment: mocks.initialize }));
vi.mock("@/lib/midtrans", () => ({ createCheckoutPayment: mocks.create, getMockPaymentResult: vi.fn() }));
vi.mock("@/db", async () => {
  const schema = await import("@marketplace/db/src/schema");
  const { getTableName } = await import("drizzle-orm");
  return { ...schema, db: { select: () => ({ from: (table: Parameters<typeof getTableName>[0]) => {
    const name = getTableName(table);
    const result = name === "order_group" ? [{ id: "group", userId: "client", paymentStatus: "pending" }] : [];
    const chain = { where: () => chain, limit: async () => result, then: (resolve: (value: unknown) => void) => resolve(result) };
    return chain;
  } }) } };
});

describe("group repayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.mockResolvedValue({ orderId: "child", orderGroupId: "group" });
    mocks.claim.mockResolvedValue({ claimed: false, reason: "already_claimed" });
  });
  it("resolves a child to its group and never dispatches a second provider request", async () => {
    const { POST } = await import("./route");
    const response = await POST(new NextRequest("http://localhost/api/payments/midtrans/create", { method: "POST", body: JSON.stringify({ orderId: "child" }), headers: { "content-type": "application/json" } }));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ code: "PAYMENT_INITIALIZATION_UNKNOWN", orderId: "group" });
    expect(mocks.claim).toHaveBeenCalledWith(expect.objectContaining({ orderGroupId: "group", clientId: "client" }));
    expect(mocks.initialize).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
