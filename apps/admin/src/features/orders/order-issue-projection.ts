export type OrderIssueKind =
  | "sales_manual_review"
  | "fulfillment_blocked"
  | "delivery_failed"
  | "payment_failed"
  | "stock_manual_review";

export interface OrderIssueBadge {
  kind: OrderIssueKind;
  label: string;
  tone: "progress" | "error";
}

export interface OrderIssueSummary {
  hasIssue: boolean;
  badges: OrderIssueBadge[];
  primaryMessage: string | null;
}

export interface OrderIssueProjectionInput {
  paymentStatus: string;
  paymentFailureReason: string | null;
  fulfillmentBlockedReason: string | null;
  deliveryFailureCode: string | null;
  stockNeedsReview: boolean;
  salesManualReviewCount: number;
  latestSalesError: string | null;
}

const DELIVERY_FAILURE_LABELS: Record<string, string> = {
  physical_stock_unavailable: "Stok tidak tersedia",
  damaged_goods: "Barang rusak",
  paid_service_limits_exceeded: "Batas layanan terlampaui",
};

/**
 * Memproyeksikan sinyal kendala dan ringkasan error 1 baris untuk satu pesanan.
 * Berbasis bukti nyata (tidak pernah menganggap order delivery processing+paid
 * normal sebagai kendala).
 */
export function projectOrderIssueSummary(
  input: OrderIssueProjectionInput
): OrderIssueSummary {
  const badges: OrderIssueBadge[] = [];
  let primaryMessage: string | null = null;

  if (input.salesManualReviewCount > 0) {
    badges.push({
      kind: "sales_manual_review",
      label: "Kendala Jubelio",
      tone: "progress",
    });
    primaryMessage =
      input.latestSalesError?.trim() ||
      "Operasi transaksi Jubelio memerlukan pemeriksaan manual.";
  }

  if (input.fulfillmentBlockedReason?.trim()) {
    badges.push({
      kind: "fulfillment_blocked",
      label: "Pemenuhan diblokir",
      tone: "progress",
    });
    if (!primaryMessage) {
      primaryMessage = input.fulfillmentBlockedReason.trim();
    }
  }

  if (input.deliveryFailureCode?.trim()) {
    badges.push({
      kind: "delivery_failed",
      label: "Kendala pengiriman",
      tone: "error",
    });
    if (!primaryMessage) {
      const reasonLabel =
        DELIVERY_FAILURE_LABELS[input.deliveryFailureCode] ??
        input.deliveryFailureCode;
      primaryMessage = `Kendala pengiriman: ${reasonLabel}`;
    }
  }

  if (
    input.paymentStatus === "failed" ||
    Boolean(input.paymentFailureReason?.trim())
  ) {
    badges.push({
      kind: "payment_failed",
      label: "Pembayaran gagal",
      tone: "error",
    });
    if (!primaryMessage) {
      primaryMessage =
        input.paymentFailureReason?.trim() || "Pembayaran gagal diproses.";
    }
  }

  if (input.stockNeedsReview) {
    badges.push({
      kind: "stock_manual_review",
      label: "Review stok",
      tone: "progress",
    });
    if (!primaryMessage) {
      primaryMessage = "Operasi stok Jubelio memerlukan pemeriksaan ulang.";
    }
  }

  return {
    hasIssue: badges.length > 0,
    badges,
    primaryMessage,
  };
}
