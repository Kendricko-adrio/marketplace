import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { TEST_USERS } from "../config";

const STORE_BASE_URL =
  process.env.E2E_MOCK_STORE_BASE_URL ?? "http://localhost:3110";
const MOCK_PORTS = new Set(["3110", "3111", "3112"]);

// Fixture DB untuk M2 (PDP SSR): halaman produk membaca data di server
// (apps/store/src/features/products/get-product-detail.ts), sehingga route
// mock browser tidak pernah berjalan. Produk ini dipasang langsung di DB
// disposable oleh beforeAll dan dibersihkan FK-safe di afterAll.
const ALL_SIZE_PRODUCT_ID = "e2e-s2-allsize-product";
const ALL_SIZE_VARIANT_ID = "e2e-s2-allsize-variant";
const ALL_SIZE_SLUG = "sepatu-all-size";
// Sentinel unik — jangan bentrok dengan spec lain (920001 versi checkout,
// 980006 spec lainnya).
const ALL_SIZE_JUBELIO_ITEM_ID = 980102;

let fixturePool: Pool | null = null;

async function cleanupAllSizeFixture(pool: Pool): Promise<void> {
  // FK-safe: baris anak dulu, product (parent) terakhir.
  await pool.query(
    "DELETE FROM cart_item WHERE variant_id = $1",
    [ALL_SIZE_VARIANT_ID]
  );
  await pool.query(
    "DELETE FROM branch_stock WHERE product_variant_id = $1",
    [ALL_SIZE_VARIANT_ID]
  );
  await pool.query(
    "DELETE FROM product_image WHERE variant_id = $1",
    [ALL_SIZE_VARIANT_ID]
  );
  await pool.query(
    "DELETE FROM product_to_category WHERE product_id = $1",
    [ALL_SIZE_PRODUCT_ID]
  );
  await pool.query(
    "DELETE FROM product_variant WHERE id = $1",
    [ALL_SIZE_VARIANT_ID]
  );
  await pool.query(
    "DELETE FROM product WHERE id = $1 OR slug = $2",
    [ALL_SIZE_PRODUCT_ID, ALL_SIZE_SLUG]
  );
}

function requireIsolatedMockRun(): void {
  if (
    process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !process.env.E2E_MOCK_STORE_BASE_URL
  ) {
    throw new Error(
      "slice2-ux-store-mock.spec.ts harus dijalankan lewat playwright.mock.config.ts"
    );
  }
  const parsed = new URL(STORE_BASE_URL);
  const loopback =
    parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (!loopback || !MOCK_PORTS.has(parsed.port)) {
    throw new Error(
      `spec ini menolak base store non-loopback/port asing (${STORE_BASE_URL})`
    );
  }
}

async function signIn(page: Page) {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: TEST_USERS.store,
  });
  expect(res.ok(), `sign-in gagal: ${res.status()} ${await res.text()}`).toBe(
    true
  );
}

test.describe("Slice 2 Store — UX Storefront, Mobile, Boundaries & Dark-Mode Safety", () => {
  test.beforeAll(async () => {
    requireIsolatedMockRun();
    if (!process.env.DATABASE_URL) {
      throw new Error(
        "fixture PDP All Size membutuhkan DATABASE_URL disposable (mock config)"
      );
    }
    const database = new URL(process.env.DATABASE_URL).pathname.slice(1);
    if (!database.startsWith("marketplace_discounts_test_")) {
      throw new Error(
        `slice2 fixture menolak database non-disposable: ${database}`
      );
    }
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    fixturePool = pool;
    // Bersihkan sisa fixture run sebelumnya sebelum insert ulang.
    await cleanupAllSizeFixture(pool);

    const branch = await pool.query(
      `SELECT b.id FROM branch b
       WHERE b.status = 'aktif' AND b.jubelio_location_id IS NOT NULL
       ORDER BY b.id LIMIT 1`
    );
    const branchId = branch.rows[0]?.id as string | undefined;
    if (!branchId) {
      throw new Error(
        "tidak ada cabang aktif dengan jubelio_location_id untuk fixture PDP"
      );
    }

    await pool.query(
      `INSERT INTO product (id, name, slug, description, base_price, status)
       VALUES ($1, 'Kaos Kaki Lari', $2, '<p>Nyaman dipakai.</p>', '75000.00', 'aktif')`,
      [ALL_SIZE_PRODUCT_ID, ALL_SIZE_SLUG]
    );
    await pool.query(
      `INSERT INTO product_variant
         (id, product_id, sku, jubelio_item_id, color, size, price, is_default)
       VALUES ($1, $2, 'E2E-S2-ALLSIZE', $3, 'Hitam', 'All Size', '75000.00', true)`,
      [ALL_SIZE_VARIANT_ID, ALL_SIZE_PRODUCT_ID, ALL_SIZE_JUBELIO_ITEM_ID]
    );
    // Stok sellable: available 10 - pending 0 > 0 + cabang aktif ber-locasi →
    // varian lolos sellableVariantSql() dan tombol "All Size" ter-render.
    await pool.query(
      `INSERT INTO branch_stock
         (branch_id, product_variant_id, stock, reserved_stock, pending_remote_stock,
          on_order_stock, provider_reserved_stock, available_stock, provider_stock_synced_at)
       VALUES ($1, $2, 10, 0, 0, 0, 0, 10, NOW())`,
      [branchId, ALL_SIZE_VARIANT_ID]
    );
  });

  test.afterAll(async () => {
    if (fixturePool) {
      await cleanupAllSizeFixture(fixturePool);
      await fixturePool.end();
      fixturePool = null;
    }
  });

  test.beforeEach(() => {
    requireIsolatedMockRun();
  });

  test("AC-1: /account default ke tab Profil, ?tab=orders ke Pesanan, Coba Lagi memicu fetch ulang, dead UI hilang, dan Keluar logout", async ({
    page,
  }) => {
    await signIn(page);

    await page.goto(`${STORE_BASE_URL}/account`);
    await expect(
      page.getByRole("button", { name: "Simpan Perubahan" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Riwayat Pesanan" })
    ).toHaveCount(0);
    await expect(page.getByText("Member Silver")).toHaveCount(0);
    await expect(page.getByPlaceholder("Cari pesanan...")).toHaveCount(0);

    let shouldFail = true;
    await page.route("**/api/orders", async (route) => {
      if (shouldFail) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            error: "Gagal memuat pesanan",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: [] }),
      });
    });

    await page.goto(`${STORE_BASE_URL}/account?tab=orders`);
    await expect(
      page.getByRole("heading", { name: "Riwayat Pesanan" })
    ).toBeVisible();
    await expect(page.getByText("Gagal memuat pesanan")).toBeVisible();

    // Flag (bukan counter) tahan React Strict Mode: berapa pun jumlah fetch
    // saat mount, semuanya gagal deterministik; pemulihan hanya terjadi
    // setelah flag dimatikan dan "Coba Lagi" diklik.
    shouldFail = false;
    await page.getByRole("button", { name: "Coba Lagi" }).click();
    await expect(page.getByText("Belum ada pesanan")).toBeVisible();

    await page.getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(`${STORE_BASE_URL}/`);
  });

  test("AC-2: Mobile Header (390x844) 1 baris dengan Search dialog, Menu drawer, dan 0 nested interactive", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${STORE_BASE_URL}/`);

    const headerBox = await page.locator("header").boundingBox();
    expect(headerBox).not.toBeNull();
    expect(headerBox!.height).toBeLessThanOrEqual(72);

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);

    const nestedCount = await page
      .locator("header a button, header button a")
      .count();
    expect(nestedCount).toBe(0);

    await page.getByRole("button", { name: "Cari produk" }).click();
    const searchDialog = page.getByRole("dialog");
    await expect(searchDialog).toBeVisible();
    await searchDialog.getByPlaceholder("Cari produk...").fill("sepatu");
    await searchDialog.getByRole("button", { name: "Cari" }).click();
    await expect(page).toHaveURL(/\/products\?search=sepatu/);
    await expect(searchDialog).toBeHidden();

    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    const navDrawer = page.getByRole("dialog");
    await expect(navDrawer).toBeVisible();
    await navDrawer.getByRole("link", { name: "Cabang" }).click();
    await expect(page).toHaveURL(/\/branches$/);
  });

  test("AC-3: InfiniteProductGrid memakai URL relatif, retry error, dan update live counter", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    let page2Calls = 0;
    const requestedOrigins: string[] = [];
    await page.route("**/api/products?*", async (route) => {
      const url = new URL(route.request().url());
      requestedOrigins.push(url.origin);
      page2Calls += 1;
      if (page2Calls === 1) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ success: false, error: "Server error" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: "mock-p-21",
              name: "Sepatu Uji Halaman 2 A",
              slug: "sepatu-uji-2a",
              price: "350000",
              basePrice: "350000",
              image: null,
              collection: "Running",
              gender: "Unisex",
              hasStock: true,
            },
            {
              id: "mock-p-22",
              name: "Sepatu Uji Halaman 2 B",
              slug: "sepatu-uji-2b",
              price: "420000",
              basePrice: "420000",
              image: null,
              collection: null,
              gender: null,
              hasStock: true,
            },
          ],
          pagination: {
            page: 2,
            limit: 20,
            total: 22,
            totalPages: 2,
          },
        }),
      });
    });

    await page.goto(`${STORE_BASE_URL}/products`);
    await expect(page.getByText(/Menampilkan 20 dari \d+ produk/)).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(
      page.getByText("Gagal memuat produk berikutnya.")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Coba muat lagi" })
    ).toBeVisible();

    await page.getByRole("button", { name: "Coba muat lagi" }).click();
    await expect(page.getByText("Sepatu Uji Halaman 2 A")).toBeVisible();
    await expect(page.getByText("Menampilkan 22 dari 22 produk")).toBeVisible();
    expect(requestedOrigins.every((origin) => origin === STORE_BASE_URL)).toBe(
      true
    );
  });

  test("AC-4 & AC-5 & AC-6: html[lang=id], tombol ukuran All Size tidak terpotong, 404 berbahasa Indonesia, dan dark-mode safe", async ({
    page,
  }) => {
    // M2: PDP mem-fetch data di server (SSR), sehingga route mock browser
    // tidak pernah berjalan — fixture DB di beforeAll yang membuat halaman
    // ini merender produk & tombol "All Size" sungguhan (bukan 404).
    await page.goto(`${STORE_BASE_URL}/products/sepatu-all-size`);
    await expect(page.locator("html")).toHaveAttribute("lang", "id");

    const sizeBtn = page.getByRole("button", { name: "All Size" });
    await expect(sizeBtn).toBeVisible();
    const isClipped = await sizeBtn.evaluate(
      (el) => el.scrollWidth > el.clientWidth
    );
    expect(isClipped).toBe(false);

    // 404 boundary berbahasa Indonesia
    await page.goto(`${STORE_BASE_URL}/halaman-tidak-ditemukan-xyz`);
    await expect(
      page.getByRole("heading", { name: "Halaman tidak ditemukan" })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Kembali ke Beranda" })
    ).toHaveAttribute("href", "/");
    await expect(
      page.getByRole("link", { name: "Lihat Katalog" })
    ).toHaveAttribute("href", "/products");

    // Dark mode safety check pada /products
    await page.goto(`${STORE_BASE_URL}/products`);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    const bodyBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bodyBg).not.toBe("rgba(0, 0, 0, 0)");
  });
});
