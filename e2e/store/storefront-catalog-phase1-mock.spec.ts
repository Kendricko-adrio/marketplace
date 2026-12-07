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

    const brandSelect = page.locator("aside select").nth(1);
    await expect(brandSelect).toBeVisible();
    await expect(brandSelect.locator("option")).toHaveCount(
      brandsJson.data.length + 1
    );

    const categoryTrigger = page.getByRole("combobox", { name: "Kategori" });
    await expect(categoryTrigger).toBeVisible();
    await categoryTrigger.click();
    await expect(page.getByRole("option", { name: "Semua kategori" })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("AC-1 & AC-5: Pilihan ukuran pada PDP terurut ascending secara logis", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const listRes = await page.request.get(`${STORE_BASE_URL}/api/products?limit=20`);
    expect(listRes.status()).toBe(200);
    const listJson = (await listRes.json()) as {
      data: Array<{ id: string; slug: string }>;
    };

    let targetSlug: string | null = null;
    for (const prod of listJson.data) {
      const detailRes = await page.request.get(
        `${STORE_BASE_URL}/api/products/${encodeURIComponent(prod.slug || prod.id)}`
      );
      if (detailRes.status() !== 200) continue;
      const detailJson = (await detailRes.json()) as {
        data?: { sizes?: string[] };
      };
      const sizes = detailJson.data?.sizes ?? [];
      if (sizes.length >= 2) {
        assertSortedSizes(sizes);
        targetSlug = prod.slug || prod.id;
        break;
      }
    }

    expect(targetSlug, "Harus ada minimal 1 produk dengan >= 2 ukuran di DB").toBeTruthy();

    await page.goto(`${STORE_BASE_URL}/products/${encodeURIComponent(targetSlug!)}`);
    const sizeHeading = page.getByRole("heading", { name: /^Ukuran:/ });
    await expect(sizeHeading).toBeVisible();

    const sizeContainer = sizeHeading.locator("..");
    const sizeLabels = (
      await sizeContainer.getByRole("button").allTextContents()
    ).map((t) => t.trim());

    expect(sizeLabels.length).toBeGreaterThanOrEqual(2);
    assertSortedSizes(sizeLabels);
    expect(pageErrors).toEqual([]);
  });
});
