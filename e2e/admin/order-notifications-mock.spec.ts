/**
 * Spec penyelarasan status/notifikasi/email — kolom **Jenis Order** dan aksi
 * per cara pemenuhan pada halaman notifikasi admin, plus feed pribadi
 * **pengingat pengemasan** (Fase 7 #6, scope C): baris ringkasan tanpa detail
 * order palsu, cakupan + jam WIB, tujuan daftar Siapkan barang, badge satu
 * per pesan, dan hapus lunak yang tidak menghapus bukti idempotensi.
 *
 * Mock-only (isolated origins 3110/3111/3112, disposable DB) dan serial:
 * (1) list: header Jenis Order, badge Pickup/Delivery, aksi Delivery
 *     "Buka order" ke detail biasa (tanpa `?verify=1`) dan aksi pickup
 *     "Verifikasi pickup" existing, plus baca/hapus yang tidak rusak;
 * (2) own-branch scope: notifikasi cabang lain tidak terlihat;
 * (3) data jenis tidak tersedia dirender `—` (bukan ditebak pickup) dan
 *     baris baru dari live update langsung membawa Jenis Order;
 * (4) pengingat pengemasan pribadi pada lonceng dan halaman notifikasi,
 *     termasuk regresi viewport AC11 (360/768/1280): pesan pengingat utuh,
 *     jam WIB dan CTA "Lihat pesanan" in-viewport pada sel pertama di lebar
 *     sempit, header 768 tidak memampatkan judul/memotong aksi, dan 1280
 *     tetap satu CTA dengan jam pada kolom Waktu;
 * (5) gap browser AC8: putus sementara — request poll GAGAL teramati saat
 *     offline (`context.setOffline`, respons sukses tidak pernah diganti
 *     fixture; hanya jalur notifikasi yang terputus bersama jaringan), komit
 *     pengingat pribadi + notifikasi biasa ber-timestamp PERSIS dari jam DB
 *     (`clock_timestamp`, setelah watermark snapshot awal, tidak pernah di
 *     depan server) saat terputus, lalu pemulihan mengirim keduanya lewat
 *     API poll NYATA tanpa duplikat dan badge 2 untuk count 5; serta login
 *     terlambat — konteks nyata baru dibuka SETELAH pengingat tersimpan,
 *     snapshot awal memuat feed campuran, dan filter riwayat mengikuti
 *     status baca.
 *
 * Bukti yang dipakai adalah UI yang dirender browser, bukan inspeksi JSX.
 */
import { test, expect, type BrowserContext } from "@playwright/test";
import bcrypt from "bcryptjs";
import { Pool } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env" });

const ADMIN_BASE_URL =
  process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";

const PREFIX = "e2enotif";
const PASSWORD = "E2ENotif2026";
const BRANCH_A = `${PREFIX}-branch-a`;
const BRANCH_B = `${PREFIX}-branch-b`;
const ROLE_ID = `${PREFIX}-role`;
const USER_ID = `${PREFIX}-user`;
const CLIENT_ID = `${PREFIX}-client`;
const PICKUP_ORDER = `${PREFIX}-order-pickup`;
const DELIVERY_ORDER = `${PREFIX}-order-delivery`;
const FOREIGN_ORDER = `${PREFIX}-order-foreign`;

// Fixture pengingat pengemasan (Fase 7 #6): hari literal unik file ini.
const REMINDER_DAY_POS = "2026-12-14";
const REMINDER_DAY_ZERO = "2026-12-13";
const REMINDER_ID = `packing-reminder:${REMINDER_DAY_POS}:${USER_ID}`;
const REMINDER_ZERO_ID = `packing-reminder:${REMINDER_DAY_ZERO}:${USER_ID}`;
const REMINDER_DAYS = [REMINDER_DAY_POS, REMINDER_DAY_ZERO];
const PACKING_LIST_URL =
  "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";

// Fixture AC8 (gap browser): hari literal unik file ini — 2026-12-16/17 tidak
// dipakai file e2e/unit lain (yang memakai 2026-12-13/14 dan 2027-01-*), dan
// keduanya tetap di scope cabang A milik notifadmin sehingga feed own-branch
// tidak membocorkan cakupan lain.
const REMINDER_DAY_RECONNECT = "2026-12-16";
const REMINDER_DAY_LATE = "2026-12-17";
const REMINDER_DAYS_BROWSER = [REMINDER_DAY_RECONNECT, REMINDER_DAY_LATE];
const RECONNECT_NOTIF_ID = `${PREFIX}-notif-tie-reconnect`;
const RECONNECT_NOTIF_TITLE = "Order dibayar — tie reconnect";
const RECONNECT_NOTIF_MESSAGE =
  "Order #E2ENOTI — pesan notifikasi biasa berbagi timestamp persis dengan pengingat (reconnect).";
const LATE_NOTIF_ID = `${PREFIX}-notif-tie-late`;
const LATE_NOTIF_TITLE = "Order dibayar — tie login terlambat";
const LATE_NOTIF_MESSAGE =
  "Order #E2ENOTI — pesan notifikasi biasa berbagi timestamp persis dengan pengingat (login terlambat).";

/**
 * Literal tipe feed pengingat pada DTO poll/list — modul
 * `packing-reminder-feed-types` tidak dapat diimpor runner e2e (alias `@/`
 * milik app), jadi nilai kontraknya dipakai literal dengan komentar sumber.
 */
const PACKING_REMINDER_FEED_TYPE = "packing_reminder";

type PollFeedItem = {
  id: string;
  type: string;
  count?: number;
  checkedAt?: string;
  createdAt?: string;
};
type PollFeedPayload = {
  success: boolean;
  data?: PollFeedItem[];
  recent?: PollFeedItem[];
  unreadCount?: number;
  serverNow?: string;
};

let pool: Pool;
let context: BrowserContext;

async function signIn(
  browser: import("@playwright/test").Browser
): Promise<BrowserContext> {
  const created = await browser.newContext({ baseURL: ADMIN_BASE_URL });
  const response = await created.request.post(
    `${ADMIN_BASE_URL}/api/auth/sign-in/username`,
    { data: { username: "notifadmin", password: PASSWORD } }
  );
  expect(response.ok(), await response.text()).toBe(true);
  return created;
}

/**
 * Jaminan baris run hari fixture (FK recipient → run.day_key) — idempoten
 * untuk rerun yang gagal dibersihkan.
 */
async function ensureReminderRun(dayKey: string): Promise<void> {
  await pool.query(
    `INSERT INTO packing_reminder_run (id, day_key, window_before, claimed_at, created_at, updated_at)
     VALUES ($1, $2, now(), now(), now(), now())
     ON CONFLICT (day_key) DO NOTHING`,
    [`packing-reminder:${dayKey}`, dayKey]
  );
}

/**
 * Komit pengingat pribadi + notifikasi order biasa yang berbagi timestamp
 * PERSIS: satu bacaan `clock_timestamp()` jam DB dipakai sebagai `checked_at`
 * pengingat (stempel feed kanonik = checkedAt) sekaligus `created_at`
 * notifikasi. Jam DB tidak pernah di depan server; pemanggil menetapkan
 * barier waktunya sendiri terhadap watermark snapshot yang teramati.
 */
async function commitTiedFeedItems(input: {
  dayKey: string;
  count: number;
  notifId: string;
  title: string;
  message: string;
}): Promise<Date> {
  const tiedAt = (
    await pool.query("SELECT clock_timestamp() AS ts")
  ).rows[0].ts as Date;
  await ensureReminderRun(input.dayKey);
  await pool.query(
    `INSERT INTO packing_reminder_recipient
       (id, kind, day_key, admin_id, scope_mode, scope_branch_id, status, count, checked_at, is_read, created_at, updated_at)
     VALUES ($1, 'packing', $2, $3, 'own', $4, 'done', $5, $6, false, $6, $6)`,
    [
      `packing-reminder:${input.dayKey}:${USER_ID}`,
      input.dayKey,
      USER_ID,
      BRANCH_A,
      input.count,
      tiedAt,
    ]
  );
  await pool.query(
    `INSERT INTO notification (id, type, order_id, branch_id, title, message, is_read, created_at, updated_at)
     VALUES ($1, 'order_paid', $2, $3, $4, $5, false, $6, $6)`,
    [input.notifId, DELIVERY_ORDER, BRANCH_A, input.title, input.message, tiedAt]
  );
  return tiedAt;
}

test.beforeAll(async ({ browser }) => {
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  // Sisa fixture pengingat dari run sebelumnya yang gagal dibersihkan
  // (cascade menghapus recipient milik hari tersebut) — termasuk hari fixture
  // AC8 yang dikomit di tengah test.
  await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = ANY($1)`, [
    [...REMINDER_DAYS, ...REMINDER_DAYS_BROWSER],
  ]);
  await pool.query(
    `DELETE FROM notification WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM order_email_job WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM order_communication_event WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM jubelio_channel_status_intent WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM jubelio_sales_operation WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(`DELETE FROM orders WHERE id LIKE '${PREFIX}-%'`);
  await pool.query("DELETE FROM admin_session WHERE user_id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM admin_account WHERE user_id LIKE $1", [`${PREFIX}-%`]);
  await pool.query('DELETE FROM "user" WHERE id LIKE $1', [`${PREFIX}-%`]);
  await pool.query("DELETE FROM admin_role_grant WHERE role_id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM admin_role WHERE id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM branch WHERE id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM client WHERE id LIKE $1", [`${PREFIX}-%`]);

  await pool.query(
    `INSERT INTO client (id,name,email,email_verified,phone,onboarding_completed)
     VALUES ($1,'Notif Mock Client','notif-mock@example.test',true,'+6281200000000',true)`,
    [CLIENT_ID]
  );
  await pool.query(
    `INSERT INTO branch (id,name,code,city,address,status,shipping_phone,shipping_address,shipping_postal_code,shipping_area_id,jubelio_location_id)
     VALUES ($1,'Cabang Notif A','E2ENOTA','Bandung','Jl. A 1','aktif','0211','Jl. A 1','40111','01010101',910001),
            ($2,'Cabang Notif B','E2ENOTB','Surabaya','Jl. B 1','aktif','0311','Jl. B 1','60111','02020101',910002)`,
    [BRANCH_A, BRANCH_B]
  );
  await pool.query(
    `INSERT INTO admin_role (id,name) VALUES ($1,'E2E Notif Operator')`,
    [ROLE_ID]
  );
  await pool.query(
    `INSERT INTO admin_role_grant (id,role_id,module,action,scope)
     VALUES ($1,$2,'notifications','view','own_branch'),
            ($3,$2,'notifications','edit','own_branch'),
            ($4,$2,'notifications','delete','own_branch'),
            ($5,$2,'orders','view','own_branch')`,
    [
      `${PREFIX}-g1`,
      ROLE_ID,
      `${PREFIX}-g2`,
      `${PREFIX}-g3`,
      `${PREFIX}-g4`,
    ]
  );
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  await pool.query(
    `INSERT INTO "user" (id,name,username,display_username,email,email_verified,role_id,branch_id,is_active)
     VALUES ($1,'Notif Admin','notifadmin','notifadmin','notifadmin@example.test',true,$2,$3,true)`,
    [USER_ID, ROLE_ID, BRANCH_A]
  );
  await pool.query(
    `INSERT INTO admin_account (id,user_id,account_id,provider_id,password)
     VALUES ($1,$2,$2,'credential',$3)`,
    [`${USER_ID}-account`, USER_ID, passwordHash]
  );

  // Fixture pengingat pengemasan pribadi untuk notifadmin (scope own, cabang A):
  // satu hasil positif (count 3) dan satu hasil nol yang tidak boleh tampil.
  for (const dayKey of REMINDER_DAYS) {
    await pool.query(
      `INSERT INTO packing_reminder_run (id, day_key, window_before, claimed_at, created_at, updated_at)
       VALUES ($1, $2, now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours')`,
      [`packing-reminder:${dayKey}`, dayKey]
    );
  }
  await pool.query(
    `INSERT INTO packing_reminder_recipient
       (id, kind, day_key, admin_id, scope_mode, scope_branch_id, status, count, checked_at, is_read, created_at, updated_at)
     VALUES
       ($1, 'packing', $2, $3, 'own', $4, 'done', 3, now() - interval '5 minutes', false, now() - interval '2 hours', now() - interval '5 minutes'),
       ($5, 'packing', $6, $3, 'own', $4, 'done', 0, now() - interval '5 minutes', false, now() - interval '2 hours', now() - interval '5 minutes')`,
    [REMINDER_ID, REMINDER_DAY_POS, USER_ID, BRANCH_A, REMINDER_ZERO_ID, REMINDER_DAY_ZERO]
  );

  for (const [orderId, method, branchId] of [
    [PICKUP_ORDER, "pickup", BRANCH_A],
    [DELIVERY_ORDER, "delivery", BRANCH_A],
    [FOREIGN_ORDER, "delivery", BRANCH_B],
  ] as const) {
    await pool.query(
      `INSERT INTO orders (id,user_id,branch_id,status,payment_status,fulfillment_method,pickup_code,contact_phone,contact_email,subtotal,total,order_communication_version)
       VALUES ($1,$2,$3,'ready_for_pickup','paid',$4,$5,'0800000000','notif-mock@example.test','100000','111000',1)`,
      [
        orderId,
        CLIENT_ID,
        branchId,
        method,
        method === "pickup" ? "PKP999" : null,
      ]
    );
    await pool.query(
      `INSERT INTO notification (id,type,order_id,branch_id,title,message,is_read)
       VALUES ($1,'order_paid',$2,$3,$4,$5,false)`,
      [
        `${orderId}-notif`,
        orderId,
        branchId,
        method === "pickup"
          ? "Order Paid — Ready for Pickup"
          : "Order dibayar — siap diproses",
        method === "pickup"
          ? "Order #E2ENOTI has been paid and is ready for pickup."
          : branchId === BRANCH_B
            ? "Order #CABANGLN cabang lain sudah dibayar."
            : "Order #E2ENOTI sudah dibayar dan siap disiapkan untuk pengiriman.",
      ]
    );
  }

  context = await signIn(browser);
});

test.afterAll(async () => {
  await context?.close().catch(() => {});
  if (!pool) return;
  await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = ANY($1)`, [
    [...REMINDER_DAYS, ...REMINDER_DAYS_BROWSER],
  ]);
  await pool.query(`DELETE FROM notification WHERE order_id LIKE '${PREFIX}-%'`);
  await pool.query(
    `DELETE FROM order_email_job WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM order_communication_event WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM jubelio_channel_status_intent WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(
    `DELETE FROM jubelio_sales_operation WHERE order_id LIKE '${PREFIX}-%'`
  );
  await pool.query(`DELETE FROM orders WHERE id LIKE '${PREFIX}-%'`);
  await pool.query("DELETE FROM admin_session WHERE user_id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM admin_account WHERE user_id LIKE $1", [`${PREFIX}-%`]);
  await pool.query('DELETE FROM "user" WHERE id LIKE $1', [`${PREFIX}-%`]);
  await pool.query("DELETE FROM admin_role_grant WHERE role_id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM admin_role WHERE id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM branch WHERE id LIKE $1", [`${PREFIX}-%`]);
  await pool.query("DELETE FROM client WHERE id LIKE $1", [`${PREFIX}-%`]);
  await pool.end();
});

test.describe("notifikasi admin — kolom dan aksi Jenis Order", () => {
  test.describe.configure({ mode: "serial" });

  test("menampilkan badge jenis dan aksi yang benar per cara pemenuhan, scoped ke cabang sendiri", async () => {
    const page = await context.newPage();
    await page.goto("/admin/notifications");

    await expect(
      page.getByRole("columnheader", { name: "Jenis Pesanan" })
    ).toBeVisible();

    const pickupRow = page
      .getByRole("row")
      .filter({ hasText: "Order Paid — Ready for Pickup" });
    await expect(pickupRow.getByText("Ambil di Toko", { exact: true })).toBeVisible();
    const verifyLink = pickupRow.getByRole("link", { name: "Verifikasi pickup" });
    await expect(verifyLink).toHaveAttribute(
      "href",
      `/admin/orders/${PICKUP_ORDER}?verify=1`
    );

    const deliveryRow = page
      .getByRole("row")
      .filter({ hasText: "Order dibayar — siap diproses" });
    await expect(
      deliveryRow.getByText("Pengiriman", { exact: true })
    ).toBeVisible();
    const openLink = deliveryRow.getByRole("link", { name: "Buka pesanan" });
    await expect(openLink).toHaveAttribute(
      "href",
      `/admin/orders/${DELIVERY_ORDER}`
    );

    // Own-branch scope: notifikasi cabang lain tidak pernah terlihat.
    await expect(
      page.getByRole("row").filter({ hasText: "CABANGLN" })
    ).toHaveCount(0);

    // Perilaku existing (hapus) tetap bekerja.
    await pickupRow.getByRole("button", { name: "Hapus" }).click();
    await expect(pickupRow).toHaveCount(0);

    // Semantik tabel dipertahankan pada viewport sempit + bukti render untuk
    // review UX manual (desktop/tablet/mobile) di playwright/mcp/.
    for (const [label, width, height] of [
      ["desktop", 1440, 900],
      ["tablet", 768, 1024],
      ["mobile", 390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(
        page.getByRole("columnheader", { name: "Jenis Pesanan" })
      ).toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: "Order dibayar — siap diproses" })
      ).toBeVisible();
      // Tabel boleh scroll horizontal DI DALAM regionnya; halaman tidak boleh
      // overflow horizontal.
      const metrics = await page.evaluate(() => {
        const region = document.querySelector("table")?.parentElement ?? null;
        return {
          pageOverflow:
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
          regionScrollable: region
            ? region.scrollWidth > region.clientWidth
            : false,
        };
      });
      expect(metrics.pageOverflow).toBeLessThanOrEqual(1);
      if (label === "mobile") {
        expect(metrics.regionScrollable).toBe(true);
      }
      await page.screenshot({
        path: `playwright/mcp/order-notifications/${label}.png`,
        fullPage: false,
      });
    }
    // Halaman peer (daftar pesanan) pada viewport yang sama untuk perbandingan
    // konsistensi tabel/badge/spacing.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/orders");
    await page.screenshot({
      path: "playwright/mcp/order-notifications/peer-orders-desktop.png",
      fullPage: false,
    });
    await page.close();
  });

  test("data jenis tidak tersedia dirender — dan baris live update membawa jenisnya", async () => {
    const page = await context.newPage();
    // Respons list dipaksa memuat satu item tanpa jenis order.
    const listRoute = /\/api\/admin\/notifications\?/;
    await page.route(listRoute, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const template = body.data[0] ?? {};
      body.data = [
        {
          ...template,
          id: "e2enotif-unknown-notif",
          title: "Order dibayar — jenis tidak diketahui",
          message: "Order #TIDAKDIT jenis order tidak tercatat.",
          order: { ...(template.order ?? {}), fulfillmentMethod: null },
        },
        { ...template, title: "Order dibayar — siap diproses" },
      ];
      await route.fulfill({ response, json: body });
    });
    await page.goto("/admin/notifications");
    const unknownRow = page
      .getByRole("row")
      .filter({ hasText: "jenis tidak diketahui" });
    // Kolom ketiga (Judul, Order, Jenis Order) untuk own-branch viewer.
    await expect(unknownRow.getByRole("cell").nth(2)).toHaveText("—");
    await page.unroute(listRoute);

    // Live update nyata: baris baru (lewat pg_notify) langsung membawa jenis.
    const liveNotifId = `${PREFIX}-live-notif`;
    await pool.query(
      `INSERT INTO notification (id,type,order_id,branch_id,title,message,is_read)
       VALUES ($1,'order_paid',$2,$3,'Order dibayar — siap diproses','Order #E2ENOTI sudah dibayar dan siap disiapkan untuk pengiriman.',false)`,
      [liveNotifId, DELIVERY_ORDER, BRANCH_A]
    );
    await pool.query(`SELECT pg_notify('new_notification', $1)`, [
      JSON.stringify({ id: liveNotifId }),
    ]);
    const liveRow = page
      .getByRole("row")
      .filter({ hasText: "Order dibayar — siap diproses" })
      .first();
    await expect(liveRow.getByText("Pengiriman", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await pool.query(`DELETE FROM notification WHERE id = $1`, [liveNotifId]);
    await page.close();
  });

  test("pengingat pengemasan: badge satu per pesan, isi lonceng, dan status baca pribadi saat lonceng dibuka", async () => {
    const page = await context.newPage();
    await page.goto("/admin/notifications");

    // exact: true — substring matching juga menangkap aksi baris seperti
    // "Hapus notifikasi Pengingat pengemasan".
    const bellButton = page.getByRole("button", {
      name: "Notifikasi",
      exact: true,
    });
    const badge = bellButton.locator("div");

    // Badge menghitung PESAN belum dibaca: 1 notifikasi order delivery +
    // 1 pengingat pengemasan (bukan 3 pekerjaan di dalamnya).
    await expect(badge).toHaveText("2");

    // Buka lonceng: pengingat tampil lengkap dengan cakupan dan jam WIB.
    await bellButton.click();
    const popover = page.getByRole("dialog");
    await expect(popover.getByText("Pengingat pengemasan")).toBeVisible();
    await expect(
      popover.getByText("Ada 3 pesanan delivery yang belum dikemas.")
    ).toBeVisible();
    await expect(
      popover.getByText(/Cakupan: Cabang Notif A · Diperiksa .+ WIB/)
    ).toBeVisible();
    const bellLink = popover.getByRole("link", { name: "Lihat pesanan" });
    await expect(bellLink).toHaveAttribute("href", PACKING_LIST_URL);

    // Membuka lonceng menandai semua (termasuk pengingat) dibaca untuk
    // akun sendiri: badge hilang.
    await expect(badge).toBeHidden({ timeout: 10_000 });

    // Tutup dengan keyboard: fokus kembali ke lonceng (radix popover).
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
    await expect(bellButton).toBeFocused();
    await page.close();
  });

  test("pengingat pengemasan: baris ringkasan riwayat tanpa detail order palsu, kolom tidak berlaku tampil —, dan hapus lunak", async () => {
    const page = await context.newPage();
    await page.goto("/admin/notifications");

    const row = page.getByRole("row").filter({ hasText: "Pengingat pengemasan" });
    // Satu baris saja: hasil nol (hari 2026-12-13) tidak pernah tampil.
    await expect(row).toHaveCount(1);
    const reminderMessage = row.getByText(
      "Ada 3 pesanan delivery yang belum dikemas."
    );
    await expect(reminderMessage).toBeVisible();
    await expect(row.getByText(/Cakupan: Cabang Notif A/)).toBeVisible();
    // Kolom yang tidak berlaku: Pesanan, Jenis Pesanan, Status → "—";
    // tidak ada nomor order contoh, nama customer, atau link detail order.
    await expect(row.getByText("—", { exact: true })).toHaveCount(3);
    await expect(row.getByRole("link", { name: /#/ })).toHaveCount(0);
    // Waktu pemeriksaan tampil WIB pada kolom Waktu (kolom ke-4 untuk
    // viewer own-branch: Judul, Pesanan, Jenis, Waktu); blok mobile di sel
    // pertama disembunyikan di ≥xl tetapi tetap ada di DOM, jadi asersi
    // menyasar kolomnya langsung.
    await expect(row.getByRole("cell").nth(3).getByText(/WIB/)).toBeVisible();

    const link = row.getByRole("link", { name: "Lihat pesanan" });
    await expect(link).toHaveAttribute("href", PACKING_LIST_URL);

    // AC11 regresi viewport: bukti in-viewport/tidak terpotong, bukan sekadar
    // toBeVisible — elemen di dalam region scroll horizontal tetap dilaporkan
    // "visible" oleh Playwright meski berada di luar area pandang.

    // Mobile 360: pesan pengingat utuh (tanpa line-clamp terpotong); jam WIB
    // dan CTA "Lihat pesanan" berada di sel pertama, dalam viewport tanpa
    // scroll horizontal. Tepat satu CTA pada lebar ini (duplikat kolom Aksi
    // disembunyikan) dan satu jam pemeriksaan yang dapat diakses.
    await page.setViewportSize({ width: 360, height: 800 });
    const messageClip360 = await reminderMessage.evaluate(
      (el) => el.scrollHeight > el.clientHeight + 1
    );
    expect(messageClip360, "pesan pengingat tidak boleh terpotong").toBe(false);
    const checkedAtMobile = row.getByText(/Diperiksa .+ WIB/);
    await expect(checkedAtMobile).toBeVisible();
    await expect(link).toHaveCount(1);
    for (const box of [
      await checkedAtMobile.boundingBox(),
      await link.boundingBox(),
    ]) {
      expect(box, "elemen pengingat berada dalam viewport 360").not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    }

    // Tablet 768 (sidebar 256px, konten ~448px): header halaman menumpuk
    // sampai xl — judul "Notifikasi" tidak terampatkan dan aksi
    // "Tandai Semua Dibaca" tidak terpotong di tepi kanan.
    await page.setViewportSize({ width: 768, height: 1024 });
    const pageTitle = page.getByRole("heading", {
      name: "Notifikasi",
      level: 1,
      exact: true,
    });
    await expect(pageTitle).toBeVisible();
    const titleOverflow = await pageTitle.evaluate(
      (el) => el.scrollWidth > el.clientWidth + 1
    );
    expect(titleOverflow, "judul header tidak boleh terpotong").toBe(false);
    const markAllButton = page.getByRole("button", {
      name: "Tandai Semua Dibaca",
    });
    await expect(markAllButton).toBeVisible();
    const markAllBox = await markAllButton.boundingBox();
    expect(markAllBox).not.toBeNull();
    expect(
      markAllBox!.x + markAllBox!.width,
      "aksi header tidak boleh terpotong di tepi kanan"
    ).toBeLessThanOrEqual(768);
    const messageClip768 = await reminderMessage.evaluate(
      (el) => el.scrollHeight > el.clientHeight + 1
    );
    expect(messageClip768).toBe(false);
    await expect(checkedAtMobile).toBeVisible();
    const ctaBox768 = await link.boundingBox();
    expect(ctaBox768).not.toBeNull();
    expect(ctaBox768!.x + ctaBox768!.width).toBeLessThanOrEqual(768);

    // Desktop 1280: layout tabel existing tidak berubah — tepat satu CTA
    // (kolom Aksi), jam pemeriksaan hanya pada kolom Waktu (kolom ke-4 untuk
    // viewer own-branch: Judul, Pesanan, Jenis, Waktu), tanpa blok mobile di
    // sel pertama.
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(link).toHaveCount(1);
    await expect(row.getByText(/Diperiksa .+ WIB/)).toBeHidden();
    await expect(row.getByRole("cell").nth(3).getByText(/WIB/)).toBeVisible();
    await page.screenshot({
      path: "playwright/mcp/order-notifications/packing-reminder-desktop.png",
      fullPage: false,
    });

    // Hapus: lunak di sisi server — baris hilang dari tampilan, bukti
    // idempotensi tetap tersimpan.
    await row
      .getByRole("button", { name: "Hapus notifikasi Pengingat pengemasan" })
      .click();
    await expect(row).toHaveCount(0);
    const softDeleted = await pool.query(
      `SELECT deleted_at IS NOT NULL AS soft_deleted FROM packing_reminder_recipient WHERE id = $1`,
      [REMINDER_ID]
    );
    expect(softDeleted.rows[0].soft_deleted).toBe(true);
    await page.close();
  });

  // ---- Gap browser AC8: putus sementara + feed campuran timestamp sama ----
  // Kedua test melanjutkan rantai serial di atas (baseline unread = 0 setelah
  // buka lonceng test ketiga) dan membersihkan fixture-nya sendiri.

  test("AC8: putus sementara — request poll gagal saat offline, pemulihan mengirim pengingat + notifikasi baru ber-timestamp persis tanpa duplikat (badge 2, count 5 tetap satu pesan)", async () => {
    // Config mock tidak mengatur testTimeout (default 30s): jalur pemulihan
    // sah sampai backoff retry + wakeup long-poll server ~25s — alokasikan
    // cukup, tanpa pernah bergantung pada sleep tetap.
    test.setTimeout(180_000);
    const page = await context.newPage();
    const isPollUrl = (url: string) =>
      url.includes("/api/admin/notifications/poll");
    // Pengamat request poll gagal: kegagalan jaringan teramati sebagai
    // requestfailed browser, bukan diasumsikan.
    let pollFailures = 0;
    page.on("requestfailed", (request) => {
      if (isPollUrl(request.url())) pollFailures += 1;
    });

    // Register sebelum trigger: snapshot awal dari API poll NYATA (tanpa
    // fixture) memberi watermark server sebagai barier waktu komit.
    const initialResponsePromise = page.waitForResponse(
      (response) =>
        isPollUrl(response.url()) &&
        response.ok() &&
        !response.request().url().includes("since="),
      { timeout: 30_000 }
    );
    await page.goto("/admin/notifications");
    const initialPayload = (await (await initialResponsePromise).json()) as PollFeedPayload;
    expect(initialPayload.success).toBe(true);
    // Baseline deterministik: test serial sebelumnya menandai semua dibaca —
    // snapshot otoritatif wajib nol sebelum fixture AC8 dikomit.
    expect(initialPayload.unreadCount).toBe(0);

    // --- Putuskan koneksi: request poll gagal (long-poll in-flight ikut
    //     mati, retry balik-off backoff juga gagal). Tidak ada respons sukses
    //     yang diganti fixture — koneksi yang diputus, bukan isinya. ---
    const failuresBeforeOffline = pollFailures;
    await context.setOffline(true);
    await expect
      .poll(() => pollFailures, { timeout: 40_000 })
      .toBeGreaterThan(failuresBeforeOffline + 1);

    // --- Komit saat terputus: jam DB (clock_timestamp) — tidak pernah di
    //     depan server, dan setelah watermark snapshot awal (barier waktu
    //     deterministik yang diverifikasi dari payload, bukan asumsi). ---
    await commitTiedFeedItems({
      dayKey: REMINDER_DAY_RECONNECT,
      count: 5,
      notifId: RECONNECT_NOTIF_ID,
      title: RECONNECT_NOTIF_TITLE,
      message: RECONNECT_NOTIF_MESSAGE,
    });

    // --- Pulihkan: respons poll nyata berikutnya harus mengirim keduanya.
    //     Register sebelum release; timeout mencakup backoff retry ≤3s dan
    //     penantian long-poll server maksimum ~25s. ---
    const resumeResponsePromise = page.waitForResponse(
      (response) => isPollUrl(response.url()) && response.ok(),
      { timeout: 60_000 }
    );
    await context.setOffline(false);
    const resumePayload = (await (await resumeResponsePromise).json()) as PollFeedPayload;
    expect(resumePayload.success).toBe(true);

    // Snapshot otoritatif `recent` (yang menggantikan seluruh state lonceng)
    // memuat keduanya — jalur catch-up maupun wakeup sama-sama membawanya.
    const recent = resumePayload.recent ?? [];
    const reminderItem = recent.find(
      (item) => item.type === PACKING_REMINDER_FEED_TYPE
    );
    if (!reminderItem || reminderItem.createdAt === undefined) {
      throw new Error("pengingat tidak ada pada snapshot pemulihan");
    }
    const reconnectNotif = recent.find((item) => item.id === RECONNECT_NOTIF_ID);
    if (!reconnectNotif || reconnectNotif.createdAt === undefined) {
      throw new Error("notifikasi tie tidak ada pada snapshot pemulihan");
    }
    // Barier waktu: pengingat benar-benar setelah watermark snapshot awal dan
    // tidak pernah di depan waktu server pada respons pemulihan.
    expect(Date.parse(reminderItem.createdAt)).toBeGreaterThan(
      Date.parse(initialPayload.serverNow ?? "")
    );
    expect(Date.parse(reminderItem.createdAt)).toBeLessThanOrEqual(
      Date.parse(resumePayload.serverNow ?? "")
    );
    // Surface timestamp sama PERSIS: checkedAt pengingat == stempel feed
    // (createdAt) == createdAt notifikasi biasa yang dikomit dengan nilai jam
    // DB yang sama.
    expect(reminderItem.checkedAt).toBe(reminderItem.createdAt);
    expect(reminderItem.createdAt).toBe(reconnectNotif.createdAt);
    // Tanpa duplikat pada snapshot yang menggantikan state lonceng.
    expect(
      recent.filter((item) => item.id === reminderItem.id)
    ).toHaveLength(1);
    expect(
      recent.filter((item) => item.id === RECONNECT_NOTIF_ID)
    ).toHaveLength(1);

    // Badge menghitung PESAN: 1 pengingat (count 5 tetap satu) + 1 notifikasi
    // biasa = 2 — bukan 6.
    expect(reminderItem.count).toBe(5);
    expect(resumePayload.unreadCount).toBe(2);
    const bellButton = page.getByRole("button", {
      name: "Notifikasi",
      exact: true,
    });
    await expect(bellButton.locator("div")).toHaveText("2", { timeout: 30_000 });

    // Riwayat mixed: keduanya tampil tepat satu kali pada tabel yang sama.
    const reminderRow = page
      .getByRole("row")
      .filter({ hasText: "Ada 5 pesanan delivery yang belum dikemas." });
    await expect(reminderRow).toHaveCount(1);
    const reconnectRow = page
      .getByRole("row")
      .filter({ hasText: RECONNECT_NOTIF_MESSAGE });
    await expect(reconnectRow).toHaveCount(1);

    // Lonceng: isi pengingat dengan cakupan + jam WIB, tanpa duplikat
    // popover, dan CTA menuju daftar Siapkan barang.
    await bellButton.click();
    const popover = page.getByRole("dialog");
    await expect(
      popover.getByText("Ada 5 pesanan delivery yang belum dikemas.")
    ).toHaveCount(1);
    await expect(
      popover.getByText(/Cakupan: Cabang Notif A · Diperiksa .+ WIB/)
    ).toHaveCount(1);
    await expect(popover.getByText(RECONNECT_NOTIF_TITLE)).toHaveCount(1);
    await expect(
      popover.getByRole("link", { name: "Lihat pesanan" })
    ).toHaveAttribute("href", PACKING_LIST_URL);
    // Membuka lonceng menandai dibaca — badge hilang (perilaku existing).
    await expect(bellButton.locator("div")).toHaveCount(0, { timeout: 10_000 });
    await page.keyboard.press("Escape");

    // Cleanup deterministik dalam test: run hari tersebut (cascade recipient)
    // dan notifikasi tie — serial test berikutnya mulai dari baseline nol.
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = $1`, [
      REMINDER_DAY_RECONNECT,
    ]);
    await pool.query(`DELETE FROM notification WHERE id = $1`, [
      RECONNECT_NOTIF_ID,
    ]);
    await page.close();
  });

  test("AC8: login terlambat — konteks nyata dibuka setelah pengingat tersimpan, snapshot awal memuat feed campuran timestamp persis, dan filter riwayat mengikuti status baca", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    // Pengingat + notifikasi tersimpan SEBELUM sesi login dibuat: tidak ada
    // watermark client — snapshot awal (tanpa `since`) yang wajib membawanya.
    await commitTiedFeedItems({
      dayKey: REMINDER_DAY_LATE,
      count: 5,
      notifId: LATE_NOTIF_ID,
      title: LATE_NOTIF_TITLE,
      message: LATE_NOTIF_MESSAGE,
    });

    // Konteks nyata yang baru dibuka setelah pengingat sudah tersimpan.
    const lateContext = await signIn(browser);
    const page = await lateContext.newPage();
    const isPollUrl = (url: string) =>
      url.includes("/api/admin/notifications/poll");
    const initialResponsePromise = page.waitForResponse(
      (response) =>
        isPollUrl(response.url()) &&
        response.ok() &&
        !response.request().url().includes("since="),
      { timeout: 30_000 }
    );
    await page.goto("/admin/notifications");
    const initialPayload = (await (await initialResponsePromise).json()) as PollFeedPayload;
    expect(initialPayload.success).toBe(true);
    // Jalur snapshot awal: data kosong, isi datang dari snapshot `recent`.
    expect(initialPayload.data).toEqual([]);
    const recent = initialPayload.recent ?? [];
    const reminderItem = recent.find(
      (item) => item.type === PACKING_REMINDER_FEED_TYPE
    );
    if (!reminderItem || reminderItem.createdAt === undefined) {
      throw new Error("pengingat tidak ada pada snapshot login terlambat");
    }
    const lateNotif = recent.find((item) => item.id === LATE_NOTIF_ID);
    if (!lateNotif || lateNotif.createdAt === undefined) {
      throw new Error("notifikasi tie tidak ada pada snapshot login terlambat");
    }
    // Feed campuran timestamp persis, tidak di depan server, tanpa duplikat.
    expect(reminderItem.count).toBe(5);
    expect(reminderItem.checkedAt).toBe(reminderItem.createdAt);
    expect(reminderItem.createdAt).toBe(lateNotif.createdAt);
    expect(Date.parse(reminderItem.createdAt)).toBeLessThanOrEqual(
      Date.parse(initialPayload.serverNow ?? "")
    );
    expect(
      recent.filter((item) => item.id === reminderItem.id)
    ).toHaveLength(1);
    expect(recent.filter((item) => item.id === LATE_NOTIF_ID)).toHaveLength(1);
    // Badge menghitung pesan: 1 pengingat (count 5) + 1 notifikasi = 2.
    expect(initialPayload.unreadCount).toBe(2);
    const bellButton = page.getByRole("button", {
      name: "Notifikasi",
      exact: true,
    });
    await expect(bellButton.locator("div")).toHaveText("2", {
      timeout: 10_000,
    });

    // Riwayat mixed: keduanya tepat satu kali sebelum filter disentuh.
    const reminderRow = page
      .getByRole("row")
      .filter({ hasText: "Ada 5 pesanan delivery yang belum dikemas." });
    const lateRow = page
      .getByRole("row")
      .filter({ hasText: LATE_NOTIF_MESSAGE });
    await expect(reminderRow).toHaveCount(1);
    await expect(lateRow).toHaveCount(1);

    // Filter riwayat mengikuti status baca — tanpa fixture pagination
    // (pagination campuran >20 dengan timestamp sama sudah dibuktikan pada
    // integrasi DB personal-reminder-feed.db.test.ts).
    const filterTrigger = page.getByLabel("Filter status baca");
    await filterTrigger.click();
    await page.getByRole("option", { name: "Belum Dibaca" }).click();
    await expect(reminderRow).toBeVisible();
    await expect(lateRow).toBeVisible();

    // Buka lonceng menandai semua dibaca; lalu filter mengikuti DB.
    await bellButton.click();
    await expect(bellButton.locator("div")).toHaveCount(0, { timeout: 10_000 });
    await page.keyboard.press("Escape");
    await filterTrigger.click();
    await page.getByRole("option", { name: "Sudah Dibaca" }).click();
    await expect(reminderRow).toBeVisible();
    await expect(lateRow).toBeVisible();
    // Belum Dibaca → kosong terfilter (copy existing, bukan error).
    await filterTrigger.click();
    await page.getByRole("option", { name: "Belum Dibaca" }).click();
    await expect(
      page.getByText("Tidak ada notifikasi yang sesuai dengan filter.")
    ).toBeVisible();
    await expect(reminderRow).toHaveCount(0);
    await expect(lateRow).toHaveCount(0);

    await lateContext.close();
    // Cleanup deterministik dalam test.
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = $1`, [
      REMINDER_DAY_LATE,
    ]);
    await pool.query(`DELETE FROM notification WHERE id = $1`, [LATE_NOTIF_ID]);
  });
});
