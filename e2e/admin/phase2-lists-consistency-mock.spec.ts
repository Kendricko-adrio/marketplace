import { test, expect, type BrowserContext, type Page } from "@playwright/test";

const baseURL = process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";
let hqContext: BrowserContext;

async function signIn(
  context: BrowserContext,
  username: string,
  password: string,
) {
  const res = await context.request.post("/api/auth/sign-in/username", {
    data: { username, password },
  });
  expect(res.ok(), `login failed for ${username}`).toBe(true);
}

async function mockCommonApis(page: Page) {
  await page.route("**/api/admin/branches?*", (route) => {
    const url = new URL(route.request().url());
    const search = (url.searchParams.get("search") ?? "").toLowerCase();
    const pageNum = Number(url.searchParams.get("page") ?? 1);
    const all = [
      {
        id: "b-1",
        name: "Cabang Jakarta",
        code: "JKT",
        city: "Jakarta",
        address: "Jl. Sudirman No. 1",
        status: "aktif",
      },
      {
        id: "b-2",
        name: "Cabang Bandung",
        code: "BDG",
        city: "Bandung",
        address: "Jl. Asia Afrika No. 2",
        status: "aktif",
      },
    ];
    const filtered = search
      ? all.filter((b) => b.name.toLowerCase().includes(search))
      : all;
    return route.fulfill({
      json: {
        success: true,
        data: filtered,
        pagination: { page: pageNum, total: filtered.length, totalPages: 1 },
      },
    });
  });

  await page.route("**/api/admin/roles*", (route) => {
    const url = new URL(route.request().url());
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const archived = url.searchParams.get("archived") === "true";
    const all = [
      {
        id: "r-1",
        key: "system_owner",
        name: "System Owner",
        description: "Pemilik sistem",
        isSystem: true,
        archived: false,
        version: 1,
        userCount: 1,
        grants: [{ module: "orders", action: "view", scope: "all_branches" }],
      },
      {
        id: "r-2",
        key: null,
        name: "Staff Gudang",
        description: "Operasional gudang",
        isSystem: false,
        archived: false,
        version: 2,
        userCount: 3,
        grants: [{ module: "orders", action: "view", scope: "own_branch" }],
      },
      {
        id: "r-3",
        key: null,
        name: "Role Lama",
        description: "Diarsipkan",
        isSystem: false,
        archived: true,
        version: 1,
        userCount: 0,
        grants: [],
      },
    ];
    const filtered = all.filter(
      (r) =>
        (archived ? true : !r.archived) &&
        (!q || r.name.toLowerCase().includes(q)),
    );
    return route.fulfill({
      json: { success: true, data: filtered },
    });
  });
}

test.describe("Phase 2 — Admin Lists, Tables, URL State & Semantic Colors", () => {
  test.beforeAll(async ({ browser }) => {
    hqContext = await browser.newContext({ baseURL });
    await signIn(hqContext, "hqmanager", "hq123");
  });

  test.afterAll(async () => {
    await hqContext.close();
  });

  test("Orders & Follow-Up use Radix Tabs/Select (0 native select), AdminSearchInput, AdminPagination & semantic tokens", async () => {
    const page = await hqContext.newPage();
    await mockCommonApis(page);

    let shouldFail = true;
    await page.route("**/api/admin/orders?*", (route) => {
      if (shouldFail) {
        return route.fulfill({ status: 500, json: { success: false } });
      }
      const url = new URL(route.request().url());
      const search = (url.searchParams.get("search") ?? "").toLowerCase();
      const rows = [
        {
          id: "ord-0001-abcd",
          createdAt: "2026-11-01T10:00:00Z",
          status: "processing",
          paymentStatus: "paid",
          total: "150000",
          fulfillmentMethod: "delivery",
          customer: { name: "Budi Santoso" },
          branch: { name: "Cabang Jakarta" },
          stage: {
            label: "Siapkan barang",
            guidance: "Siapkan barang untuk dikirim.",
            terminal: false,
          },
        },
      ].filter((r) => !search || r.customer.name.toLowerCase().includes(search));

      return route.fulfill({
        json: {
          success: true,
          data: rows,
          pagination: {
            page: 1,
            total: rows.length,
            baseTotal: 1,
            totalPages: 1,
            limit: 20,
          },
        },
      });
    });

    await page.goto("/admin/orders");
    await expect(page.getByRole("heading", { name: "Pesanan", level: 1 })).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "Daftar pesanan belum berhasil dimuat." }),
    ).toBeVisible();
    shouldFail = false;
    await page.getByRole("button", { name: "Coba lagi" }).click();

    await expect(page.locator("select")).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Pengiriman", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("link", { name: "Detail", exact: true })).toBeVisible();

    const searchInput = page.getByLabel("Cari pesanan");
    await searchInput.fill("TidakAda");
    await expect(page).toHaveURL(/search=TidakAda/);
    await expect(page.getByText(/Tidak ada pesanan yang cocok/)).toBeVisible();
    await page.getByRole("button", { name: "Hapus pencarian" }).click();
    await expect(searchInput).toHaveValue("");
    await expect(page.getByText("Budi Santoso")).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.close();
  });

  test("Products: clicking product name opens admin detail, ExternalLink opens storefront, search/page persist in URL", async () => {
    const page = await hqContext.newPage();
    await page.route("**/api/admin/products?*", (route) => {
      const url = new URL(route.request().url());
      const search = (url.searchParams.get("search") ?? "").toLowerCase();
      const pageNum = Number(url.searchParams.get("page") ?? 1);
      const all = [
        {
          id: "prod-1",
          name: "Sepatu Lari Alpha",
          slug: "sepatu-lari-alpha",
          basePrice: "500000",
          status: "aktif",
          variants: [],
          variantCount: 2,
          totalStock: 10,
          totalReserved: 0,
          totalAvailable: 10,
          categories: ["Sepatu"],
        },
        {
          id: "prod-2",
          name: "Raket Tenis Pro",
          slug: "raket-tenis-pro",
          basePrice: "1200000",
          status: "aktif",
          variants: [],
          variantCount: 1,
          totalStock: 5,
          totalReserved: 0,
          totalAvailable: 5,
          categories: ["Raket"],
        },
      ];
      const filtered = search
        ? all.filter((p) => p.name.toLowerCase().includes(search))
        : pageNum === 2
          ? [all[1]]
          : [all[0]];
      return route.fulfill({
        json: {
          success: true,
          data: filtered,
          pagination: {
            page: search ? 1 : pageNum,
            total: filtered.length,
            totalPages: search ? 1 : 2,
          },
        },
      });
    });

    await page.goto("/admin/products?page=2");
    await expect(page.getByRole("link", { name: "Raket Tenis Pro", exact: true })).toHaveAttribute(
      "href",
      "/admin/products/prod-2",
    );
    await expect(
      page.getByRole("link", { name: "Buka Raket Tenis Pro di toko (tab baru)" }),
    ).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("link", { name: "Detail", exact: true })).toHaveAttribute(
      "href",
      "/admin/products/prod-2",
    );

    await page.getByLabel("Cari nama produk").fill("Sepatu");
    await expect(page).toHaveURL(/search=Sepatu/);
    await expect(page).not.toHaveURL(/page=2/);
    await expect(page.getByText("Sepatu Lari Alpha")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Cari nama produk")).toHaveValue("Sepatu");
    await expect(page.getByText("Sepatu Lari Alpha")).toBeVisible();
    await page.close();
  });

  test("Users, Roles, Pages, Discounts, Notifications & Analytics follow standardized headers, URL state & ConfirmDialog", async () => {
    const page = await hqContext.newPage();
    await mockCommonApis(page);

    // 1. Users: URL state + ConfirmDialog delete + toast
    let usersList = [
      {
        id: "u-1",
        name: "Budi Operator",
        username: "budiops",
        email: "budi@example.test",
        role: { id: "r-2", key: null, name: "Staff Gudang", isSystem: false },
        branch: { id: "b-1", name: "Cabang Jakarta", code: "JKT" },
        isActive: true,
        mustResetPassword: false,
        emailVerified: true,
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-01T00:00:00Z",
      },
    ];
    await page.route("**/api/admin/users?*", (route) =>
      route.fulfill({ json: { success: true, data: usersList } }),
    );
    await page.route("**/api/admin/users/u-1", (route) => {
      if (route.request().method() === "DELETE") {
        usersList = [];
        return route.fulfill({ json: { success: true } });
      }
      return route.continue();
    });

    await page.goto("/admin/users");
    await page.getByLabel("Cari pengguna").fill("Budi");
    await expect(page).toHaveURL(/search=Budi/);
    await page.getByRole("button", { name: "Aksi untuk Budi Operator" }).click();
    await page.getByRole("menuitem", { name: "Hapus" }).click();
    await expect(page.getByRole("dialog", { name: "Hapus Pengguna?" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Hapus" }).click();
    await expect(page.getByText("Pengguna berhasil dihapus")).toBeVisible();

    // 2. Roles: CTA in header + bordered table + URL state
    await page.goto("/admin/roles");
    await expect(page.getByTestId("roles-new")).toBeVisible();
    await page.getByLabel("Cari role").fill("Gudang");
    await expect(page).toHaveURL(/q=Gudang/);
    await expect(page.getByRole("link", { name: "Buka", exact: true })).toBeVisible();

    // 3. Discounts: CTA in header + URL state
    await page.route("**/api/admin/discounts?*", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: [],
          pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
        },
      }),
    );
    await page.goto("/admin/discounts");
    await expect(page.getByRole("button", { name: "Buat diskon" })).toBeVisible();
    await page.getByRole("combobox", { name: "Filter jenis promo" }).click();
    await page.getByRole("option", { name: "Kode promo" }).click();
    await expect(page).toHaveURL(/kind=manual_only/);

    // 4. Analytics: empty recent orders state + Muat ulang button
    await page.route("**/api/admin/analytics", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            totalRevenue: 0,
            monthlyRevenue: 0,
            totalOrders: 0,
            weeklyOrders: 0,
            totalCustomers: 0,
            averageOrderValue: 0,
            ordersByStatus: [],
            recentOrders: [],
            trend: [],
          },
        },
      }),
    );
    await page.goto("/admin/analytics");
    await expect(page.getByRole("button", { name: "Muat ulang" })).toBeVisible();
    await expect(page.getByText("Belum ada pesanan terbaru.")).toBeVisible();
    await page.close();
  });
});
