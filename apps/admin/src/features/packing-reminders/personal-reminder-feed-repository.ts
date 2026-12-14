import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from "drizzle-orm";
import { db, packingReminderRecipients, branches } from "@/db";
import type { Policy } from "@marketplace/db/src/rbac/policy";
import {
  PACKING_REMINDER_KIND,
  resolvePackingAccess,
  type PackingScope,
} from "./packing-reminder-access";
import {
  PACKING_REMINDER_FEED_TYPE,
  isPackingReminderItem,
  type PackingReminderItem,
} from "./packing-reminder-feed-types";

// Tipe feed + guard client-safe dipunya modul murni; re-export agar
// konsumen existing (lib/notifications, tes) tidak berubah jalur impor.
export { PACKING_REMINDER_FEED_TYPE, isPackingReminderItem };
export type { PackingReminderItem };

// =========================================================
// Feed pribadi pengingat pengemasan (Fase 7 #6, scope C — AC4, AC6–AC8)
// =========================================================
// Pembacaan dan mutasi hasil pengingat pribadi milik PEMANGGIL saja.
// Kontrak visibilitas feed (status "done", count > 0, deleted_at null,
// cakupan asal masih tercakup akses terkini):
// - Hanya baris milik admin pemanggil — status baca/hapus dua admin satu
//   cabang tidak pernah saling memengaruhi (AC7).
// - Hasil nol (count = 0) tetap tersimpan sebagai bukti idempotensi job,
//   tetapi TIDAK pernah muncul di feed/badge (AC4).
// - Baris pending/skipped bukan pesan; deleted_at lunak menyembunyikan
//   tanpa menghapus bukti idempotensi harian.
// - Cakupan asal (scope_mode/scope_branch_id) harus tercakup cakupan
//   TERKINI dari resolvePackingAccess: akses yang menyempit (all → own,
//   cabang dipindah, grant dicabut) menyembunyikan pesan dan jumlah lama
//   tanpa membocorkannya (AC6).
//
// Status baca "baca" dan hapus bersifat pribadi per admin dan tidak pernah
// di-reset oleh retry job (pembaruan job bersyarat status pending).
//
// Pemanggilan wajib membawa identitas penerima bertipe; fungsi ini tidak
// bergantung pada route guard (otorisasi dekat data, maintainable-code §2).

export type PersonalReminderFeedDatabase = typeof db;

export type PackingReminderRecipientRow = typeof packingReminderRecipients.$inferSelect;

/**
 * Tipe feed untuk item pengingat pengemasan — berbeda dari notifikasi order
 * biasa: tidak ada orderId/branchId, dan angka adalah jumlah Branch Order
 * saat pemeriksaan (tetap, bukan jumlah daftar terkini).
 * (Definisi dipindah ke packing-reminder-feed-types.ts — modul murni
 * client-safe; lihat re-export di atas.)
 */

/** Item pengingat pengemasan pada feed notifikasi campuran. */
// (Lihat `PackingReminderItem` pada packing-reminder-feed-types.ts)

/**
 * Identitas penerima feed pribadi + cakupan pengingat TERKINI dari
 * `resolvePackingAccess`. `packingScope` null (hak hilang/validasi gagal)
 * membuat seluruh feed pengingat tidak terlihat — fail closed.
 */
export interface PersonalFeedViewer {
  adminId: string;
  packingScope: PackingScope | null;
}

/**
 * Bangun viewer feed dari Current Policy murni. Dipakai route list/poll/aksi
 * tunggal/massal — resolusi yang sama dengan pembentuk daftar penerima job,
 * sehingga job dan feed tidak pernah berbeda pola izin.
 */
export function personalFeedViewerFromPolicy(
  adminId: string,
  policy: Policy
): PersonalFeedViewer {
  return { adminId, packingScope: resolvePackingAccess(policy) };
}

/**
 * Murni: apakah cakupan asal hasil tersimpan masih tercakup cakupan terkini.
 * Current "all" meliputi semua asal; current "own" hanya asal "own" cabang
 * yang sama. Asal "all" pada current "own" TIDAK tercakup — penyempitan
 * akses tidak boleh membocorkan angka lama (AC6).
 */
export function packingScopeCovers(
  current: PackingScope,
  stored: { scopeMode: string; scopeBranchId: string | null }
): boolean {
  if (current.mode === "all") return true;
  return (
    stored.scopeMode === "own" &&
    stored.scopeBranchId === current.branchId
  );
}

/** Baris hasil + nama cabang hasil join (null bila cabang dihapus). */
type PackingReminderRowWithBranch = PackingReminderRecipientRow & {
  branchName: string | null;
};

/**
 * Murni: proyeksi baris hasil menjadi DTO feed. `checkedAt` null (tidak
 * seharusnya terjadi pada status done) fallback ke `createdAt` agar DTO
 * selalu bertipe.
 */
export function mapPackingReminderRow(
  row: PackingReminderRowWithBranch
): PackingReminderItem {
  const checkedAt = row.checkedAt ?? row.createdAt;
  const checkedAtIso = checkedAt.toISOString();
  return {
    id: row.id,
    type: PACKING_REMINDER_FEED_TYPE,
    dayKey: row.dayKey,
    // Visibilitas menjamin count > 0; ?? 0 hanya untuk totalitas tipe.
    count: row.count ?? 0,
    checkedAt: checkedAtIso,
    createdAt: checkedAtIso,
    updatedAt: row.updatedAt.toISOString(),
    scope:
      row.scopeMode === "own" && row.scopeBranchId
        ? { mode: "own", branchId: row.scopeBranchId }
        : { mode: "all" },
    scopeLabel:
      row.scopeMode === "own" ? (row.branchName ?? "—") : "Semua cabang",
    isRead: row.isRead,
    readAt: row.readAt?.toISOString() ?? null,
  };
}

export interface PersonalReminderFilters {
  isRead?: "all" | "read" | "unread";
  /** Watermark poll: hanya pesan dengan waktu pemeriksaan > since. */
  since?: Date;
}

/**
 * Predikat visibilitas lengkap (pemilik + done + count>0 + belum dihapus +
 * cakupan tercakup + filter baca/since). Null bila pemanggil tidak lagi
 * berhak atas pengingat sama sekali — fail closed, bukan daftar kosong yang
 * disamarkan dengan kegagalan.
 */
function visibleConditions(
  viewer: PersonalFeedViewer,
  filters: PersonalReminderFilters = {}
): SQL[] | null {
  const scope = viewer.packingScope;
  if (!scope) return null;

  // "done" adalah nilai status hasil tersimpan (paket schema scope B);
  // pending/skipped bukan pesan feed.
  const conditions: SQL[] = [
    eq(packingReminderRecipients.adminId, viewer.adminId),
    eq(packingReminderRecipients.kind, PACKING_REMINDER_KIND),
    eq(packingReminderRecipients.status, "done"),
    gt(packingReminderRecipients.count, 0),
    isNotNull(packingReminderRecipients.checkedAt),
    isNull(packingReminderRecipients.deletedAt),
  ];
  if (scope.mode === "own") {
    // Cakupan asal "all" tidak tercakup cakupan cabang terkini.
    conditions.push(
      eq(packingReminderRecipients.scopeMode, "own"),
      eq(packingReminderRecipients.scopeBranchId, scope.branchId)
    );
  }
  if (filters.isRead === "read") {
    conditions.push(eq(packingReminderRecipients.isRead, true));
  } else if (filters.isRead === "unread") {
    conditions.push(eq(packingReminderRecipients.isRead, false));
  }
  if (filters.since) {
    conditions.push(gt(packingReminderRecipients.checkedAt, filters.since));
  }
  return conditions;
}

/**
 * Daftar pesan pengingat pribadi pemanggil, terbaru dahulu dengan ID stabil
 * saat waktu sama — siap digabung dengan notifikasi order biasa SEBELUM
 * sorting/filter/pagination feed campuran.
 */
export async function readPersonalReminders(
  database: PersonalReminderFeedDatabase,
  viewer: PersonalFeedViewer,
  options: PersonalReminderFilters & { limit?: number } = {}
): Promise<PackingReminderItem[]> {
  const conditions = visibleConditions(viewer, options);
  if (!conditions) return [];

  const rows = await database
    .select({
      recipient: packingReminderRecipients,
      branchName: branches.name,
    })
    .from(packingReminderRecipients)
    .leftJoin(
      branches,
      eq(packingReminderRecipients.scopeBranchId, branches.id)
    )
    .where(and(...conditions))
    .orderBy(
      desc(packingReminderRecipients.checkedAt),
      asc(packingReminderRecipients.id)
    )
    .limit(options.limit ?? 20);

  return rows.map((row) =>
    mapPackingReminderRow({ ...row.recipient, branchName: row.branchName })
  );
}

/** Jumlah pesan pengingat pribadi dengan predikat yang sama dengan baca. */
export async function countPersonalReminders(
  database: PersonalReminderFeedDatabase,
  viewer: PersonalFeedViewer,
  filters: PersonalReminderFilters = {}
): Promise<number> {
  const conditions = visibleConditions(viewer, filters);
  if (!conditions) return 0;

  const rows = await database
    .select({ value: sql<number>`count(*)` })
    .from(packingReminderRecipients)
    .where(and(...conditions));

  return Number(rows[0]?.value ?? 0);
}

export type PersonalReminderAction = "read" | "delete";

/**
 * Aksi tunggal pesan pengingat pribadi: tandai dibaca atau hapus lunak.
 * Baris milik admin lain / di luar cakupan terkini / sudah dihapus memengaruhi
 * nol baris → false (pemanggil route memetakan 404 tanpa membocorkan
 * keberadaan). Menandai baris yang sudah dibaca tetap sukses (idempoten,
 * konsisten dengan markRead notifikasi order).
 */
export async function updatePersonalReminder(
  database: PersonalReminderFeedDatabase,
  viewer: PersonalFeedViewer,
  id: string,
  action: PersonalReminderAction
): Promise<boolean> {
  const conditions = visibleConditions(viewer);
  if (!conditions) return false;

  const now = new Date();
  if (action === "read") {
    const updated = await database
      .update(packingReminderRecipients)
      .set({ isRead: true, readAt: now, updatedAt: now })
      .where(and(eq(packingReminderRecipients.id, id), ...conditions))
      .returning({ id: packingReminderRecipients.id });
    return updated.length > 0;
  }

  const deleted = await database
    .update(packingReminderRecipients)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(packingReminderRecipients.id, id),
        ...conditions,
        isNull(packingReminderRecipients.deletedAt)
      )
    )
    .returning({ id: packingReminderRecipients.id });
  return deleted.length > 0;
}

/**
 * Tandai semua pesan pengingat pribadi pemanggil dibaca (dipakai aksi massal
 * dan buka lonceng). Hanya baris milik + terlihat pemanggil; status baca
 * admin lain tidak tersentuh.
 */
export async function markAllPersonalRemindersRead(
  database: PersonalReminderFeedDatabase,
  viewer: PersonalFeedViewer
): Promise<number> {
  const conditions = visibleConditions(viewer, { isRead: "unread" });
  if (!conditions) return 0;

  const now = new Date();
  const updated = await database
    .update(packingReminderRecipients)
    .set({ isRead: true, readAt: now, updatedAt: now })
    .where(and(...conditions))
    .returning({ id: packingReminderRecipients.id });
  return updated.length;
}

/**
 * Hapus lunak semua pesan pengingat pribadi yang sudah dibaca (aksi massal
 * "bersihkan dibaca"). Baris tetap sebagai bukti idempotensi job.
 */
export async function clearReadPersonalReminders(
  database: PersonalReminderFeedDatabase,
  viewer: PersonalFeedViewer
): Promise<number> {
  const conditions = visibleConditions(viewer, { isRead: "read" });
  if (!conditions) return 0;

  const now = new Date();
  const deleted = await database
    .update(packingReminderRecipients)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(...conditions, isNull(packingReminderRecipients.deletedAt)))
    .returning({ id: packingReminderRecipients.id });
  return deleted.length;
}
