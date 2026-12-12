import { test, expect } from "@playwright/test";

// Product detail page — pricing-model metadata (task-002): brand, gender,
// category, net price + RRP strikethrough, discount badge, stock per branch.

test.describe("storefront product detail", () => {
  test("renders full metadata for a product with rich data", async ({
    page,
  }) => {
    // Seeded product with brand/gender/collection/season/articleNumber/category.
    const response = await page.goto("/products/classic-leather-oxford-formal");
    expect(response?.status()).toBe(200);
    await page.waitForLoadState("networkidle");

    await expect(page).toHaveTitle(/Classic Leather Oxford.*\| ADF Sports/i);

    // Title + effective price (default OX-BLK-41 falls back to Rp 1.400.000 without active Markdown).
    await expect(
      page.getByRole("heading", { name: /Classic Leather Oxford/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Rp 1.400.000", exact: true })
    ).toBeVisible();
    await expect(page.locator(".line-through")).toHaveCount(0);
    await expect(page.getByText(/Hemat \d+%/)).toHaveCount(0);

    // Metadata dl: brand, gender, koleksi, season, kode artikel, SKU.
    await expect(page.getByText("OxfordCo", { exact: true })).toBeVisible();
    await expect(page.getByText("Men", { exact: true })).toBeVisible();
    await expect(page.getByText("Formal", { exact: true })).toBeVisible();
    await expect(page.getByText("FW25", { exact: true })).toBeVisible();
    await expect(page.getByText("SEED-OX-003", { exact: true })).toBeVisible();
    await expect(page.getByText(/^OX-\w+-\d+$/)).toBeVisible(); // variant SKU

    // Category chip.
    await expect(page.getByText("Formal Shoes", { exact: true })).toBeVisible();

    // Stock per branch: the branch picker lists branches with available units.
    await expect(
      page.getByRole("heading", { name: "Pilih Cabang" })
    ).toBeVisible();
    const branchRows = page.locator("button", { hasText: /Stok terakhir: [1-9]\d*/ });
    expect(await branchRows.count()).toBeGreaterThan(0);
  });

  test("shows active Markdown effective price, source strikethrough, and Hemat badge for SS-BLK-41", async ({
    page,
  }) => {
    const response = await page.goto("/products/streetstyle-high-top-sneakers");
    expect(response?.status()).toBe(200);
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: "Hitam", exact: true }).click();
    await page.getByRole("button", { name: "41", exact: true }).click();

    await expect(page.getByText("SS-BLK-41", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Rp 750.000", exact: true })
    ).toBeVisible();
    const sourcePrice = page.getByText("Rp 900.000", { exact: true });
    await expect(sourcePrice).toBeVisible();
    await expect(sourcePrice).toHaveCSS("text-decoration-line", /line-through/);
    await expect(page.getByText("Hemat 17%", { exact: true })).toBeVisible();
  });

  test("shows out-of-stock state when no branch has stock", async ({
    page,
  }) => {
    // The seeder leaves "AirRunner Pro Running Shoes" with zero stock.
    await page.goto("/products/airrunner-pro-running-shoes");
    await page.waitForLoadState("networkidle");

    await expect(
      page.getByText("Stok habis", { exact: true })
    ).toBeVisible();
    // Add-to-cart is disabled without a selected branch.
    await expect(
      page.getByRole("button", { name: "Masukkan Keranjang" })
    ).toBeDisabled();
  });

  test("renders the description section", async ({ page }) => {
    await page.goto("/products/classic-leather-oxford-formal");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Deskripsi")).toBeVisible();
    await expect(page.getByText(/Sepatu formal/i)).toBeVisible();
  });
});
