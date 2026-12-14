import { test, expect, type Browser } from "@playwright/test";
import { Pool } from "pg";
import { STANDARD_E2E_ORIGINS } from "../support/standard-origins";
import dotenv from "dotenv";

// Admin notifications — long-poll endpoint, the notifications page, and
// mark-all-read. The seeded notifications are reset to unread before the
// spec so the assertions are deterministic.
//
// Fase 7 #6 (scope C) menambah suite kedua: feed pribadi pengingat
// pengemasan pada DUA SESI NYATA — admintoko (own-branch, sesi storageState)
// dan hqmanager (all-branches, sign-in API sesi kedua). Status baca/hapus
// tiap admin terisolasi; angka pesanan tetap pada pesan; klik menuju daftar
// Siapkan barang terkini. Fixture di-insert langsung lewat DB (job cron
// dibuktikan file lain) dan dibersihkan sebelum/sesudah suite.

dotenv.config({ path: ".env" });

let pool: Pool;

test.beforeAll(async () => {
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  // Reset both seeded notifications to unread.
  await pool.query("UPDATE notification SET is_read = false, read_at = NULL");
});

test.afterAll(async () => {
  await pool.end();
});

test.describe("admin notifications", () => {
  // The page test marks everything read — the poll test must run first.
  test.describe.configure({ mode: "serial" });

  test("long-poll endpoint reports the unread count", async ({ page }) => {
    const res = await page.request.get("/api/admin/notifications/poll");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    // Initial poll (no `since`) returns the unread count + watermark at the
    // top level, with an empty data list.
    // Other parallel lifecycle specs may legitimately create an order-paid
    // notification; the two seeded rows are the deterministic lower bound.
    expect(Number(body.unreadCount)).toBeGreaterThanOrEqual(2);
    expect(typeof body.serverNow).toBe("string");
  });

  test("notifications page lists rows and marks all read only on an explicit action", async ({
    page,
  }) => {
    await page.goto("/admin/notifications");

    // Seeded notification rows render.
    await expect(page.getByText("Order Paid").first()).toBeVisible();

    // G8: opening the page no longer auto-marks notifications read (only the
    // top-bar NotificationBell does). The unread count drops after an
    // explicit "Tandai Semua Dibaca" click.
    await page
      .getByRole("button", { name: "Tandai Semua Dibaca" })
      .click();
    await expect(
      page.getByText("Semua notifikasi ditandai dibaca.")
    ).toBeVisible();
    await expect(page.getByText("Tidak ada notifikasi baru")).toBeVisible({
      timeout: 10_000,
    });
  });

  test("mark-all-read API is idempotent", async ({ page }) => {
    const res = await page.request.post(
      "/api/admin/notifications/mark-all-read"
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // After the page test, everything is read — poll confirms 0 unread.
    const poll = await (
      await page.request.get("/api/admin/notifications/poll")
    ).json();
    expect(Number(poll.unreadCount)).toBe(0);
  });
});

// =========================================================
// Fase 7 #6 (scope C): pengingat pengemasan pribadi — dua sesi nyata
// =========================================================
const REMINDER_DAY = "2026-12-15";
const PACKING_LIST_URL =
  "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";

interface ReminderFixture {
  adminUserId: string;
  hqUserId: string;
  adminBranchId: string | null;
  adminReminderId: string;
  hqReminderId: string;
}

async function insertReminderFixture(): Promise<ReminderFixture> {
  // Rerun-safe: bersihkan hari fixture lalu bentuk ulang.
  await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = $1`, [
    REMINDER_DAY,
  ]);
  const adminRow = await pool.query<{
    id: string;
    branch_id: string | null;
  }>(`SELECT id, branch_id FROM "user" WHERE username = 'admintoko'`);
  const hqRow = await pool.query<{ id: string }>(
    `SELECT id FROM "user" WHERE username = 'hqmanager'`
  );
  expect(adminRow.rowCount).toBe(1);
  expect(hqRow.rowCount).toBe(1);
  const adminUserId = adminRow.rows[0].id;
  const hqUserId = hqRow.rows[0].id;
  const adminBranchId = adminRow.rows[0].branch_id;
  expect(adminBranchId).toBeTruthy();

  await pool.query(
    `INSERT INTO packing_reminder_run (id, day_key, window_before, claimed_at, created_at, updated_at)
     VALUES ($1, $2, now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours')`,
    [`packing-reminder:${REMINDER_DAY}`, REMINDER_DAY]
  );
  await pool.query(
    `INSERT INTO packing_reminder_recipient
       (id, kind, day_key, admin_id, scope_mode, scope_branch_id, status, count, checked_at, is_read, created_at, updated_at)
     VALUES
       ($1, 'packing', $2, $3, 'own', $4, 'done', 2, now() - interval '5 minutes', false, now() - interval '2 hours', now() - interval '5 minutes'),
       ($5, 'packing', $2, $6, 'all', NULL, 'done', 5, now() - interval '5 minutes', false, now() - interval '2 hours', now() - interval '5 minutes')`,
    [
      `packing-reminder:${REMINDER_DAY}:${adminUserId}`,
      REMINDER_DAY,
      adminUserId,
      adminBranchId,
      `packing-reminder:${REMINDER_DAY}:${hqUserId}`,
      hqUserId,
    ]
  );
  return {
    adminUserId,
    hqUserId,
    adminBranchId,
    adminReminderId: `packing-reminder:${REMINDER_DAY}:${adminUserId}`,
    hqReminderId: `packing-reminder:${REMINDER_DAY}:${hqUserId}`,
  };
}

async function probeReminder(
  reminderId: string
): Promise<{ is_read: boolean; deleted_at: Date | null } | null> {
  const result = await pool.query<{
    is_read: boolean;
    deleted_at: Date | null;
  }>(
    `SELECT is_read, deleted_at FROM packing_reminder_recipient WHERE id = $1`,
    [reminderId]
  );
  return result.rows[0] ?? null;
}

test.describe("pengingat pengemasan — feed pribadi dua sesi", () => {
  test.describe.configure({ mode: "serial" });

  let fixture: ReminderFixture;
  let hqContext: Awaited<ReturnType<Browser["newContext"]>>;

  test.beforeAll(async ({ browser }) => {
    fixture = await insertReminderFixture();
    // Sesi kedua nyata: hqmanager sign-in lewat API pada context baru.
    hqContext = await browser.newContext({
      baseURL: STANDARD_E2E_ORIGINS.admin,
    });
    const signIn = await hqContext.request.post("/api/auth/sign-in/username", {
      data: { username: "hqmanager", password: "hq123" },
      // Playwright's API request context sends no Origin header, and Better
      // Auth rejects POST sign-in without one (MISSING_OR_NULL_ORIGIN). Send
      // the same test origin — same-origin as the request target, so the
      // server's origin policy is untouched.
      headers: { origin: STANDARD_E2E_ORIGINS.admin },
    });
    expect(signIn.ok(), await signIn.text()).toBe(true);
  });

  test.afterAll(async () => {
    await hqContext?.close().catch(() => {});
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = $1`, [
      REMINDER_DAY,
    ]);
  });

  test("tiap admin hanya melihat pengingatnya sendiri; mutasi B tidak menyentuh milik A", async () => {
    // B (HQ) hanya melihat pengingatnya: count 5, Semua cabang — bukan
    // pengingat admintoko.
    const list = await (
      await hqContext.request.get("/api/admin/notifications?limit=50")
    ).json();
    expect(list.success).toBe(true);
    const reminders = (list.data ?? []).filter(
      (item: { type: string; dayKey?: string }) =>
        item.type === "packing_reminder" && item.dayKey === REMINDER_DAY
    );
    // Demo seed may contain older reminders; the paired fixtures test isolation.
    expect(list.data).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: fixture.adminReminderId })])
    );
    expect(reminders).toHaveLength(1);
    expect(reminders[0].id).toBe(fixture.hqReminderId);
    expect(reminders[0].count).toBe(5);
    expect(reminders[0].scopeLabel).toBe("Semua cabang");
    expect(reminders[0].checkedAt).toBeTruthy();

    // B menandai semua dibaca: hanya baris B yang berubah.
    const markAll = await hqContext.request.post(
      "/api/admin/notifications/mark-all-read"
    );
    expect(markAll.status()).toBe(200);
    expect((await probeReminder(fixture.hqReminderId))!.is_read).toBe(true);
    expect((await probeReminder(fixture.adminReminderId))!.is_read).toBe(
      false
    );

    // B menghapus pengingatnya (lunak): baris A tidak tersentuh.
    const remove = await hqContext.request.delete(
      `/api/admin/notifications/${fixture.hqReminderId}`
    );
    expect(remove.status()).toBe(200);
    expect((await probeReminder(fixture.hqReminderId))!.deleted_at).not.toBe(
      null
    );
    expect(
      (await probeReminder(fixture.adminReminderId))!.deleted_at
    ).toBeNull();
  });

  test("sesi A: riwayat dan lonceng menampilkan pengingat pribadi dengan tujuan daftar terkini", async ({
    page,
  }) => {
    // Riwayat A memuat pesannya sendiri — angka hasil pemeriksaan tetap.
    await page.goto("/admin/notifications");
    const fixtureMessage = "Ada 2 pesanan delivery yang belum dikemas.";
    const row = page.getByRole("row").filter({
      has: page.getByText(fixtureMessage, { exact: true }),
    });
    await expect(row).toHaveCount(1);
    await expect(row.getByText(fixtureMessage, { exact: true })).toBeVisible();
    const link = row.getByRole("link", { name: "Lihat pesanan" });
    await expect(link).toHaveAttribute("href", PACKING_LIST_URL);

    // Lonceng: pengingat pribadi tampil dan badge hilang setelah dibuka
    // (menandai dibaca untuk akun sendiri saja).
    // exact: true — substring matching also hits row actions such as
    // "Hapus notifikasi Pengingat pengemasan".
    const bellButton = page.getByRole("button", {
      name: "Notifikasi",
      exact: true,
    });
    const badge = bellButton.locator("div");
    await expect(badge).toBeVisible();
    await bellButton.click();
    const popover = page.getByRole("dialog");
    await expect(
      popover.getByText("Ada 2 pesanan delivery yang belum dikemas.")
    ).toBeVisible();
    await expect(badge).toBeHidden({ timeout: 10_000 });
  });
});
