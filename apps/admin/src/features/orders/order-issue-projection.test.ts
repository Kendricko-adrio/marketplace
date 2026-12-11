import { describe, expect, it } from "vitest";
import { projectOrderIssueSummary } from "./order-issue-projection";

describe("projectOrderIssueSummary", () => {
  it("treats a normal verified processing+paid delivery order as having no issues", () => {
    const result = projectOrderIssueSummary({
      paymentStatus: "paid",
      paymentFailureReason: null,
      fulfillmentBlockedReason: null,
      deliveryFailureCode: null,
      stockNeedsReview: false,
      salesManualReviewCount: 0,
      latestSalesError: null,
    });

    expect(result).toEqual({
      hasIssue: false,
      badges: [],
      primaryMessage: null,
    });
  });

  it("flags Jubelio sales manual_review with its lastError as primaryMessage", () => {
    const result = projectOrderIssueSummary({
      paymentStatus: "paid",
      paymentFailureReason: null,
      fulfillmentBlockedReason: null,
      deliveryFailureCode: null,
      stockNeedsReview: false,
      salesManualReviewCount: 1,
      latestSalesError: "Timeout saat konversi invoice Jubelio",
    });

    expect(result.hasIssue).toBe(true);
    expect(result.badges).toEqual([
      {
        kind: "sales_manual_review",
        label: "Kendala Jubelio",
        tone: "progress",
      },
    ]);
    expect(result.primaryMessage).toBe("Timeout saat konversi invoice Jubelio");
  });

  it("flags fulfillmentBlockedReason and preserves its message", () => {
    const result = projectOrderIssueSummary({
      paymentStatus: "paid",
      paymentFailureReason: null,
      fulfillmentBlockedReason: "Settlement Jubelio belum terverifikasi",
      deliveryFailureCode: null,
      stockNeedsReview: false,
      salesManualReviewCount: 0,
      latestSalesError: null,
    });

    expect(result.hasIssue).toBe(true);
    expect(result.badges).toEqual([
      {
        kind: "fulfillment_blocked",
        label: "Pemenuhan diblokir",
        tone: "progress",
      },
    ]);
    expect(result.primaryMessage).toBe("Settlement Jubelio belum terverifikasi");
  });

  it("flags stock manual review, payment failure, and delivery failure together with deterministic priority", () => {
    const result = projectOrderIssueSummary({
      paymentStatus: "failed",
      paymentFailureReason: "Kartu ditolak bank penerbit",
      fulfillmentBlockedReason: null,
      deliveryFailureCode: "physical_stock_unavailable",
      stockNeedsReview: true,
      salesManualReviewCount: 0,
      latestSalesError: null,
    });

    expect(result.hasIssue).toBe(true);
    expect(result.badges.map((b) => b.kind)).toEqual([
      "delivery_failed",
      "payment_failed",
      "stock_manual_review",
    ]);
    expect(result.badges[0].tone).toBe("error");
    expect(result.badges[1].tone).toBe("error");
    expect(result.badges[2].tone).toBe("progress");
    expect(result.primaryMessage).toBe("Kendala pengiriman: Stok tidak tersedia");
  });

  it("provides a safe fallback message when sales_manual_review has no lastError text", () => {
    const result = projectOrderIssueSummary({
      paymentStatus: "paid",
      paymentFailureReason: null,
      fulfillmentBlockedReason: null,
      deliveryFailureCode: null,
      stockNeedsReview: false,
      salesManualReviewCount: 2,
      latestSalesError: null,
    });

    expect(result.hasIssue).toBe(true);
    expect(result.primaryMessage).toBe(
      "Operasi transaksi Jubelio memerlukan pemeriksaan manual."
    );
  });
});
