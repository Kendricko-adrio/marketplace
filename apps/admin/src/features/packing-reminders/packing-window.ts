// =========================================================
// Domain murni batas hari WIB pengingat pengemasan (Fase 7 #6, scope A).
// Murni offset tetap +07:00 (tanpa DST): hasil tidak bergantung timezone
// host; `now` selalu eksplisit agar route dan test mengontrol jam.
//
// Kontrak worker job: panggil SEKALI per pemeriksaan dengan waktu server
// tepercaya. `runDue` false = jendela 08.00 WIB belum terbuka (jangan jalan,
// jangan kirim susulan hari lewat). `before` = batas EKSLUSIF
// `orders.createdAt` (00.00 WIB `dayKey`, tanpa batas bawah; bukan waktu
// lunas/updatedAt/umur 24 jam). `dayKey` = kunci tanggal hasil harian per
// admin (jenis + tanggalWib + adminId). Hitung pekerjaan via
// countPackingOrdersByBranch(tx, window.before) di transaksi repeatable read
// milik job. Route daftar/export menghitung `before` dari waktu request:
// bukan dari notifikasi maupun browser.
// =========================================================

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** Jam pemeriksaan harian, waktu dinding WIB (AC1: 08.00 Asia/Jakarta). */
export const PACKING_REMINDER_RUN_HOUR_WIB = 8;

export interface PackingWindow {
  /** Hari kalender WIB dari waktu acuan, "YYYY-MM-DD". */
  dayKey: string;
  /**
   * Batas eksklusif: pekerjaan dihitung bila `orders.createdAt < before`.
   * `before` adalah pukul 00.00 WIB pada `dayKey`.
   */
  before: Date;
  /**
   * True bila waktu acuan sudah masuk jendela pemeriksaan harian
   * (`now >= 08.00 WIB pada dayKey`). Pemeriksaan tepat 08.00 boleh berjalan.
   */
  runDue: boolean;
}

export function getPackingWindow(now: Date): PackingWindow {
  const dayKey = new Date(now.getTime() + WIB_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
  const dayStartMs = Date.parse(`${dayKey}T00:00:00+07:00`);
  return {
    dayKey,
    before: new Date(dayStartMs),
    runDue: now.getTime() >= dayStartMs + PACKING_REMINDER_RUN_HOUR_WIB * HOUR_MS,
  };
}

/**
 * Tujuan klik pesan pengingat (lonceng maupun histori): daftar Pesanan →
 * Delivery → Perlu dikerjakan → Siapkan barang dengan filter pengingat.
 * Kontrak untuk UI feed/lonceng (worker berikutnya).
 */
export const PACKING_REMINDER_LIST_URL =
  "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";
