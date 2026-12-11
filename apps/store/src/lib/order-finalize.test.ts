import { describe, it, expect, vi, beforeEach } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const groupState = vi.hoisted(() => ({
  group: {
    id: "group-1",
    paymentStatus: "pending" as "pending" | "paid" | "failed",
  },
  childOrders: [
    {
      id: "ord-1",
      orderGroupId: "group-1",
      status: "pending_payment",
      paymentStatus: "pending",
      jubelioSalesOrderId: 1001 as number | null,
      orderCommunicationVersion: 1,
    },
    {
      id: "ord-2",
      orderGroupId: "group-1",
      status: "pending_payment",
      paymentStatus: "pending",
      jubelioSalesOrderId: 1002 as number | null,
      orderCommunicationVersion: 1,
    },
  ],
  recordedEvents: [] as Array<{ orderGroupId?: string; kind: string }>,
  cancelledOrderIds: [] as string[],
  redemption: null as null | { id: string; offerId: string; clientId: string; benefitAmount: string; status: "released" },
  blockedReasons: [] as string[],
}));

vi.mock("@/lib/discount-lifecycle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discount-lifecycle")>()),
  consumeReservedRedemption: vi.fn(async () => false),
  recordLatePaidReview: vi.fn(async () => true),
}));

vi.mock("@/lib/jubelio-sales-lifecycle", () => ({
  dispatchJubelioSalesCancel: vi.fn(
    async (input: { orderId: string; reason: string }) => {
      groupState.cancelledOrderIds.push(input.orderId);
      return { status: "confirmed" };
    }
  ),
}));

vi.mock("@/features/order-communications/project-order-communications-service", () => ({
  projectOrderCommunications: vi.fn(async () => ({
    projected: 1,
    recoveredEvents: 0,
    emailJobsCreated: 1,
    notificationsCreated: 0,
    channelMirrorAttempted: 0,
  })),
}));

vi.mock("@marketplace/db/src/order-communications/order-communication-repository", () => ({
  recordOrderCommunicationEvent: vi.fn(
    async (_tx: unknown, input: { orderGroupId?: string; kind: string }) => {
      groupState.recordedEvents.push(input);
      return { eventId: "evt-1", created: true };
    }
  ),
}));

vi.mock("@/db", async () => {
  const schema = await import("@marketplace/db/src/schema");
  const buildDb = () => ({
    select: () => {
      let table = "";
      const query = {
        from: (value: Parameters<typeof getTableName>[0]) => {
          table = getTableName(value);
          return query;
        },
        where: (_where: SQL) => query,
        limit: () => query,
        for: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          let rows: unknown[] = [];
          if (table === "order_group") {
            rows = [groupState.group];
          } else if (table === "orders") {
            rows = groupState.childOrders;
          } else if (table === "discount_redemption") {
            rows = groupState.redemption ? [groupState.redemption] : [];
          }
          return Promise.resolve(rows).then(resolve);
        },
      };
      return query;
    },
    update: (table: Parameters<typeof getTableName>[0]) => ({
      set: (values: Record<string, unknown>) => ({
        where: (condition: SQL) => {
          const name = getTableName(table);
          if (name === "order_group" && typeof values.paymentStatus === "string") {
            groupState.group.paymentStatus = values.paymentStatus as "pending" | "paid" | "failed";
          }
          if (name === "orders" && typeof values.fulfillmentBlockedReason === "string") {
            const query = new PgDialect().sqlToQuery(condition);
            groupState.blockedReasons = query.sql.includes('"order_group_id"')
              ? groupState.childOrders.filter((child) => query.params.includes(child.orderGroupId)).map(() => values.fulfillmentBlockedReason as string)
              : [];
          }
          if (name === "orders" && typeof values.status === "string") {
            for (const child of groupState.childOrders) {
              child.status = values.status;
              if (typeof values.paymentStatus === "string") {
                child.paymentStatus = values.paymentStatus;
              }
            }
          }
          return Promise.resolve([]);
        },
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          returning: () => Promise.resolve([{ id: "op-1" }]),
        }),
      }),
    }),
  });

  const db = {
    ...buildDb(),
    transaction: async <T>(fn: (tx: ReturnType<typeof buildDb>) => Promise<T>) =>
      fn(buildDb()),
  };
  return { ...schema, db };
});

import * as orderFinalize from "./order-finalize";
const {
  describeFailureReason,
  deriveOrderGroupStatus,
  generatePickupCode,
  resolvePaymentOutcome,
} = orderFinalize;

// Backs the Midtrans webhook status dispatch (multi-method Snap flow).
describe("resolvePaymentOutcome", () => {
  it("finalizes on settlement", () => {
    expect(resolvePaymentOutcome("settlement")).toBe("finalize");
  });

  it("finalizes on capture with accepted fraud", () => {
    expect(resolvePaymentOutcome("capture", "accept")).toBe("finalize");
  });

  it("defers on capture without an accepted fraud status", () => {
    expect(resolvePaymentOutcome("capture", "challenge")).toBe("defer");
    expect(resolvePaymentOutcome("capture")).toBe("defer");
  });

  it("fails only on expire", () => {
    expect(resolvePaymentOutcome("expire")).toBe("fail");
  });

  it("defers non-terminal attempt statuses (Snap allows method retries)", () => {
    expect(resolvePaymentOutcome("pending")).toBe("defer");
    expect(resolvePaymentOutcome("deny")).toBe("defer");
    expect(resolvePaymentOutcome("cancel")).toBe("defer");
    expect(resolvePaymentOutcome("failure")).toBe("defer");
  });
});

// Backs the Midtrans webhook failure path (claimAndFailOrder) and the sweep
// cron's failure reason mapping.
describe("describeFailureReason", () => {
  it("maps expire to the expiry message", () => {
    expect(describeFailureReason("expire")).toBe(
      "Payment expired — user did not complete payment in time"
    );
  });

  it("maps deny with a status message", () => {
    expect(describeFailureReason("deny", "3DS authentication failed")).toBe(
      "Payment denied by issuer/acquirer (3DS authentication failed)"
    );
  });

  it("maps deny without a status message", () => {
    expect(describeFailureReason("deny")).toBe(
      "Payment denied by issuer/acquirer"
    );
  });

  it("maps cancel", () => {
    expect(describeFailureReason("cancel")).toBe("Payment cancelled");
  });

  it("returns null for non-failure statuses", () => {
    expect(describeFailureReason("settlement")).toBeNull();
    expect(describeFailureReason("capture")).toBeNull();
    expect(describeFailureReason("pending")).toBeNull();
  });
});

describe("generatePickupCode", () => {
  it("creates a six-character code without ambiguous characters", () => {
    for (let i = 0; i < 50; i++) {
      expect(generatePickupCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    }
  });
});

describe("deriveOrderGroupStatus", () => {
  it("returns pending_payment while payment is pending", () => {
    expect(
      deriveOrderGroupStatus("pending", ["pending_payment", "pending_payment"], false)
    ).toBe("pending_payment");
  });

  it("returns failed_payment when payment failed", () => {
    expect(
      deriveOrderGroupStatus("failed", ["failed_payment", "failed_payment"], false)
    ).toBe("failed_payment");
  });

  it("returns paid_blocked when paid and any branch fulfillment is blocked", () => {
    expect(
      deriveOrderGroupStatus("paid", ["processing", "ready_for_pickup"], true)
    ).toBe("paid_blocked");
  });

  it("returns processing when paid and no branch is completed yet", () => {
    expect(
      deriveOrderGroupStatus("paid", ["processing", "ready_for_pickup"], false)
    ).toBe("processing");
  });

  it("returns partially_completed when some branches are completed and others are active or cancelled", () => {
    expect(
      deriveOrderGroupStatus("paid", ["completed", "processing"], false)
    ).toBe("partially_completed");
    expect(
      deriveOrderGroupStatus("paid", ["completed", "cancelled"], false)
    ).toBe("partially_completed");
  });

  it("returns completed when all branches are completed", () => {
    expect(
      deriveOrderGroupStatus("paid", ["completed", "completed"], false)
    ).toBe("completed");
  });

  it("returns cancelled when all branches are cancelled", () => {
    expect(
      deriveOrderGroupStatus("paid", ["cancelled", "cancelled"], false)
    ).toBe("cancelled");
    expect(
      deriveOrderGroupStatus("failed", ["cancelled", "cancelled"], false)
    ).toBe("cancelled");
  });
});

describe("claimPaidOrderGroup & claimAndFailOrderGroup", () => {
  beforeEach(() => {
    groupState.group = { id: "group-1", paymentStatus: "pending" };
    groupState.childOrders = [
      {
        id: "ord-1",
        orderGroupId: "group-1",
        status: "pending_payment",
        paymentStatus: "pending",
        jubelioSalesOrderId: 1001,
        orderCommunicationVersion: 1,
      },
      {
        id: "ord-2",
        orderGroupId: "group-1",
        status: "pending_payment",
        paymentStatus: "pending",
        jubelioSalesOrderId: 1002,
        orderCommunicationVersion: 1,
      },
    ];
    groupState.recordedEvents = [];
    groupState.cancelledOrderIds = [];
    groupState.redemption = null;
    groupState.blockedReasons = [];
    vi.clearAllMocks();
  });

  it("records group late-paid review and blocks every child after redemption release", async () => {
    groupState.redemption = { id: "red-1", offerId: "offer-1", clientId: "client-1", benefitAmount: "100", status: "released" };
    const lifecycle = await import("@/lib/discount-lifecycle");

    const result = await orderFinalize.claimPaidOrderGroup("group-1", { transactionId: "tx-1" });

    expect(result.claimed).toBe(true);
    expect(lifecycle.consumeReservedRedemption).toHaveBeenCalled();
    expect(lifecycle.recordLatePaidReview).toHaveBeenCalledWith(expect.anything(), {
      orderGroupId: "group-1",
      correlation: "tx-1",
      reason: "Paid arrived after the Redemption was released",
    });
    expect(groupState.blockedReasons).toEqual([
      "Paid after Redemption release; manual review required",
      "Paid after Redemption release; manual review required",
    ]);
  });

  it("claimPaidOrderGroup mengklaim order_group dan 2 child orders secara atomik, replay kedua return claimed: false", async () => {
    const fn = (orderFinalize as Record<string, unknown>).claimPaidOrderGroup as (
      id: string
    ) => Promise<{ claimed: boolean; childOrderIds: string[] }>;
    expect(typeof fn).toBe("function");

    const first = await fn("group-1");
    expect(first).toEqual({ claimed: true, childOrderIds: ["ord-1", "ord-2"] });
    expect(groupState.group.paymentStatus).toBe("paid");
    expect(groupState.childOrders.every((o) => o.status === "processing" && o.paymentStatus === "paid")).toBe(true);

    const replay = await fn("group-1");
    expect(replay).toEqual({ claimed: false, childOrderIds: [] });
  });

  it("claimAndFailOrderGroup membatalkan SO per cabang dan mencatat tepat 1 event payment_failed untuk orderGroupId", async () => {
    const fn = (orderFinalize as Record<string, unknown>).claimAndFailOrderGroup as (
      id: string,
      reason: string,
      status: string
    ) => Promise<{ claimed: boolean; childOrderIds: string[] }>;
    expect(typeof fn).toBe("function");

    const res = await fn("group-1", "Expired", "expire");
    expect(res).toEqual({ claimed: true, childOrderIds: ["ord-1", "ord-2"] });
    expect(groupState.group.paymentStatus).toBe("failed");
    expect(groupState.childOrders.every((o) => o.status === "failed_payment")).toBe(true);
    expect(groupState.cancelledOrderIds).toEqual(["ord-1", "ord-2"]);
    expect(groupState.recordedEvents).toEqual([
      expect.objectContaining({
        orderGroupId: "group-1",
        kind: "payment_failed",
      }),
    ]);
  });
});
describe("recordLatePaidReview group target", () => {
  it("looks up the released group redemption and inserts a late-paid event", async () => {
    const lifecycle = await vi.importActual<typeof import("@/lib/discount-lifecycle")>("@/lib/discount-lifecycle");
    const dialect = new PgDialect();
    let where: SQL | undefined;
    let event: Record<string, unknown> | undefined;
    const tx = {
      select: () => ({ from: () => ({ where: (condition: SQL) => {
        where = condition;
        return { limit: async () => [{ id: "red-1", status: "released", benefitAmount: "100" }] };
      } }) }),
      insert: () => ({ values: (value: Record<string, unknown>) => {
        event = value;
        return { onConflictDoNothing: () => ({ returning: async () => [{ id: "event-1" }] }) };
      } }),
    } as unknown as Parameters<typeof lifecycle.recordLatePaidReview>[0];

    expect(await lifecycle.recordLatePaidReview(tx, { orderGroupId: "group-1", correlation: "tx-1", reason: "late" })).toBe(true);
    const query = dialect.sqlToQuery(where!);
    expect(query.sql).toContain('"order_group_id"');
    expect(query.params).toContain("group-1");
    expect(event).toEqual(expect.objectContaining({ redemptionId: "red-1", kind: "late_paid_review", previousStatus: "released", nextStatus: "released" }));
  });
});

// The retired adjustment-era helpers (canFinalizeReservedStock /
// getStockFinalizationDeltas) were removed with the Sales-Order cutover: the
// SO flow never touches the local `stock` mirror at settlement — the provider
// owns the units from SO creation until fulfillment.
