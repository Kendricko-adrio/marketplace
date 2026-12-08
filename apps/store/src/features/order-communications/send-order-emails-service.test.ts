import { describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";

const state = vi.hoisted(() => ({
  claimedOnce: false,
}));

vi.mock("@marketplace/db/src/order-communications/order-communication-repository", () => ({
  claimDueOrderEmailJobs: vi.fn(async () => {
    if (state.claimedOnce) return [];
    state.claimedOnce = true;
    return [
      {
        id: "job-1",
        orderId: "group-12345678",
        kind: "payment_failed",
        eventId: "evt-1",
        attemptCount: 1,
        claimToken: "tok-1",
        leaseUntil: new Date("2026-12-07T12:05:00Z"),
      },
    ];
  }),
  readOrderCommunicationState: vi.fn(async () => ({
    orderId: "group-12345678",
    orderCommunicationVersion: 1,
    stage: {
      fulfillmentMethod: null,
      orderStatus: "failed_payment",
      paymentStatus: "failed",
      ready: false,
      inTransit: false,
      delivered: false,
      closedManually: false,
    },
    events: [],
    emailJobs: [],
  })),
  finishOrderEmailAttempt: vi.fn(async () => true),
}));

import { sendDueOrderEmails } from "./send-order-emails-service";

function makeFakeDb() {
  return {
    select: () => {
      let table = "";
      let whereClause: SQL | undefined;
      const query = {
        from: (value: Parameters<typeof getTableName>[0]) => {
          table = getTableName(value);
          return query;
        },
        where: (where: SQL) => {
          whereClause = where;
          return query;
        },
        leftJoin: () => query,
        limit: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          void whereClause;
          let rows: unknown[] = [];
          if (table === "orders") {
            // loadOrder returns [] (not a single order), while childOrders returns 2 branches
            // Distinguish by checking if branches was joined? Actually in loadOrderGroupForPaymentFailed,
            // loadOrder is called first without leftJoin, then loadOrderGroupForPaymentFailed calls orderGroups,
            // then orders with leftJoin(branches). Let's track leftJoin!
            rows = [];
          } else if (table === "order_group") {
            rows = [
              {
                id: "group-12345678",
                contactEmail: "buyer@example.invalid",
                subtotal: "300000",
                shippingCost: "20000",
                serviceFee: "0",
                ppnRate: "0",
                ppnAmount: "0",
                total: "320000",
                paymentFailureReason: "Pembayaran kedaluwarsa",
              },
            ];
          } else if (table === "order_item") {
            rows = [
              {
                orderId: "ord-a",
                productName: "Sepatu Lari",
                variantInfo: "42",
                price: "200000",
                quantity: 1,
              },
              {
                orderId: "ord-b",
                productName: "Kaos Lari",
                variantInfo: "M",
                price: "100000",
                quantity: 1,
              },
            ];
          }
          return Promise.resolve(rows).then(resolve);
        },
      };
      // Track leftJoin so orders query in loadOrderGroupForPaymentFailed returns child orders
      let joined = false;
      query.leftJoin = () => {
        joined = true;
        return query;
      };
      const origThen = query.then;
      query.then = (resolve: (rows: unknown[]) => unknown) => {
        if (table === "orders" && joined) {
          return Promise.resolve([
            { id: "ord-a", branchName: "Cabang Jakarta" },
            { id: "ord-b", branchName: "Cabang Bandung" },
          ]).then(resolve);
        }
        return origThen(resolve);
      };
      return query;
    },
  };
}

describe("sendDueOrderEmails — orderGroupId payment_failed", () => {
  it("mengirim tepat 1 email payment_failed dengan ringkasan multi-cabang untuk orderGroupId", async () => {
    state.claimedOnce = false;
    const sentEmails: Array<{ to: string; subject: string; html: string; text: string }> = [];

    const summary = await sendDueOrderEmails({
      limit: 5,
      now: new Date("2026-12-07T12:00:00Z"),
      database: makeFakeDb() as never,
      sender: async (content) => {
        sentEmails.push(content);
        return { outcome: "accepted", code: null };
      },
    });

    expect(summary.claimed).toBe(1);
    expect(summary.sent).toBe(1);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("buyer@example.invalid");
    expect(sentEmails[0].subject).toContain("#GROUP-12");
    expect(sentEmails[0].text).toContain("[Cabang Jakarta] Sepatu Lari");
    expect(sentEmails[0].text).toContain("[Cabang Bandung] Kaos Lari");
    expect(sentEmails[0].text).toContain("320.000");
  });
});
