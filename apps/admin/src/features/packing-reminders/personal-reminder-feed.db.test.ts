import dotenv from "dotenv";
import path from "node:path";
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../../../.env"), quiet: true });
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@marketplace/db/src/schema";
import {
  countPersonalReminders,
  readPersonalReminders,
  updatePersonalReminder,
  markAllPersonalRemindersRead,
  clearReadPersonalReminders,
  type PersonalFeedViewer,
} from "./personal-reminder-feed-repository";
import {
  getUnreadCount,
  listNotifications,
  markAllRead,
  clearReadNotifications,
  markRead,
  deleteNotification,
} from "@/lib/notifications";

// =========================================================
// Feed pribadi pengingat pengemasan (Fase 7 #6, scope C — AC4, AC6–AC9)
// PostgreSQL disposable `marketplace_discounts_test_*`.
// =========================================================
// DB disposable tidak tersedia → skip (skip ≠ pass); non-disposable → tolak.
// Hari fixture memakai literal 2027-01-* yang tidak dipakai file DB lain
// (packing-reminders.db.test.ts memakai 2026-12-*) sehingga aman berjalan
// paralel tanpa saling menghapus baris fixture hari yang sama.
//
// Independensi antar-test (keputusan review): baris NOTIFIKASI dan RECIPIENT
// prefix di-RESET ke matriks baseline pada beforeEach — setiap test mulai
// dari keadaan identik, tidak bergantung urutan maupun asersi test lain.
// Aksi massal menghapus keras notifikasi (perilaku kontrak), sehingga test
// berikutnya tidak boleh memulihkan state lewat UPDATE atas baris yang sudah
// tidak ada. Entitas statis (client, cabang, role, user, run, order) dibuat
// sekali di beforeAll dan idempoten (ON CONFLICT DO NOTHING) untuk rerun.
// Cakupan cabang prefix unik membuat aseri own-branch eksak; cakupan all
// (HQ) memakai DELTA viewer-vs-tanpa-viewer karena DB disposable dibagi
// dengan file lain yang notifikasinya ikut terbaca pada scope all.

const url = process.env.DATABASE_URL ?? "";
const enabled =
  !!url && /^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(new URL(url).pathname.slice(1));
if (url && !enabled) {
  throw new Error("personal-reminder-feed DB tests refuse non-disposable databases");
}

const pool = enabled ? new Pool({ connectionString: url, max: 4 }) : null;
const testDb = pool ? drizzle(pool, { schema }) : null;

const PREFIX = `pkgrmdfeed-${crypto.randomUUID().slice(0, 8)}`;
const BRANCH_JKT = `${PREFIX}-b-jkt`;
const BRANCH_BDG = `${PREFIX}-b-bdg`;
const CLIENT_ID = `${PREFIX}-client`;
/** Role TANPA grant orders/notifications — user fixture bukan kandidat penerima job. */
const ROLE_NONE = `${PREFIX}-role-none`;

const HQ_USER = `${PREFIX}-u-hq`;
const JKT_A = `${PREFIX}-u-jkta`;
const JKT_B = `${PREFIX}-u-jktb`;

// Hari fixture literal — unik untuk file ini (lihat header).
const DAY_11 = "2027-01-11";
const DAY_12 = "2027-01-12";
const DAY_13 = "2027-01-13";
const DAYS = [DAY_11, DAY_12, DAY_13];

const REM_HQ_12 = `packing-reminder:${DAY_12}:${HQ_USER}`;
const REM_HQ_11 = `packing-reminder:${DAY_11}:${HQ_USER}`;
const REM_A_12 = `packing-reminder:${DAY_12}:${JKT_A}`;
const REM_A_11_ZERO = `packing-reminder:${DAY_11}:${JKT_A}`;
const REM_A_13_DELETED = `packing-reminder:${DAY_13}:${JKT_A}`;
const REM_B_12 = `packing-reminder:${DAY_12}:${JKT_B}`;
const REM_B_11_PENDING = `packing-reminder:${DAY_11}:${JKT_B}`;

/** Stempel pemeriksaan fixture (08.00 WIB dan sekitarnya). */
const T_12_CHECK = new Date("2027-01-12T01:00:00.000Z");
const T_11_CHECK = new Date("2027-01-11T01:00:00.000Z");
const T_13_CHECK = new Date("2027-01-13T01:00:00.000Z");

// Baseline notifikasi order (dibuat ulang oleh beforeEach):
// - n-tie  01.00 WIB belum dibaca  (berbagi timestamp dengan REM_A_12)
// - n-new  02.00 WIB belum dibaca
// - n-old  00.30 WIB SUDAH dibaca
// - n-bdg  03.00 WIB belum dibaca  (cabang Bandung — di luar scope JKT)
const N_TIE = `${PREFIX}-n-tie`;
const N_NEW = `${PREFIX}-n-new`;
const N_OLD = `${PREFIX}-n-old`;
const N_BDG = `${PREFIX}-n-bdg`;
const NOTIFICATION_BASELINE: Array<{
  id: string;
  branchId: string;
  createdAt: string;
  isRead: boolean;
}> = [
  { id: N_TIE, branchId: BRANCH_JKT, createdAt: "2027-01-12T01:00:00.000Z", isRead: false },
  { id: N_NEW, branchId: BRANCH_JKT, createdAt: "2027-01-12T02:00:00.000Z", isRead: false },
  { id: N_OLD, branchId: BRANCH_JKT, createdAt: "2027-01-12T00:30:00.000Z", isRead: true },
  { id: N_BDG, branchId: BRANCH_BDG, createdAt: "2027-01-12T03:00:00.000Z", isRead: false },
];

const VIEWER_HQ: PersonalFeedViewer = { adminId: HQ_USER, packingScope: { mode: "all" } };
const VIEWER_A: PersonalFeedViewer = {
  adminId: JKT_A,
  packingScope: { mode: "own", branchId: BRANCH_JKT },
};
const VIEWER_B: PersonalFeedViewer = {
  adminId: JKT_B,
  packingScope: { mode: "own", branchId: BRANCH_JKT },
};

type RecipientProbe = {
  is_read: boolean;
  deleted_at: Date | null;
};

async function probeRecipient(dayKey: string, adminId: string): Promise<RecipientProbe | null> {
  const result = await pool!.query<RecipientProbe>(
    `SELECT is_read, deleted_at FROM packing_reminder_recipient
     WHERE day_key = $1 AND admin_id = $2`,
    [dayKey, adminId]
  );
  return result.rows[0] ?? null;
}

async function insertRun(dayKey: string): Promise<void> {
  await pool!.query(
    `INSERT INTO packing_reminder_run (id, day_key, window_before, claimed_at, created_at, updated_at)
     VALUES ($1, $2, $3, $3, $3, $3)`,
    [`packing-reminder:${dayKey}`, dayKey, new Date(`${dayKey}T00:00:00.000Z`)]
  );
}

async function insertRecipient(input: {
  id: string;
  dayKey: string;
  adminId: string;
  scopeMode: "all" | "own";
  scopeBranchId: string | null;
  status: "done" | "pending" | "skipped";
  count: number | null;
  checkedAt: Date | null;
  /**
   * Waktu klaim baris (created_at/updated_at dasar) — WAJIB untuk baris
   * pending yang belum punya checkedAt: kolom created_at NOT NULL.
   */
  createdAt?: Date;
  isRead?: boolean;
  deletedAt?: Date | null;
}): Promise<void> {
  const createdAt =
    input.createdAt ?? input.checkedAt ?? new Date(`${input.dayKey}T00:55:00.000Z`);
  await pool!.query(
    `INSERT INTO packing_reminder_recipient
       (id, kind, day_key, admin_id, scope_mode, scope_branch_id, status, count,
        checked_at, is_read, read_at, deleted_at, created_at, updated_at)
     VALUES ($1, 'packing', $2, $3, $4, $5, $6, $7, $8::timestamptz, $9,
        CASE WHEN $9 THEN $8::timestamptz ELSE NULL END, $10, $11::timestamptz,
        COALESCE($8::timestamptz, $11::timestamptz))`,
    [
      input.id,
      input.dayKey,
      input.adminId,
      input.scopeMode,
      input.scopeBranchId,
      input.status,
      input.count,
      input.checkedAt,
      input.isRead ?? false,
      input.deletedAt ?? null,
      createdAt,
    ]
  );
}

/** Baris order (FK target notifikasi) — idempoten untuk rerun/reset. */
async function ensureOrder(notifId: string, branchId: string): Promise<void> {
  await pool!.query(
    `INSERT INTO orders (id, user_id, branch_id, status, payment_status, fulfillment_method,
       pickup_code, contact_phone, contact_email, subtotal, total, order_communication_version)
     VALUES ($1, $2, $3, 'processing', 'paid', 'delivery', NULL, '081111111111', $4, 200000, 215000, 1)
     ON CONFLICT (id) DO NOTHING`,
    [`${PREFIX}-ord-${notifId}`, CLIENT_ID, branchId, `${PREFIX}@example.test`]
  );
}

async function insertNotificationRow(input: {
  id: string;
  branchId: string;
  createdAt: string;
  isRead: boolean;
}): Promise<void> {
  await pool!.query(
    `INSERT INTO notification (id, type, order_id, branch_id, title, message, is_read, created_at, updated_at)
     VALUES ($1, 'order_paid', $2, $3, $4, $5, $6, $7, $7)`,
    [
      input.id,
      `${PREFIX}-ord-${input.id}`,
      input.branchId,
      `Order ${input.id}`,
      `Order #${input.id} sudah dibayar dan siap disiapkan untuk pengiriman.`,
      input.isRead,
      input.createdAt,
    ]
  );
}

async function insertOrderNotification(input: {
  id: string;
  branchId: string;
  createdAt: string;
  isRead: boolean;
}): Promise<void> {
  await ensureOrder(input.id, input.branchId);
  await insertNotificationRow(input);
}

// Matriks baseline recipient (dibuat ulang oleh beforeEach):
// - HQ: dua hasil positif (hari 12 belum dibaca, hari 11 sudah dibaca)
// - JKT_A: hasil positif, hasil NOL, hasil TERHAPUS (lunak)
// - JKT_B: hasil positif sudah dibaca, baris PENDING (bukan pesan)
async function insertRecipientBaseline(): Promise<void> {
  await insertRecipient({
    id: REM_HQ_12, dayKey: DAY_12, adminId: HQ_USER,
    scopeMode: "all", scopeBranchId: null, status: "done", count: 5,
    checkedAt: T_12_CHECK,
  });
  await insertRecipient({
    id: REM_HQ_11, dayKey: DAY_11, adminId: HQ_USER,
    scopeMode: "all", scopeBranchId: null, status: "done", count: 1,
    checkedAt: T_11_CHECK, isRead: true,
  });
  await insertRecipient({
    id: REM_A_12, dayKey: DAY_12, adminId: JKT_A,
    scopeMode: "own", scopeBranchId: BRANCH_JKT, status: "done", count: 3,
    checkedAt: T_12_CHECK,
  });
  await insertRecipient({
    id: REM_A_11_ZERO, dayKey: DAY_11, adminId: JKT_A,
    scopeMode: "own", scopeBranchId: BRANCH_JKT, status: "done", count: 0,
    checkedAt: T_11_CHECK,
  });
  await insertRecipient({
    id: REM_A_13_DELETED, dayKey: DAY_13, adminId: JKT_A,
    scopeMode: "own", scopeBranchId: BRANCH_JKT, status: "done", count: 4,
    checkedAt: T_13_CHECK, deletedAt: T_13_CHECK,
  });
  await insertRecipient({
    id: REM_B_12, dayKey: DAY_12, adminId: JKT_B,
    scopeMode: "own", scopeBranchId: BRANCH_JKT, status: "done", count: 2,
    checkedAt: T_12_CHECK, isRead: true,
  });
  await insertRecipient({
    id: REM_B_11_PENDING, dayKey: DAY_11, adminId: JKT_B,
    scopeMode: "own", scopeBranchId: BRANCH_JKT, status: "pending", count: null,
    checkedAt: null,
    // Baris pending dibuat saat klaim — created_at NOT NULL, bukan NULL
    // seperti checkedAt yang memang belum terisi.
    createdAt: new Date("2027-01-11T00:55:00.000Z"),
  });
}

/** Reset baseline per test: setiap test mulai dari matriks identik. */
async function resetFeedFixtures(): Promise<void> {
  if (!pool) return;
  await pool.query(`DELETE FROM packing_reminder_recipient WHERE admin_id LIKE $1`, [
    `${PREFIX}%`,
  ]);
  await insertRecipientBaseline();

  await pool.query(`DELETE FROM notification WHERE id LIKE $1`, [`${PREFIX}%`]);
  for (const notif of NOTIFICATION_BASELINE) {
    await insertNotificationRow(notif);
  }
}

describe.skipIf(!enabled)("personal reminder feed (PostgreSQL)", () => {
  beforeAll(async () => {
    if (!pool) return;

    // Rerun-safe: bersihkan sisa run sebelumnya milik prefix ini.
    await pool.query(`DELETE FROM packing_reminder_recipient WHERE admin_id LIKE $1`, [
      `${PREFIX}%`,
    ]);
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = ANY($1)`, [DAYS]);
    await pool.query(`DELETE FROM notification WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM orders WHERE id LIKE $1`, [`${PREFIX}%`]);

    await pool.query(
      `INSERT INTO client (id, name, email) VALUES ($1, $2, $3)`,
      [CLIENT_ID, `Customer Feed ${PREFIX}`, `${PREFIX}-client@example.test`]
    );
    await pool.query(
      `INSERT INTO branch (id, name, code, city, address)
       VALUES ($1, 'Jakarta Pusat', $3, 'Jakarta', 'Jl. Jkt'),
              ($2, 'Bandung', $4, 'Bandung', 'Jl. Bdg')`,
      [BRANCH_JKT, BRANCH_BDG, `${PREFIX}-JKT`, `${PREFIX}-BDG`]
    );
    await pool.query(
      `INSERT INTO admin_role (id, name, is_system, version) VALUES ($1, $2, false, 1)`,
      [ROLE_NONE, `Feed NoGrant ${PREFIX}`]
    );
    // User fixture sengaja TIDAK diberi grant orders:view × notifications:view:
    // viewer feed pada test ini adalah input bertipe (kontrak repository),
    // dan tanpa irisan grant user ini tidak pernah menjadi kandidat
    // penerima job harian — file packing-reminders.db.test.ts yang berjalan
    // paralel pada DB disposable yang sama tidak saling menulis baris.
    for (const [userId, branchId] of [
      [HQ_USER, null],
      [JKT_A, BRANCH_JKT],
      [JKT_B, BRANCH_JKT],
    ] as const) {
      await pool.query(
        `INSERT INTO "user" (id, name, username, display_username, email, email_verified, role_id, branch_id, is_active, must_reset_password)
         VALUES ($1, $2, $3, $3, $4, true, $5, $6, true, false)`,
        [userId, `Admin ${userId}`, `${userId}-name`, `${userId}@example.test`, ROLE_NONE, branchId]
      );
    }

    await insertRun(DAY_11);
    await insertRun(DAY_12);
    await insertRun(DAY_13);

    // Order dibuat sekali (idempoten); baris notifikasi dibuat ulang oleh
    // beforeEach karena aksi massal menghapusnya secara keras.
    for (const notif of NOTIFICATION_BASELINE) {
      await ensureOrder(notif.id, notif.branchId);
    }
  });

  beforeEach(async () => {
    await resetFeedFixtures();
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DELETE FROM notification WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM orders WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM packing_reminder_recipient WHERE admin_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = ANY($1)`, [DAYS]);
    await pool.query(`DELETE FROM admin_role_grant WHERE role_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM "user" WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM admin_role WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM branch WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM client WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.end();
  });

  it("AC4/AC6: hanya baris milik sendiri, done, count>0, belum dihapus, dan tercakup cakupan terkini", async () => {
    // JKT_A: hanya hasil positif hari 12. Nol (hari 11) dan terhapus (hari 13)
    // tidak pernah tampil; baris JKT_B/HQ bukan miliknya.
    const ownA = await readPersonalReminders(testDb!, VIEWER_A, {});
    expect(ownA.map((item) => item.id)).toEqual([REM_A_12]);
    expect(ownA[0].count).toBe(3);
    expect(ownA[0].scopeLabel).toBe("Jakarta Pusat");
    expect(ownA[0].isRead).toBe(false);

    // JKT_B: hasil positif sendiri (sudah dibaca); pending bukan pesan.
    const ownB = await readPersonalReminders(testDb!, VIEWER_B, {});
    expect(ownB.map((item) => item.id)).toEqual([REM_B_12]);
    expect(ownB[0].isRead).toBe(true);

    // HQ: dua hasil positif terbaru dahulu — cakupan "Semua cabang".
    const ownHq = await readPersonalReminders(testDb!, VIEWER_HQ, {});
    expect(ownHq.map((item) => item.id)).toEqual([REM_HQ_12, REM_HQ_11]);
    expect(ownHq[0].scopeLabel).toBe("Semua cabang");
  });

  it("AC6: akses yang menyempit/dicabut menyembunyikan tanpa membocorkan angka asal", async () => {
    // Grant hilang → packingScope null → feed pribadi tertutup (fail closed).
    const noAccess: PersonalFeedViewer = { adminId: JKT_A, packingScope: null };
    expect(await readPersonalReminders(testDb!, noAccess, {})).toEqual([]);

    // HQ dipindahkan ke cabang Jakarta: ringkasan asal "all" tidak tercakup
    // cakupan own — tidak boleh bocor sebagai angka cabang.
    const narrowed: PersonalFeedViewer = {
      adminId: HQ_USER,
      packingScope: { mode: "own", branchId: BRANCH_JKT },
    };
    expect(await readPersonalReminders(testDb!, narrowed, {})).toEqual([]);

    // JKT_A dipindahkan ke Bandung: hasil asal Jakarta tidak terlihat.
    const moved: PersonalFeedViewer = {
      adminId: JKT_A,
      packingScope: { mode: "own", branchId: BRANCH_BDG },
    };
    expect(await readPersonalReminders(testDb!, moved, {})).toEqual([]);
    expect(await countPersonalReminders(testDb!, moved, {})).toBe(0);
  });

  it("AC4: badge menghitung PESAN belum dibaca, bukan jumlah pekerjaan", async () => {
    // Cakupan cabang prefix unik → eksak: 2 notifikasi belum dibaca
    // (n-tie + n-new; n-bdg di luar scope) + 1 pesan pengingat berisi 3
    // pekerjaan = 3. Satu pengingat menambah satu, bukan tiga.
    const unread = await getUnreadCount(
      { mode: "own", branchId: BRANCH_JKT },
      VIEWER_A,
      testDb!
    );
    expect(unread).toBe(3);

    // Cakupan all memakai DELTA karena DB disposable dibagi file lain:
    // pesan pengingat pribadi menambah TEPAT SATU di atas baseline notifikasi
    // order (baseline bisa berubah oleh file paralel — delta tetap eksak).
    const orderOnly = await getUnreadCount({ mode: "all" }, null, testDb!);
    const withReminder = await getUnreadCount({ mode: "all" }, VIEWER_HQ, testDb!);
    expect(withReminder - orderOnly).toBe(1);
  });

  it("AC7: baca/hapus tunggal hanya milik pemanggil — admin satu cabang tidak saling memengaruhi", async () => {
    // JKT_B mencoba menandai pesan JKT_A (ID feed diketahui): nol baris.
    const foreignRead = await updatePersonalReminder(testDb!, VIEWER_B, REM_A_12, "read");
    expect(foreignRead).toBe(false);
    expect((await probeRecipient(DAY_12, JKT_A))!.is_read).toBe(false);

    // JKT_A menandai miliknya sendiri.
    const ownRead = await updatePersonalReminder(testDb!, VIEWER_A, REM_A_12, "read");
    expect(ownRead).toBe(true);
    expect((await probeRecipient(DAY_12, JKT_A))!.is_read).toBe(true);
    // Idempoten: menandai baris yang sudah dibaca tetap sukses.
    expect(await updatePersonalReminder(testDb!, VIEWER_A, REM_A_12, "read")).toBe(true);

    // JKT_B menghapus miliknya (lunak): baris tetap sebagai bukti idempotensi.
    const ownDelete = await updatePersonalReminder(testDb!, VIEWER_B, REM_B_12, "delete");
    expect(ownDelete).toBe(true);
    const probeB = await probeRecipient(DAY_12, JKT_B);
    expect(probeB!.deleted_at).not.toBeNull();
    expect(await readPersonalReminders(testDb!, VIEWER_B, {})).toEqual([]);
    // Hapus kedua kali → tidak ada baris yang cocok.
    expect(await updatePersonalReminder(testDb!, VIEWER_B, REM_B_12, "delete")).toBe(false);

    // Status baca JKT_A tidak tersentuh oleh hapus JKT_B.
    expect((await probeRecipient(DAY_12, JKT_A))!.is_read).toBe(true);
  });

  it("AC7: mark-all-read pribadi per admin; clear-all-read hanya yang sudah dibaca", async () => {
    // HQ: hanya REM_HQ_12 yang belum dibaca (REM_HQ_11 baseline sudah dibaca).
    const hqUpdated = await markAllPersonalRemindersRead(testDb!, VIEWER_HQ);
    expect(hqUpdated).toBe(1);
    expect((await probeRecipient(DAY_12, HQ_USER))!.is_read).toBe(true);
    // Baris JKT_A (admin lain, cabang sama pada scope all HQ) tidak tersentuh.
    expect((await probeRecipient(DAY_12, JKT_A))!.is_read).toBe(false);

    // Clear-read HQ: dua baris HQ yang kini sudah dibaca dihapus lunak
    // (hari 11 baseline + hari 12 yang baru ditandai).
    const hqCleared = await clearReadPersonalReminders(testDb!, VIEWER_HQ);
    expect(hqCleared).toBe(2);
    const hq12 = await probeRecipient(DAY_12, HQ_USER);
    expect(hq12!.deleted_at).not.toBeNull();
    const hq11 = await probeRecipient(DAY_11, HQ_USER);
    expect(hq11!.deleted_at).not.toBeNull();
    expect(await readPersonalReminders(testDb!, VIEWER_HQ, {})).toEqual([]);
  });

  it("AC7: aksi massal library menggabungkan kedua jenis dengan isolasi pemanggil", async () => {
    // markAllRead JKT_A: notifikasi order belum dibaca di cabang Jakarta ada
    // dua (n-tie, n-new) + pengingat pribadi 1 = 3.
    const updatedA = await markAllRead(
      { mode: "own", branchId: BRANCH_JKT },
      VIEWER_A,
      testDb!
    );
    expect(updatedA).toBe(3);
    expect((await probeRecipient(DAY_12, JKT_A))!.is_read).toBe(true);

    // clearReadNotifications JKT_A: TIGA notifikasi sudah-dibaca (n-tie dan
    // n-new baru saja ditandai + n-old baseline) dihapus keras, plus SATU
    // pengingat pribadi yang sudah dibaca dihapus lunak = 4. Baris BDG
    // (belum dibaca) dan milik admin lain tidak tersentuh.
    const clearedA = await clearReadNotifications(
      { mode: "own", branchId: BRANCH_JKT },
      VIEWER_A,
      testDb!
    );
    expect(clearedA).toBe(4);
    expect(await readPersonalReminders(testDb!, VIEWER_A, {})).toEqual([]);
    // n-bdg belum dibaca → tidak ikut dibersihkan.
    const bdgRow = await pool!.query(`SELECT is_read FROM notification WHERE id = $1`, [N_BDG]);
    expect(bdgRow.rows[0].is_read).toBe(false);
  });

  it("AC8: feed campuran terurut terbaru dengan ID stabil saat timestamp sama; pagination tanpa hilang/berganda", async () => {
    const scope = { mode: "own", branchId: BRANCH_JKT } as const;

    // Halaman 1 (limit 2): n-new (02.00) lalu pasangan tie 01.00 — urutan
    // ID codepoint menempatkan "packing-reminder:..." sebelum
    // "pkgrmdfeed-...-n-tie" ('a' < 'k' pada karakter kedua).
    const page1 = await listNotifications(scope, { page: 1, limit: 2, viewer: VIEWER_A }, testDb!);
    expect(page1.items.map((item) => item.id)).toEqual([N_NEW, REM_A_12]);
    expect(page1.total).toBe(4);

    // Halaman 2: notifikasi tie lalu notifikasi lama (00.30) — tidak ada yang
    // hilang atau tampil dua kali.
    const page2 = await listNotifications(scope, { page: 2, limit: 2, viewer: VIEWER_A }, testDb!);
    expect(page2.items.map((item) => item.id)).toEqual([N_TIE, N_OLD]);

    // Notifikasi BDG tidak pernah masuk scope cabang Jakarta.
    const allIds = [...page1.items, ...page2.items].map((item) => item.id);
    expect(allIds).not.toContain(N_BDG);

    // Filter belum dibaca mencakup kedua jenis sebelum pagination.
    const unreadList = await listNotifications(
      scope,
      { isRead: "unread", page: 1, limit: 10, viewer: VIEWER_A },
      testDb!
    );
    expect(unreadList.items.map((item) => item.id)).toEqual([N_NEW, REM_A_12, N_TIE]);
    expect(unreadList.total).toBe(3);
  });

  it("AC8: catch-up watermark menjaring pengingat yang tersimpan selama sesi berjalan", async () => {
    const scope = { mode: "own", branchId: BRANCH_JKT } as const;
    const since = new Date("2027-01-12T00:45:00.000Z");

    const caughtUp = await listNotifications(
      scope,
      { since, page: 1, limit: 20, viewer: VIEWER_A },
      testDb!
    );
    // Semua item dengan stempel feed > watermark: n-new, pengingat, n-tie —
    // n-old (00.30) tidak dikirim ulang.
    expect(caughtUp.items.map((item) => item.id)).toEqual([N_NEW, REM_A_12, N_TIE]);
  });

  it("AC9: aksi tunggal library memilah jenis item di server (order vs pengingat)", async () => {
    const scope = { mode: "own", branchId: BRANCH_JKT } as const;

    // ID pengingat tidak pernah ada di tabel notification → jatuh ke mutasi
    // pengingat milik pemanggil.
    const marked = await markRead(REM_A_12, scope, VIEWER_A, testDb!);
    expect(marked).toBe(true);
    expect((await probeRecipient(DAY_12, JKT_A))!.is_read).toBe(true);

    // Notifikasi biasa tetap berperilaku seperti sebelumnya (hard delete).
    const deletedOrderNotif = await deleteNotification(N_OLD, scope, VIEWER_A, testDb!);
    expect(deletedOrderNotif).toBe(true);
    const remaining = await pool!.query(
      `SELECT count(*)::int AS value FROM notification WHERE id = $1`,
      [N_OLD]
    );
    expect(remaining.rows[0].value).toBe(0);

    // ID asing tidak memengaruhi baris siapa pun: 404 semantik di route.
    expect(await deleteNotification("does-not-exist", scope, VIEWER_A, testDb!)).toBe(false);
  });

  it("AC8: >20 entri ber-timestamp identik — pagination histori lengkap, stabil, tanpa hilang/berganda", async () => {
    // Jendela catch-up poll terbatas (kontrak lama); snapshot otoritatif
    // menutup celahnya di lonceng. Di seam daftar, bukti ekivalennya:
    // pagination dengan tiebreak ID codepoint tetap utuh saat >20 entri
    // berbagi timestamp yang sama (jangan hilang/berganda antarhalaman).
    const SAME_TS = "2027-01-12T04:00:00.000Z";
    const bulkIds: string[] = [];
    for (let i = 1; i <= 25; i++) {
      const id = `${PREFIX}-bulk-${String(i).padStart(2, "0")}`;
      bulkIds.push(id);
      await insertOrderNotification({
        id,
        branchId: BRANCH_JKT,
        createdAt: SAME_TS,
        isRead: true,
      });
    }

    const scope = { mode: "own", branchId: BRANCH_JKT } as const;
    // Filter "read" dari baseline: hanya n-old yang sudah dibaca (REM_A_12
    // baseline belum dibaca) → total 25 batch + 1 n-old = 26.
    const collected: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const result = await listNotifications(
        scope,
        { isRead: "read", page, limit: 10, viewer: VIEWER_A },
        testDb!
      );
      if (page === 1) {
        expect(result.total).toBe(26);
      }
      collected.push(...result.items.map((item) => item.id));
    }

    // Tidak ada yang hilang atau tampil dua kali.
    expect(collected).toHaveLength(26);
    expect(new Set(collected).size).toBe(26);
    // Urutan deterministik: 25 entri ber-timestamp sama urut ID asc,
    // lalu n-old (00.30) di belakangnya.
    const bulkSorted = [...bulkIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(collected.slice(0, 25)).toEqual(bulkSorted);
    expect(collected[25]).toBe(N_OLD);
  });
});
