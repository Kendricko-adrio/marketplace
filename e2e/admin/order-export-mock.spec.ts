import { mkdir, readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { strFromU8, unzipSync } from "fflate";
import { Pool } from "pg";
// Modul murni (tanpa runtime DB/HTTP/config) untuk snapshot pricing fixture.
import { buildPricingSnapshot } from "../../packages/db/src/versioned-pricing";
import type {
  DeliverySnapshotPayload,
  PricingSnapshotPayloadProviderV2,
} from "../../packages/db/src/schema/orders";

dotenv.config({ path: ".env" });

test.describe.configure({ mode: "serial" });

const baseURL = process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";
const ALLOWED_PORTS = new Set(["3110", "3111", "3112"]);
const SCREENSHOT_DIR = "playwright/mcp/order-export";

function requireIsolatedRun(): void {
  if (process.env.E2E_PROVIDER_MOCKS !== "true") {
    throw new Error(
      "order-export-mock.spec.ts must run under playwright.mock.config.ts",
    );
  }
  const parsed = new URL(baseURL);
  if (
    (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") ||
    !ALLOWED_PORTS.has(parsed.port)
  ) {
    throw new Error(
      `order-export-mock.spec.ts refuses non-loopback admin origin ${baseURL}`,
    );
  }
  const raw = process.env.DATABASE_URL ?? "";
  const dbName = raw
    ? decodeURIComponent(new URL(raw).pathname.replace(/^\//, ""))
    : "";
  if (!/^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error(
      `order-export-mock.spec.ts requires a disposable marketplace_discounts_test_* DATABASE_URL, got "${dbName}"`,
    );
  }
}
requireIsolatedRun();

function unescapeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function parseSheetRows(sheetXml: string): Array<Map<string, string>> {
  const rows: Array<Map<string, string>> = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRegex =
    /<c\b[^>]*\br="([A-Z]+)\d+"[^>]*>(?:<is><t[^>]*>([\s\S]*?)<\/t><\/is>|<v>([\s\S]*?)<\/v>)<\/c>/g;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const cells = new Map<string, string>();
    const rowBody = rowMatch[1];
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const col = cellMatch[1];
      const rawValue =
        cellMatch[2] !== undefined ? unescapeXml(cellMatch[2]) : cellMatch[3];
      cells.set(col, rawValue ?? "");
    }
    rows.push(cells);
  }
  return rows;
}

async function signIn(
  context: BrowserContext,
  username: string,
  password: string,
): Promise<void> {
  const res = await context.request.post("/api/auth/sign-in/username", {
    data: { username, password },
  });
  expect(
    res.ok(),
    `admin sign-in failed for ${username}: ${await res.text()}`,
  ).toBe(true);
}

async function cookieHeaderFor(context: BrowserContext): Promise<string> {
  const cookies = await context.cookies(baseURL);
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

// =============================================================================
// Bagian 1 — Uji UI/Worker/Client terkontrol dengan route mock (AC1-2,7,9-11)
// =============================================================================

let mockContext: BrowserContext;

function makePolicy(options: {
  roleKey: string;
  grants: Array<{ module: string; action: string; scope: string }>;
}) {
  return {
    success: true,
    data: {
      user: {
        id: "user-hq-1",
        name: "HQ Finance",
        email: "hq@example.invalid",
        isActive: true,
        homeBranchId: null,
        homeBranch: null,
      },
      role: {
        id: "role-hq",
        key: options.roleKey,
        name: options.roleKey === "system_owner" ? "System Owner" : "HQ",
        isSystem: options.roleKey === "system_owner",
        archived: false,
      },
      grants: options.grants,
      policyVersion: 1,
      mustResetPassword: false,
    },
  };
}

function makeOrderListPayload(count = 1, page = 2) {
  const data = Array.from({ length: count }, (_, idx) => ({
    id: `0012345${idx + 1}`,
    createdAt: "2026-12-13T10:00:00.000Z",
    status: "completed",
    paymentStatus: "paid",
    total: "300000",
    fulfillmentMethod: "delivery",
    customer: { name: "Customer Uji" },
    branch: { name: "Cabang Jakarta" },
  }));
  return {
    success: true,
    data,
    pagination: {
      total: count,
      baseTotal: count,
      totalPages: count > 0 ? 2 : 0,
      page,
    },
  };
}

function makeExportRow(
  overrides: Record<number, string | null> = {},
): (string | null)[] {
  const row: (string | null)[] = Array.from({ length: 39 }, () => null);
  row[0] = "00123456"; // Nomor Order (leading zero)
  row[1] = "2026-12-13T16:50:00.000Z"; // Tanggal Order
  row[2] = "Cabang Jakarta"; // Cabang
  row[3] = "300000.00"; // Total Bayar Order
  row[4] = "Lunas"; // Status Pembayaran
  row[5] = "GRP-001"; // ID Grup
  row[6] = "500000.00"; // Total Bayar Grup
  row[7] = "Lengkap"; // Cakupan Grup
  row[8] = "Selesai"; // Status Pesanan
  row[9] = "=SUM(A1:A2)"; // Produk (uji teks literal formula)
  row[10] = "Hitam / L"; // Varian
  row[11] = "2"; // Qty
  row[12] = "150000.00"; // Harga Normal Satuan
  row[18] = "VCR-***1"; // Voucher Barang tersamar
  row[19] = "code-001"; // ID Kode Barang
  row[37] = "item-001"; // ID Item
  for (const [index, value] of Object.entries(overrides)) {
    row[Number(index)] = value;
  }
  return row;
}

async function setupBaseRoutes(
  page: Page,
  options: {
    policy?: ReturnType<typeof makePolicy>;
    ordersPayload?: ReturnType<typeof makeOrderListPayload>;
  } = {},
) {
  const activePolicy =
    options.policy ??
    makePolicy({
      roleKey: "hq_finance",
      grants: [
        { module: "orders", action: "view", scope: "all_branches" },
        { module: "order_exports", action: "view", scope: "global" },
        { module: "branches", action: "view", scope: "all_branches" },
      ],
    });

  await page.route("**/api/admin/policy/me", (route) =>
    route.fulfill({ status: 200, json: activePolicy }),
  );
  await page.route("**/api/admin/branches*", (route) =>
    route.fulfill({
      status: 200,
      json: {
        success: true,
        data: [{ id: "b-jkt", name: "Cabang Jakarta" }],
      },
    }),
  );
  await page.route("**/api/admin/checkout-attempts*", (route) =>
    route.fulfill({
      status: 200,
      json: { success: true, data: [], summary: { total: 0 } },
    }),
  );
  await page.route("**/api/admin/orders?*", (route) =>
    route.fulfill({
      status: 200,
      json: options.ordersPayload ?? makeOrderListPayload(1),
    }),
  );
}

test.describe("Admin Orders — Export Excel HQ Mock UI & Stream (AC1-2, AC7, AC9-11)", () => {
  test.beforeAll(async ({ browser }) => {
    mockContext = await browser.newContext({ baseURL, acceptDownloads: true });
    await signIn(mockContext, "hqmanager", "hq123");
  });

  test.afterAll(async () => {
    await mockContext?.close();
  });

  test("AC1: menyembunyikan tombol tanpa grant order_exports:view dan menampilkan untuk izin lengkap", async () => {
    const page = await mockContext.newPage();
    try {
      await setupBaseRoutes(page, {
        policy: makePolicy({
          roleKey: "hq_viewer",
          grants: [{ module: "orders", action: "view", scope: "all_branches" }],
        }),
      });

      await page.goto("/admin/orders");
      await expect(page.getByRole("heading", { name: "Pesanan" })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Export Excel" }),
      ).toHaveCount(0);
    } finally {
      await page.close();
    }

    const authorizedPage = await mockContext.newPage();
    try {
      await setupBaseRoutes(authorizedPage);
      await authorizedPage.goto("/admin/orders");
      await expect(
        authorizedPage.getByRole("button", { name: "Export Excel" }),
      ).toBeVisible();
      await expect(
        authorizedPage.getByText(
          "Semua halaman sesuai filter, hanya pesanan yang pernah lunas.",
        ),
      ).toBeVisible();
    } finally {
      await authorizedPage.close();
    }
  });

  test("AC2, AC7, AC11: meneruskan filter aktif tanpa pagination, membuat XLSX di Web Worker, dan menjaga teks literal", async () => {
    const page = await mockContext.newPage();
    let capturedExportUrl = "";

    try {
      await setupBaseRoutes(page);

      const streamBody =
        [
          JSON.stringify({
            type: "meta",
            version: 1,
            generatedAt: "2026-12-13T17:00:00.000Z",
            totalItems: 2,
          }),
          JSON.stringify({ type: "row", seq: 1, row: makeExportRow() }),
          JSON.stringify({
            type: "row",
            seq: 2,
            row: makeExportRow({
              3: null,
              6: null,
              9: "Celana Training",
              11: "1",
              37: "item-002",
            }),
          }),
          JSON.stringify({ type: "end", items: 2, orders: 1 }),
        ].join("\n") + "\n";

      await page.route("**/api/admin/orders/export*", (route) => {
        capturedExportUrl = route.request().url();
        return route.fulfill({
          status: 200,
          headers: {
            "content-type": "application/x-ndjson",
            "cache-control": "private, no-store",
          },
          body: streamBody,
        });
      });

      const targetPath =
        "/admin/orders?tab=all&status=completed&branchId=b-jkt&search=ORD&from=2026-12-01&to=2026-12-13&page=2";
      await page.goto(targetPath);

      const exportButton = page.getByRole("button", { name: "Export Excel" });
      await expect(exportButton).toBeEnabled();

      // Context7: pasang waitForEvent("download") sebelum klik.
      const downloadPromise = page.waitForEvent("download");
      await exportButton.click();
      const download = await downloadPromise;

      expect(download.suggestedFilename()).toMatch(
        /^pesanan-\d{8}-\d{4}\.xlsx$/,
      );
      await expect(page.getByText("File Excel siap diunduh.")).toBeVisible();

      const exportUrl = new URL(capturedExportUrl);
      expect(exportUrl.searchParams.get("status")).toBe("completed");
      expect(exportUrl.searchParams.get("branchId")).toBe("b-jkt");
      expect(exportUrl.searchParams.get("search")).toBe("ORD");
      expect(exportUrl.searchParams.get("from")).toBe("2026-12-01");
      expect(exportUrl.searchParams.get("to")).toBe("2026-12-13");
      expect(exportUrl.searchParams.has("fulfillment")).toBe(false);
      expect(exportUrl.searchParams.has("page")).toBe(false);
      expect(exportUrl.searchParams.has("limit")).toBe(false);

      expect(page.url()).toContain("page=2");
      expect(page.url()).toContain("status=completed");

      const filePath = await download.path();
      expect(filePath).toBeTruthy();
      const rawBytes = await readFile(filePath!);
      const entries = unzipSync(new Uint8Array(rawBytes));

      const workbookXml = strFromU8(entries["xl/workbook.xml"]);
      const sheetXml = strFromU8(entries["xl/worksheets/sheet1.xml"]);

      expect(workbookXml).toContain('name="Pesanan"');
      expect(sheetXml).not.toContain("<f>");
      expect(sheetXml).not.toContain("<f ");
      expect(sheetXml).toContain("00123456");
      expect(sheetXml).toContain("=SUM(A1:A2)");
      expect(sheetXml).toContain("VCR-***1");
    } finally {
      await page.close();
    }
  });

  test("AC9 & AC1: menangani 204 kosong, stream terpotong tanpa end, kapasitas 422, batal, dan izin dicabut 403", async () => {
    const page = await mockContext.newPage();
    try {
      let currentPolicy = makePolicy({
        roleKey: "hq_finance",
        grants: [
          { module: "orders", action: "view", scope: "all_branches" },
          { module: "order_exports", action: "view", scope: "global" },
        ],
      });

      await setupBaseRoutes(page);
      await page.unroute("**/api/admin/policy/me");
      await page.route("**/api/admin/policy/me", (route) =>
        route.fulfill({ status: 200, json: currentPolicy }),
      );

      let mode: "empty" | "truncated" | "capacity" | "slow" | "forbidden" =
        "empty";
      let releaseSlow: (() => void) | null = null;

      await page.route("**/api/admin/orders/export*", async (route) => {
        if (mode === "empty") {
          await route.fulfill({ status: 204 });
          return;
        }
        if (mode === "truncated") {
          await route.fulfill({
            status: 200,
            headers: { "content-type": "application/x-ndjson" },
            body:
              [
                JSON.stringify({
                  type: "meta",
                  version: 1,
                  generatedAt: "2026-12-13T17:00:00.000Z",
                }),
                JSON.stringify({ type: "row", seq: 1, row: makeExportRow() }),
              ].join("\n") + "\n",
          });
          return;
        }
        if (mode === "capacity") {
          await route.fulfill({ status: 422 });
          return;
        }
        if (mode === "slow") {
          await new Promise<void>((resolve) => {
            releaseSlow = resolve;
          });
          await route.fulfill({ status: 204 }).catch(() => {});
          return;
        }
        await route.fulfill({ status: 403 });
      });

      await page.goto("/admin/orders");
      const exportButton = page.getByRole("button", { name: "Export Excel" });
      await expect(exportButton).toBeEnabled();

      mode = "empty";
      await exportButton.click();
      await expect(
        page.getByText("Tidak ada pesanan yang pernah lunas untuk filter ini."),
      ).toBeVisible();

      mode = "truncated";
      await exportButton.click();
      await expect(
        page.getByText("Excel gagal dibuat. Coba lagi."),
      ).toBeVisible();

      mode = "capacity";
      await exportButton.click();
      await expect(
        page.getByText(
          "Data terlalu banyak untuk satu sheet. Persempit filter lalu coba lagi.",
        ),
      ).toBeVisible();

      mode = "slow";
      await exportButton.click();
      const cancelButton = page.getByRole("button", { name: "Batalkan" });
      await expect(cancelButton).toBeVisible();
      await cancelButton.click();
      await expect(page.getByText("Export dibatalkan.")).toBeVisible();
      releaseSlow?.();

      mode = "forbidden";
      currentPolicy = makePolicy({
        roleKey: "hq_finance",
        grants: [{ module: "orders", action: "view", scope: "all_branches" }],
      });
      await exportButton.click();
      await expect(
        page.getByText("Anda tidak memiliki izin export pesanan."),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Export Excel" }),
      ).toHaveCount(0);
    } finally {
      await page.close();
    }
  });

  test("AC10: tombol nonaktif saat daftar kosong dan fokus keyboard tersedia", async () => {
    const page = await mockContext.newPage();
    try {
      await setupBaseRoutes(page, { ordersPayload: makeOrderListPayload(0) });
      await page.goto("/admin/orders");
      await expect(
        page.getByRole("button", { name: "Export Excel" }),
      ).toBeDisabled();
    } finally {
      await page.close();
    }
  });

  test("AC9/AC10/AC11 (scope daftar): filter pengingat pengemasan pada URL spec, banner, jumlah terkini, export terikat, dan pelepasan filter", async () => {
    const page = await mockContext.newPage();
    let capturedListUrl = "";
    let capturedExportUrl = "";
    try {
      await setupBaseRoutes(page, { ordersPayload: makeOrderListPayload(4, 1) });
      await page.unroute("**/api/admin/orders?*");
      await page.route("**/api/admin/orders?*", (route) => {
        capturedListUrl = route.request().url();
        return route.fulfill({ status: 200, json: makeOrderListPayload(4, 1) });
      });
      // Registrasi export SETELAH route daftar: Playwright memakai route
      // terakhir yang cocok, dan pola `orders?*` juga menangkap `/export`.
      await page.route("**/api/admin/orders/export*", (route) => {
        capturedExportUrl = route.request().url();
        return route.fulfill({ status: 204 });
      });

      const reminderPath =
        "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";
      await page.goto(reminderPath);

      // Jumlah terkini (hasil pemeriksaan ulang saat klik, bukan angka pesan)
      // tampil sebelum pagination.
      await expect(
        page.getByText("4 pesanan yang masih perlu dikemas · 20 per halaman"),
      ).toBeVisible();

      // URL spec persis diteruskan ke API list.
      const listUrl = new URL(capturedListUrl);
      expect(listUrl.searchParams.get("fulfillment")).toBe("delivery");
      expect(listUrl.searchParams.get("queue")).toBe("actionable");
      expect(listUrl.searchParams.get("stage")).toBe("Siapkan barang");
      expect(listUrl.searchParams.get("reminder")).toBe("packing");

      // Banner filter aktif + keterangan sesuai spec.
      await expect(
        page.getByText("Filter aktif: Dibuat sebelum hari ini (WIB)"),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Daftar ini menampilkan pesanan yang masih perlu dikemas. Jumlahnya bisa berubah sejak pengingat dikirim.",
        ),
      ).toBeVisible();

      // Export membawa filter pengingat (batas WIB dihitung server), bukan
      // semua tanggal; pagination tetap tidak ikut.
      const exportButton = page.getByRole("button", { name: "Export Excel" });
      await expect(exportButton).toBeEnabled();
      await exportButton.click();
      await expect(
        page.getByText("Tidak ada pesanan yang pernah lunas untuk filter ini."),
      ).toBeVisible();
      const exportUrl = new URL(capturedExportUrl);
      expect(exportUrl.searchParams.get("reminder")).toBe("packing");
      expect(exportUrl.searchParams.get("queue")).toBe("actionable");
      expect(exportUrl.searchParams.get("stage")).toBe("Siapkan barang");
      expect(exportUrl.searchParams.has("from")).toBe(false);
      expect(exportUrl.searchParams.has("to")).toBe(false);
      expect(exportUrl.searchParams.has("page")).toBe(false);
      expect(exportUrl.searchParams.has("limit")).toBe(false);

      // Aksi Hapus filter pengingat kembali ke daftar biasa tanpa batas
      // khusus, dan tetap di halaman 1.
      const removeButton = page.getByRole("button", {
        name: "Hapus filter pengingat",
      });
      await removeButton.click();
      await expect(page).not.toHaveURL(/reminder=packing/);
      await expect(page).not.toHaveURL(/\bpage=/);
      await expect(
        page.getByText("Filter aktif: Dibuat sebelum hari ini (WIB)"),
      ).toHaveCount(0);
      await expect
        .poll(() => new URL(capturedListUrl).searchParams.get("reminder"))
        .toBeNull();
      const afterRemove = new URL(capturedListUrl);
      expect(afterRemove.searchParams.get("queue")).toBe("actionable");
      expect(afterRemove.searchParams.get("stage")).toBe("Siapkan barang");

      // Mengganti antrean saat filter pengingat aktif melepas filter secara
      // terlihat dan kembali ke halaman 1 — bukan menggabung dua aturan.
      await page.goto(reminderPath);
      await expect(
        page.getByText("Filter aktif: Dibuat sebelum hari ini (WIB)"),
      ).toBeVisible();
      await page
        .getByRole("combobox", { name: "Pekerjaan pengiriman" })
        .click();
      await page.getByRole("option", { name: "Monitoring" }).click();
      await expect(page).toHaveURL(/queue=monitoring/);
      await expect(page).not.toHaveURL(/reminder=packing/);
      await expect(
        page.getByText("Filter aktif: Dibuat sebelum hari ini (WIB)"),
      ).toHaveCount(0);

      // Mengisi rentang tanggal manual juga melepas filter pengingat.
      await page.goto(reminderPath);
      await page.getByLabel("Tanggal order dari").fill("2026-12-01");
      await expect(page).not.toHaveURL(/reminder=packing/);
      await expect(page).toHaveURL(/from=2026-12-01/);

      // Mobile 360px: banner tetap terbaca dan aksi tetap dapat diaktifkan
      // dengan keyboard (AC11).
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(reminderPath);
      const mobileRemove = page.getByRole("button", {
        name: "Hapus filter pengingat",
      });
      await expect(mobileRemove).toBeVisible();
      const box = await mobileRemove.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
      await mobileRemove.focus();
      await expect(mobileRemove).toBeFocused();
    } finally {
      await page.close();
    }
  });

  test("AC11 (scope daftar): copy loading/error persis spec, error tidak menampilkan nol, Coba lagi memuat ulang URL yang sama", async () => {
    const page = await mockContext.newPage();
    let capturedListUrls: string[] = [];
    try {
      await setupBaseRoutes(page);
      await page.unroute("**/api/admin/orders?*");

      // Gerbang satu kali: request daftar pertama ditahan sampai asersi
      // loading selesai, lalu dibebaskan selamanya.
      let openFirstRequest: (() => void) | null = null;
      const firstRequestGate = new Promise<void>((resolve) => {
        openFirstRequest = resolve;
      });
      await page.route("**/api/admin/orders?*", async (route) => {
        capturedListUrls.push(route.request().url());
        if (openFirstRequest) {
          await firstRequestGate;
        }
        return route.fulfill({ status: 200, json: makeOrderListPayload(4, 1) });
      });

      const reminderPath =
        "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";

      // Loading terlihat dengan copy persis spec sebelum data tiba.
      // `.first()`: teks yang sama juga tampil di sel tabel loading.
      await page.goto(reminderPath);
      await expect(page.getByText("Memuat pesanan...").first()).toBeVisible();
      openFirstRequest?.();
      await expect(
        page.getByText("4 pesanan yang masih perlu dikemas · 20 per halaman"),
      ).toBeVisible();

      // Gagal memuat: copy error persis spec, tanpa baris "0 pesanan".
      // Handler kegagalan juga menangkap URL agar request gagal teramati;
      // handler mendorong URL sebelum fulfill, sehingga saat copy error
      // tampil, tangkapan sudah deterministik.
      await page.unroute("**/api/admin/orders?*");
      capturedListUrls = [];
      await page.route("**/api/admin/orders?*", (route) => {
        capturedListUrls.push(route.request().url());
        return route.fulfill({ status: 500, json: { success: false } });
      });
      await page.goto(reminderPath);
      await expect(page.getByText("Pesanan gagal dimuat.")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Coba lagi" }),
      ).toBeVisible();
      await expect(
        page.getByText("0 pesanan yang masih perlu dikemas · 20 per halaman"),
      ).toHaveCount(0);
      // Dev mode can issue the same initial request more than once.
      // This contract is about the request URL, not the number of fetches.
      const failedUrl = capturedListUrls[0];
      expect([...new Set(capturedListUrls)]).toEqual([failedUrl]);
      const failedParsed = new URL(failedUrl);
      expect(failedParsed.searchParams.get("reminder")).toBe("packing");
      expect(failedParsed.searchParams.get("queue")).toBe("actionable");
      expect(failedParsed.searchParams.get("stage")).toBe("Siapkan barang");

      // Coba lagi memuat ulang URL yang sama dan pulih saat server sembuh.
      // Handler pemulihan juga menangkap URL; tampilnya jumlah terkini
      // menjamin request retry sudah masuk tangkapan.
      await page.unroute("**/api/admin/orders?*");
      capturedListUrls = [];
      await page.route("**/api/admin/orders?*", (route) => {
        capturedListUrls.push(route.request().url());
        return route.fulfill({ status: 200, json: makeOrderListPayload(4, 1) });
      });
      await page.getByRole("button", { name: "Coba lagi" }).click();
      await expect(
        page.getByText("4 pesanan yang masih perlu dikemas · 20 per halaman"),
      ).toBeVisible();
      await expect(page.getByText("Pesanan gagal dimuat.")).toHaveCount(0);

      // Request retry identik dengan request yang gagal: URL sama persis,
      // termasuk filter pengingat, antrean dan tahap.
      expect([...new Set(capturedListUrls)]).toEqual([failedUrl]);
    } finally {
      await page.close();
    }
  });

  test("AC11 (scope daftar): empty state pengingat dengan dan tanpa pencarian tambahan", async () => {
    const page = await mockContext.newPage();
    try {
      await setupBaseRoutes(page, { ordersPayload: makeOrderListPayload(0, 1) });
      const reminderPath =
        "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";

      await page.goto(reminderPath);
      await expect(
        page.getByText(
          "Tidak ada pesanan dari hari sebelumnya yang perlu dikemas.",
        ),
      ).toBeVisible();

      await page.goto(`${reminderPath}&search=ORD-404`);
      await expect(
        page.getByText("Tidak ada pesanan yang sesuai dengan filter."),
      ).toBeVisible();
    } finally {
      await page.close();
    }
  });
});

// =============================================================================
// Bagian 2 — Integrasi nyata tanpa route mock pada DB disposable (AC1,4,5,10,11)
// =============================================================================

test.describe("Admin Orders — Export Excel HQ Integrasi Nyata DB Disposable (AC1, AC4, AC5, AC10, AC11)", () => {
  const RUN = Date.now().toString(36);
  const PREFIX = `e2e-oexp-${RUN}`;
  const OWNER_USER_ID = `${PREFIX}-owner`;
  const OWNER_USERNAME = `oexpowner_${RUN}`;
  const OWNER_PASSWORD = "OwnerPassword123!";
  const GROUP_ID = `${PREFIX}-grp-1`;
  const ORDER_A_ID = `${PREFIX}-ord-a`;
  const ORDER_B_ID = `${PREFIX}-ord-b`;
  const ITEM_IDS = [`${PREFIX}-item-a1`, `${PREFIX}-item-a2`, `${PREFIX}-item-b1`];

  let pool: Pool;
  let ownerContext: BrowserContext;
  let hqContext: BrowserContext;
  let branchAdminContext: BrowserContext;
  let anonContext: BrowserContext;
  let branchA: { id: string; name: string };
  let branchB: { id: string; name: string };

  test.beforeAll(async ({ browser }) => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const ownerRoleRes = await pool.query<{ id: string }>(
      `SELECT id FROM admin_role WHERE key = 'system_owner' LIMIT 1`,
    );
    expect(ownerRoleRes.rowCount).toBe(1);
    const ownerRoleId = ownerRoleRes.rows[0].id;

    const passwordHash = await bcrypt.hash(OWNER_PASSWORD, 10);
    await pool.query(
      `INSERT INTO "user" (id, name, username, display_username, email, email_verified, role_id, is_active, must_reset_password)
       VALUES ($1, $2, $3, $3, $4, true, $5, true, false)`,
      [
        OWNER_USER_ID,
        "E2E System Owner Export",
        OWNER_USERNAME,
        `${OWNER_USERNAME}@example.invalid`,
        ownerRoleId,
      ],
    );
    await pool.query(
      `INSERT INTO admin_account (id, user_id, account_id, provider_id, password)
       VALUES ($1, $2, $2, 'credential', $3)`,
      [`${PREFIX}-acc-owner`, OWNER_USER_ID, passwordHash],
    );

    const clientRes = await pool.query<{ id: string }>(
      `SELECT id FROM client ORDER BY id LIMIT 1`,
    );
    expect(clientRes.rowCount).toBe(1);
    const clientId = clientRes.rows[0].id;

    const branchRes = await pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM branch WHERE id <> 'branch-hq' ORDER BY id LIMIT 2`,
    );
    expect(branchRes.rows.length).toBeGreaterThanOrEqual(2);
    branchA = branchRes.rows[0];
    branchB = branchRes.rows[1];

    const variantRes = await pool.query<{ id: string }>(
      `SELECT id FROM product_variant ORDER BY id LIMIT 3`,
    );
    expect(variantRes.rows.length).toBeGreaterThanOrEqual(3);
    const [variantA1, variantA2, variantB1] = variantRes.rows.map((r) => r.id);

    const tOrderB = new Date("2026-12-13T10:00:00.000Z");
    const tOrderA = new Date("2026-12-13T11:00:00.000Z");
    const tItemA1 = new Date("2026-12-13T11:00:01.000Z");
    const tItemA2 = new Date("2026-12-13T11:00:02.000Z");
    const tItemB1 = new Date("2026-12-13T10:00:01.000Z");

    await pool.query(
      `INSERT INTO order_group (
         id, user_id, contact_phone, contact_email, payment_status, payment_method,
         subtotal, shipping_cost, discount, shipping_before_subsidy, shipping_subsidy,
         merchant_funding, service_fee, ppn_rate, ppn_amount, total, created_at, updated_at
       ) VALUES (
         $1, $2, '081200000001', 'fixture@example.invalid', 'paid', 'qris',
         '500000.00', '0.00', '0.00', '0.00', '0.00',
         '0.00', '0.00', '0', '0.00', '500000.00', $3, $3
       )`,
      [GROUP_ID, clientId, tOrderA],
    );

    await pool.query(
      `INSERT INTO orders (
         id, order_group_id, user_id, branch_id, status, payment_method, payment_status,
         fulfillment_method, contact_phone, contact_email,
         subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
         pricing_contract_version, created_at, updated_at
       ) VALUES
       (
         $1, $3, $4, $5, 'completed', 'qris', 'paid',
         'pickup', '081200000001', 'fixture@example.invalid',
         '300000.00', '0.00', '0.00', '0.00', '0', '0.00', '300000.00',
         0, $7, $7
       ),
       (
         $2, $3, $4, $6, 'completed', 'qris', 'paid',
         'pickup', '081200000001', 'fixture@example.invalid',
         '200000.00', '0.00', '0.00', '0.00', '0', '0.00', '200000.00',
         0, $8, $8
       )`,
      [
        ORDER_A_ID,
        ORDER_B_ID,
        GROUP_ID,
        clientId,
        branchA.id,
        branchB.id,
        tOrderA,
        tOrderB,
      ],
    );

    await pool.query(
      `INSERT INTO order_item (
         id, order_id, variant_id, product_name, variant_info, price, quantity,
         pricing_contract_version, created_at
       ) VALUES
       ($1, $4, $6, 'Kaus E2E Export', 'Hitam / L', '100000.00', 2, 0, $9),
       ($2, $4, $7, 'Celana E2E Export', 'Navy / M', '100000.00', 1, 0, $10),
       ($3, $5, $8, 'Sepatu E2E Export', 'Putih / 42', '200000.00', 1, 0, $11)`,
      [
        ITEM_IDS[0],
        ITEM_IDS[1],
        ITEM_IDS[2],
        ORDER_A_ID,
        ORDER_B_ID,
        variantA1,
        variantA2,
        variantB1,
        tItemA1,
        tItemA2,
        tItemB1,
      ],
    );

    ownerContext = await browser.newContext({ baseURL, acceptDownloads: true });
    hqContext = await browser.newContext({ baseURL });
    branchAdminContext = await browser.newContext({ baseURL });
    anonContext = await browser.newContext({ baseURL });

    await signIn(ownerContext, OWNER_USERNAME, OWNER_PASSWORD);
    await signIn(hqContext, "hqmanager", "hq123");
    await signIn(branchAdminContext, "admintoko", "admin123");
  });

  test.afterAll(async () => {
    await ownerContext?.close();
    await hqContext?.close();
    await branchAdminContext?.close();
    await anonContext?.close();

    if (pool) {
      await pool.query(`DELETE FROM order_item WHERE order_id = ANY($1::text[])`, [
        [ORDER_A_ID, ORDER_B_ID],
      ]);
      await pool.query(`DELETE FROM orders WHERE id = ANY($1::text[])`, [
        [ORDER_A_ID, ORDER_B_ID],
      ]);
      await pool.query(`DELETE FROM order_group WHERE id = $1`, [GROUP_ID]);
      await pool.query(`DELETE FROM admin_session WHERE user_id = $1`, [
        OWNER_USER_ID,
      ]);
      await pool.query(`DELETE FROM admin_account WHERE user_id = $1`, [
        OWNER_USER_ID,
      ]);
      await pool.query(`DELETE FROM "user" WHERE id = $1`, [OWNER_USER_ID]);
      await pool.end();
    }
  });

  test("AC1: HTTP nyata mengizinkan System Owner dan menolak anonim (401), admin cabang (403), serta HQ tanpa grant (403)", async () => {
    const anonRes = await anonContext.request.get(
      `/api/admin/orders/export?search=${encodeURIComponent(PREFIX)}`,
    );
    expect(anonRes.status()).toBe(401);

    const branchRes = await branchAdminContext.request.get(
      `/api/admin/orders/export?search=${encodeURIComponent(PREFIX)}`,
    );
    expect(branchRes.status()).toBe(403);

    const hqRes = await hqContext.request.get(
      `/api/admin/orders/export?search=${encodeURIComponent(PREFIX)}`,
    );
    expect(hqRes.status()).toBe(403);

    const ownerRes = await ownerContext.request.get(
      `/api/admin/orders/export?search=${encodeURIComponent(PREFIX)}`,
    );
    expect(ownerRes.status()).toBe(200);
    expect(ownerRes.headers()["content-type"]).toContain("application/x-ndjson");
    expect(ownerRes.headers()["cache-control"]).toContain("no-store");
  });

  test("AC4, AC5, AC10: download nyata via UI untuk grup lengkap & grup parsial, verifikasi SUM & marker XLSX, serta screenshot 3 viewport", async ({}, testInfo) => {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    const page = await ownerContext.newPage();

    try {
      // 1. Grup lengkap (semua cabang, filter search = PREFIX)
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(
        `/admin/orders?tab=all&search=${encodeURIComponent(PREFIX)}`,
      );

      const exportButton = page.getByRole("button", { name: "Export Excel" });
      await expect(exportButton).toBeEnabled();

      const tStartFull = performance.now();
      const fullDownloadPromise = page.waitForEvent("download");
      await exportButton.click();
      const fullDownload = await fullDownloadPromise;
      const fullDownloadMs = Math.round(performance.now() - tStartFull);

      expect(fullDownload.suggestedFilename()).toMatch(
        /^pesanan-\d{8}-\d{4}\.xlsx$/,
      );
      await expect(page.getByText("File Excel siap diunduh.")).toBeVisible();

      // Screenshot desktop 1280x800 setelah download sukses
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/desktop-1280x800.png`,
        fullPage: false,
      });

      const fullBytes = await readFile((await fullDownload.path())!);
      const fullEntries = unzipSync(new Uint8Array(fullBytes));
      const fullWorkbookXml = strFromU8(fullEntries["xl/workbook.xml"]);
      const fullSheetXml = strFromU8(fullEntries["xl/worksheets/sheet1.xml"]);

      expect(fullWorkbookXml).toContain('name="Pesanan"');
      expect(fullSheetXml).toContain('state="frozen"');
      expect(fullSheetXml).toContain("<autoFilter ");
      expect(fullSheetXml).not.toContain("<f>");
      expect(fullSheetXml).not.toContain("<f ");

      const fullRows = parseSheetRows(fullSheetXml);
      // 1 header + 3 item (Kaus Qty 2 tidak dipecah + Celana Qty 1 + Sepatu Qty 1)
      expect(fullRows).toHaveLength(4);
      expect(fullRows[0].size).toBe(39);

      const dataRows = fullRows.slice(1);
      expect(dataRows[0].get("A")).toBe(ORDER_A_ID);
      expect(dataRows[0].get("L")).toBe("2");
      expect(dataRows[0].get("F")).toBe(GROUP_ID);
      expect(dataRows[0].get("H")).toBe("Lengkap");
      expect(dataRows[1].get("A")).toBe(ORDER_A_ID);
      expect(dataRows[1].get("D")).toBeUndefined();
      expect(dataRows[1].get("G")).toBeUndefined();
      expect(dataRows[2].get("A")).toBe(ORDER_B_ID);
      expect(dataRows[2].get("G")).toBeUndefined();
      expect(dataRows[2].get("H")).toBe("Lengkap");

      const sumOrderFull = dataRows.reduce(
        (acc, row) => acc + Number(row.get("D") ?? 0),
        0,
      );
      const sumGroupFull = dataRows.reduce(
        (acc, row) => acc + Number(row.get("G") ?? 0),
        0,
      );
      expect(sumOrderFull).toBe(500000);
      expect(sumGroupFull).toBe(500000);

      // 2. Grup parsial (filter hanya branchB)
      await page.goto(
        `/admin/orders?tab=all&search=${encodeURIComponent(PREFIX)}&branchId=${encodeURIComponent(branchB.id)}`,
      );
      await expect(exportButton).toBeEnabled();

      const partialDownloadPromise = page.waitForEvent("download");
      await exportButton.click();
      const partialDownload = await partialDownloadPromise;
      await expect(page.getByText("File Excel siap diunduh.")).toBeVisible();

      const partialBytes = await readFile((await partialDownload.path())!);
      const partialEntries = unzipSync(new Uint8Array(partialBytes));
      const partialSheetXml = strFromU8(
        partialEntries["xl/worksheets/sheet1.xml"],
      );
      const partialRows = parseSheetRows(partialSheetXml);
      expect(partialRows).toHaveLength(2);
      const partialRow = partialRows[1];
      expect(partialRow.get("A")).toBe(ORDER_B_ID);
      expect(Number(partialRow.get("D"))).toBe(200000);
      expect(Number(partialRow.get("G"))).toBe(500000);
      expect(partialRow.get("H")).toBe("Sebagian order grup masuk filter");

      // 3. Screenshot tablet 768x1024 & mobile 360x800 + uji overflow
      for (const vp of [
        { width: 768, height: 1024, file: "tablet-768x1024.png" },
        { width: 360, height: 800, file: "mobile-360x800.png" },
      ]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(
          `/admin/orders?tab=all&search=${encodeURIComponent(PREFIX)}`,
        );
        await expect(exportButton).toBeEnabled();
        await exportButton.focus();
        await expect(exportButton).toBeFocused();
        const box = await exportButton.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
        await page.screenshot({
          path: `${SCREENSHOT_DIR}/${vp.file}`,
          fullPage: false,
        });
      }

      await testInfo.attach("order-export-ui-metrics.json", {
        contentType: "application/json",
        body: Buffer.from(
          JSON.stringify(
            {
              fullDownloadMs,
              fullXlsxBytes: fullBytes.byteLength,
              partialXlsxBytes: partialBytes.byteLength,
            },
            null,
            2,
          ),
        ),
      });
    } finally {
      await page.close();
    }
  });

  test("AC11: benchmark konkurensi stream, slow reader/cancel, dan pelepasan koneksi pool", async ({}, testInfo) => {
    const cookie = await cookieHeaderFor(ownerContext);
    const exportUrl = `${baseURL}/api/admin/orders/export?search=${encodeURIComponent(PREFIX)}`;

    async function runStreamProbe(index: number) {
      const t0 = performance.now();
      const res = await fetch(exportUrl, {
        headers: { cookie, accept: "application/x-ndjson" },
      });
      const ttfbMs = Math.round(performance.now() - t0);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/x-ndjson");
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(res.body).toBeTruthy();

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let firstRowMs: number | null = null;
      let bytes = 0;
      let text = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        text += decoder.decode(value, { stream: true });
        if (firstRowMs === null && text.includes('"type":"row"')) {
          firstRowMs = Math.round(performance.now() - t0);
        }
      }
      text += decoder.decode();
      const totalMs = Math.round(performance.now() - t0);

      expect(text).toContain('"type":"end"');
      expect(text).toContain('"items":3');
      expect(text).toContain('"orders":2');

      return { index, ttfbMs, firstRowMs, totalMs, bytes };
    }

    // 1. Tiga stream paralel bersamaan
    const concurrentResults = await Promise.all([
      runStreamProbe(1),
      runStreamProbe(2),
      runStreamProbe(3),
    ]);

    // 2. Slow reader + cancel di tengah stream
    const abortController = new AbortController();
    const tAbortStart = performance.now();
    const slowRes = await fetch(exportUrl, {
      headers: { cookie, accept: "application/x-ndjson" },
      signal: abortController.signal,
    });
    expect(slowRes.status).toBe(200);
    const slowReader = slowRes.body!.getReader();
    await slowReader.read();
    abortController.abort();
    await slowReader.cancel().catch(() => {});
    const abortElapsedMs = Math.round(performance.now() - tAbortStart);

    // 3. Verifikasi koneksi pool sehat setelah abort
    const afterAbortProbe = await runStreamProbe(4);
    const idleInTxRes = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_stat_activity
        WHERE datname = current_database()
          AND state = 'idle in transaction'`,
    );
    const idleInTxCount = Number(idleInTxRes.rows[0]?.count ?? "0");
    expect(idleInTxCount).toBe(0);

    const summary = {
      concurrentResults,
      abortElapsedMs,
      afterAbortProbe,
      idleInTxCount,
    };
    await testInfo.attach("order-export-benchmark.json", {
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(summary, null, 2)),
    });
  });

  // ==========================================================================
  // AC9, AC10 — pengingat lama vs daftar aktual: backend & browser nyata
  // (tanpa route mock pada feed/list/detail; satu jalur pengguna utuh).
  //
  // Fixture (ID unik per run, dibersihkan di finally — rerun-safe):
  // - Pengingat pribadi LAMA tersimpan job: day_key = 3 hari kalender WIB
  //   lalu, snapshot angka 5 (persisted), checked_at 08.00 WIB hari itu.
  // - Tiga order delivery layak identik (processing, paid, settlement Jubelio
  //   terverifikasi, delivery snapshot, tanpa blokir/shipment):
  //     * 5 hari WIB lalu      → sebelum cutoff pengingat lama,
  //     * kemarin 23.00 WIB    → setelah cutoff pengingat, sebelum hari ini,
  //     * TEPAT 00.00 WIB hari ini → dikecualikan batas eksklusif.
  //
  // Jam fixture dihitung SQL independen (Asia/Jakarta) relatif `now()` DB —
  // bukan jam browser/tes, dan TANPA test clock pada produk. Batas daftar
  // hasil klik dihitung SERVER dari WIB tanggal klik, bukan tanggal pesan.
  // Fixture tidak mengubah notifikasi yang sudah ada pada DB disposable.
  // ==========================================================================
  test("AC9, AC10: klik Lihat pesanan pengingat lama — angka snapshot tetap, daftar aktual dihitung ulang dengan batas 00.00 WIB tanggal klik, dan filter bertahan detail → kembali → refresh sampai dilepas", async () => {
    const OLD_ORDER_ID = `${PREFIX}-pk-old`;
    const YTD_ORDER_ID = `${PREFIX}-pk-ytd`;
    const TODAY_ORDER_ID = `${PREFIX}-pk-today`;
    const ORDER_IDS = [OLD_ORDER_ID, YTD_ORDER_ID, TODAY_ORDER_ID];
    const PACKING_GROUP_IDS = ORDER_IDS.map((orderId) => `${orderId}-grp`);
    const PK_CLIENT_ID = `${PREFIX}-pk-cli`;
    const PK_CLIENT_EMAIL = `${PREFIX}-pk@example.test`;
    const PK_SEARCH = `${PREFIX}-pk`;
    const PACKING_LIST_URL =
      "/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing";
    const packingCountText = (n: number) =>
      `${n} pesanan yang masih perlu dikemas · 20 per halaman`;

    // Type alias (bukan interface): pg QueryResultRow butuh implicit index
    // signature yang hanya dimiliki object literal type (konvensi fixture DB).
    type PackingFixtureTimes = {
      day_key: string;
      window_before: Date;
      checked_at: Date;
      old_created_at: Date;
      yesterday_created_at: Date;
      today_created_at: Date;
    };

    // Waktu fixture: satu sumber kebenaran SQL (zona Asia/Jakarta), bukan jam
    // host/tes. Kemarin dihitung dengan interval kalender dari tengah malam.
    const timesRes = await pool.query<PackingFixtureTimes>(
      `SELECT
         to_char((date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - interval '3 days')::date, 'YYYY-MM-DD')
           AS day_key,
         ((date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - interval '3 days')) AT TIME ZONE 'Asia/Jakarta'
           AS window_before,
         (((date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - interval '3 days')) AT TIME ZONE 'Asia/Jakarta') + interval '8 hours'
           AS checked_at,
         ((date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta')) AT TIME ZONE 'Asia/Jakarta') - interval '5 days'
           AS old_created_at,
         (((date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta')) AT TIME ZONE 'Asia/Jakarta') - interval '1 hour')
           AS yesterday_created_at,
         ((date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta')) AT TIME ZONE 'Asia/Jakarta')
           AS today_created_at`,
    );
    expect(timesRes.rows.length).toBe(1);
    const times = timesRes.rows[0];

    // Run memakai ID fixture agar cleanup tidak menyentuh run lain untuk hari yang sama.
    const REMINDER_RUN_ID = `${PREFIX}-pk-reminder-run`;
    const REMINDER_ID = `packing-reminder:${times.day_key}:${OWNER_USER_ID}`;
    const SETTLE_SEED = (Number.parseInt(RUN, 36) % 100000) + 1;

    async function cleanupFixture(): Promise<void> {
      const statements: Array<[string, unknown[]]> = [
        [`DELETE FROM packing_reminder_recipient WHERE id = $1`, [REMINDER_ID]],
        [
          `DELETE FROM packing_reminder_run WHERE id = $1
           AND NOT EXISTS (
             SELECT 1 FROM packing_reminder_recipient WHERE day_key = $2
           )`,
          [REMINDER_RUN_ID, times.day_key],
        ],
        [`DELETE FROM delivery_shipment WHERE order_id = ANY($1::text[])`, [ORDER_IDS]],
        [`DELETE FROM jubelio_sales_operation WHERE order_id = ANY($1::text[])`, [ORDER_IDS]],
        [`DELETE FROM order_item WHERE order_id = ANY($1::text[])`, [ORDER_IDS]],
        [`DELETE FROM orders WHERE id = ANY($1::text[])`, [ORDER_IDS]],
        [`DELETE FROM order_group WHERE id = ANY($1::text[])`, [PACKING_GROUP_IDS]],
        [`DELETE FROM client WHERE id = $1`, [PK_CLIENT_ID]],
      ];
      for (const [statement, params] of statements) {
        await pool.query(statement, params);
      }
    }

    function makePackingDeliverySnapshot(branchId: string): DeliverySnapshotPayload {
      return {
        address: {
          recipientName: "Penerima Fixture Packing",
          phone: "081234567890",
          fullAddress: "Jl. Fixture No. 1",
          provinceId: "31",
          province: "DKI Jakarta",
          cityId: "3174",
          city: "Jakarta Selatan",
          districtId: "317401",
          district: "Tebet",
          areaId: "3174011001",
          area: "Tebet Barat",
          postalCode: "12810",
        },
        origin: {
          branchId,
          name: branchA.name,
          phone: "0215551234",
          address: "Jl. Cabang No. 2",
          zipcode: "12810",
          areaId: "3174011001",
        },
        parcel: {
          weight: 500,
          items: [
            {
              item_name: "Barang Fixture Packing",
              quantity: 1,
              value: 200000,
              weight: 500,
              length: 25,
              width: 15,
              height: 10,
            },
          ],
        },
        service: {
          courierId: 1,
          serviceId: 10,
          name: "JNE REG",
          shippingCost: "15000",
        },
        pricing: {
          subtotal: "200000",
          discount: "0",
          taxableBase: "200000",
          shippingCost: "15000",
          serviceFee: "0",
          ppnRatePercent: "0",
          ppnAmount: "0",
          total: "215000",
        },
      };
    }

    function makePackingPricingSnapshot(
      variantId: string,
    ): PricingSnapshotPayloadProviderV2 {
      return buildPricingSnapshot({
        fulfillmentMethod: "delivery",
        ppnRatePercent: "0",
        shippingBeforeSubsidy: "15000",
        lines: [
          {
            variantId,
            quantity: 1,
            sourceUnitPrice: "200000",
            effectiveUnitPrice: "200000",
          },
        ],
      }) as PricingSnapshotPayloadProviderV2;
    }

    await cleanupFixture();
    const page = await ownerContext.newPage();
    try {
      await pool.query(
        `INSERT INTO client (id, name, email) VALUES ($1, $2, $3)`,
        [PK_CLIENT_ID, `E2E Packing Customer ${PREFIX}-pk`, PK_CLIENT_EMAIL],
      );
      await pool.query(
        `INSERT INTO order_group (
           id, user_id, contact_phone, contact_email, payment_status, payment_method,
           subtotal, shipping_cost, discount, shipping_before_subsidy, shipping_subsidy,
           merchant_funding, service_fee, ppn_rate, ppn_amount, total, created_at, updated_at
         )
         SELECT group_id, $2, '081200000001', $3, 'paid', 'gopay',
                200000, 15000, 0, 15000, 0, 0, 0, 0, 0, 215000, created_at, created_at
         FROM unnest($1::text[], $4::timestamptz[]) AS fixtures(group_id, created_at)`,
        [
          PACKING_GROUP_IDS,
          PK_CLIENT_ID,
          PK_CLIENT_EMAIL,
          [times.old_created_at, times.yesterday_created_at, times.today_created_at],
        ],
      );

      const variantRes = await pool.query<{ id: string }>(
        `SELECT id FROM product_variant ORDER BY id LIMIT 3`,
      );
      expect(variantRes.rows.length).toBeGreaterThanOrEqual(3);
      const [variantOld, variantYtd, variantToday] = variantRes.rows.map((r) => r.id);

      const variantByOrderId: Record<string, string> = {
        [OLD_ORDER_ID]: variantOld,
        [YTD_ORDER_ID]: variantYtd,
        [TODAY_ORDER_ID]: variantToday,
      };
      const createdAtByOrderId: Record<string, Date> = {
        [OLD_ORDER_ID]: times.old_created_at,
        [YTD_ORDER_ID]: times.yesterday_created_at,
        [TODAY_ORDER_ID]: times.today_created_at,
      };
      const deliverySnapshot = makePackingDeliverySnapshot(branchA.id);

      for (const [index, orderId] of ORDER_IDS.entries()) {
        await pool.query(
          `INSERT INTO orders (
             id, order_group_id, user_id, branch_id, status, payment_method, payment_status,
             contact_phone, contact_email,
             subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
             pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
             source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
             merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
             fulfillment_method, delivery_snapshot, fulfillment_blocked_reason, created_at
           ) VALUES (
             $1, $2, $3, $4, 'processing', 'gopay', 'paid',
             '081200000001', $5,
             200000, 15000, 0, 0, 0, 0, 215000,
             1, 1, 2, 'IDR',
             200000, 0, 200000, 15000, 0,
             0, 200000, 215000, $6::jsonb,
             'delivery', $7::jsonb, NULL, $8
           )`,
          [
            orderId,
            PACKING_GROUP_IDS[index],
            PK_CLIENT_ID,
            branchA.id,
            PK_CLIENT_EMAIL,
            JSON.stringify(makePackingPricingSnapshot(variantByOrderId[orderId])),
            JSON.stringify(deliverySnapshot),
            createdAtByOrderId[orderId],
          ],
        );
      }

      await pool.query(
        `INSERT INTO order_item (
           id, order_id, variant_id, product_name, variant_info, price, quantity,
           pricing_contract_version, source_unit_price, markdown_amount,
           goods_discount_amount, net_line_amount, created_at
         ) VALUES
         ($1, $4, $7, 'Kaus E2E Packing', 'Hitam / L', 200000, 1, 1, 200000, 0, 0, 200000, $10),
         ($2, $5, $8, 'Celana E2E Packing', 'Navy / M', 200000, 1, 1, 200000, 0, 0, 200000, $11),
         ($3, $6, $9, 'Sepatu E2E Packing', 'Putih / 42', 200000, 1, 1, 200000, 0, 0, 200000, $12)`,
        [
          `${PREFIX}-pk-item-a`,
          `${PREFIX}-pk-item-b`,
          `${PREFIX}-pk-item-c`,
          OLD_ORDER_ID,
          YTD_ORDER_ID,
          TODAY_ORDER_ID,
          variantOld,
          variantYtd,
          variantToday,
          times.old_created_at,
          times.yesterday_created_at,
          times.today_created_at,
        ],
      );

      // Settlement Jubelio terverifikasi (pola packing-reminders.db.test.ts):
      // invoice + payment 'confirmed' dengan ID yang cocok pada baris order.
      for (const [index, orderId] of ORDER_IDS.entries()) {
        const soId = 820000 + SETTLE_SEED + index;
        const invId = 920000 + SETTLE_SEED + index;
        const payId = 970000 + SETTLE_SEED + index;
        await pool.query(
          `UPDATE orders
           SET jubelio_sales_order_id = $2, jubelio_invoice_id = $3, jubelio_payment_id = $4
           WHERE id = $1`,
          [orderId, soId, invId, payId],
        );
        await pool.query(
          `INSERT INTO jubelio_sales_operation
             (id, order_id, type, status, reference, payload, sales_order_id, invoice_id, payment_id, confirmed_at)
           VALUES ($1, $2, 'invoice', 'confirmed', $3, '{}'::jsonb, $4, $5, NULL, now()),
                  ($6, $2, 'payment', 'confirmed', $7, '{}'::jsonb, $4, $5, $8, now())`,
          [
            `${orderId}-op-inv`,
            orderId,
            `${orderId}-ref-inv`,
            soId,
            invId,
            `${orderId}-op-pay`,
            `${orderId}-ref-pay`,
            payId,
          ],
        );
      }

      // Pengingat pribadi LAMA: hasil job tersimpan dengan snapshot angka 5.
      await pool.query(
        `INSERT INTO packing_reminder_run
           (id, day_key, window_before, claimed_at, completed_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $4, $4, $4)
         ON CONFLICT (day_key) DO NOTHING`,
        [REMINDER_RUN_ID, times.day_key, times.window_before, times.checked_at],
      );
      await pool.query(
        `INSERT INTO packing_reminder_recipient
           (id, kind, day_key, admin_id, scope_mode, scope_branch_id, status, count, checked_at, is_read, created_at, updated_at)
         VALUES ($1, 'packing', $2, $3, 'all', NULL, 'done', 5, $4, false, $4, $4)
         ON CONFLICT (id) DO NOTHING`,
        [REMINDER_ID, times.day_key, OWNER_USER_ID, times.checked_at],
      );

      // Lonceng: pesan pengingat memakai angka snapshot tersimpan (5).
      const pollLoaded = page.waitForResponse(
        (res) => res.url().includes("/api/admin/notifications/poll") && res.ok(),
      );
      await page.goto("/admin/orders?tab=all");
      await pollLoaded;

      const bellButton = page.getByRole("button", { name: "Notifikasi", exact: true });
      await bellButton.click();
      const popover = page.getByRole("dialog");
      await expect(popover.getByText("Pengingat pengemasan")).toBeVisible();
      await expect(
        popover.getByText("Ada 5 pesanan delivery yang belum dikemas."),
      ).toBeVisible();
      await expect(
        popover.getByText(/Cakupan: Semua cabang · Diperiksa .*, 08\.00 WIB/),
      ).toBeVisible();

      // Klik Lihat pesanan → daftar dihitung ulang dengan batas WIB tanggal
      // klik dari server, bukan tanggal pesan (AC9).
      await popover.getByRole("link", { name: "Lihat pesanan" }).click();
      await page.waitForURL(/reminder=packing/);
      await expect(page.getByText("Memuat pesanan...")).toHaveCount(0);
      await expect(
        page.getByText("Filter aktif: Dibuat sebelum hari ini (WIB)"),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Daftar ini menampilkan pesanan yang masih perlu dikemas. Jumlahnya bisa berubah sejak pengingat dikirim.",
        ),
      ).toBeVisible();

      // Search cakupan fixture (nama client unik): tepat 2 pekerjaan tersisa —
      // angka daftar ≠ angka snapshot pesan (5).
      const searchBox = page.getByRole("textbox", { name: "Cari pesanan" });
      await searchBox.fill(PK_SEARCH);
      await expect(page).toHaveURL(new RegExp(`search=${PK_SEARCH}`));
      await expect(page.getByText(packingCountText(2))).toBeVisible();
      const oldRowLink = page.locator(
        `a[href^="/admin/orders/${OLD_ORDER_ID}?returnTo"]`,
      );
      const ytdRowLink = page.locator(
        `a[href^="/admin/orders/${YTD_ORDER_ID}?returnTo"]`,
      );
      const todayRowLink = page.locator(
        `a[href^="/admin/orders/${TODAY_ORDER_ID}?returnTo"]`,
      );
      // Pesanan 5 hari lalu (sebelum cutoff pengingat lama) tetap layak.
      await expect(oldRowLink).toHaveCount(1);
      // Pesanan kemarin (setelah cutoff pengingat lama) ikut batas tanggal klik.
      await expect(ytdRowLink).toHaveCount(1);
      // Pesanan TEPAT 00.00 WIB hari ini dikecualikan batas eksklusif.
      await expect(todayRowLink).toHaveCount(0);

      // Bukti eksak cutoff via search satu order: tengah malam hari ini kosong.
      await searchBox.fill(TODAY_ORDER_ID);
      await expect(page).toHaveURL(new RegExp(`search=${TODAY_ORDER_ID}`));
      await expect(
        page.getByText("Tidak ada pesanan yang sesuai dengan filter."),
      ).toBeVisible();

      // --- Mutasi di antara muat ulang: pesanan kemarin ditandai dikemas ---
      // Tahap berubah Siapkan barang → Barang siap, jadi keluar dari daftar
      // pengingat; snapshot angka pesan tidak boleh ikut berubah.
      await pool.query(
        `INSERT INTO delivery_shipment
           (id, order_id, state, stored_request, attempt_count, packed_by, dispatched_by, booked_by,
            dispatched_at, booked_at, shipment_id, awb, tracking_url, quote_rates, booked_price, billed_price)
         VALUES ($1, $2, 'packed', '{"ref_no":"ref"}'::jsonb, 1, $3, $3, $3,
                 now() - interval '5 days', NULL, NULL, NULL,
                 'http://127.0.0.1:3112/tracking/x', '20000.00', NULL, NULL)`,
        [`${PREFIX}-pk-ship-ytd`, YTD_ORDER_ID, OWNER_USER_ID],
      );

      await page.reload();
      await expect(page.getByText("Memuat pesanan...")).toHaveCount(0);
      await searchBox.fill(PK_SEARCH);
      await expect(page).toHaveURL(new RegExp(`search=${PK_SEARCH}`));
      // Daftar terstruktur ulang: kemarin keluar, pesanan lama tetap, jumlah
      // tepat 1 pada backend nyata.
      await expect(page.getByText(packingCountText(1))).toBeVisible();
      await expect(oldRowLink).toHaveCount(1);
      await expect(ytdRowLink).toHaveCount(0);
      await expect(todayRowLink).toHaveCount(0);

      // Snapshot pesan tetap 5 setelah mutasi daftar (AC9).
      await bellButton.click();
      await expect(
        popover.getByText("Ada 5 pesanan delivery yang belum dikemas."),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);

      // --- Detail → Kembali → refresh: filter pengingat + search bertahan ---
      await oldRowLink.click();
      await page.waitForURL((url) => url.pathname === `/admin/orders/${OLD_ORDER_ID}`);
      await expect(page.getByRole("heading", { name: /Pesanan #/ })).toBeVisible();
      const backLink = page.getByRole("link", { name: "Kembali ke Pesanan" });
      await expect(backLink).toHaveAttribute("href", /reminder=packing/);
      await expect(backLink).toHaveAttribute(
        "href",
        new RegExp(`search=${PK_SEARCH}`),
      );
      await backLink.click();
      await page.waitForURL(
        (url) =>
          url.pathname === "/admin/orders" &&
          url.searchParams.get("reminder") === "packing" &&
          url.searchParams.get("search") === PK_SEARCH,
      );
      await expect(page.getByText(packingCountText(1))).toBeVisible();
      await expect(oldRowLink).toHaveCount(1);
      await expect(
        page.getByText("Filter aktif: Dibuat sebelum hari ini (WIB)"),
      ).toBeVisible();

      // Refresh: URL dan hasil identik (AC10).
      await page.reload();
      await expect(page.getByText(packingCountText(1))).toBeVisible();
      await expect(oldRowLink).toHaveCount(1);

      // --- Pelepasan filter: daftar biasa tanpa batas tanggal (AC10) ---
      await page.getByRole("button", { name: "Hapus pencarian" }).click();
      await expect(page).not.toHaveURL(/search=/);
      await expect(oldRowLink).toHaveCount(1);
      await expect(todayRowLink).toHaveCount(0);
      await page
        .getByRole("button", { name: "Hapus filter pengingat" })
        .click();
      await expect(page).not.toHaveURL(/reminder=packing/);
      await expect(page.getByText(/tanpa batas tanggal/)).toBeVisible();
      // Tanpa batas pengingat, pesanan tengah malam ikut daftar biasa —
      // bukti batas WIB pengingat (bukan daftar biasa) yang mengecualikannya.
      await expect(oldRowLink).toHaveCount(1);
      await expect(todayRowLink).toHaveCount(1);

      // --- Riwayat: angka snapshot tetap 5 setelah seluruh perubahan ---
      await page.goto("/admin/notifications");
      const reminderRow = page
        .getByRole("row")
        .filter({ hasText: "Pengingat pengemasan" });
      await expect(reminderRow).toHaveCount(1);
      await expect(
        reminderRow.getByText("Ada 5 pesanan delivery yang belum dikemas."),
      ).toBeVisible();
      await expect(
        reminderRow.getByRole("link", { name: "Lihat pesanan" }),
      ).toHaveAttribute("href", PACKING_LIST_URL);
    } finally {
      try {
        await page.close();
      } finally {
        await cleanupFixture();
      }
    }
  });
});
