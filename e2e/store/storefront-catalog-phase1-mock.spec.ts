import { expect, test } from "@playwright/test";

const STORE_BASE_URL =
  process.env.E2E_MOCK_STORE_BASE_URL ?? "http://localhost:3110";
const MOCK_PORTS = new Set(["3110", "3111", "3112"]);

function requireIsolatedMockRun(): void {
  if (
    process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !process.env.E2E_MOCK_STORE_BASE_URL
  ) {
    throw new Error(
      "storefront-catalog-phase1-mock.spec.ts harus dijalankan lewat playwright.mock.config.ts"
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

const APPAREL_RANK: Record<string, number> = {
  "3XS": 0, XXXS: 0, "2XS": 1, XXS: 1, XS: 2, S: 3, M: 4, L: 5, XL: 6,
  "2XL": 7, XXL: 7, "3XL": 8, XXXL: 8, "4XL": 9, XXXXL: 9, "5XL": 10, "6XL": 11,
  OS: 100, "ONE SIZE": 100, "ALL SIZE": 100, "FREE SIZE": 100,
};

function parseSizeValue(raw: string): { kind: number; num?: number; text: string } {
  const clean = raw.trim();
  const numMatch =
    /^(?:(?:EU|US|UK|CM|JP)\s+)?(\d+)(?:[.,](\d+)|\s+(\d+)\s*\/\s*(\d+))?$/i.exec(
      clean
    );
  if (numMatch) {
    let val = Number(numMatch[1]);
    if (numMatch[2] !== undefined) val = Number(`${numMatch[1]}.${numMatch[2]}`);
    else if (numMatch[3] !== undefined && numMatch[4] !== undefined) {
      val += Number(numMatch[3]) / Number(numMatch[4]);
    }
    return { kind: 0, num: val, text: clean };
  }
  const key = clean.replace(/\s+/g, " ").toUpperCase();
  if (key in APPAREL_RANK) {
    return { kind: 1, num: APPAREL_RANK[key], text: clean };
  }
  return { kind: 2, text: clean };
}

function assertSortedSizes(labels: string[]): void {
  for (let i = 1; i < labels.length; i += 1) {
    const prev = parseSizeValue(labels[i - 1]);
    const curr = parseSizeValue(labels[i]);
    if (prev.kind !== curr.kind) {
      expect(prev.kind).toBeLessThan(curr.kind);
    } else if (prev.num !== undefined && curr.num !== undefined) {
      expect(prev.num).toBeLessThanOrEqual(curr.num);
    } else {
      expect(
        prev.text.localeCompare(curr.text, undefined, {
          numeric: true,
          sensitivity: "base",
        })
      ).toBeLessThanOrEqual(0);
    }
  }
}

test.describe("Storefront User Feedback Fase 1 — Urutan Size & Filter Brand/Kategori", () => {
  test.beforeEach(() => {
    requireIsolatedMockRun();
  });

  test("logo ADF kembali ke ukuran desktop dan tetap muat di header mobile", async ({ page }) => {
    const header = page.getByRole("banner");
    const logo = header.getByRole("img", { name: "ADF", exact: true });
    const menu = header.getByRole("button", { name: "Buka menu navigasi" });
    const register = header.getByRole("link", { name: "Daftar", exact: true });

    for (const path of ["/", "/products"]) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(STORE_BASE_URL + path);
      await expect(register).toBeVisible();
      await expect(menu).toBeVisible();
      expect((await logo.boundingBox())?.width).toBe(120);

      for (const [width, minLogoWidth] of [[320, 48], [375, 64]]) {
        await page.setViewportSize({ width, height: 800 });
        expect((await logo.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(minLogoWidth);
        await expect(menu).toBeInViewport({ ratio: 1 });
        await expect(register).toBeInViewport({ ratio: 1 });
      }
    }
  });

  test("AC-2, AC-3 & AC-5: /api/brands dan /api/categories hanya mengembalikan opsi yang punya produk aktif/sellable dan tampil rapi di /products", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const [brandsRes, categoriesRes] = await Promise.all([
      page.request.get(`${STORE_BASE_URL}/api/brands`),
      page.request.get(`${STORE_BASE_URL}/api/categories`),
    ]);
    expect(brandsRes.status()).toBe(200);
    expect(categoriesRes.status()).toBe(200);

    const brandsJson = (await brandsRes.json()) as {
      success: boolean;
      data: Array<{ id: string; name: string; slug: string }>;
    };
    const categoriesJson = (await categoriesRes.json()) as {
      success: boolean;
      data: Array<{ id: string; name: string; slug: string }>;
    };

    expect(brandsJson.success).toBe(true);
    expect(categoriesJson.success).toBe(true);

    // Setiap brand yang dikembalikan harus memiliki minimal 1 produk aktif/sellable.
    for (const brand of brandsJson.data.slice(0, 10)) {
      const prodRes = await page.request.get(
        `${STORE_BASE_URL}/api/products?brand=${encodeURIComponent(brand.slug)}&limit=1`
      );
      expect(prodRes.status()).toBe(200);
      const prodJson = (await prodRes.json()) as {
        success: boolean;
        data: unknown[];
      };
      expect(
        prodJson.data.length,
        `Brand "${brand.name}" (${brand.slug}) harus punya minimal 1 produk aktif/sellable`
      ).toBeGreaterThan(0);
    }

    // Setiap kategori yang dikembalikan harus memiliki minimal 1 produk aktif/sellable.
    for (const category of categoriesJson.data.slice(0, 10)) {
      const prodRes = await page.request.get(
        `${STORE_BASE_URL}/api/products?category=${encodeURIComponent(category.slug)}&limit=1`
      );
      expect(prodRes.status()).toBe(200);
      const prodJson = (await prodRes.json()) as {
        success: boolean;
        data: unknown[];
      };
      expect(
        prodJson.data.length,
        `Kategori "${category.name}" (${category.slug}) harus punya minimal 1 produk aktif/sellable`
      ).toBeGreaterThan(0);
    }

    // Verifikasi UI /products menampilkan opsi brand & kategori tanpa error.
    await page.goto(`${STORE_BASE_URL}/products`);
    await expect(page.getByRole("heading", { name: "Semua Produk" })).toBeVisible();

    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    const brandSelect = page.getByLabel("Brand", { exact: true });
    await expect(brandSelect).toBeVisible();
    await expect(brandSelect.locator("option")).toHaveCount(
      brandsJson.data.length + 1
    );

    const categoryTrigger = page.getByRole("combobox", { name: "Kategori" });
    await expect(categoryTrigger).toBeVisible();
    await categoryTrigger.click();
    await expect(page.getByRole("option", { name: "Semua kategori" })).toBeVisible();
    await page.getByPlaceholder("Cari kategori...").fill("kategori-tidak-ada-zz");
    await expect(page.getByText("Tidak ada kategori ditemukan.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(categoryTrigger).toBeFocused();

    expect(pageErrors).toEqual([]);
  });

  test("Fase 4: dari beranda, edit draft tanpa fetch katalog lalu pulihkan chip dari URL", async ({ page }) => {
    let requests = 0;
    const results: string[] = [];
    await page.route("**/api/products/sizes*", async route => {
      requests++;
      await route.fulfill({ json: { success: true, data: ["A/L", "AL", "A/L AB", "42 1/2"] } });
    });
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/products") results.push(request.url());
    });
    await page.goto(STORE_BASE_URL);
    const trigger = page.getByRole("button", { name: "Buka menu navigasi" });
    await expect(trigger).toBeVisible();
    expect(requests).toBe(0);
    const before = results.length;
    await trigger.click();
    const panel = page.getByRole("dialog", { name: "Jelajahi Produk" });
    await panel.getByRole("combobox", { name: "Size", exact: true }).click();
    const search = page.getByPlaceholder("Cari size...");
    await search.fill("A/L");
    await expect(page.getByRole("option", { name: "AL", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "A/L", exact: true }).click();
    await search.fill("42");
    await page.getByRole("option", { name: "42 1/2" }).click();
    await page.keyboard.press("Escape");
    await expect(panel).toBeVisible();
    await panel.getByRole("checkbox", { name: "Hanya Produk Diskon" }).click();
    expect(requests).toBe(1);
    expect(results).toHaveLength(before);
    await panel.getByRole("button", { name: "Lihat Produk" }).click();
    await expect(panel).toBeHidden();
    await expect(page.locator("#catalog-results-title")).toBeFocused();
    const params = () => new URL(page.url()).searchParams;
    expect(params().getAll("size")).toEqual(["A/L", "42 1/2"]);
    expect(params().get("hasDiscount")).toBe("true");
    await page.getByRole("button", { name: "Hapus size A/L", exact: true }).click();
    await expect(page.getByRole("button", { name: "Hapus size A/L", exact: true })).toHaveCount(0);
    expect(params().getAll("size")).toEqual(["42 1/2"]);
    await page.goBack();
    await expect(page.getByRole("button", { name: "Hapus size A/L", exact: true })).toBeVisible();
    await page.goForward();
    await page.reload();
    await expect(page.getByRole("button", { name: "Hapus size 42 1/2" })).toBeVisible();
    await page.getByRole("button", { name: "Reset Filter", exact: true }).click();
    await expect(page).toHaveURL(STORE_BASE_URL + "/products");
  });

  test("Fase 4: respons lama dan gagal tidak menghapus size, retry merekonsiliasi pilihan", async ({ page }) => {
    let retry = false;
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/branches", route => route.fulfill({ json: {
      success: true, data: [{ id: "a", name: "Jakarta" }, { id: "b", name: "Bandung" }],
    } }));
    await page.route("**/api/products/sizes*", async route => {
      const branch = new URL(route.request().url()).searchParams.get("branch");
      if (branch === "a") await delayed;
      if (branch === "b" && !retry) {
        await route.fulfill({ status: 500, json: { success: false } });
        return;
      }
      const data = branch === "a" ? [] : branch === "b" ? ["L"] : ["M", "L"];
      await route.fulfill({ json: { success: true, data } });
    });
    await page.goto(STORE_BASE_URL + "/products?size=M&size=L");
    const trigger = page.getByRole("button", { name: "Buka menu navigasi" });
    await trigger.click();
    const panel = page.getByRole("dialog", { name: "Jelajahi Produk" });
    const apply = panel.getByRole("button", { name: "Lihat Produk" });
    await expect(apply).toBeEnabled();
    const branch = panel.getByLabel("Cabang", { exact: true });
    const slow = page.waitForRequest("**/api/products/sizes?branch=a");
    await branch.selectOption("a");
    await slow;
    await expect(apply).toBeDisabled();
    await branch.selectOption("b");
    await expect(panel.getByText("Gagal memuat size.")).toBeVisible();
    release();
    await expect(panel.getByLabel("Hapus size M")).toBeVisible();
    await expect(apply).toBeDisabled();
    retry = true;
    await panel.getByRole("button", { name: "Coba lagi" }).click();
    await expect(panel.getByRole("status")).toContainText("Size M tidak tersedia");
    await expect(panel.getByLabel("Hapus size L")).toBeVisible();
    await branch.selectOption("a");
    await expect(panel.getByRole("status")).toContainText("Hasil tidak lagi dibatasi size.");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(page).toHaveURL(/size=M&size=L$/);
  });

  test("Fase 4: panel dan footer dapat dijangkau pada empat viewport", async ({ page }) => {
    await page.goto(STORE_BASE_URL + "/products");
    for (const [width, height] of [[320, 700], [375, 812], [768, 1024], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      const trigger = page.getByRole("button", { name: "Buka menu navigasi" });
      await expect(page.getByRole("banner").getByRole("link", { name: "Daftar" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.REVIEW_CATALOG_UI) {
        await page.screenshot({ path: "playwright/mcp/catalog-fase4/grid-" + width + ".png", caret: "initial" });
      }
      await trigger.click();
      const panel = page.getByRole("dialog", { name: "Jelajahi Produk" });
      await panel.getByRole("button", { name: "Filter Lanjutan" }).click();
      await panel.getByLabel("Harga Minimum").fill("500");
      await panel.getByLabel("Harga Maksimum").fill("400");
      const apply = panel.getByRole("button", { name: "Lihat Produk" });
      await expect(apply).toBeInViewport({ ratio: 1 });
      await apply.click();
      await expect(panel.getByText("Harga minimum tidak boleh melebihi harga maksimum.")).toBeVisible();
      await expect(panel.getByLabel("Harga Minimum")).toBeFocused();
      await expect(panel.getByText("Harga minimum tidak boleh melebihi harga maksimum.")).toBeInViewport({ ratio: 1 });
      await expect(panel.getByRole("link", { name: "Cabang" })).toBeVisible();
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      if (process.env.REVIEW_CATALOG_UI) {
        await page.screenshot({ path: "playwright/mcp/catalog-fase4/panel-" + width + ".png" });
      }
      await panel.getByRole("button", { name: "Tutup menu" }).click();
      await expect(trigger).toBeFocused();
    }
  });

  test("AC-1 & AC-5: Pilihan ukuran pada PDP terurut ascending secara logis", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // PDP menampilkan ukuran per warna. Fixture Putih memiliki 41 dan 43;
    // dua ukuran di API saja belum menjamin keduanya ada pada warna aktif.
    const slug = "streetstyle-high-top-sneakers";
    const response = await page.request.get(`${STORE_BASE_URL}/api/products/${slug}`);
    expect(response.status()).toBe(200);
    const { data } = await response.json();
    expect(data.sizes.length).toBeGreaterThanOrEqual(2);
    assertSortedSizes(data.sizes);
    await page.goto(`${STORE_BASE_URL}/products/${slug}`);
    await page.getByRole("button", { name: "Putih", exact: true }).click();
    const sizeHeading = page.getByRole("heading", { name: /^Ukuran:/ });
    await expect(sizeHeading).toBeVisible();

    const sizeContainer = sizeHeading.locator("..");
    const sizeLabels = (
      await sizeContainer.getByRole("button").allTextContents()
    ).map((t) => t.trim());

    expect(sizeLabels).toEqual(["41", "43"]);
    assertSortedSizes(sizeLabels);
    expect(pageErrors).toEqual([]);
  });
});

test("AC6: kartu carousel beranda tetap memakai ukuran default dan tautan detail", async ({ page }) => {
  requireIsolatedMockRun();
  await page.goto(`${STORE_BASE_URL}/`);
  const card = page.locator("section").getByTestId("product-card").first();
  await expect(card).toBeVisible();
  for (const [width, expected] of [[390, 200], [1280, 260]]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(card).toHaveCSS("width", `${expected}px`);
    await expect(card.locator("img")).toHaveCSS("width", `${expected - 2}px`);
    await expect(card.getByText(/^\d+%$/)).toBeVisible();
    await expect(card.getByText(/^Rp [\d.]+$/).first()).toBeVisible();
    const links = card.getByRole("link");
    await expect(links).toHaveCount(2);
    const href = await links.last().getAttribute("href");
    expect(href).toMatch(/^\/products\/.+/);
    await expect(links.first()).toHaveAttribute("href", href!);
  }
  const title = card.getByRole("link").last();
  const href = await title.getAttribute("href");
  await title.click();
  await expect(page).toHaveURL(new URL(href!, STORE_BASE_URL).href);
});
