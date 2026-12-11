/**
 * Pemetaan pesan error/status internal order ke bahasa Indonesia yang aman
 * untuk customer (UI detail pesanan, API store, dan email).
 *
 * Nilai mentah di database (`paymentFailureReason`, `fulfillmentBlockedReason`)
 * tetap dipertahankan untuk kebutuhan operasional/admin, tetapi tidak pernah
 * ditampilkan langsung ke customer.
 */

export const CUSTOMER_BLOCKED_LABEL = "Sedang diverifikasi toko";

export function formatCustomerPaymentFailureReason(
  raw: string | null | undefined
): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.includes("expired") ||
    lower.includes("timed out") ||
    lower.includes("kedaluwarsa") ||
    lower.includes("batas waktu")
  ) {
    return "Batas waktu pembayaran telah berakhir.";
  }

  if (
    lower.includes("initialization rejected") ||
    lower.includes("payment initialization") ||
    lower.includes("payment rejected")
  ) {
    return "Pembayaran tidak dapat diproses. Silakan buat pesanan baru.";
  }

  return "Pesanan tidak dapat diproses karena kendala ketersediaan atau pembayaran.";
}

export function sanitizeCustomerBlockedReason(
  raw: string | null | undefined
): string | null {
  return raw?.trim() ? CUSTOMER_BLOCKED_LABEL : null;
}
