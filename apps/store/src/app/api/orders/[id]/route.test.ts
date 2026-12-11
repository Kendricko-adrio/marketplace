import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ groupRecovery: vi.fn(async () => ({ state: "manual_review", paymentAvailable: false })) }));
vi.mock("@/lib/route-access", () => ({ requireOnboardedApiSession: async () => ({ ok: true, session: { user: { id: "client" } } }) }));
vi.mock("@/features/payments/order-payment-repository", () => ({
  readOwnedOrderGroupPaymentRecovery: mocks.groupRecovery,
  readOwnedOrderPaymentRecovery: vi.fn(),
}));
vi.mock("@/lib/versioned-pricing", () => ({ readOrderPricing: () => ({ pricingContractVersion: 0, subtotal: "100", discount: "0", shippingCost: "0", serviceFee: "0", ppnRatePercent: "0", ppnAmount: "0", total: "100" }) }));
vi.mock("@/lib/order-finalize", () => ({ deriveOrderGroupStatus: () => "pending_payment" }));
vi.mock("@/db", async () => {
  const schema = await import("@marketplace/db/src/schema");
  const { getTableName } = await import("drizzle-orm");
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const dialect = new PgDialect();
  return { ...schema, db: { select: () => ({ from: (table: Parameters<typeof getTableName>[0]) => {
    let whereClause: import("drizzle-orm").SQL | undefined;
    const rows = () => {
      const name = getTableName(table);
      const query = whereClause ? dialect.sqlToQuery(whereClause) : { sql: "", params: [] };
      if (name === "order_group") return query.params.includes("group") ? [{ id: "group", userId: "client", paymentStatus: "pending" }] : [];
      if (name === "orders") return [{ order: { id: "child", orderGroupId: "group", userId: "client", status: "pending_payment", fulfillmentMethod: "pickup" }, branch: null }];
      if (name === "discount_redemption" && query.sql.includes('"order_group_id"') && query.params.includes("group")) {
        return [{ offerName: "Promo", benefitAmount: "10", activationKind: "manual_only", canonicalCode: "PROMO", status: "consumed", consumedAt: null, releasedAt: null }];
      }
      return [];
    };
    const chain = { leftJoin: () => chain, innerJoin: () => chain, where: (condition: import("drizzle-orm").SQL) => { whereClause = condition; return chain; }, orderBy: async () => rows(), limit: async () => rows(), then: (resolve: (value: unknown) => void) => Promise.resolve(rows()).then(resolve) };
    return chain;
  } }) } };
});

describe("order group detail recovery", () => {
  it("returns the group session manual-review state", async () => {
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/orders/group"), { params: Promise.resolve({ id: "group" }) });
    expect(response.status).toBe(200);
    expect((await response.json()).data.paymentRecovery.state).toBe("manual_review");
    expect(mocks.groupRecovery).toHaveBeenCalledWith(expect.objectContaining({ orderGroupId: "group", clientId: "client" }));
  });

  it("returns group redemption promo for direct child fallback", async () => {
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://localhost/api/orders/child"), { params: Promise.resolve({ id: "child" }) });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.isOrderGroup).toBe(false);
    expect(data.promo).toEqual(expect.objectContaining({ name: "Promo", benefitAmount: "10", code: "PROMO", status: "consumed" }));
  });
});
