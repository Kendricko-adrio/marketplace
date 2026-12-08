import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { checkoutAttempts } from "./checkout";
import { orderGroups, orders } from "./orders";
import { orderPaymentSessions } from "./payment-sessions";

// Schema is a public persistence contract: an attempt must not require an order.
describe("checkout attempt schema", () => {
  it("can retain a checkout attempt without creating an order", () => {
    expect(checkoutAttempts.orderId.notNull).toBe(false);
    expect(checkoutAttempts.orderGroupId.notNull).toBe(false);
    expect(checkoutAttempts.branchId.notNull).toBe(false);
    expect(checkoutAttempts.reservedOrderId.notNull).toBe(true);
    expect(getTableConfig(checkoutAttempts).name).toBe("checkout_attempt");
  });

  it("retains owner and provider evidence with restrictive foreign keys", () => {
    const config = getTableConfig(checkoutAttempts);
    expect(config.foreignKeys.length).toBeGreaterThanOrEqual(2);
    for (const key of config.foreignKeys) expect(key.onDelete).toBe("restrict");
  });

  it("uses timestamptz for every deadline and timestamp", () => {
    const columns = getTableConfig(checkoutAttempts).columns.filter((column) => column.getSQLType().startsWith("timestamp"));
    expect(columns.length).toBeGreaterThanOrEqual(4);
    for (const column of columns) expect(column.getSQLType()).toBe("timestamp with time zone");
  });

  it("guards one unresolved attempt per client, key idempotency, and order/group promotion", () => {
    const config = getTableConfig(checkoutAttempts);
    expect(config.indexes.filter((index) => index.config.unique).map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "checkout_attempt_owner_key_unique",
        "checkout_attempt_active_owner_unique",
        "checkout_attempt_reserved_order_unique",
        "checkout_attempt_order_unique",
        "checkout_attempt_order_group_unique",
      ]),
    );
    expect(config.checks.map((constraint) => constraint.name)).toEqual(expect.arrayContaining([
      "checkout_attempt_state_valid",
      "checkout_attempt_promotion_valid",
      "checkout_attempt_rejection_valid",
      "checkout_attempt_payment_valid",
      "checkout_attempt_snapshot_valid",
      "checkout_attempt_deadline_valid",
      "checkout_attempt_branch_required_for_v2",
    ]));
  });
});

describe("order_group and multi-branch payment session schema", () => {
  it("defines order_group without a stored fulfillment status column and links orders.order_group_id", () => {
    const groupConfig = getTableConfig(orderGroups);
    expect(groupConfig.name).toBe("order_group");
    expect(groupConfig.columns.some((c) => c.name === "status")).toBe(false);
    expect(groupConfig.columns.some((c) => c.name === "payment_status")).toBe(true);

    const ordersConfig = getTableConfig(orders);
    expect(orders.orderGroupId.notNull).toBe(false);
    expect(
      ordersConfig.indexes.filter((i) => i.config.unique).map((i) => i.config.name)
    ).toContain("orders_order_group_branch_unique");
  });

  it("supports order_payment_session owned exclusively by orderId or orderGroupId", () => {
    const config = getTableConfig(orderPaymentSessions);
    expect(orderPaymentSessions.orderId.notNull).toBe(false);
    expect(orderPaymentSessions.orderGroupId.notNull).toBe(false);
    expect(config.indexes.filter((i) => i.config.unique).map((i) => i.config.name)).toEqual(
      expect.arrayContaining([
        "order_payment_session_order_unique",
        "order_payment_session_order_group_unique",
        "order_payment_session_reference_unique",
      ])
    );
    expect(config.checks.map((c) => c.name)).toContain(
      "order_payment_session_owner_exclusive"
    );
  });
});
