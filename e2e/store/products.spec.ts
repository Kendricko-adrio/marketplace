import { test, expect, type Locator, type Page } from "@playwright/test";

// Storefront product listing — covers infinite-scroll, product-filters,
// pricing-model (net price + Markdown source price + discount badge),
// and Fase 2 #9 compact catalog/search grid (3 cols mobile, 5 cols desktop).
// Uses the authenticated store session (storageState) but /products is public.

type Box = { x: number; y: number; width: number; height: number };

async function mustBox(locator: Locator, label: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${label} must have a rendered bounding box`).not.toBeNull();
  return box!;
}

function catalogCards(page: Page): Locator {
  return page.getByRole("main").getByTestId("product-grid").getByTestId("product-card");
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function assertNoHorizontalOverflow(page: Page, context: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${context}: must not overflow horizontally`
  ).toBeLessThanOrEqual(metrics.clientWidth);
}

async function assertRowColumns(
  page: Page,
  expectedColumns: number,
  context: string
) {
  const cards = catalogCards(page);
  const count = await cards.count();
  expect(
    count,
    `${context}: need at least ${expectedColumns + 1} cards to verify row wrap`
  ).toBeGreaterThanOrEqual(expectedColumns + 1);

  const firstRowBoxes: Box[] = [];
  for (let i = 0; i < expectedColumns; i += 1) {
    firstRowBoxes.push(await mustBox(cards.nth(i), `${context} card #${i + 1}`));
  }
  const nextRowBox = await mustBox(
    cards.nth(expectedColumns),
    `${context} card #${expectedColumns + 1}`
  );

  // All cards in row 1 share the same top alignment and progress left-to-right.
  for (let i = 1; i < firstRowBoxes.length; i += 1) {
    expect(
      Math.abs(firstRowBoxes[i].y - firstRowBoxes[0].y),
      `${context}: card #${i + 1} should align on row 1`
    ).toBeLessThanOrEqual(4);
    expect(
      firstRowBoxes[i].x,
      `${context}: card #${i + 1} should sit to the right of card #${i}`
    ).toBeGreaterThan(firstRowBoxes[i - 1].x);
  }

  // Card (expectedColumns + 1) starts the second row.
  expect(
    nextRowBox.y,
    `${context}: card #${expectedColumns + 1} must start row 2`
  ).toBeGreaterThan(firstRowBoxes[0].y + firstRowBoxes[0].height / 2);
  expect(
    Math.abs(nextRowBox.x - firstRowBoxes[0].x),
    `${context}: card #${expectedColumns + 1} should align with column 1`
  ).toBeLessThanOrEqual(4);
}

test.describe("storefront product listing", () => {
  test("renders the first page server-side and appends more on scroll", async ({
    page,
  }) => {
    // Hold page 2 until we verify the initial 20 SSR cards, because a denser
    // 5-column grid can bring the IntersectionObserver sentinel into rootMargin
    // immediately on load.
    let releasePage2!: () => void;
    const page2Gate = new Promise<void>((resolve) => {
      releasePage2 = resolve;
    });
    const pageRequests: number[] = [];

    await page.route("**/api/products?*", async (route) => {
      const url = new URL(route.request().url());
      const reqPage = Number(url.searchParams.get("page") ?? "1");
      pageRequests.push(reqPage);
      if (reqPage === 2) {
        await page2Gate;
      }
      await route.continue();
    });

    await page.goto("/products");

    // First page is SSR'd with 20 products (limit=20).
    await expect(
      page.getByRole("main").getByText(/Menampilkan 20 dari \d+ produk/)
    ).toBeVisible();
    await expect(catalogCards(page)).toHaveCount(20);

    // Release page 2 and scroll so the IntersectionObserver appends 20 more.
    releasePage2();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(catalogCards(page)).toHaveCount(40, {
      timeout: 20_000,
    });
    expect(pageRequests.filter((p) => p === 2)).toHaveLength(1);
  });

  test("shows the end-of-list footer when all results fit on one page", async ({
    page,
  }) => {
    // A narrow search returns a single product → no more pages → footer state.
    await page.goto("/products?search=high+top");
    await expect(
      page.getByRole("main").getByText(/Semua \d+ dari \d+ produk telah ditampilkan/)
    ).toBeVisible();
  });

  test("menu filters update the URL and narrow the results", async ({
    page,
  }) => {
    await page.goto("/products");

    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    // Category combobox — open it and pick "Sneakers" (seeded category).
    await page.getByRole("combobox", { name: "Kategori" }).click();
    await page.getByRole("option", { name: "Sneakers", exact: true }).click();

    // Brand dropdown.
    const main = page.getByRole("main");
    const brandSelect = page.getByRole("dialog").locator("select", {
      has: page.locator("option", { hasText: "Semua brand" }),
    });
    await brandSelect.selectOption({ index: 1 });
    const brandSlug = await brandSelect
      .locator("option")
      .nth(1)
      .getAttribute("value");

    await page.getByRole("button", { name: "Lihat Produk", exact: true }).click();

    // URL reflects every selection.
    await expect(page).toHaveURL(
      new RegExp(`category=sneakers&brand=${brandSlug}`)
    );
    // The grid reset to a fresh first page of the filtered set.
    await expect(
      main.getByText(/Menampilkan \d+ dari \d+ produk/)
    ).toBeVisible();
  });

  test("branch filter lists active branches and excludes no-stock products", async ({
    page,
  }) => {
    await page.goto("/products");

    // The branch dropdown shows active branches only — the seeded Bandung
    // branch is nonaktif and must not appear.
    const main = page.getByRole("main");
    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    const branchSelect = page.getByRole("dialog").locator("select", {
      has: page.locator("option", { hasText: "Semua cabang" }),
    });
    await expect(
      branchSelect.locator("option", { hasText: "Cabang Bandung Dago" })
    ).toHaveCount(0);

    // Resolve an active branch from the API (ids are random; the dev DB is
    // populated from the Jubelio sync, so pick whatever is active).
    const branch = await page.evaluate(async () => {
      const res = await fetch("/api/branches");
      const data = await res.json();
      return data.data[0] as { id: string; name: string };
    });

    await branchSelect.selectOption({ label: branch.name });
    await page.getByRole("button", { name: "Lihat Produk", exact: true }).click();

    // URL reflects the branch selection (ids contain colons → URL-encoded).
    await expect(page).toHaveURL(
      new RegExp(`branch=${encodeURIComponent(branch.id)}`)
    );

    // The seeded no-stock product (zero stock in every branch) is excluded
    // from the branch-filtered results.
    await expect(main.getByText("AirRunner Pro Running Shoes")).toHaveCount(0);
  });

  test("category filter applied via URL narrows the SSR result set", async ({
    page,
  }) => {
    // Direct URL navigation exercises the SSR path (getProducts → /api/products),
    // which previously dropped the `category` param and returned every product
    // as if unfiltered. Assert the filtered total is strictly smaller than the
    // unfiltered total (and non-zero) to prove the category reaches the API.
    await page.goto("/products");
    const unfilteredHeader = page.getByRole("main").getByText(/Menampilkan \d+ dari (\d+) produk/);
    await expect(unfilteredHeader).toBeVisible();
    const allText = (await unfilteredHeader.textContent()) ?? "";
    const totalAll = parseInt(allText.match(/dari (\d+) produk/)?.[1] ?? "0", 10);

    await page.goto("/products?category=sneakers");
    const filteredHeader = page.getByRole("main").getByText(/Menampilkan \d+ dari (\d+) produk/);
    await expect(filteredHeader).toBeVisible();
    const catText = (await filteredHeader.textContent()) ?? "";
    const totalCat = parseInt(catText.match(/dari (\d+) produk/)?.[1] ?? "0", 10);

    expect(totalCat).toBeGreaterThan(0);
    expect(totalCat).toBeLessThan(totalAll);
  });

  test("category combobox is searchable", async ({ page }) => {
    await page.goto("/products");
    await page.getByRole("button", { name: "Buka menu navigasi" }).click();

    await page.getByRole("combobox", { name: "Kategori" }).click();

    // Typing a fragment narrows the list to matching categories.
    await page.getByPlaceholder("Cari kategori...").fill("sneak");
    await expect(
      page.getByRole("option", { name: "Sneakers", exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Boots", exact: true })
    ).toHaveCount(0);

    // A nonsense query shows the empty state (cmdk fuzzy-matches, so use a
    // string with letters no category name contains).
    await page.getByPlaceholder("Cari kategori...").fill("qqqq");
    await expect(page.getByText("Tidak ada kategori ditemukan.")).toBeVisible();
  });

  test("cards show net price, Markdown source price and discount badge", async ({
    page,
  }) => {
    await page.goto("/products?hasDiscount=true");

    // Harga pembanding adalah harga sumber varian Markdown aktif.
    const discountedCard = catalogCards(page)
      .filter({ has: page.getByText(/^\d+%$/) })
      .first();
    await expect(discountedCard).toBeVisible();

    await expect(discountedCard.getByText(/^Rp [\d.]+$/).first()).toBeVisible();
    const original = discountedCard.getByText(/^Rp [\d.]+$/).nth(1);
    await expect(original).toBeVisible();
    await expect(original).toHaveCSS("text-decoration-line", "line-through");
    await expect(discountedCard.getByText(/^\d+%$/)).toHaveText(
      /\d+%/
    );
  });

  test("out-of-stock products are hidden from search", async ({
    page,
  }) => {
    // Produk fixture tanpa stok tidak ditawarkan di storefront.
    await page.goto("/products?search=AirRunner+Pro+Running+Shoes");

    const card = catalogCards(page)
      .filter({ hasText: "AirRunner Pro Running Shoes" })
      .first();
    await expect(card).toHaveCount(0);
    await expect(
      page.getByRole("main").getByText("Tidak ada produk yang ditemukan.")
    ).toBeVisible();
  });

  test("every sort excludes out-of-stock products", async ({
    page,
  }) => {
    // Filter stok dijalankan sebelum sort dan pagination pada seam HTTP.
    await page.goto("/products");

    const fetchList = (query: string) =>
      page.evaluate(async (q: string) => {
        const res = await fetch(`/api/products?${q}`);
        const json = await res.json();
        return (json.data ?? []) as { hasStock: boolean }[];
      }, query);

    for (const query of ["limit=100", "limit=100&sortBy=price&sortOrder=asc"]) {
      const data = await fetchList(query);
      expect(data.length).toBeGreaterThan(0);
      expect(data.every((p) => p.hasStock)).toBe(true);
    }
  });

  test("shows a loading indicator while filters are being applied", async ({
    page,
  }) => {
    await page.goto("/products");

    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    await page.getByRole("combobox", { name: "Kategori" }).click();
    await page.getByRole("option", { name: "Sneakers", exact: true }).click();

    // Delay the next /products navigation (the filtered result page) so the
    // useTransition isPending state is observable before the new SSR page lands.
    await page.route("**/products?**", async (route) => {
      await new Promise((r) => setTimeout(r, 600));
      await route.continue();
    });

    await page.getByRole("button", { name: "Lihat Produk", exact: true }).click();

    await expect(
      page.getByRole("button", { name: "Memuat produk..." })
    ).toBeVisible({
      timeout: 5_000,
    });

    // Eventually the new page renders with the filtered URL.
    await expect(page).toHaveURL(/category=sneakers/);
  });

  test("pressing Enter in the search input applies the filter", async ({
    page,
  }) => {
    await page.goto("/products");

    await page.getByPlaceholder("Cari produk...").fill("sneakers");
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/search=sneakers/);
    await expect(
      page.getByRole("heading", { name: /Hasil pencarian:/ })
    ).toBeVisible();
  });

  test("AC1–2, AC11: kolom, baris dan foto katalog dan pencarian", async ({ page }) => {
    for (const url of ["/products", "/products?search=a"]) {
      await page.goto(url);
      await expect(catalogCards(page).first()).toBeVisible();
      for (const [width, height, columns] of [
        [320, 700, 3], [375, 812, 3], [390, 844, 3], [768, 1024, 3],
        [1024, 768, 5], [1280, 800, 5], [1440, 900, 5],
      ]) {
        await page.setViewportSize({ width, height });
        await assertRowColumns(page, columns, `${url} @ ${width}`);
        await assertNoHorizontalOverflow(page, `${url} @ ${width}`);

        // AC11: sumber asli tetap dipakai; periksa foto yang benar-benar dimuat.
        const card = catalogCards(page).first();
        const photo = card.getByRole("img");
        await photo.scrollIntoViewIfNeeded();
        await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        const frame = await mustBox(card, "kartu");
        const image = await mustBox(photo, "foto");
        expect(image.width).toBeCloseTo(frame.width - 2, 0);
        expect(image.height).toBeCloseTo(image.width, 0);
      }
    }
  });

  test("AC5: dua hasil tetap selebar kartu normal dan rata kiri", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/products?search=slip-on");
    const cards = catalogCards(page);
    await expect(cards).toHaveCount(2);
    const first = await mustBox(cards.first(), "produk pertama");
    const second = await mustBox(cards.last(), "produk kedua");
    expect(first.x).toBe(16);
    expect(first.width).toBeCloseTo(109, 0);
    expect(second.y).toBe(first.y);
    expect(second.x).toBeCloseTo(133, 0);
  });

  test("AC4: foto dan nama bisa dibuka dengan klik dan keyboard", async ({ page }) => {
    for (const url of ["/products", "/products?search=a"]) {
      await page.goto(url);
      const links = catalogCards(page).first().getByRole("link");
      await expect(links).toHaveCount(2);
      const href = await links.last().getAttribute("href");
      expect(href).toMatch(/^\/products\/.+/);
      await expect(links.first()).toHaveAttribute("href", href!);
      await links.first().click();
      await expect(page).toHaveURL(new URL(href!, page.url()).href);
      await page.goto(url);
      await links.first().focus();
      await page.keyboard.press("Tab");
      await expect(links.last()).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(new URL(href!, page.url()).href);
    }
  });

  test("AC5: pencarian server menemukan produk di luar halaman awal dan mereset hasil", async ({ page }) => {
    await page.goto("/products");
    const target = catalogCards(page).filter({ hasText: "StreetStyle High Top Sneakers" });
    await expect(catalogCards(page)).toHaveCount(20);
    await expect(target).toHaveCount(0);
    await page.getByPlaceholder("Cari produk...").fill("high top");
    await page.getByPlaceholder("Cari produk...").press("Enter");
    await expect(page).toHaveURL(/search=high(%20|\+)top/);
    await expect(catalogCards(page)).toHaveCount(1);
    await expect(target).toBeVisible();
  });

  test("AC8, AC9 & AC12: narrow cards display full long prices, non-overlapping discount + stock badges, and wrapped long labels without overflow", async ({
    page,
  }) => {
    // Inject controlled stress items via page 2 client fetch (never mocking SSR).
    await page.route("**/api/products?*", async (route) => {
      const url = new URL(route.request().url());
      const reqPage = Number(url.searchParams.get("page") ?? "1");
      if (reqPage === 2) {
        await route.fulfill({
          status: 200,
          json: {
            success: true,
            data: [
              {
                id: "stress-price-1",
                name: "Sepatu Lari Carbon Pro Marathon Elite Edition 2026",
                slug: "stress-price-1",
                price: "12999000",
                sourcePrice: "15999000",
                markdownActive: true,
                basePrice: "15999000",
                image: null,
                collection: "Marathon Elite",
                gender: "Unisex",
                hasStock: true,
              },
              {
                id: "stress-stock-2",
                name: "Sepatu Basket High Cushion Limited Drop",
                slug: "stress-stock-2",
                price: "899000",
                sourcePrice: "1299000",
                markdownActive: true,
                basePrice: "1299000",
                image: null,
                collection: "Court Series",
                gender: "Men",
                hasStock: false,
              },
              {
                id: "stress-long-3",
                name: "Sepatu Olahraga Multifungsi Dengan Nama Sangat Panjang Sekali Untuk Menguji Pemotongan Dua Baris Di Kartu Sempit",
                slug: "stress-long-3",
                price: "1250000",
                sourcePrice: null,
                markdownActive: false,
                basePrice: "1250000",
                image: null,
                collection: "SuperLongUnbrokenCollectionLabelWithoutAnySpaces2026",
                gender: "Women",
                hasStock: true,
              },
            ],
            pagination: { page: 2, limit: 20, total: 23, totalPages: 2 },
          },
        });
        return;
      }
      await route.continue();
    });

    for (const vp of [
      { width: 320, height: 700 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/products");
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

      const priceCard = catalogCards(page).filter({
        hasText: "Sepatu Lari Carbon Pro Marathon Elite Edition 2026",
      });
      await expect(priceCard).toBeVisible({ timeout: 15_000 });

      // AC8: full price + original price visible inside card bounds.
      const sellPrice = priceCard.getByText("Rp 12.999.000");
      const oldPrice = priceCard.getByText("Rp 15.999.000");
      await expect(sellPrice).toBeVisible();
      await expect(oldPrice).toBeVisible();

      const priceCardBox = await mustBox(priceCard, `priceCard @ ${vp.width}`);
      const sellBox = await mustBox(sellPrice, `sellPrice @ ${vp.width}`);
      const oldBox = await mustBox(oldPrice, `oldPrice @ ${vp.width}`);
      expect(sellBox.x + sellBox.width).toBeLessThanOrEqual(
        priceCardBox.x + priceCardBox.width + 1
      );
      expect(oldBox.x + oldBox.width).toBeLessThanOrEqual(
        priceCardBox.x + priceCardBox.width + 1
      );
      expect(boxesOverlap(sellBox, oldBox)).toBe(false);
      for (const amount of [sellPrice, oldPrice]) {
        expect(await amount.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      }

      // AC9: discount badge and out-of-stock status badge do not overlap,
      // and out-of-stock card has zero active links.
      const stockCard = catalogCards(page).filter({
        hasText: "Sepatu Basket High Cushion Limited Drop",
      });
      await expect(stockCard).toBeVisible();
      const discountBadge = stockCard.getByText("31%");
      const stockBadge = stockCard.getByText("Stok Belum Tersedia");
      await expect(discountBadge).toBeVisible();
      await expect(stockBadge).toBeVisible();
      await expect(stockCard.locator("a")).toHaveCount(0);

      const discountBox = await mustBox(
        discountBadge,
        `discountBadge @ ${vp.width}`
      );
      const stockBox = await mustBox(stockBadge, `stockBadge @ ${vp.width}`);
      expect(boxesOverlap(discountBox, stockBox)).toBe(false);

      // AC12: long unbroken collection label wraps inside card without page overflow.
      const longCard = catalogCards(page).filter({
        hasText: "SuperLongUnbrokenCollectionLabelWithoutAnySpaces2026",
      });
      await expect(longCard).toBeVisible();
      const longCardBox = await mustBox(longCard, `longCard @ ${vp.width}`);
      const collectionEl = longCard.getByText(
        "SuperLongUnbrokenCollectionLabelWithoutAnySpaces2026"
      );
      const collectionBox = await mustBox(
        collectionEl,
        `collectionEl @ ${vp.width}`
      );
      expect(collectionBox.x + collectionBox.width).toBeLessThanOrEqual(
        longCardBox.x + longCardBox.width + 1
      );

      await assertNoHorizontalOverflow(page, `stress cards @ ${vp.width}`);
    }

    // AC12: long unbroken search keyword wraps in header without horizontal scroll.
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(
      "/products?search=katakuncisangatpanjangtanpaspasiuntukujibungkusjudul"
    );
    await expect(
      page.getByRole("heading", {
        name: /katakuncisangatpanjangtanpaspasiuntukujibungkusjudul/,
      })
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByText("Tidak ada produk yang ditemukan.")
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Lihat Semua Produk" })
    ).toHaveAttribute("href", "/products");
    await assertNoHorizontalOverflow(page, "long search keyword @ 320");
  });

  test("AC10: multi-page loading avoids duplicates, recovers on retry, and stops at end", async ({
    page,
  }) => {
    const makeBatch = (pageNum: number, count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const n = (pageNum - 1) * 20 + idx + 1;
        return {
          id: `mock-page-${pageNum}-item-${n}`,
          name: `Mock Catalog Item ${n}`,
          slug: `mock-catalog-item-${n}`,
          price: "499000",
          sourcePrice: null,
          markdownActive: false,
          basePrice: "499000",
          image: null,
          collection: "Test Series",
          gender: "Unisex",
          hasStock: true,
        };
      });

    let releasePage2!: () => void;
    const page2Gate = new Promise<void>((resolve) => {
      releasePage2 = resolve;
    });
    let page3Attempts = 0;
    const requestedPages: number[] = [];

    await page.route("**/api/products?*", async (route) => {
      const url = new URL(route.request().url());
      const reqPage = Number(url.searchParams.get("page") ?? "1");
      requestedPages.push(reqPage);

      if (reqPage === 2) {
        await page2Gate;
        await route.fulfill({
          status: 200,
          json: {
            success: true,
            data: makeBatch(2, 20),
            pagination: { page: 2, limit: 20, total: 43, totalPages: 3 },
          },
        });
        return;
      }

      if (reqPage === 3) {
        page3Attempts += 1;
        if (page3Attempts === 1) {
          await route.fulfill({
            status: 500,
            json: { success: false, error: "Temporary failure" },
          });
          return;
        }
        await route.fulfill({
          status: 200,
          json: {
            success: true,
            data: makeBatch(3, 3),
            pagination: { page: 3, limit: 20, total: 43, totalPages: 3 },
          },
        });
        return;
      }

      await route.continue();
    });

    await page.goto("/products");
    await expect(catalogCards(page)).toHaveCount(20);

    // Release page 2 -> 40 cards total, page 3 fails once -> error + retry button.
    releasePage2();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(catalogCards(page)).toHaveCount(40, { timeout: 15_000 });

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(
      page.getByRole("main").getByText("Gagal memuat produk berikutnya.")
    ).toBeVisible({ timeout: 15_000 });
    // Existing 40 cards must remain intact on error.
    await expect(catalogCards(page)).toHaveCount(40);

    // Retry page 3 -> 43 cards total and end-of-list footer.
    await page.getByRole("button", { name: "Coba muat lagi" }).click();
    await expect(catalogCards(page)).toHaveCount(43, { timeout: 15_000 });
    await expect(
      page.getByRole("main").getByText("Semua 43 dari 43 produk telah ditampilkan")
    ).toBeVisible();

    // Verify no duplicate slugs across all 43 rendered cards.
    const slugs = await catalogCards(page)
      .locator("[data-href]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-href")));
    expect(slugs).toHaveLength(43);
    expect(new Set(slugs).size).toBe(43);
    expect(slugs.slice(20)).toEqual(
      Array.from({ length: 23 }, (_, i) => `/products/mock-catalog-item-${21 + i}`)
    );
    expect(requestedPages.filter((p) => p === 2)).toHaveLength(1);
    expect(requestedPages.filter((p) => p === 3)).toHaveLength(2);
    expect(requestedPages.filter((p) => p > 3)).toHaveLength(0);
  });
});
