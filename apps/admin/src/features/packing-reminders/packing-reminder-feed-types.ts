// =========================================================
// Tipe feed pengingat pengemasan (Fase 7 #6, scope C) — murni & client-safe
// =========================================================
// Modul ini TIDAK mengimpor apa pun saat runtime: dipakai komponen client
// (lonceng, halaman riwayat) untuk memilah union `NotificationListItem`.
// Narrowing union tidak bisa memakai perbandingan literal karena
// `OrderNotificationItem.type` bertipe `string` (nilai bebas dari emitter
// order), sehingga diperlukan type guard eksplisit.

/** Tipe feed untuk item pengingat pengemasan — tidak bertabrakan dengan
 * nilai `type` notifikasi order ("order_paid" | "order_failed" | ...). */
export const PACKING_REMINDER_FEED_TYPE = "packing_reminder";

/** Item pengingat pengemasan pada feed notifikasi campuran. */
export interface PackingReminderItem {
  /** Deterministik `packing-reminder:<dayKey>:<adminId>` — tidak bertabrakan dengan UUID notifikasi order. */
  id: string;
  type: typeof PACKING_REMINDER_FEED_TYPE;
  /** Hari kalender WIB pemeriksaan ("YYYY-MM-DD"). */
  dayKey: string;
  /** Jumlah Branch Order saat pemeriksaan — tetap pada pesan (AC9). */
  count: number;
  /** Waktu pemeriksaan aktual (ISO) — waktu tampil pesan. */
  checkedAt: string;
  /**
   * Stempel kanonik feed untuk sorting campuran dan watermark poll —
   * selalu sama dengan `checkedAt`: pesan efektif ada saat hasil disimpan,
   * bukan saat baris pending dibuat saat klaim.
   */
  createdAt: string;
  updatedAt: string;
  /** Cakupan asal hasil tersimpan. */
  scope: { mode: "all" } | { mode: "own"; branchId: string };
  /** "Semua cabang" / nama cabang / "—" bila cabang sudah tidak ada. */
  scopeLabel: string;
  isRead: boolean;
  readAt: string | null;
}

/**
 * Type guard union feed: `true` → item adalah pengingat pengemasan pribadi
 * (bukan notifikasi order). Parameter struktural minimal — modul tetap
 * bebas import runtime sehingga aman dipakai komponen client.
 */
export function isPackingReminderItem(
  item: { type: string }
): item is PackingReminderItem {
  return item.type === PACKING_REMINDER_FEED_TYPE;
}
