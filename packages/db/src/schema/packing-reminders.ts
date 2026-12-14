import { pgTable, text, timestamp, integer, boolean, unique, index } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { users } from "./auth";

// =========================================================
// PACKING REMINDERS (Fase 7 #6 — pengingat pengemasan harian)
// =========================================================
// Hasil pemeriksaan pengemasan pribadi per admin, ditulis job harian
// (POST /api/cron/packing-reminders, 08.00 Asia/Jakarta). Tidak menempel pada
// tabel `notification` yang mewajibkan satu order + satu cabang: ringkasan HQ
// lintas cabang tidak punya order pemilik tunggal, dan status baca/hapus
// harus pribadi per admin.
//
// Dua tabel:
// - `packing_reminder_run`: satu baris per hari kalender WIB. `day_key`
//   UNIQUE mencegah dua worker membentuk daftar penerima berbeda untuk hari
//   yang sama; klaim atomik (insert + daftar penerima beku) terjadi dalam satu
//   transaksi. `window_before` membekukan batas eksklusif `orders.createdAt`
//   (00.00 WIB hari tersebut) sebagai bukti evaluasi.
// - `packing_reminder_recipient`: hasil per (kind, day_key, admin_id) dengan
//   kunci unik — paling banyak satu pesan per admin per hari (AC4/AC5).
//   `status` pending→done/skipped monoton; pembaruan bersyarat `status =
//   'pending'` membuat retry/dua worker tidak pernah me-reset status
//   baca/hapus atau menimpa angka lama. Hasil nol tetap disimpan (bukti
//   pemeriksaan selesai + idempotensi); keputusan TIDAK menampilkannya milik
//   feed. `deleted_at` lunak: menghapus dari tampilan tanpa menghilangkan
//   bukti idempotensi.

export const packingReminderRuns = pgTable(
  "packing_reminder_run",
  {
    id: text("id").primaryKey(),
    /** Hari kalender WIB "YYYY-MM-DD" dari getPackingWindow — kunci klaim. */
    dayKey: text("day_key").notNull().unique(),
    /** Batas eksklusif orders.createdAt (00.00 WIB dayKey) yang dibekukan saat klaim. */
    windowBefore: timestamp("window_before", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    /** Terisi saat seluruh penerima hari tersebut tuntas; pemicu berikutnya no-op. */
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
  // Tidak ada index tambahan: akses selalu lewat day_key yang sudah UNIQUE
  // (constraint kolom) — sekaligus menjadi target FK recipient.
);

export const packingReminderRecipients = pgTable(
  "packing_reminder_recipient",
  {
    /** Deterministik `packing-reminder:<dayKey>:<adminId>` — bukan UUID order. */
    id: text("id").primaryKey(),
    /** Jenis pengingat (selalu "packing" saat ini) — bagian kunci unik. */
    kind: text("kind").notNull().default("packing"),
    dayKey: text("day_key")
      .notNull()
      .references(() => packingReminderRuns.dayKey, { onDelete: "cascade" }),
    adminId: text("admin_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Cakupan server saat hasil disimpan: "all" | "own". */
    scopeMode: text("scope_mode").notNull(),
    /** Home Branch untuk scope own; null untuk all. */
    scopeBranchId: text("scope_branch_id"),
    /** pending → done | skipped (monoton; pembaruan bersyarat status pending). */
    status: text("status").notNull().default("pending"),
    /** Jumlah Branch Order saat pemeriksaan; null selama pending; 0 = hasil nol. */
    count: integer("count"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** Status baca pribadi — tidak dibagikan antar admin. */
    isRead: boolean("is_read").notNull().default(false),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Hapus lunak pribadi; baris tetap sebagai bukti idempotensi. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Kunci unik hasil harian: satu baris per (jenis, tanggalWib, adminId).
    unique("packing_reminder_recipient_identity_unique").on(t.kind, t.dayKey, t.adminId),
    // Jalur feed pribadi: daftar per admin diurut waktu pemeriksaan + status baca.
    index("idx_packing_reminder_recipient_admin_read_checked").on(
      t.adminId,
      t.isRead,
      t.checkedAt
    ),
  ]
);

export const packingReminderRecipientsRelations = relations(
  packingReminderRecipients,
  ({ one }) => ({
    admin: one(users, {
      fields: [packingReminderRecipients.adminId],
      references: [users.id],
    }),
    run: one(packingReminderRuns, {
      fields: [packingReminderRecipients.dayKey],
      references: [packingReminderRuns.dayKey],
    }),
  })
);

export type PackingReminderRun = typeof packingReminderRuns.$inferSelect;
export type NewPackingReminderRun = typeof packingReminderRuns.$inferInsert;
export type PackingReminderRecipient = typeof packingReminderRecipients.$inferSelect;
export type NewPackingReminderRecipient = typeof packingReminderRecipients.$inferInsert;
