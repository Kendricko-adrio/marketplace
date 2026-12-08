import { describe, expect, it, vi, beforeEach } from "vitest";
import { presentCheckoutAttempt, type CheckoutAttemptView, type CheckoutAttemptSnapshotV2 } from "./checkout-attempt";

const mocks = vi.hoisted(() => ({
  reserveCheckoutAttempt: vi.fn(),
  readOwnedCheckoutAttempt: vi.fn(),
  readCheckoutAttemptProgress: vi.fn(),
  claimCheckoutPayment: vi.fn(),
  recordCheckoutPaymentEvidence: vi.fn(),
  promoteCheckoutAttempt: vi.fn(),
  finalizeRejectedCheckoutAttempt: vi.fn(),
  markCheckoutAttemptForManualReview: vi.fn(),
  accountConfirmedAttemptBranchCreateHold: vi.fn(),
  claimJubelioSalesOperationForDispatch: vi.fn(),
  persistJubelioSalesOrderId: vi.fn(),
  markJubelioSalesOperationConfirmed: vi.fn(),
  markJubelioSalesOperationRejectedAfterClaim: vi.fn(),
  markJubelioSalesOperationManualReview: vi.fn(),
  opsRows: [] as Array<Record<string, unknown>>,
}));

vi.mock("./checkout-attempt-repository", async (original) => ({
  ...(await original<typeof import("./checkout-attempt-repository")>()),
  reserveCheckoutAttempt: mocks.reserveCheckoutAttempt,
  readOwnedCheckoutAttempt: mocks.readOwnedCheckoutAttempt,
  readCheckoutAttemptProgress: mocks.readCheckoutAttemptProgress,
  claimCheckoutPayment: mocks.claimCheckoutPayment,
  recordCheckoutPaymentEvidence: mocks.recordCheckoutPaymentEvidence,
  promoteCheckoutAttempt: mocks.promoteCheckoutAttempt,
  finalizeRejectedCheckoutAttempt: mocks.finalizeRejectedCheckoutAttempt,
  markCheckoutAttemptForManualReview: mocks.markCheckoutAttemptForManualReview,
  accountConfirmedAttemptBranchCreateHold: mocks.accountConfirmedAttemptBranchCreateHold,
}));

vi.mock("@/lib/jubelio-sales-operations", async (original) => ({
  ...(await original<typeof import("@/lib/jubelio-sales-operations")>()),
  claimJubelioSalesOperationForDispatch: mocks.claimJubelioSalesOperationForDispatch,
  persistJubelioSalesOrderId: mocks.persistJubelioSalesOrderId,
  markJubelioSalesOperationConfirmed: mocks.markJubelioSalesOperationConfirmed,
  markJubelioSalesOperationRejectedAfterClaim: mocks.markJubelioSalesOperationRejectedAfterClaim,
  markJubelioSalesOperationManualReview: mocks.markJubelioSalesOperationManualReview,
}));

import { placeCheckout } from "./place-order-service";
import { JubelioSalesGatewayError } from "@/lib/jubelio-sales-client";

const now = new Date("2026-10-25T10:00:00Z");
const attempt: CheckoutAttemptView = {
  id: "attempt-owned", requestKey: "b1200000-0000-4000-8000-000000000023",
  state: "rejected", orderId: null, failureCode: "SALES_ORDER_REJECTED",
  expiresAt: new Date("2026-10-25T10:15:00Z"),
  paymentStatus: null, orderStatus: null, redirectUrl: null,
};

describe("checkout attempt public outcome", () => {
  it("keeps a definitive SO rejection in checkout without an order or payment link", () => {
    expect(presentCheckoutAttempt(attempt, now)).toEqual({
      version: 2, requestKey: "b1200000-0000-4000-8000-000000000023",
      attemptId: "attempt-owned", state: "rejected", orderId: null,
      paymentAvailable: false, redirectUrl: null, retryAllowed: true,
      failureCode: "SALES_ORDER_REJECTED",
      message: "Pesanan belum dibuat. Produk belum dapat dipesan. Periksa ulang pesanan lalu coba lagi.",
      expiresAt: "2026-10-25T10:15:00.000Z",
    });
  });

  it("refuses a promoted result without a committed order", () => {
    expect(() => presentCheckoutAttempt({ ...attempt, state: "promoted" }, now))
      .toThrow("Promoted checkout requires an order");
  });

  it.each(["preparing", "processing", "compensating", "manual_review"] as const)(
    "never exposes a payment or retry link while %s, even with stray payment metadata", (state) => {
      expect(presentCheckoutAttempt({ ...attempt, state, failureCode: null,
        orderId: "reserved-not-an-order", redirectUrl: "https://payment.example.test/session",
        orderStatus: "pending_payment", paymentStatus: "pending" }, now))
        .toMatchObject({ state, orderId: null, paymentAvailable: false, redirectUrl: null, retryAllowed: false });
    },
  );

  it("allows retry only after a definitive payment rejection is compensated", () => {
    expect(presentCheckoutAttempt({ ...attempt, failureCode: "PAYMENT_INITIALIZATION_REJECTED" }, now))
      .toMatchObject({ orderId: null, retryAllowed: true,
        message: "Pembayaran belum dapat disiapkan. Pesanan belum dibuat. Periksa ulang pesanan lalu coba lagi." });
  });

  it("offers the persisted session only for an eligible promoted order", () => {
    expect(presentCheckoutAttempt({ ...attempt, state: "promoted", failureCode: null,
      orderId: "committed-order", orderStatus: "pending_payment", paymentStatus: "pending",
      redirectUrl: "https://payment.example.test/session" }, now))
      .toMatchObject({ orderId: "committed-order", paymentAvailable: true,
        redirectUrl: "https://payment.example.test/session", retryAllowed: false });
  });

  it.each([
    { paymentStatus: "paid", orderStatus: "processing", at: now },
    { paymentStatus: "pending", orderStatus: "pending_payment", at: new Date("2026-10-25T10:15:00Z") },
    { paymentStatus: "failed", orderStatus: "failed_payment", at: now },
  ])("does not reopen a paid, failed or expired payment: %o", ({ at, ...order }) => {
    expect(presentCheckoutAttempt({ ...attempt, ...order, state: "promoted", failureCode: null,
      orderId: "committed-order", redirectUrl: "https://payment.example.test/session" }, at))
      .toMatchObject({ orderId: "committed-order", paymentAvailable: false, redirectUrl: null, retryAllowed: false });
  });
});

function makeMultiBranchSnapshot(): CheckoutAttemptSnapshotV2 {
  return {
    version: 2,
    addressToSave: null,
    group: {
      contactPhone: "081234567890",
      contactEmail: "test@example.invalid",
      addressId: "addr-1",
      subtotal: "300000",
      shippingCost: "20000",
      discount: "0",
      shippingBeforeSubsidy: "20000",
      shippingSubsidy: "0",
      merchantFunding: "0",
      serviceFee: "0",
      ppnRate: "11",
      ppnAmount: "33000",
      total: "353000",
      pricingContractVersion: 1,
      pricingSnapshot: {
        pricingContractVersion: 1,
        currency: "IDR",
        subtotal: "300000",
        goodsDiscount: "0",
        netGoods: "300000",
        shippingBeforeSubsidy: "20000",
        shippingSubsidy: "0",
        shippingCost: "20000",
        ppnRatePercent: "11",
        ppnAmount: "33000",
        total: "353000",
        branches: [],
      },
    },
    branches: [
      {
        reservedBranchOrderId: "branch-order-1",
        branchId: "branch-1",
        order: {
          branchId: "branch-1",
          addressId: null,
          contactPhone: "081234567890",
          contactEmail: "test@example.invalid",
          subtotal: "200000",
          shippingCost: "0",
          discount: "0",
          serviceFee: "0",
          ppnRate: "11",
          ppnAmount: "22000",
          total: "222000",
          fulfillmentMethod: "pickup",
          deliverySnapshot: null,
          pickupDate: "2030-01-01T00:00:00.000Z",
          pickupTime: "10:00",
        },
        items: [
          {
            id: "oi-1",
            variantId: "var-1",
            productName: "Sepatu 1",
            variantInfo: "42",
            price: "200000",
            quantity: 1,
          },
        ],
        cart: [
          {
            itemId: "ci-1",
            cartId: "cart-1",
            variantId: "var-1",
            branchId: "branch-1",
            quantity: 1,
            updatedAt: "2026-10-25T10:00:00.000Z",
          },
        ],
        createRequest: {
          contactId: 1,
          customerName: "Customer",
          locationId: 10,
          note: "SO_CREATE:branch-order-1:1",
          items: [{ itemId: 101, quantity: 1, price: 200000, discAmount: 0, taxAmount: 22000, unit: "pcs", taxId: -2 }],
        },
      },
      {
        reservedBranchOrderId: "branch-order-2",
        branchId: "branch-2",
        order: {
          branchId: "branch-2",
          addressId: "addr-1",
          contactPhone: "081234567890",
          contactEmail: "test@example.invalid",
          subtotal: "100000",
          shippingCost: "20000",
          discount: "0",
          serviceFee: "0",
          ppnRate: "11",
          ppnAmount: "11000",
          total: "131000",
          fulfillmentMethod: "delivery",
          deliverySnapshot: null,
          pickupDate: null,
          pickupTime: null,
        },
        items: [
          {
            id: "oi-2",
            variantId: "var-2",
            productName: "Kaos 2",
            variantInfo: "M",
            price: "100000",
            quantity: 1,
          },
        ],
        cart: [
          {
            itemId: "ci-2",
            cartId: "cart-1",
            variantId: "var-2",
            branchId: "branch-2",
            quantity: 1,
            updatedAt: "2026-10-25T10:00:00.000Z",
          },
        ],
        createRequest: {
          contactId: 1,
          customerName: "Customer",
          locationId: 20,
          note: "SO_CREATE:branch-order-2:2",
          items: [{ itemId: 102, quantity: 1, price: 100000, discAmount: 0, taxAmount: 11000, unit: "pcs", taxId: -2 }],
        },
      },
    ],
  };
}

function makeFakeDb() {
  const selectChain = {
    from: () => ({
      where: async () => mocks.opsRows,
    }),
  };
  const insertChain = {
    values: async (val: Record<string, unknown>) => {
      mocks.opsRows.push(val);
      return [val];
    },
  };
  return {
    select: () => selectChain,
    insert: () => insertChain,
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
  } as unknown as NonNullable<Parameters<typeof placeCheckout>[1]>["database"];
}

describe("placeCheckout multi-branch Saga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.opsRows = [
      {
        id: "op-create-1",
        checkoutAttemptId: "attempt-1",
        reservedOrderId: "branch-order-1",
        type: "create",
        status: "intent",
        reference: "SO_CREATE:branch-order-1:1",
        salesOrderId: null,
        dispatchedAt: null,
        holdAccountedAt: null,
      },
      {
        id: "op-create-2",
        checkoutAttemptId: "attempt-1",
        reservedOrderId: "branch-order-2",
        type: "create",
        status: "intent",
        reference: "SO_CREATE:branch-order-2:2",
        salesOrderId: null,
        dispatchedAt: null,
        holdAccountedAt: null,
      },
    ];
    mocks.reserveCheckoutAttempt.mockResolvedValue({ attemptId: "attempt-1", created: true });
    mocks.readCheckoutAttemptProgress.mockResolvedValue({ state: "preparing", paymentState: "none", stockHoldState: "mirrored" });
    mocks.claimCheckoutPayment.mockResolvedValue({
      claimed: true,
      attemptId: "attempt-1",
      reference: "group-1",
      snapshot: makeMultiBranchSnapshot(),
      paymentStartedAt: new Date("2026-10-25T10:00:00Z"),
      expiresAt: new Date("2026-10-25T10:15:00Z"),
    });
    mocks.claimJubelioSalesOperationForDispatch.mockImplementation(async (_db, opId: string) => ({
      claimed: true,
      operation: { id: opId, status: "dispatched_unknown" },
    }));
    mocks.persistJubelioSalesOrderId.mockResolvedValue(true);
    mocks.markJubelioSalesOperationConfirmed.mockResolvedValue(true);
    mocks.markJubelioSalesOperationRejectedAfterClaim.mockResolvedValue(true);
    mocks.accountConfirmedAttemptBranchCreateHold.mockResolvedValue(undefined);
    mocks.recordCheckoutPaymentEvidence.mockResolvedValue(undefined);
    mocks.promoteCheckoutAttempt.mockResolvedValue({ attemptId: "attempt-1", orderId: "group-1" });
    mocks.finalizeRejectedCheckoutAttempt.mockResolvedValue(undefined);
  });

  it("dispatches 2 SOs, calls initializePayment once with group total, and promotes", async () => {
    mocks.readOwnedCheckoutAttempt
      .mockResolvedValueOnce({
        version: 2,
        requestKey: "b1200000-0000-4000-8000-000000000023",
        attemptId: "attempt-1",
        state: "preparing",
        orderId: null,
        paymentAvailable: false,
        redirectUrl: null,
        retryAllowed: false,
        failureCode: null,
        message: "Menyiapkan pesanan...",
        expiresAt: "2026-10-25T10:15:00.000Z",
      })
      .mockResolvedValueOnce({
        version: 2,
        requestKey: "b1200000-0000-4000-8000-000000000023",
        attemptId: "attempt-1",
        state: "promoted",
        orderId: "group-1",
        paymentAvailable: true,
        redirectUrl: "https://snap.example/pay",
        retryAllowed: false,
        failureCode: null,
        message: "Mengarahkan ke pembayaran...",
        expiresAt: "2026-10-25T10:15:00.000Z",
      });

    const createSalesOrder = vi
      .fn()
      .mockResolvedValueOnce({ salesOrderId: 501, order: {} })
      .mockResolvedValueOnce({ salesOrderId: 502, order: {} });
    const cancelSalesOrder = vi.fn();
    const initializePayment = vi.fn().mockResolvedValue({
      kind: "ready",
      token: "snap-tok",
      redirectUrl: "https://snap.example/pay",
    });

    const res = await placeCheckout(
      {
        attemptId: "attempt-1",
        clientId: "client-1",
        branchId: null,
        lifecycleVersion: 3,
        requestKey: "b1200000-0000-4000-8000-000000000023",
        fingerprint: "a".repeat(64),
        reservedOrderId: "group-1",
        snapshot: makeMultiBranchSnapshot(),
        paymentStartedAt: new Date("2026-10-25T10:00:00Z"),
        expiresAt: new Date("2026-10-25T10:15:00Z"),
        stockObservedAt: new Date("2026-10-25T09:55:00Z"),
        offerCandidate: null,
      },
      {
        database: makeFakeDb(),
        salesGateway: { createSalesOrder, cancelSalesOrder },
        initializePayment,
      }
    );

    expect(createSalesOrder).toHaveBeenCalledTimes(2);
    expect(cancelSalesOrder).not.toHaveBeenCalled();
    expect(initializePayment).toHaveBeenCalledTimes(1);
    expect(initializePayment).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "group-1",
        grossAmount: 353000,
      })
    );
    expect(res.state).toBe("promoted");
    expect(res.orderId).toBe("group-1");
  });

  it("compensates confirmed SO when another branch is rejected and never calls initializePayment", async () => {
    mocks.readOwnedCheckoutAttempt
      .mockResolvedValueOnce({
        version: 2,
        requestKey: "b1200000-0000-4000-8000-000000000023",
        attemptId: "attempt-1",
        state: "preparing",
        orderId: null,
        paymentAvailable: false,
        redirectUrl: null,
        retryAllowed: false,
        failureCode: null,
        message: "Menyiapkan pesanan...",
        expiresAt: "2026-10-25T10:15:00.000Z",
      })
      .mockResolvedValueOnce({
        version: 2,
        requestKey: "b1200000-0000-4000-8000-000000000023",
        attemptId: "attempt-1",
        state: "rejected",
        orderId: null,
        paymentAvailable: false,
        redirectUrl: null,
        retryAllowed: true,
        failureCode: "SALES_ORDER_REJECTED",
        message: "Pesanan belum dibuat.",
        expiresAt: "2026-10-25T10:15:00.000Z",
      });

    const createSalesOrder = vi
      .fn()
      .mockResolvedValueOnce({ salesOrderId: 501, order: {} })
      .mockRejectedValueOnce(
        new JubelioSalesGatewayError("Stok tidak cukup", {
          code: "REJECTED",
          httpStatus: 400,
          ambiguous: false,
          retryable: false,
        })
      );
    const cancelSalesOrder = vi.fn().mockResolvedValue({
      salesOrderId: 501,
      alreadyCanceled: false,
      order: {},
    });
    const initializePayment = vi.fn();

    const res = await placeCheckout(
      {
        attemptId: "attempt-1",
        clientId: "client-1",
        branchId: null,
        lifecycleVersion: 3,
        requestKey: "b1200000-0000-4000-8000-000000000023",
        fingerprint: "a".repeat(64),
        reservedOrderId: "group-1",
        snapshot: makeMultiBranchSnapshot(),
        paymentStartedAt: new Date("2026-10-25T10:00:00Z"),
        expiresAt: new Date("2026-10-25T10:15:00Z"),
        stockObservedAt: new Date("2026-10-25T09:55:00Z"),
        offerCandidate: null,
      },
      {
        database: makeFakeDb(),
        salesGateway: { createSalesOrder, cancelSalesOrder },
        initializePayment,
      }
    );

    expect(createSalesOrder).toHaveBeenCalledTimes(2);
    expect(cancelSalesOrder).toHaveBeenCalledTimes(1);
    expect(cancelSalesOrder).toHaveBeenCalledWith(
      expect.objectContaining({ salesOrderId: 501 })
    );
    expect(initializePayment).not.toHaveBeenCalled();
    expect(mocks.finalizeRejectedCheckoutAttempt).toHaveBeenCalledWith(
      { attemptId: "attempt-1", reason: "SALES_ORDER_REJECTED" },
      expect.anything()
    );
    expect(res.state).toBe("rejected");
  });
});
