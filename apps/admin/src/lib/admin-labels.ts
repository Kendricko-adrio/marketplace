/**
 * Satu sumber label tampilan Bahasa Indonesia untuk apps/admin.
 *
 * Modul murni tanpa ketergantungan DB, auth, atau Next API.
 */

export const ORDER_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending_payment: "Menunggu Pembayaran",
  processing: "Diproses",
  ready_for_pickup: "Siap Diambil",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  failed_payment: "Pembayaran Gagal",
};

export const PAYMENT_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: "Menunggu Pembayaran",
  paid: "Lunas",
  failed: "Gagal",
};

export const FULFILLMENT_METHOD_LABELS: Readonly<Record<string, string>> = {
  delivery: "Pengiriman",
  pickup: "Ambil di Toko",
};

export const GENDER_LABELS: Readonly<Record<string, string>> = {
  male: "Laki-laki",
  female: "Perempuan",
  other: "Lainnya",
};

export const ORDER_PICKUP_STEPS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "pending_payment", label: "Pesanan Dibuat" },
  { key: "processing", label: "Dibayar" },
  { key: "ready_for_pickup", label: "Siap Diambil" },
  { key: "completed", label: "Selesai" },
];

function lookupLabel(
  labels: Readonly<Record<string, string>>,
  value: string | null | undefined,
  emptyFallback: string
): string {
  if (typeof value !== "string") return emptyFallback;
  const key = value.trim();
  if (key === "") return emptyFallback;
  return labels[key] ?? key;
}

export function getOrderStatusLabel(status: string | null | undefined): string {
  return lookupLabel(ORDER_STATUS_LABELS, status, "Status belum tersedia");
}

export function getPaymentStatusLabel(
  status: string | null | undefined
): string {
  return lookupLabel(PAYMENT_STATUS_LABELS, status, "Status belum tersedia");
}

export function getFulfillmentMethodLabel(
  method: string | null | undefined
): string {
  return lookupLabel(FULFILLMENT_METHOD_LABELS, method, "—");
}

export function getGenderLabel(gender: string | null | undefined): string {
  return lookupLabel(GENDER_LABELS, gender, "—");
}
