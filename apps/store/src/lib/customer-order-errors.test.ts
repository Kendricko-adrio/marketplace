import { describe, expect, it } from "vitest";
import {
  CUSTOMER_BLOCKED_LABEL,
  formatCustomerPaymentFailureReason,
  sanitizeCustomerBlockedReason,
} from "./customer-order-errors";

describe("formatCustomerPaymentFailureReason", () => {
  it("returns null for empty or nullish input", () => {
    expect(formatCustomerPaymentFailureReason(null)).toBeNull();
    expect(formatCustomerPaymentFailureReason(undefined)).toBeNull();
    expect(formatCustomerPaymentFailureReason("   ")).toBeNull();
  });

  it("maps expiry and timeout internal messages to customer-friendly Indonesian", () => {
    expect(
      formatCustomerPaymentFailureReason(
        "Payment expired — order timed out (verified provider status)"
      )
    ).toBe("Batas waktu pembayaran telah berakhir.");
    expect(
      formatCustomerPaymentFailureReason(
        "Payment expired — order timed out (payment was never started)"
      )
    ).toBe("Batas waktu pembayaran telah berakhir.");
  });

  it("maps payment initialization rejection to customer-friendly Indonesian", () => {
    expect(
      formatCustomerPaymentFailureReason(
        "Payment initialization rejected by provider"
      )
    ).toBe("Pembayaran tidak dapat diproses. Silakan buat pesanan baru.");
  });

  it("hides internal Sales Order or vendor messages behind a safe fallback", () => {
    expect(
      formatCustomerPaymentFailureReason("Sales Order ditolak sebelum diterapkan.")
    ).toBe(
      "Pesanan tidak dapat diproses karena kendala ketersediaan atau pembayaran."
    );
    expect(
      formatCustomerPaymentFailureReason("Jubelio 500 internal error")
    ).toBe(
      "Pesanan tidak dapat diproses karena kendala ketersediaan atau pembayaran."
    );
  });
});

describe("sanitizeCustomerBlockedReason", () => {
  it("returns null when unblocked", () => {
    expect(sanitizeCustomerBlockedReason(null)).toBeNull();
    expect(sanitizeCustomerBlockedReason("")).toBeNull();
  });

  it("replaces internal block reason with a neutral customer label", () => {
    expect(
      sanitizeCustomerBlockedReason(
        "Paid after Redemption release; manual review required"
      )
    ).toBe(CUSTOMER_BLOCKED_LABEL);
  });
});
