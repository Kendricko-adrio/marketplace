import {
  getStatusTone,
  type StatusTone,
} from "@marketplace/ui/src/lib/status-presentation";

/**
 * Label status pesanan customer dalam Bahasa Indonesia (satu sumber untuk
 * halaman Riwayat Pesanan dan Detail Pesanan agar istilah tidak drift).
 */
export const ORDER_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending_payment: "Menunggu pembayaran",
  processing: "Pesanan diproses",
  ready_for_pickup: "Siap diambil",
  partially_completed: "Sebagian selesai",
  paid_blocked: "Menunggu verifikasi",
  completed: "Pesanan selesai",
  cancelled: "Pesanan dibatalkan",
  failed_payment: "Pembayaran gagal",
};

/** Status asing/kosong tidak pernah ditampilkan sebagai identifier mentah. */
export const UNKNOWN_ORDER_STATUS_LABEL = "Status pesanan belum tersedia";

export const ORDER_VERIFICATION_NOTE =
  "Pembayaran sudah diterima. Pesanan sedang diverifikasi tim kami, tidak perlu membayar ulang.";

export interface OrderStatusPresentation {
  label: string;
  tone: StatusTone;
  known: boolean;
}

export function resolveOrderStatusPresentation(
  status: string,
  options?: { blocked?: boolean }
): OrderStatusPresentation {
  if (options?.blocked) {
    return {
      label: ORDER_STATUS_LABELS.paid_blocked,
      tone: "progress",
      known: true,
    };
  }

  const label = ORDER_STATUS_LABELS[status];
  if (!label) {
    return {
      label: UNKNOWN_ORDER_STATUS_LABEL,
      tone: "neutral",
      known: false,
    };
  }

  const tone: StatusTone =
    status === "partially_completed"
      ? "info"
      : status === "paid_blocked"
        ? "progress"
        : getStatusTone("order", status);

  return { label, tone, known: true };
}

export interface BranchStatusInput {
  status: string;
  fulfillmentBlockedReason?: string | null;
}

/**
 * Menentukan apakah badge status per cabang perlu ditampilkan di card riwayat.
 *
 * - Single-branch: tidak perlu (sudah diwakili badge header).
 * - Multi-branch: tampil hanya bila status antar-cabang berbeda, atau bila
 *   status seragam cabang berbeda dari status ringkasan header (mis. header
 *   `processing` sementara semua cabang sudah `ready_for_pickup`).
 */
export function shouldShowBranchStatuses(
  orderStatus: string,
  branches: readonly BranchStatusInput[]
): boolean {
  if (branches.length < 2) return false;

  const effectiveStatuses = branches.map((branch) =>
    branch.fulfillmentBlockedReason ? "paid_blocked" : branch.status
  );
  const uniqueStatuses = new Set(effectiveStatuses);

  if (uniqueStatuses.size > 1) return true;
  const soleStatus = effectiveStatuses[0];
  return soleStatus !== orderStatus;
}

export function sliceBranchPreviewItems<T>(
  items: readonly T[],
  maxVisible = 2
): { visibleItems: T[]; hiddenItemCount: number } {
  const limit = Math.max(0, maxVisible);
  return {
    visibleItems: items.slice(0, limit),
    hiddenItemCount: Math.max(0, items.length - limit),
  };
}

export function formatOrderReference(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) return "";
  return `#${trimmed.slice(0, 8).toUpperCase()}`;
}

export function getFulfillmentMethodLabel(method: string): string {
  return method === "delivery" ? "Pengiriman" : "Ambil di cabang";
}

export function getOrderTotalItemCount(order: {
  items: ReadonlyArray<{ quantity: number }>;
  branches?: ReadonlyArray<{ itemCount: number }>;
}): number {
  if (order.items.length > 0) {
    return order.items.reduce((sum, item) => sum + item.quantity, 0);
  }
  if (order.branches && order.branches.length > 0) {
    return order.branches.reduce((sum, branch) => sum + branch.itemCount, 0);
  }
  return 0;
}

export function getOrderVerificationNote(order: {
  status: string;
  paymentStatus?: string;
  fulfillmentBlockedReason?: string | null;
}): string | null {
  const isBlocked =
    order.status === "paid_blocked" ||
    (order.paymentStatus === "paid" && Boolean(order.fulfillmentBlockedReason));
  return isBlocked ? ORDER_VERIFICATION_NOTE : null;
}
