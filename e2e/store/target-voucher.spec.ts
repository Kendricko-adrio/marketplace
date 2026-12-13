/**
 * Fase 6 — Non-mock deterministic Playwright E2E: Target voucher brand/produk.
 *
 * Alur nyata end-to-end tanpa stub API (`page.route` tidak dipakai):
 *   Admin UI publish voucher publik target brand → Store UI checkout lintas cabang
 *   (Cabang A: Adidas 150.000; Cabang B: Adidas 250.000 + Nike 100.000; min 400.000;
 *   diskon 10%) → place-order nyata → verifikasi DB (`order_group`, `orders`,
 *   `order_item`, `order_discount_allocation` 15.000 / 25.000 / 0 tanpa baris nol,
 *   1 `discount_redemption`, `discount_offer_usage`, `discount_client_usage`) +
 *   provider lokal loopback (`disc_amount` per baris) → replay idempoten →
 *   kuota habis (quota = 1) → invalidasi AC9 (review basi ditolak walau nominal
 *   sama + browser memblokir bayar hingga "Lanjut tanpa promo" & re-review).
 *
 * Keamanan lingkungan (fail closed):
 * - Hanya menerima database disposable `marketplace_discounts_test_f6_*`.
 * - Hanya menerima provider lokal loopback (`E2E_PROVIDER_MOCKS=true`,
 *   `JUBELIO_SALES_TEST_ACCOUNT_ENABLED !== "true"`, dan URL loopback).
 * - Seluruh fixture memakai prefix milik sendiri + cleanup aman urutan FK anak → induk.
 */
import { test, expect, type BrowserContext, type Page, type Route } from "@playwright/test";
import crypto from "node:crypto";
import { Pool } from "pg";
import dotenv from "dotenv";
import { TEST_USERS } from "../config";
import { STANDARD_E2E_ORIGINS } from "../support/standard-origins";

dotenv.config({ path: ".env", quiet: true });

// Spec ini menyiapkan sesi store & admin sendiri lewat endpoint auth publik pada
// origin terisolasi sehingga tidak bergantung pada storageState default.
test.use({ storageState: { cookies: [], origins: [] } });

const STORE_BASE_URL =
  process.env.E2E_MOCK_STORE_BASE_URL ?? STANDARD_E2E_ORIGINS.store;
const ADMIN_BASE_URL =
  process.env.E2E_MOCK_ADMIN_BASE_URL ?? STANDARD_E2E_ORIGINS.admin;
const FIXTURE_BASE_URL =
  process.env.E2E_MOCK_API_BASE_URL ?? STANDARD_E2E_ORIGINS.fixture;

const DISPOSABLE_F6_DB = /^marketplace_discounts_test_f6_/;
const FORBIDDEN_DEV_PORTS = new Set(["3000", "3001"]);
const isLoopback = (host: string) =>
  host === "127.0.0.1" || host === "localhost" || host === "::1";

const HQ_ADMIN = {
  identifier: process.env.E2E_ADMIN_HQ_IDENTIFIER || "hqmanager",
  password: process.env.E2E_ADMIN_HQ_PASSWORD || "hq123",
};

// --- Fixture milik spec ini saja (deterministik & idempoten) -----------------
const PREFIX = "e2e-f6-target-voucher";
const BRAND_ADIDAS_ID = `${PREFIX}-brand-adidas`;
const BRAND_NIKE_ID = `${PREFIX}-brand-nike`;
const BRAND_ADIDAS_NAME = "F6 E2E Adidas";
const BRAND_NIKE_NAME = "F6 E2E Nike";

// Kasus AC6: Jakarta (Cabang A) Adidas 150k; Bandung/Surabaya (Cabang B) Adidas 250k + Nike 100k.
const PROD_ADIDAS_A_ID = `${PREFIX}-prod-adidas-a`;
const PROD_ADIDAS_B_ID = `${PREFIX}-prod-adidas-b`;
const PROD_NIKE_B_ID = `${PREFIX}-prod-nike-b`;
// Kasus AC9 equal-total recipient shift: dua produk harga identik 200k pada cabang A.
const PROD_SHIFT_A_ID = `${PREFIX}-prod-shift-a`;
const PROD_SHIFT_B_ID = `${PREFIX}-prod-shift-b`;

const VAR_ADIDAS_A_ID = `${PREFIX}-var-adidas-a`;
const VAR_ADIDAS_B_ID = `${PREFIX}-var-adidas-b`;
const VAR_NIKE_B_ID = `${PREFIX}-var-nike-b`;
const VAR_SHIFT_A_ID = `${PREFIX}-var-shift-a`;
const VAR_SHIFT_B_ID = `${PREFIX}-var-shift-b`;

const ITEM_ID_ADIDAS_A = 961_001;
const ITEM_ID_ADIDAS_B = 961_002;
const ITEM_ID_NIKE_B = 961_003;
const ITEM_ID_SHIFT_A = 961_004;
const ITEM_ID_SHIFT_B = 961_005;

const OWNED_BRAND_IDS = [BRAND_ADIDAS_ID, BRAND_NIKE_ID];
const OWNED_PRODUCT_IDS = [
  PROD_ADIDAS_A_ID,
  PROD_ADIDAS_B_ID,
  PROD_NIKE_B_ID,
  PROD_SHIFT_A_ID,
  PROD_SHIFT_B_ID,
];
const OWNED_VARIANT_IDS = [
  VAR_ADIDAS_A_ID,
  VAR_ADIDAS_B_ID,
  VAR_NIKE_B_ID,
  VAR_SHIFT_A_ID,
  VAR_SHIFT_B_ID,
];

const VOUCHER_AC6_NAME = "F6 E2E Voucher Adidas 10%";
const VOUCHER_AC9_NAME = "F6 E2E Voucher Adidas AC9";
const CONTACT_PHONE = "081234567895";
const CONTACT_EMAIL = "f6-target-voucher-e2e@example.test";
const PICKUP_TIME = "10:00";

// Literal independen dari spec Fase 6 (AC6):
// Subtotal 500.000 (Cabang A 150.000 + Cabang B 350.000), target Adidas 400.000,
// diskon 10% = 40.000 → alokasi 15.000 / 25.000 / 0 → net barang 460.000.
const AC6_SUBTOTAL = 500_000;
const AC6_DISCOUNT = 40_000;
const AC6_ALLOC_A_ADIDAS = 15_000;
const AC6_ALLOC_B_ADIDAS = 25_000;
const AC6_ALLOC_B_NIKE = 0;
const AC6_NET_A = 135_000;
const AC6_NET_B = 325_000;
const AC6_NET_GROUP = 460_000;

// Literal independen untuk AC9 (fixed 20.000, min 200.000, 2 produk × 200.000 = 400.000):
const AC9_SUBTOTAL = 400_000;
const AC9_DISCOUNT = 20_000;
const AC9_NET_WITH_PROMO = 380_000;

// --- Runtime state (diisi beforeAll, dibersihkan afterAll) -------------------
let pool: Pool;
let adminContext: BrowserContext;
let storeContext: BrowserContext;
let hqUserId = "";
let clientId = "";
let branchA: { id: string; name: string; locationId: number };
let branchB: { id: string; name: string; locationId: number };
let ppnRatePercent = 0;

let contractGateBefore:
  | { value: string; type: string; description: string | null }
  | undefined;
let clientBefore:
  | { emailVerified: boolean; onboardingCompleted: boolean }
  | undefined;

const createdOfferIds = new Set<string>();
const createdOrderGroupIds = new Set<string>();
const createdOrderIds = new Set<string>();

function parseDatabaseName(raw: string | undefined): string {
  try {
    return decodeURIComponent(new URL(String(raw)).pathname.replace(/^\//, ""));
  } catch {
    return "";
  }
}

function assertLoopbackOrigin(label: string, rawUrl: string | undefined, forbidDevPorts = false): URL {
  if (!rawUrl) {
    throw new Error(`target-voucher.spec.ts menolak env kosong untuk ${label}`);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`target-voucher.spec.ts gagal mem-parse ${label}: "${rawUrl}"`);
  }
  if (!isLoopback(parsed.hostname)) {
    throw new Error(
      `target-voucher.spec.ts menolak host non-loopback untuk ${label}: "${rawUrl}"`
    );
  }
  if (forbidDevPorts && FORBIDDEN_DEV_PORTS.has(parsed.port)) {
    throw new Error(
      `target-voucher.spec.ts menolak port dev (${parsed.port}) untuk ${label}: "${rawUrl}"`
    );
  }
  return parsed;
}

/** Fail closed: DB disposable F6 + provider lokal loopback saja. */
function requireIsolatedF6DisposableRun(): void {
  if (process.env.JUBELIO_SALES_TEST_ACCOUNT_ENABLED === "true") {
    throw new Error(
      "target-voucher.spec.ts menolak JUBELIO_SALES_TEST_ACCOUNT_ENABLED=true; spec ini hanya boleh memakai provider lokal loopback"
    );
  }
  if (process.env.E2E_PROVIDER_MOCKS !== "true") {
    throw new Error(
      "target-voucher.spec.ts mewajibkan E2E_PROVIDER_MOCKS=true dengan provider lokal loopback"
    );
  }
  assertLoopbackOrigin("STORE_BASE_URL", STORE_BASE_URL, true);
  assertLoopbackOrigin("ADMIN_BASE_URL", ADMIN_BASE_URL, true);
  assertLoopbackOrigin("FIXTURE_BASE_URL", FIXTURE_BASE_URL, true);
  assertLoopbackOrigin(
    "JUBELIO_SALES_MOCK_API_BASE_URL",
    process.env.JUBELIO_SALES_MOCK_API_BASE_URL
  );
  assertLoopbackOrigin("JUBELIO_API_BASE_URL", process.env.JUBELIO_API_BASE_URL);

  const dbName = parseDatabaseName(process.env.DATABASE_URL);
  if (!DISPOSABLE_F6_DB.test(dbName)) {
    throw new Error(
      `target-voucher.spec.ts menolak database "${dbName}": wajib database disposable marketplace_discounts_test_f6_*`
    );
  }
}

function nextOpenDate(): string {
  const d = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
  d.setDate(d.getDate() + 1);
  while (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function expectedTotalsForNet(netGoods: number): { ppn: number; total: number } {
  if (ppnRatePercent === 0) {
    return { ppn: 0, total: netGoods };
  }
  if (ppnRatePercent === 11) {
    if (netGoods === AC6_NET_A) return { ppn: 14_850, total: 149_850 };
    if (netGoods === AC6_NET_B) return { ppn: 35_750, total: 360_750 };
    if (netGoods === AC6_NET_GROUP) return { ppn: 50_600, total: 510_600 };
    if (netGoods === AC9_NET_WITH_PROMO) return { ppn: 41_800, total: 421_800 };
    if (netGoods === AC9_SUBTOTAL) return { ppn: 44_000, total: 444_000 };
  }
  throw new Error(
    `target-voucher.spec.ts hanya memakai literal independen untuk PPN 0% atau 11% (ditemukan ${ppnRatePercent}%)`
  );
}

async function fixtureControl(
  method: "GET" | "POST",
  pathname: string,
  body?: unknown
): Promise<Record<string, unknown>> {
  const response = await fetch(`${FIXTURE_BASE_URL}${pathname}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      `fixture ${method} ${pathname} gagal (${response.status}): ${JSON.stringify(payload)}`
    );
  }
  return payload;
}

async function resetLocalProviderStocks(): Promise<void> {
  await fixtureControl("POST", "/__control/reset");
  const stockSeeds = [
    { locationId: branchA.locationId, itemId: ITEM_ID_ADIDAS_A, onHand: 5, sellPrice: 150_000 },
    { locationId: branchB.locationId, itemId: ITEM_ID_ADIDAS_B, onHand: 5, sellPrice: 250_000 },
    { locationId: branchB.locationId, itemId: ITEM_ID_NIKE_B, onHand: 5, sellPrice: 100_000 },
    { locationId: branchA.locationId, itemId: ITEM_ID_SHIFT_A, onHand: 5, sellPrice: 200_000 },
    { locationId: branchA.locationId, itemId: ITEM_ID_SHIFT_B, onHand: 5, sellPrice: 200_000 },
  ];
  for (const seed of stockSeeds) {
    await fixtureControl("POST", "/__control/stocks/ensure", seed);
  }
}

async function clearCustomerCart(): Promise<void> {
  const res = await storeContext.request.get("/api/cart");
  expect(res.ok(), `baca cart gagal: ${await res.text()}`).toBe(true);
  const body = (await res.json()) as { data?: { items?: Array<{ id: string }> } };
  for (const item of body.data?.items ?? []) {
    const del = await storeContext.request.delete(`/api/cart/items/${item.id}`);
    expect(del.ok(), `hapus cart item ${item.id} gagal`).toBe(true);
  }
}

async function addCartItem(variantId: string, branchId: string, quantity = 1): Promise<string> {
  const add = await storeContext.request.post("/api/cart/items", {
    data: { variantId, branchId, quantity },
  });
  expect(add.ok(), `tambah cart item gagal: ${await add.text()}`).toBe(true);
  const cart = (await (await storeContext.request.get("/api/cart")).json()) as {
    data?: { items?: Array<{ id: string; variantId: string; branchId: string }> };
  };
  const found = (cart.data?.items ?? []).find(
    (item) => item.variantId === variantId && item.branchId === branchId
  );
  expect(found?.id, `cart item ${variantId} pada cabang ${branchId} tidak ditemukan`).toBeTruthy();
  return found!.id;
}

/**
 * Cleanup aman milik fixture spec ini saja dengan urutan FK child → parent.
 * Menangani order tunggal, order multi-cabang (`order_group`), attempt belum
 * dipromosi, redemption, offer milik spec, stok, varian, produk, dan brand.
 */
async function cleanupOwnedFixtures(): Promise<void> {
  // 1. Temukan seluruh order/order_group yang menyentuh varian atau offer milik spec ini.
  const orderIds = new Set<string>(createdOrderIds);
  const groupIds = new Set<string>(createdOrderGroupIds);
  const offerIds = new Set<string>(createdOfferIds);

  const residualOffers = await pool.query<{ id: string }>(
    `SELECT DISTINCT o.id
       FROM discount_offer o
       JOIN discount_offer_revision r ON r.offer_id = o.id
      WHERE r.name IN ($1, $2)`,
    [VOUCHER_AC6_NAME, VOUCHER_AC9_NAME]
  );
  for (const row of residualOffers.rows) offerIds.add(row.id);

  const residualOrdersFromItems = await pool.query<{ id: string; order_group_id: string | null }>(
    `SELECT DISTINCT o.id, o.order_group_id
       FROM orders o
       JOIN order_item oi ON oi.order_id = o.id
      WHERE oi.variant_id = ANY($1::text[])`,
    [OWNED_VARIANT_IDS]
  );
  for (const row of residualOrdersFromItems.rows) {
    orderIds.add(row.id);
    if (row.order_group_id) groupIds.add(row.order_group_id);
  }

  if (groupIds.size > 0) {
    const groupOrders = await pool.query<{ id: string }>(
      "SELECT id FROM orders WHERE order_group_id = ANY($1::text[])",
      [Array.from(groupIds)]
    );
    for (const row of groupOrders.rows) orderIds.add(row.id);
  }

  const orderIdList = Array.from(orderIds);
  const groupIdList = Array.from(groupIds);
  const offerIdList = Array.from(offerIds);

  const attemptIds = new Set<string>();
  if (orderIdList.length > 0 || groupIdList.length > 0) {
    const linkedAttempts = await pool.query<{ id: string }>(
      `SELECT id FROM checkout_attempt
        WHERE order_id = ANY($1::text[]) OR order_group_id = ANY($2::text[])`,
      [orderIdList, groupIdList]
    );
    for (const row of linkedAttempts.rows) attemptIds.add(row.id);
  }
  if (offerIdList.length > 0) {
    const redemptionAttempts = await pool.query<{ checkout_attempt_id: string | null }>(
      `SELECT checkout_attempt_id FROM discount_redemption
        WHERE offer_id = ANY($1::text[]) AND checkout_attempt_id IS NOT NULL`,
      [offerIdList]
    );
    for (const row of redemptionAttempts.rows) {
      if (row.checkout_attempt_id) attemptIds.add(row.checkout_attempt_id);
    }
  }
  const attemptIdList = Array.from(attemptIds);

  // 2. Hapus jejak pembayaran, SO, alokasi, redemption, attempt, order, order_group (FK-safe).
  if (orderIdList.length > 0 || groupIdList.length > 0) {
    await pool.query(
      `DELETE FROM order_payment_session
        WHERE order_id = ANY($1::text[]) OR order_group_id = ANY($2::text[])`,
      [orderIdList, groupIdList]
    );
  }
  if (orderIdList.length > 0) {
    await pool.query("DELETE FROM delivery_booking_reviews WHERE order_id = ANY($1::text[])", [orderIdList]);
    await pool.query(
      `DELETE FROM delivery_tracking_event e
         USING delivery_shipment s
        WHERE e.shipment_id = s.id AND s.order_id = ANY($1::text[])`,
      [orderIdList]
    );
    await pool.query("DELETE FROM delivery_shipment WHERE order_id = ANY($1::text[])", [orderIdList]);
    await pool.query("DELETE FROM jubelio_channel_status_intent WHERE order_id = ANY($1::text[])", [orderIdList]);
  }
  if (orderIdList.length > 0 || attemptIdList.length > 0) {
    await pool.query(
      `DELETE FROM jubelio_sales_operation
        WHERE order_id = ANY($1::text[]) OR checkout_attempt_id = ANY($2::text[])`,
      [orderIdList, attemptIdList]
    );
  }
  if (orderIdList.length > 0) {
    await pool.query("DELETE FROM order_discount_allocation WHERE order_id = ANY($1::text[])", [orderIdList]);
  }
  if (orderIdList.length > 0 || groupIdList.length > 0 || offerIdList.length > 0 || attemptIdList.length > 0) {
    await pool.query(
      `DELETE FROM discount_redemption_event
        WHERE redemption_id IN (
          SELECT id FROM discount_redemption
           WHERE order_id = ANY($1::text[])
              OR order_group_id = ANY($2::text[])
              OR offer_id = ANY($3::text[])
              OR checkout_attempt_id = ANY($4::text[])
        )`,
      [orderIdList, groupIdList, offerIdList, attemptIdList]
    );
    await pool.query(
      `DELETE FROM discount_redemption
        WHERE order_id = ANY($1::text[])
           OR order_group_id = ANY($2::text[])
           OR offer_id = ANY($3::text[])
           OR checkout_attempt_id = ANY($4::text[])`,
      [orderIdList, groupIdList, offerIdList, attemptIdList]
    );
  }
  if (orderIdList.length > 0) {
    await pool.query("DELETE FROM checkout_request WHERE order_id = ANY($1::text[])", [orderIdList]);
  }
  if (attemptIdList.length > 0) {
    await pool.query("DELETE FROM checkout_attempt WHERE id = ANY($1::text[])", [attemptIdList]);
  }
  if (orderIdList.length > 0) {
    await pool.query("DELETE FROM order_item WHERE order_id = ANY($1::text[])", [orderIdList]);
    await pool.query("DELETE FROM orders WHERE id = ANY($1::text[])", [orderIdList]);
  }
  if (groupIdList.length > 0) {
    await pool.query("DELETE FROM order_group WHERE id = ANY($1::text[])", [groupIdList]);
  }

  // 3. Hapus offer milik spec ini beserta revisi/usage/receipt/audit.
  if (offerIdList.length > 0) {
    await pool.query(
      "UPDATE discount_offer SET state = 'draft', current_revision_id = NULL WHERE id = ANY($1::text[])",
      [offerIdList]
    );
    await pool.query("DELETE FROM discount_code WHERE offer_id = ANY($1::text[])", [offerIdList]);
    await pool.query(
      `DELETE FROM discount_benefit
        WHERE revision_id IN (
          SELECT id FROM discount_offer_revision WHERE offer_id = ANY($1::text[])
        )`,
      [offerIdList]
    );
    await pool.query("DELETE FROM discount_offer_revision WHERE offer_id = ANY($1::text[])", [offerIdList]);
    await pool.query("DELETE FROM discount_client_usage WHERE offer_id = ANY($1::text[])", [offerIdList]);
    await pool.query("DELETE FROM discount_offer_usage WHERE offer_id = ANY($1::text[])", [offerIdList]);
    if (hqUserId) {
      await pool.query(
        "DELETE FROM discount_admin_request WHERE actor_identity = $1 AND target_id = ANY($2::text[])",
        [hqUserId, offerIdList]
      );
      await pool.query(
        "DELETE FROM audit_log WHERE user_id = $1 AND entity_id = ANY($2::text[])",
        [hqUserId, offerIdList]
      );
    }
    await pool.query("DELETE FROM discount_offer WHERE id = ANY($1::text[])", [offerIdList]);
  }

  // 4. Hapus keranjang, stok cabang, varian, produk, dan brand milik spec ini.
  await pool.query("DELETE FROM cart_item WHERE variant_id = ANY($1::text[])", [OWNED_VARIANT_IDS]);
  await pool.query("DELETE FROM branch_stock WHERE product_variant_id = ANY($1::text[])", [OWNED_VARIANT_IDS]);
  await pool.query("DELETE FROM product_variant WHERE id = ANY($1::text[])", [OWNED_VARIANT_IDS]);
  await pool.query("DELETE FROM product WHERE id = ANY($1::text[])", [OWNED_PRODUCT_IDS]);
  await pool.query("DELETE FROM brand WHERE id = ANY($1::text[])", [OWNED_BRAND_IDS]);
}

async function publishBrandVoucherViaAdminUi(
  page: Page,
  input: {
    name: string;
    brandName: string;
    benefit: { kind: "percentage_goods"; rate: string } | { kind: "fixed_goods"; amount: string };
    minSubtotal: string;
    quota: string;
    perClientLimit: string;
  }
): Promise<string> {
  await page.goto("/admin/discounts");
  await page.getByRole("button", { name: "Buat diskon", exact: true }).click();
  const createDialog = page.getByRole("dialog", { name: "Buat diskon", exact: true });
  await createDialog.getByRole("radio", { name: /Kupon publik/ }).check();
  await createDialog.getByRole("button", { name: "Lanjut", exact: true }).click();
  await page.waitForURL(/\/admin\/discounts\/[0-9a-f-]{36}$/, { timeout: 20_000 });

  const offerId = page.url().split("/").pop() ?? "";
  expect(offerId).toMatch(/^[0-9a-f-]{36}$/);
  createdOfferIds.add(offerId);

  await page.getByLabel(/Nama diskon/).fill(input.name);
  await page.getByRole("combobox", { name: "Jenis potongan" }).click();
  if (input.benefit.kind === "percentage_goods") {
    await page.getByRole("option", { name: "Persentase", exact: true }).click();
    await page.getByLabel(/Persentase diskon/).fill(input.benefit.rate);
  } else {
    await page.getByRole("option", { name: "Nominal tetap", exact: true }).click();
    await page.getByLabel(/Nominal potongan barang/).fill(input.benefit.amount);
  }

  // Pilih mode Brand tertentu dan centang brand target lewat picker server-side.
  await page.getByRole("radio", { name: "Brand tertentu" }).check();
  await page.getByRole("button", { name: "Pilih brand", exact: true }).click();
  const brandPicker = page.getByRole("dialog", { name: "Pilih brand target" });
  await expect(brandPicker).toBeVisible();
  await brandPicker.getByLabel("Cari brand").fill(input.brandName);
  const brandCheckbox = brandPicker.getByRole("checkbox", { name: input.brandName });
  await expect(brandCheckbox).toBeVisible();
  await brandCheckbox.check();
  await expect(brandCheckbox).toBeChecked();
  await brandPicker.getByRole("button", { name: "Terapkan pilihan", exact: true }).click();
  await expect(brandPicker).toBeHidden();
  const settingsPanel = page.getByRole("tabpanel", { name: "Pengaturan" });
  await expect(settingsPanel.getByText("1 brand dipilih", { exact: true })).toBeVisible();
  await expect(settingsPanel.getByText(input.brandName, { exact: true })).toBeVisible();

  await page.getByLabel(/Minimum belanja/).fill(input.minSubtotal);
  await page.getByLabel(/Kuota pemakaian/).fill(input.quota);
  await page.getByLabel(/Batas pemakaian per customer/).fill(input.perClientLimit);

  await page.getByRole("button", { name: "Simpan draft", exact: true }).click();
  await expect(page.getByText("Draft tersimpan", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Lanjut ke publish", exact: true }).click();
  const reviewDialog = page.getByRole("dialog", { name: "Periksa sebelum publish", exact: true });
  await expect(reviewDialog.getByText("Target produk", { exact: true })).toBeVisible();
  await expect(reviewDialog.getByText("Brand tertentu (1 brand)", { exact: true })).toBeVisible();
  await reviewDialog.getByText("Lihat daftar target (1)", { exact: true }).click();
  await expect(reviewDialog.getByText(input.brandName, { exact: true })).toBeVisible();

  await reviewDialog.getByRole("button", { name: "Publish diskon", exact: true }).click();
  await expect(reviewDialog).toBeHidden();
  await expect(page.getByText("Diskon dipublish", { exact: true }).first()).toBeVisible();
  return offerId;
}

async function selectPromoInDialog(page: Page, promoName: string): Promise<void> {
  await page.getByRole("button", { name: /^(Pilih promo|Ubah promo|Pilih promo lain)$/ }).click();
  const promoDialog = page.getByRole("dialog", { name: "Pilih promo", exact: true });
  await expect(promoDialog).toBeVisible();
  await expect(promoDialog.getByText("Memuat promo…")).toHaveCount(0);

  const promoRadio = promoDialog.getByRole("radio", { name: new RegExp(promoName) });
  while ((await promoRadio.count()) === 0) {
    const nextBtn = promoDialog.getByRole("button", { name: "Halaman promo berikutnya" });
    if ((await nextBtn.count()) === 0 || (await nextBtn.isDisabled())) break;
    await Promise.all([
      page.waitForResponse((res) => res.url().endsWith("/api/discounts/available")),
      nextBtn.click(),
    ]);
  }
  await expect(promoRadio).toBeVisible();
  await promoRadio.check();
  await expect(promoRadio).toBeChecked();
  await promoDialog.getByRole("button", { name: "Gunakan promo", exact: true }).click();
  await expect(promoDialog).toBeHidden();
}

interface CapturedPlaceOrder {
  status: number;
  rawText: string;
  body: {
    success?: boolean;
    code?: string;
    orderId?: string | null;
    data?: { orderId?: string | null };
  };
  requestPayload: Record<string, unknown>;
}

/**
 * Menangkap request + response nyata `POST /api/checkout/place-order` SEBELUM
 * browser berpindah ke halaman payment-test/snap, lalu meneruskan response asli
 * secara utuh tanpa memodifikasi atau men-stub apa pun.
 */
async function captureNextPlaceOrder(
  page: Page,
  trigger: () => Promise<void>
): Promise<CapturedPlaceOrder> {
  let captured: CapturedPlaceOrder | null = null;
  const handler = async (route: Route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const requestPayload = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    const response = await route.fetch();
    const status = response.status();
    const rawText = await response.text();
    let body: CapturedPlaceOrder["body"] = {};
    try {
      body = JSON.parse(rawText) as CapturedPlaceOrder["body"];
    } catch {
      body = {};
    }
    captured = { status, rawText, body, requestPayload };
    await route.fulfill({ response });
  };
  await page.route("**/api/checkout/place-order", handler);
  try {
    await trigger();
    await expect.poll(() => captured !== null, { timeout: 30_000 }).toBe(true);
    return captured!;
  } finally {
    await page.unroute("**/api/checkout/place-order", handler);
  }
}

test.describe("Fase 6 — Non-mock E2E: target voucher brand dari admin publish hingga checkout & DB", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async ({ browser }) => {
    requireIsolatedF6DisposableRun();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    // Baca rate PPN aktual (seed default 0%, lingkungan lain 11%).
    const ppnRow = await pool.query<{ value: string }>(
      "SELECT value FROM system_config WHERE key = 'tax.ppnRatePercent'"
    );
    ppnRatePercent = Number(ppnRow.rows[0]?.value ?? "0");
    expect([0, 11], `PPN rate tidak didukung oleh tabel acuan spec: ${ppnRatePercent}`).toContain(
      ppnRatePercent
    );

    const hqRow = await pool.query<{ id: string }>(
      'SELECT id FROM "user" WHERE username = $1',
      [HQ_ADMIN.identifier]
    );
    hqUserId = hqRow.rows[0]?.id ?? "";
    expect(hqUserId, "seeded HQ user tidak ditemukan").toBeTruthy();

    const clientRow = await pool.query<{
      id: string;
      email_verified: boolean;
      onboarding_completed: boolean;
    }>("SELECT id, email_verified, onboarding_completed FROM client WHERE email = $1", [
      TEST_USERS.store.email,
    ]);
    clientId = clientRow.rows[0]?.id ?? "";
    expect(clientId, "seeded store client tidak ditemukan").toBeTruthy();
    clientBefore = {
      emailVerified: clientRow.rows[0].email_verified,
      onboardingCompleted: clientRow.rows[0].onboarding_completed,
    };
    if (!clientBefore.emailVerified || !clientBefore.onboardingCompleted) {
      await pool.query(
        "UPDATE client SET email_verified = true, onboarding_completed = true WHERE id = $1",
        [clientId]
      );
    }

    const activeBranches = await pool.query<{
      id: string;
      name: string;
      jubelio_location_id: number;
    }>(
      `SELECT id, name, jubelio_location_id
         FROM branch
        WHERE status = 'aktif' AND jubelio_location_id IS NOT NULL
        ORDER BY code ASC, id ASC
        LIMIT 2`
    );
    expect(
      activeBranches.rows.length,
      "dibutuhkan minimal 2 cabang aktif ter-mapping Jubelio untuk uji lintas cabang AC6"
    ).toBe(2);
    branchA = {
      id: activeBranches.rows[0].id,
      name: activeBranches.rows[0].name,
      locationId: activeBranches.rows[0].jubelio_location_id,
    };
    branchB = {
      id: activeBranches.rows[1].id,
      name: activeBranches.rows[1].name,
      locationId: activeBranches.rows[1].jubelio_location_id,
    };

    // Pulihkan sisa run terhenti jika ada sebelum menanam fixture bersih.
    await cleanupOwnedFixtures();

    // Pastikan gate kontrak diskon aktif pada DB disposable F6.
    contractGateBefore = (
      await pool.query<{ value: string; type: string; description: string | null }>(
        "SELECT value, type, description FROM system_config WHERE key = 'discounts.contractVersion'"
      )
    ).rows[0];
    await pool.query(
      `INSERT INTO system_config (key, value, type)
       VALUES ('discounts.contractVersion', '1', 'number')
       ON CONFLICT (key) DO UPDATE SET value = '1', type = 'number'`
    );

    // Tanam katalog fixture terisolasi: 2 brand + 5 produk/varian + stok cabang A & B.
    await pool.query(
      `INSERT INTO brand (id, name, slug)
       VALUES ($1, $2, $3),
              ($4, $5, $6)`,
      [
        BRAND_ADIDAS_ID,
        BRAND_ADIDAS_NAME,
        `${PREFIX}-adidas`,
        BRAND_NIKE_ID,
        BRAND_NIKE_NAME,
        `${PREFIX}-nike`,
      ]
    );
    await pool.query(
      `INSERT INTO product (id, name, slug, base_price, status, brand_id)
       VALUES ($1, 'F6 E2E Adidas Cabang A', $2, '150000.00', 'aktif', $3),
              ($4, 'F6 E2E Adidas Cabang B', $5, '250000.00', 'aktif', $3),
              ($6, 'F6 E2E Nike Cabang B',   $7, '100000.00', 'aktif', $8),
              ($9, 'F6 E2E Shift Produk A',  $10, '200000.00', 'aktif', $3),
              ($11, 'F6 E2E Shift Produk B', $12, '200000.00', 'aktif', $8)`,
      [
        PROD_ADIDAS_A_ID,
        `${PREFIX}-adidas-a`,
        BRAND_ADIDAS_ID,
        PROD_ADIDAS_B_ID,
        `${PREFIX}-adidas-b`,
        PROD_NIKE_B_ID,
        `${PREFIX}-nike-b`,
        BRAND_NIKE_ID,
        PROD_SHIFT_A_ID,
        `${PREFIX}-shift-a`,
        PROD_SHIFT_B_ID,
        `${PREFIX}-shift-b`,
      ]
    );
    await pool.query(
      `INSERT INTO product_variant (id, product_id, sku, color, size, price, is_default, jubelio_item_id)
       VALUES ($1, $2, 'F6-TV-ADI-A1', 'Hitam', '42', '150000.00', true, $3),
              ($4, $5, 'F6-TV-ADI-B1', 'Putih', '43', '250000.00', true, $6),
              ($7, $8, 'F6-TV-NKE-B1', 'Biru',  '42', '100000.00', true, $9),
              ($10, $11, 'F6-TV-SHF-A1', 'Hitam', '41', '200000.00', true, $12),
              ($13, $14, 'F6-TV-SHF-B1', 'Merah', '41', '200000.00', true, $15)`,
      [
        VAR_ADIDAS_A_ID,
        PROD_ADIDAS_A_ID,
        ITEM_ID_ADIDAS_A,
        VAR_ADIDAS_B_ID,
        PROD_ADIDAS_B_ID,
        ITEM_ID_ADIDAS_B,
        VAR_NIKE_B_ID,
        PROD_NIKE_B_ID,
        ITEM_ID_NIKE_B,
        VAR_SHIFT_A_ID,
        PROD_SHIFT_A_ID,
        ITEM_ID_SHIFT_A,
        VAR_SHIFT_B_ID,
        PROD_SHIFT_B_ID,
        ITEM_ID_SHIFT_B,
      ]
    );
    await pool.query(
      `INSERT INTO branch_stock
         (branch_id, product_variant_id, stock, reserved_stock, pending_remote_stock,
          on_order_stock, provider_reserved_stock, available_stock, provider_stock_synced_at)
       VALUES ($1, $2, 5, 0, 0, 0, 0, 5, NOW()),
              ($3, $4, 5, 0, 0, 0, 0, 5, NOW()),
              ($3, $5, 5, 0, 0, 0, 0, 5, NOW()),
              ($1, $6, 5, 0, 0, 0, 0, 5, NOW()),
              ($1, $7, 5, 0, 0, 0, 0, 5, NOW())`,
      [
        branchA.id,
        VAR_ADIDAS_A_ID,
        branchB.id,
        VAR_ADIDAS_B_ID,
        VAR_NIKE_B_ID,
        VAR_SHIFT_A_ID,
        VAR_SHIFT_B_ID,
      ]
    );

    adminContext = await browser.newContext({ baseURL: ADMIN_BASE_URL });
    const adminLogin = await adminContext.request.post(
      `${ADMIN_BASE_URL}/api/auth/sign-in/username`,
      { data: { username: HQ_ADMIN.identifier, password: HQ_ADMIN.password } }
    );
    expect(adminLogin.ok(), `admin sign-in gagal: ${await adminLogin.text()}`).toBe(true);

    storeContext = await browser.newContext({
      baseURL: STORE_BASE_URL,
      extraHTTPHeaders: { "x-e2e-payment-mock": "true" },
    });
    const storeLogin = await storeContext.request.post(
      `${STORE_BASE_URL}/api/auth/sign-in/email`,
      { data: { email: TEST_USERS.store.email, password: TEST_USERS.store.password } }
    );
    expect(storeLogin.ok(), `store sign-in gagal: ${await storeLogin.text()}`).toBe(true);
  });

  test.beforeEach(async () => {
    await resetLocalProviderStocks();
    await clearCustomerCart();
    // Pastikan brand produk fixture kembali ke posisi awal setiap skenario.
    await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
      PROD_ADIDAS_A_ID,
      BRAND_ADIDAS_ID,
    ]);
    await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
      PROD_SHIFT_A_ID,
      BRAND_ADIDAS_ID,
    ]);
    await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
      PROD_SHIFT_B_ID,
      BRAND_NIKE_ID,
    ]);
  });

  test.afterAll(async () => {
    const errors: string[] = [];
    try {
      await cleanupOwnedFixtures();
    } catch (error) {
      errors.push(`cleanupOwnedFixtures: ${(error as Error).message}`);
    }
    try {
      if (contractGateBefore) {
        await pool.query(
          "UPDATE system_config SET value = $1, type = $2, description = $3 WHERE key = 'discounts.contractVersion'",
          [contractGateBefore.value, contractGateBefore.type, contractGateBefore.description]
        );
      } else {
        await pool.query("DELETE FROM system_config WHERE key = 'discounts.contractVersion'");
      }
    } catch (error) {
      errors.push(`restore contractVersion: ${(error as Error).message}`);
    }
    try {
      if (clientBefore && clientId) {
        await pool.query(
          "UPDATE client SET email_verified = $2, onboarding_completed = $3 WHERE id = $1",
          [clientId, clientBefore.emailVerified, clientBefore.onboardingCompleted]
        );
      }
    } catch (error) {
      errors.push(`restore client: ${(error as Error).message}`);
    }
    await adminContext?.close();
    await storeContext?.close();
    await pool?.end();
    if (errors.length > 0) {
      throw new Error(`[target-voucher.spec.ts] cleanup gagal: ${errors.join("; ")}`);
    }
  });

  test("AC6/AC10: admin publish voucher brand → checkout lintas cabang → order, alokasi DB 15k/25k/0, provider, replay idempoten, & kuota habis", async () => {
    const adminPage = await adminContext.newPage();
    const storePage = await storeContext.newPage();
    try {
      // 1. Admin publish voucher publik: Brand F6 E2E Adidas, 10%, min 400.000, quota 1.
      const offerId = await publishBrandVoucherViaAdminUi(adminPage, {
        name: VOUCHER_AC6_NAME,
        brandName: BRAND_ADIDAS_NAME,
        benefit: { kind: "percentage_goods", rate: "10" },
        minSubtotal: "400000",
        quota: "1",
        perClientLimit: "1",
      });

      const publishedRev = await pool.query<{
        schema_version: number;
        goods_target: { version: number; mode: string; brandIds?: string[] } | null;
      }>(
        `SELECT r.schema_version, r.goods_target
           FROM discount_offer o
           JOIN discount_offer_revision r ON r.id = o.current_revision_id
          WHERE o.id = $1`,
        [offerId]
      );
      expect(publishedRev.rows[0]).toMatchObject({
        schema_version: 2,
        goods_target: {
          version: 1,
          mode: "brands",
          brandIds: [BRAND_ADIDAS_ID],
        },
      });

      // 2. Customer menambah 3 item lintas cabang (Cabang A: Adidas 150k; Cabang B: Adidas 250k + Nike 100k).
      await addCartItem(VAR_ADIDAS_A_ID, branchA.id, 1);
      await addCartItem(VAR_ADIDAS_B_ID, branchB.id, 1);
      await addCartItem(VAR_NIKE_B_ID, branchB.id, 1);

      await storePage.goto("/cart");
      const selectAll = storePage.getByRole("checkbox", { name: /Pilih semua/i });
      await selectAll.check();
      await expect(selectAll).toBeChecked();
      await storePage.getByRole("button", { name: "Checkout", exact: true }).click();
      await storePage.waitForURL("**/checkout");

      const pickupDate = nextOpenDate();
      for (const branch of [branchA, branchB]) {
        await storePage.locator(`#pickupDate-${branch.id}`).fill(pickupDate);
        await storePage.locator(`#pickupTime-${branch.id}`).click();
        await storePage.getByRole("option", { name: PICKUP_TIME, exact: true }).click();
      }
      await storePage.getByLabel("Nomor Telepon *").fill(CONTACT_PHONE);
      await storePage.getByLabel("Email *").fill(CONTACT_EMAIL);
      await storePage.getByRole("button", { name: "Lanjut ke Pembayaran", exact: true }).click();
      await expect(
        storePage.getByRole("heading", { name: "Pembayaran", exact: true })
      ).toBeVisible();

      // 3. Pilih voucher target brand yang baru dipublish admin.
      await selectPromoInDialog(storePage, VOUCHER_AC6_NAME);

      const expectedGroup = expectedTotalsForNet(AC6_NET_GROUP);
      const breakdown = storePage.getByRole("region", { name: "Rincian Pembayaran" });
      await expect(
        breakdown.getByText(`- Rp ${AC6_DISCOUNT.toLocaleString("id-ID")}`, { exact: true })
      ).toBeVisible();
      await expect(
        breakdown
          .locator("div")
          .filter({ hasText: /^Total Bayar/ })
          .getByText(`Rp ${expectedGroup.total.toLocaleString("id-ID")}`, { exact: true })
      ).toBeVisible();

      // AC10: preview TIDAK mengonsumsi kuota atau membuat redemption.
      const usageBeforePlace = await pool.query<{
        reserved_count: number;
        consumed_count: number;
        reserved_amount: string;
      }>(
        "SELECT reserved_count, consumed_count, reserved_amount FROM discount_offer_usage WHERE offer_id = $1",
        [offerId]
      );
      expect(usageBeforePlace.rows[0]).toMatchObject({
        reserved_count: 0,
        consumed_count: 0,
      });
      expect(Number(usageBeforePlace.rows[0].reserved_amount)).toBe(0);

      // 4. Submit place-order nyata dan tangkap payload + response (tanpa stub).
      const confirmCheckbox = storePage.getByRole("checkbox", {
        name: /Saya telah memeriksa pesanan/,
      });
      await confirmCheckbox.check();
      await expect(confirmCheckbox).toBeChecked();

      const placeCaptured = await captureNextPlaceOrder(storePage, async () => {
        await storePage.getByRole("button", { name: "Bayar Sekarang" }).click();
      });
      const submittedPlacePayload = placeCaptured.requestPayload;
      expect(placeCaptured.status, placeCaptured.rawText).toBe(201);
      expect(placeCaptured.body.success).toBe(true);
      const orderGroupId = placeCaptured.body.orderId ?? placeCaptured.body.data?.orderId ?? "";
      expect(orderGroupId).toBeTruthy();
      createdOrderGroupIds.add(orderGroupId);

      await expect(storePage).toHaveURL(/\/checkout\/payment-test\?orderId=|\/snap\//, {
        timeout: 30_000,
      });

      // 5. Verifikasi DB lengkap (AC6): order_group, orders per cabang, order_item,
      //    order_discount_allocation (15k / 25k / 0 tanpa baris nol), 1 redemption, usage, provider.
      const groupRow = await pool.query<{
        subtotal: string;
        discount: string;
        ppn_amount: string;
        total: string;
      }>("SELECT subtotal, discount, ppn_amount, total FROM order_group WHERE id = $1", [
        orderGroupId,
      ]);
      expect(groupRow.rows).toHaveLength(1);
      expect(Number(groupRow.rows[0].subtotal)).toBe(AC6_SUBTOTAL);
      expect(Number(groupRow.rows[0].discount)).toBe(AC6_DISCOUNT);
      expect(Number(groupRow.rows[0].ppn_amount)).toBe(expectedGroup.ppn);
      expect(Number(groupRow.rows[0].total)).toBe(expectedGroup.total);

      const branchOrders = await pool.query<{
        id: string;
        branch_id: string;
        subtotal: string;
        discount: string;
        net_goods: string;
        ppn_amount: string;
        total: string;
      }>(
        `SELECT id, branch_id, subtotal, discount, net_goods, ppn_amount, total
           FROM orders
          WHERE order_group_id = $1`,
        [orderGroupId]
      );
      expect(branchOrders.rows).toHaveLength(2);
      for (const row of branchOrders.rows) createdOrderIds.add(row.id);

      const orderA = branchOrders.rows.find((row) => row.branch_id === branchA.id)!;
      const orderB = branchOrders.rows.find((row) => row.branch_id === branchB.id)!;
      expect(orderA).toBeDefined();
      expect(orderB).toBeDefined();

      const expectedA = expectedTotalsForNet(AC6_NET_A);
      const expectedB = expectedTotalsForNet(AC6_NET_B);
      expect(Number(orderA.subtotal)).toBe(150_000);
      expect(Number(orderA.discount)).toBe(AC6_ALLOC_A_ADIDAS);
      expect(Number(orderA.net_goods)).toBe(AC6_NET_A);
      expect(Number(orderA.total)).toBe(expectedA.total);

      expect(Number(orderB.subtotal)).toBe(350_000);
      expect(Number(orderB.discount)).toBe(AC6_ALLOC_B_ADIDAS);
      expect(Number(orderB.net_goods)).toBe(AC6_NET_B);
      expect(Number(orderB.total)).toBe(expectedB.total);

      expect(Number(orderA.discount) + Number(orderB.discount)).toBe(AC6_DISCOUNT);
      expect(Number(orderA.total) + Number(orderB.total)).toBe(expectedGroup.total);

      const items = await pool.query<{
        id: string;
        order_id: string;
        variant_id: string;
        goods_discount_amount: string;
        net_line_amount: string;
      }>(
        `SELECT id, order_id, variant_id, goods_discount_amount, net_line_amount
           FROM order_item
          WHERE order_id = ANY($1::text[])`,
        [[orderA.id, orderB.id]]
      );
      expect(items.rows).toHaveLength(3);
      const itemAdidasA = items.rows.find((row) => row.variant_id === VAR_ADIDAS_A_ID)!;
      const itemAdidasB = items.rows.find((row) => row.variant_id === VAR_ADIDAS_B_ID)!;
      const itemNikeB = items.rows.find((row) => row.variant_id === VAR_NIKE_B_ID)!;
      expect(Number(itemAdidasA.goods_discount_amount)).toBe(AC6_ALLOC_A_ADIDAS);
      expect(Number(itemAdidasA.net_line_amount)).toBe(135_000);
      expect(Number(itemAdidasB.goods_discount_amount)).toBe(AC6_ALLOC_B_ADIDAS);
      expect(Number(itemAdidasB.net_line_amount)).toBe(225_000);
      expect(Number(itemNikeB.goods_discount_amount)).toBe(AC6_ALLOC_B_NIKE);
      expect(Number(itemNikeB.net_line_amount)).toBe(100_000);

      // Redemption tunggal di level Order Group.
      const redemptions = await pool.query<{
        id: string;
        order_group_id: string | null;
        status: string;
        benefit_amount: string;
      }>(
        "SELECT id, order_group_id, status, benefit_amount FROM discount_redemption WHERE offer_id = $1",
        [offerId]
      );
      expect(redemptions.rows).toHaveLength(1);
      expect(redemptions.rows[0].order_group_id).toBe(orderGroupId);
      expect(redemptions.rows[0].status).toBe("reserved");
      expect(Number(redemptions.rows[0].benefit_amount)).toBe(AC6_DISCOUNT);
      const redemptionId = redemptions.rows[0].id;

      // Alokasi positif saja (tepat 2 baris untuk Adidas; 0 baris untuk Nike).
      const allocations = await pool.query<{
        order_id: string;
        order_item_id: string;
        component: string;
        redemption_id: string;
        amount: string;
      }>(
        `SELECT order_id, order_item_id, component, redemption_id, amount
           FROM order_discount_allocation
          WHERE order_id = ANY($1::text[]) AND component = 'offer_goods'`,
        [[orderA.id, orderB.id]]
      );
      expect(allocations.rows).toHaveLength(2);
      const allocA = allocations.rows.find((row) => row.order_item_id === itemAdidasA.id);
      const allocB = allocations.rows.find((row) => row.order_item_id === itemAdidasB.id);
      const allocNike = allocations.rows.find((row) => row.order_item_id === itemNikeB.id);
      expect(allocA).toBeDefined();
      expect(allocB).toBeDefined();
      expect(allocNike).toBeUndefined();
      expect(allocA!.redemption_id).toBe(redemptionId);
      expect(allocB!.redemption_id).toBe(redemptionId);
      expect(Number(allocA!.amount)).toBe(AC6_ALLOC_A_ADIDAS);
      expect(Number(allocB!.amount)).toBe(AC6_ALLOC_B_ADIDAS);

      // Usage global & per-client tercatat tepat sekali sebesar nilai aktual 40.000.
      const offerUsage = await pool.query<{
        reserved_count: number;
        consumed_count: number;
        reserved_amount: string;
      }>(
        "SELECT reserved_count, consumed_count, reserved_amount FROM discount_offer_usage WHERE offer_id = $1",
        [offerId]
      );
      expect(offerUsage.rows[0]).toMatchObject({ reserved_count: 1, consumed_count: 0 });
      expect(Number(offerUsage.rows[0].reserved_amount)).toBe(AC6_DISCOUNT);

      const clientUsage = await pool.query<{
        reserved_count: number;
        reserved_amount: string;
      }>(
        "SELECT reserved_count, reserved_amount FROM discount_client_usage WHERE offer_id = $1 AND client_id = $2",
        [offerId, clientId]
      );
      expect(clientUsage.rows[0]?.reserved_count).toBe(1);
      expect(Number(clientUsage.rows[0]?.reserved_amount)).toBe(AC6_DISCOUNT);

      // Provider lokal menerima alokasi potongan yang sama (15k / 25k / 0).
      const providerLog = (await fixtureControl("GET", "/__control/requests")) as {
        data?: Array<{
          method: string;
          path: string;
          body?: { items?: Array<{ item_id: number; disc_amount: number }> };
        }>;
      };
      const soCreates = (providerLog.data ?? []).filter(
        (entry) => entry.method === "POST" && entry.path === "/sales/orders/"
      );
      expect(soCreates).toHaveLength(2);
      const providerItems = soCreates.flatMap((entry) => entry.body?.items ?? []);
      expect(providerItems.find((item) => item.item_id === ITEM_ID_ADIDAS_A)?.disc_amount).toBe(
        AC6_ALLOC_A_ADIDAS
      );
      expect(providerItems.find((item) => item.item_id === ITEM_ID_ADIDAS_B)?.disc_amount).toBe(
        AC6_ALLOC_B_ADIDAS
      );
      expect(providerItems.find((item) => item.item_id === ITEM_ID_NIKE_B)?.disc_amount).toBe(
        AC6_ALLOC_B_NIKE
      );

      // 6. AC4 + AC10 — Ubah brand salah satu Adidas fixture AC6 menjadi non-target
      //    setelah order diterima, lalu uji replay idempoten: replay tetap mengembalikan
      //    order yang sama, snapshot pricing order & alokasi DB tetap 15k/25k/0 + 1 redemption.
      try {
        await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
          PROD_ADIDAS_A_ID,
          BRAND_NIKE_ID,
        ]);

        const replayRes = await storeContext.request.post("/api/checkout/place-order", {
          data: submittedPlacePayload,
        });
        expect(replayRes.status(), await replayRes.text()).toBe(200);
        const replayBody = (await replayRes.json()) as {
          success: boolean;
          orderId?: string;
          data?: { orderId?: string };
        };
        expect(replayBody.success).toBe(true);
        expect(replayBody.orderId ?? replayBody.data?.orderId).toBe(orderGroupId);

        // Baca ulang snapshot pricing group & branch order setelah katalog berubah: tidak dihitung ulang.
        const groupAfterCatalogChange = await pool.query<{
          discount: string;
          total: string;
          pricing_snapshot: { goodsDiscount?: string; netGoods?: string } | null;
        }>(
          "SELECT discount, total, pricing_snapshot FROM order_group WHERE id = $1",
          [orderGroupId]
        );
        expect(groupAfterCatalogChange.rows).toHaveLength(1);
        expect(Number(groupAfterCatalogChange.rows[0].discount)).toBe(AC6_DISCOUNT);
        expect(Number(groupAfterCatalogChange.rows[0].total)).toBe(expectedGroup.total);
        expect(groupAfterCatalogChange.rows[0].pricing_snapshot?.goodsDiscount).toBe(
          String(AC6_DISCOUNT)
        );
        expect(groupAfterCatalogChange.rows[0].pricing_snapshot?.netGoods).toBe(
          String(AC6_NET_GROUP)
        );

        const ordersAfterCatalogChange = await pool.query<{
          id: string;
          branch_id: string;
          discount: string;
          net_goods: string;
          total: string;
          pricing_snapshot: {
            goodsDiscount?: string;
            lines?: Array<{ variantId: string; goodsDiscountAmount: string }>;
          } | null;
        }>(
          `SELECT id, branch_id, discount, net_goods, total, pricing_snapshot
             FROM orders
            WHERE order_group_id = $1`,
          [orderGroupId]
        );
        expect(ordersAfterCatalogChange.rows).toHaveLength(2);
        const orderAAfter = ordersAfterCatalogChange.rows.find(
          (row) => row.branch_id === branchA.id
        )!;
        const orderBAfter = ordersAfterCatalogChange.rows.find(
          (row) => row.branch_id === branchB.id
        )!;
        expect(Number(orderAAfter.discount)).toBe(AC6_ALLOC_A_ADIDAS);
        expect(Number(orderAAfter.net_goods)).toBe(AC6_NET_A);
        expect(orderAAfter.pricing_snapshot?.goodsDiscount).toBe(String(AC6_ALLOC_A_ADIDAS));
        expect(
          orderAAfter.pricing_snapshot?.lines?.find((l) => l.variantId === VAR_ADIDAS_A_ID)
            ?.goodsDiscountAmount
        ).toBe(String(AC6_ALLOC_A_ADIDAS));

        expect(Number(orderBAfter.discount)).toBe(AC6_ALLOC_B_ADIDAS);
        expect(Number(orderBAfter.net_goods)).toBe(AC6_NET_B);
        expect(orderBAfter.pricing_snapshot?.goodsDiscount).toBe(String(AC6_ALLOC_B_ADIDAS));
        expect(
          orderBAfter.pricing_snapshot?.lines?.find((l) => l.variantId === VAR_ADIDAS_B_ID)
            ?.goodsDiscountAmount
        ).toBe(String(AC6_ALLOC_B_ADIDAS));
        expect(
          orderBAfter.pricing_snapshot?.lines?.find((l) => l.variantId === VAR_NIKE_B_ID)
            ?.goodsDiscountAmount
        ).toBe(String(AC6_ALLOC_B_NIKE));

        const allocationsAfterCatalogChange = await pool.query<{
          order_item_id: string;
          redemption_id: string;
          amount: string;
        }>(
          `SELECT order_item_id, redemption_id, amount
             FROM order_discount_allocation
            WHERE order_id = ANY($1::text[]) AND component = 'offer_goods'`,
          [[orderA.id, orderB.id]]
        );
        expect(allocationsAfterCatalogChange.rows).toHaveLength(2);
        expect(
          Number(
            allocationsAfterCatalogChange.rows.find((row) => row.order_item_id === itemAdidasA.id)
              ?.amount
          )
        ).toBe(AC6_ALLOC_A_ADIDAS);
        expect(
          Number(
            allocationsAfterCatalogChange.rows.find((row) => row.order_item_id === itemAdidasB.id)
              ?.amount
          )
        ).toBe(AC6_ALLOC_B_ADIDAS);
        expect(
          allocationsAfterCatalogChange.rows.find((row) => row.order_item_id === itemNikeB.id)
        ).toBeUndefined();

        const redemptionsAfterReplay = await pool.query<{
          id: string;
          status: string;
          benefit_amount: string;
        }>(
          "SELECT id, status, benefit_amount FROM discount_redemption WHERE offer_id = $1",
          [offerId]
        );
        expect(redemptionsAfterReplay.rows).toHaveLength(1);
        expect(redemptionsAfterReplay.rows[0].id).toBe(redemptionId);
        expect(redemptionsAfterReplay.rows[0].status).toBe("reserved");
        expect(Number(redemptionsAfterReplay.rows[0].benefit_amount)).toBe(AC6_DISCOUNT);

        const providerLogAfterReplay = (await fixtureControl("GET", "/__control/requests")) as {
          data?: Array<{ method: string; path: string }>;
        };
        const soCreatesAfterReplay = (providerLogAfterReplay.data ?? []).filter(
          (entry) => entry.method === "POST" && entry.path === "/sales/orders/"
        );
        expect(soCreatesAfterReplay).toHaveLength(2);
      } finally {
        // Pulihkan brand fixture AC6 sebelum uji kuota habis.
        await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
          PROD_ADIDAS_A_ID,
          BRAND_ADIDAS_ID,
        ]);
      }

      // 7. AC10 — Kuota (1) telah habis: preview dengan offer sama ditolak 409 PROMO_CAPACITY_UNAVAILABLE.
      const nextItemA = await addCartItem(VAR_ADIDAS_A_ID, branchA.id, 1);
      const nextItemB = await addCartItem(VAR_ADIDAS_B_ID, branchB.id, 1);
      const quotaPreview = await storeContext.request.post("/api/checkout/preview", {
        data: {
          phone: CONTACT_PHONE,
          email: CONTACT_EMAIL,
          branches: [
            {
              branchId: branchA.id,
              selectedItemIds: [nextItemA],
              fulfillmentMethod: "pickup",
              pickupDate,
              pickupTime: PICKUP_TIME,
            },
            {
              branchId: branchB.id,
              selectedItemIds: [nextItemB],
              fulfillmentMethod: "pickup",
              pickupDate,
              pickupTime: PICKUP_TIME,
            },
          ],
          promoSelection: { kind: "public", offerId },
        },
      });
      expect(quotaPreview.status()).toBe(409);
      const quotaBody = (await quotaPreview.json()) as { success: boolean; code?: string };
      expect(quotaBody.success).toBe(false);
      expect(quotaBody.code).toBe("PROMO_CAPACITY_UNAVAILABLE");
    } finally {
      await adminPage.close();
      await storePage.close();
    }
  });

  test("AC9: review basi ditolak walau nominal total sama (penerima berpindah) & browser menahan bayar hingga Lanjut tanpa promo", async () => {
    const adminPage = await adminContext.newPage();
    const storePage = await storeContext.newPage();
    try {
      // Publish voucher target brand Adidas nominal 20.000 (min 200.000, quota 5).
      const offerId = await publishBrandVoucherViaAdminUi(adminPage, {
        name: VOUCHER_AC9_NAME,
        brandName: BRAND_ADIDAS_NAME,
        benefit: { kind: "fixed_goods", amount: "20000" },
        minSubtotal: "200000",
        quota: "5",
        perClientLimit: "5",
      });

      const pickupDate = nextOpenDate();
      const itemShiftA = await addCartItem(VAR_SHIFT_A_ID, branchA.id, 1);
      const itemShiftB = await addCartItem(VAR_SHIFT_B_ID, branchA.id, 1);

      // --- Bagian A: Direct place-order menolak review basi walau nominal total SAMA ---
      const previewRes = await storeContext.request.post("/api/checkout/preview", {
        data: {
          phone: CONTACT_PHONE,
          email: CONTACT_EMAIL,
          pickupDate,
          pickupTime: PICKUP_TIME,
          selectedItemIds: [itemShiftA, itemShiftB],
          promoSelection: { kind: "public", offerId },
        },
      });
      expect(previewRes.status(), await previewRes.text()).toBe(200);
      const previewBody = (await previewRes.json()) as {
        success: boolean;
        data: {
          reviewToken: string;
          pricing: { discount: string; total: string };
        };
      };
      expect(Number(previewBody.data.pricing.discount)).toBe(AC9_DISCOUNT);
      expect(Number(previewBody.data.pricing.total)).toBe(
        expectedTotalsForNet(AC9_NET_WITH_PROMO).total
      );

      // Tukar brand kedua produk harga identik (200k): subtotal target tetap 200k,
      // diskon tetap 20k, total tetap SAMA — hanya penerima alokasi diskon berpindah!
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_A_ID,
        BRAND_NIKE_ID,
      ]);
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_B_ID,
        BRAND_ADIDAS_ID,
      ]);

      const stalePlaceRes = await storeContext.request.post("/api/checkout/place-order", {
        data: {
          phone: CONTACT_PHONE,
          email: CONTACT_EMAIL,
          pickupDate,
          pickupTime: PICKUP_TIME,
          selectedItemIds: [itemShiftA, itemShiftB],
          promoSelection: { kind: "public", offerId },
          requestKey: crypto.randomUUID(),
          reviewToken: previewBody.data.reviewToken,
        },
      });
      expect(stalePlaceRes.status()).toBe(409);
      const stalePlaceBody = (await stalePlaceRes.json()) as {
        success: boolean;
        code?: string;
        orderId?: string | null;
      };
      expect(stalePlaceBody.success).toBe(false);
      expect(stalePlaceBody.code).toBe("CHECKOUT_REVIEW_REQUIRED");
      expect(stalePlaceBody.orderId ?? null).toBeNull();

      // Kembalikan brand awal sebelum Bagian B (browser invalidation flow).
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_A_ID,
        BRAND_ADIDAS_ID,
      ]);
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_B_ID,
        BRAND_NIKE_ID,
      ]);

      // --- Bagian B: Browser UI promo gugur menahan pembayaran hingga "Lanjut tanpa promo" ---
      // Kedua item berada di satu cabang (branchA), sehingga /cart merender
      // checkbox grup cabang (bukan "Pilih semua" yang khusus >= 2 cabang).
      await storePage.goto("/cart");
      const branchCheckbox = storePage.getByRole("checkbox").first();
      await branchCheckbox.check();
      await expect(branchCheckbox).toBeChecked();
      await storePage.getByRole("button", { name: "Checkout", exact: true }).click();
      await storePage.waitForURL("**/checkout");

      await storePage.getByLabel("Tanggal Pickup *").fill(pickupDate);
      await storePage.locator("#pickupTime").click();
      await storePage.getByRole("option", { name: PICKUP_TIME, exact: true }).click();
      await storePage.getByLabel("Nomor Telepon *").fill(CONTACT_PHONE);
      await storePage.getByLabel("Email *").fill(CONTACT_EMAIL);
      await storePage.getByRole("button", { name: "Lanjut", exact: true }).click();
      await expect(
        storePage.getByRole("heading", { name: "Pembayaran", exact: true })
      ).toBeVisible();

      // Terapkan voucher target brand Adidas.
      await selectPromoInDialog(storePage, VOUCHER_AC9_NAME);

      const expectedDiscounted = expectedTotalsForNet(AC9_NET_WITH_PROMO);
      const breakdown = storePage.getByRole("region", { name: "Rincian Pembayaran" });
      await expect(
        breakdown
          .locator("div")
          .filter({ hasText: /^Total Bayar/ })
          .getByText(`Rp ${expectedDiscounted.total.toLocaleString("id-ID")}`, { exact: true })
      ).toBeVisible();

      // Ubah brand produk target di katalog setelah review sehingga tidak ada lagi item Adidas.
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_A_ID,
        BRAND_NIKE_ID,
      ]);

      const confirmCheckbox = storePage.getByRole("checkbox", {
        name: /Saya telah memeriksa pesanan/,
      });
      await confirmCheckbox.check();
      await expect(confirmCheckbox).toBeChecked();

      const rejectedCaptured = await captureNextPlaceOrder(storePage, async () => {
        await storePage.getByRole("button", { name: "Bayar Sekarang" }).click();
      });
      expect(rejectedCaptured.status, rejectedCaptured.rawText).toBe(409);
      expect(rejectedCaptured.body.success).toBe(false);
      expect(rejectedCaptured.body.code).toBe("PROMO_INELIGIBLE");
      expect(rejectedCaptured.body.orderId ?? null).toBeNull();

      // Pembayaran tertahan; alert existing "Promo sebelumnya tidak lagi berlaku" muncul.
      await expect(storePage.getByRole("button", { name: "Bayar Sekarang" })).toBeDisabled();
      const promoAlert = storePage
        .getByRole("alert")
        .filter({ hasText: "Promo sebelumnya tidak lagi berlaku" });
      await expect(promoAlert).toBeVisible();

      // Konfirmasi eksplisit "Lanjut tanpa promo" + re-review pesanan tanpa promo.
      await promoAlert.getByRole("button", { name: "Lanjut tanpa promo", exact: true }).click();
      await expect(promoAlert).toHaveCount(0);

      const rereviewBtn = storePage.getByRole("button", {
        name: "Periksa ulang pesanan",
        exact: true,
      });
      if (await rereviewBtn.isVisible()) {
        await Promise.all([
          storePage.waitForResponse((res) => res.url().endsWith("/api/checkout/preview")),
          rereviewBtn.click(),
        ]);
      }

      const expectedFull = expectedTotalsForNet(AC9_SUBTOTAL);
      await expect(
        breakdown
          .locator("div")
          .filter({ hasText: /^Total Bayar/ })
          .getByText(`Rp ${expectedFull.total.toLocaleString("id-ID")}`, { exact: true })
      ).toBeVisible();

      await confirmCheckbox.check();
      await expect(confirmCheckbox).toBeChecked();
      const cleanCaptured = await captureNextPlaceOrder(storePage, async () => {
        await storePage.getByRole("button", { name: "Bayar Sekarang" }).click();
      });
      expect(cleanCaptured.status, cleanCaptured.rawText).toBe(201);
      expect(cleanCaptured.body.success).toBe(true);
      const createdId = cleanCaptured.body.orderId ?? cleanCaptured.body.data?.orderId ?? "";
      expect(createdId).toBeTruthy();

      await expect(storePage).toHaveURL(/\/checkout\/payment-test\?orderId=|\/snap\//, {
        timeout: 30_000,
      });

      // Pastikan order baru (baik order langsung maupun order_group dengan orders anak)
      // tidak memakai promo dan redemption offer AC9 tetap 0.
      const createdOrders = await pool.query<{
        id: string;
        order_group_id: string | null;
        discount: string;
        total: string;
      }>(
        "SELECT id, order_group_id, discount, total FROM orders WHERE id = $1 OR order_group_id = $1",
        [createdId]
      );
      expect(createdOrders.rows.length).toBeGreaterThanOrEqual(1);
      for (const row of createdOrders.rows) {
        createdOrderIds.add(row.id);
        if (row.order_group_id) createdOrderGroupIds.add(row.order_group_id);
      }
      if (createdOrders.rows.some((row) => row.order_group_id === createdId)) {
        createdOrderGroupIds.add(createdId);
        const groupRow = await pool.query<{ discount: string; total: string }>(
          "SELECT discount, total FROM order_group WHERE id = $1",
          [createdId]
        );
        expect(groupRow.rows).toHaveLength(1);
        expect(Number(groupRow.rows[0].discount)).toBe(0);
        expect(Number(groupRow.rows[0].total)).toBe(expectedFull.total);
      }
      const sumDiscount = createdOrders.rows.reduce((sum, row) => sum + Number(row.discount), 0);
      const sumTotal = createdOrders.rows.reduce((sum, row) => sum + Number(row.total), 0);
      expect(sumDiscount).toBe(0);
      expect(sumTotal).toBe(expectedFull.total);

      const redemptionsAc9 = await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM discount_redemption WHERE offer_id = $1",
        [offerId]
      );
      expect(Number(redemptionsAc9.rows[0].count)).toBe(0);
    } finally {
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_A_ID,
        BRAND_ADIDAS_ID,
      ]);
      await pool.query("UPDATE product SET brand_id = $2 WHERE id = $1", [
        PROD_SHIFT_B_ID,
        BRAND_NIKE_ID,
      ]);
      await adminPage.close();
      await storePage.close();
    }
  });
});
