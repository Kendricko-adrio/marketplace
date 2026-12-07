import { test, expect, type BrowserContext, type Page } from "@playwright/test";

const baseURL = process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";
let hqContext: BrowserContext;
let branchContext: BrowserContext;

async function signIn(
  context: BrowserContext,
  username: string,
  password: string
) {
  const res = await context.request.post("/api/auth/sign-in/username", {
    data: { username, password },
  });
  expect(res.ok(), `login failed for ${username}`).toBe(true);
}

async function mockCommonModuleApis(page: Page) {
  await page.route("**/api/admin/orders?*", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [],
        pagination: { page: 1, limit: 20, total: 0, baseTotal: 0, totalPages: 0 },
      },
    })
  );
  await page.route("**/api/admin/reviews/sales-operations", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { operations: [], blockedOrders: [], checkoutAttempts: [] },
      },
    })
  );
  await page.route("**/api/admin/notifications?*", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      },
    })
  );
  await page.route("**/api/admin/customers?*", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
      },
    })
  );
  await page.route("**/api/admin/products?*", (route) =>
    route.fulfill({
      json: { success: true, data: [], pagination: { page: 1, totalPages: 1 } },
    })
  );
  await page.route("**/api/admin/discounts?*", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      },
    })
  );
  await page.route("**/api/admin/homepage", (route) =>
    route.fulfill({ json: { success: true, data: [] } })
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { success: true, data: [] } })
  );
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
    })
  );
  await page.route("**/api/admin/branches?*", (route) =>
    route.fulfill({
      json: { success: true, data: [], pagination: { page: 1, totalPages: 1 } },
    })
  );
  await page.route("**/api/admin/users?*", (route) =>
    route.fulfill({ json: { success: true, data: [] } })
  );
  await page.route("**/api/admin/roles?*", (route) =>
    route.fulfill({ json: { success: true, data: [] } })
  );
}

test.beforeAll(async ({ browser }) => {
  hqContext = await browser.newContext({ baseURL });
  await signIn(hqContext, "hqmanager", "hq123");

  branchContext = await browser.newContext({ baseURL });
  await signIn(branchContext, "admintoko", "admin123");
});

test.afterAll(async () => {
  await hqContext?.close();
  await branchContext?.close();
});

test.describe("Fase 1 Admin UI/UX — Shell, P0 Fixes, Permission Gates & Bahasa Indonesia", () => {
  test("AC-1: sidebar 4 grup, brand accent, top bar kontekstual non-h1, tepat 1 h1 per halaman & scroll shell", async () => {
    const page = await hqContext.newPage();
    try {
      await mockCommonModuleApis(page);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/admin/orders");

      const aside = page.locator("aside");
      await expect(aside).toBeVisible();
      for (const groupName of [
        "Operasional",
        "Katalog & Promo",
        "Konten Storefront",
        "Analitik & Sistem",
      ]) {
        await expect(aside.getByText(groupName, { exact: true })).toBeVisible();
      }
      await expect(aside.locator("nav a")).toHaveCount(14);

      const brandColorDiff = await aside.evaluate((el) => {
        const span = el.querySelector("span");
        const parent = span?.parentElement;
        if (!span || !parent) return false;
        return getComputedStyle(span).color !== getComputedStyle(parent).color;
      });
      expect(brandColorDiff).toBe(true);

      const routes: Array<[string, string, string]> = [
        ["/admin/orders", "Operasional · Pesanan", "Pesanan"],
        ["/admin/orders/reviews", "Operasional · Review Jubelio", "Antrean Review Jubelio"],
        ["/admin/notifications", "Operasional · Notifikasi", "Notifikasi"],
        ["/admin/customers", "Operasional · Customer", "Customer"],
        ["/admin/products", "Katalog & Promo · Produk", "Produk"],
        ["/admin/discounts", "Katalog & Promo · Diskon", "Diskon"],
        ["/admin/homepage", "Konten Storefront · Homepage", "Homepage CMS"],
        ["/admin/pages", "Konten Storefront · Halaman", "Halaman Statis"],
        ["/admin/footer", "Konten Storefront · Footer", "Footer"],
        ["/admin/analytics", "Analitik & Sistem · Analitik", "Analitik"],
        ["/admin/branches", "Analitik & Sistem · Cabang", "Cabang"],
        ["/admin/users", "Analitik & Sistem · Pengguna", "Pengguna & Akses"],
        ["/admin/roles", "Analitik & Sistem · Hak Akses", "Hak Akses Role"],
      ];

      for (const [path, topBarText, h1Text] of routes) {
        await page.goto(path);
        const header = page.locator("header");
        await expect(header.locator("h1")).toHaveCount(0);
        await expect(header.getByText(topBarText, { exact: true })).toBeVisible();
        await expect(page.locator("h1")).toHaveCount(1);
        await expect(page.locator("h1")).toHaveText(h1Text);
      }

      // NotificationBell accessible name dalam Bahasa Indonesia
      await expect(page.getByRole("button", { name: "Notifikasi" })).toBeVisible();

      // Short viewport: document overflow 0 dan sidebar nav scrollable
      await page.setViewportSize({ width: 1280, height: 520 });
      await page.goto("/admin/products");
      const scrollMetrics = await page.evaluate(() => {
        const doc = document.scrollingElement as HTMLElement;
        const nav = document.querySelector("aside nav") as HTMLElement;
        return {
          docOverflow: doc.scrollHeight - doc.clientHeight,
          navOverflowY: getComputedStyle(nav).overflowY,
          navScrollable: nav.scrollHeight - nav.clientHeight,
        };
      });
      expect(scrollMetrics.docOverflow).toBe(0);
      expect(scrollMetrics.navOverflowY).toBe("auto");
      expect(scrollMetrics.navScrollable).toBeGreaterThan(0);

      // Mobile drawer 4 grup
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Buka menu navigasi" }).click();
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await expect(drawer.getByText("Konten Storefront", { exact: true })).toBeVisible();
      await drawer.getByRole("link", { name: "Pesanan", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/orders/);
      await expect(drawer).toBeHidden();
    } finally {
      await page.close();
    }

    // Role terbatas menyembunyikan grup kosong sepenuhnya
    const branchPage = await branchContext.newPage();
    try {
      await mockCommonModuleApis(branchPage);
      await branchPage.setViewportSize({ width: 1280, height: 800 });
      await branchPage.goto("/admin/products");
      const aside = branchPage.locator("aside");
      await expect(aside.getByText("Konten Storefront", { exact: true })).toHaveCount(0);
      await expect(aside.getByText("Analitik & Sistem", { exact: true })).toHaveCount(0);
    } finally {
      await branchPage.close();
    }
  });

  test("AC-2: stepper orders/[id] terwarna valid, tone dinamis Langkah berikutnya, badge Kirim ke alamat, status isActive users, dan tanpa nested Card", async () => {
    const page = await hqContext.newPage();
    try {
      await page.setViewportSize({ width: 1280, height: 800 });

      // 1. Pickup completed order → stepper steps 1-3 memakai --status-success-background/foreground
      await page.route("**/api/admin/orders/ord-pickup-done", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: {
              id: "ord-pickup-done",
              status: "completed",
              paymentStatus: "paid",
              fulfillmentMethod: "pickup",
              total: "150000",
              subtotal: "150000",
              discount: "0",
              serviceFee: "0",
              shippingCost: "0",
              ppnRate: "11",
              ppnAmount: "14865",
              createdAt: "2026-06-01T00:00:00Z",
              contactPhone: "08123456789",
              customer: { name: "Rina", email: "rina@example.test" },
              branch: { name: "Cabang Pusat", address: "Jl. A", city: "Jakarta" },
              items: [],
              stockOperations: [],
            },
          },
        })
      );
      await page.goto("/admin/orders/ord-pickup-done");
      await expect(page.getByRole("heading", { level: 1, name: /Pesanan #ORD-PICK/i })).toBeVisible();
      await expect(page.getByText("Pesanan Dibuat", { exact: true })).toBeVisible();
      await expect(page.getByText("Dibayar", { exact: true })).toBeVisible();
      await expect(page.getByText("Siap Diambil", { exact: true })).toBeVisible();

      const step1Style = await page
        .getByText("Pesanan Dibuat", { exact: true })
        .locator("..")
        .locator("div")
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { bg: s.backgroundColor, color: s.color };
        });
      expect(step1Style.bg).toBe("rgb(236, 253, 245)");
      expect(step1Style.color).toBe("rgb(6, 95, 70)");

      // 2. Delivery blocked order → panel "Langkah berikutnya" bertone progress (bukan ready), "Kirim ke alamat" bukan button
      await page.route("**/api/admin/orders/ord-deliv-blocked", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: {
              id: "ord-deliv-blocked",
              status: "processing",
              paymentStatus: "paid",
              fulfillmentMethod: "delivery",
              fulfillmentBlockedReason: "Menunggu verifikasi transaksi Jubelio",
              total: "170000",
              subtotal: "150000",
              discount: "0",
              serviceFee: "0",
              shippingCost: "20000",
              ppnRate: "11",
              ppnAmount: "14865",
              createdAt: "2026-06-01T00:00:00Z",
              contactPhone: "08123456789",
              customer: { name: "Doni", email: "doni@example.test" },
              branch: { name: "Cabang Pusat", address: "Jl. A", city: "Jakarta" },
              items: [],
              stockOperations: [],
              workflow: {
                access: { allowed: true, reasons: [] },
                eligibility: {
                  known: true,
                  eligible: false,
                  blocker: "Verifikasi transaksi Jubelio tertunda",
                },
                stage: {
                  label: "Verifikasi tertunda",
                  guidance: "Tunggu verifikasi transaksi Jubelio.",
                  terminal: false,
                },
              },
            },
          },
        })
      );
      await page.goto("/admin/orders/ord-deliv-blocked");
      const nextStepPanel = page.getByRole("region", { name: "Langkah berikutnya" });
      await expect(nextStepPanel).toBeVisible();
      const panelBg = await nextStepPanel.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(panelBg).toBe("rgb(254, 243, 199)");
      await expect(page.getByRole("button", { name: "Kirim ke alamat" })).toHaveCount(0);
      await expect(page.getByText("Kirim ke alamat", { exact: true })).toBeVisible();

      // 3. Users list membaca user.isActive (Aktif vs Nonaktif)
      await page.route("**/api/admin/roles?*", (route) =>
        route.fulfill({ json: { success: true, data: [] } })
      );
      await page.route("**/api/admin/users?*", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: [
              {
                id: "u-active",
                name: "User Aktif",
                username: "useraktif",
                email: "aktif@example.test",
                role: { id: "r1", key: "admin", name: "Admin", isSystem: true },
                branch: null,
                isActive: true,
                mustResetPassword: false,
                emailVerified: true,
                createdAt: "2026-01-01T00:00:00Z",
                updatedAt: "2026-01-01T00:00:00Z",
              },
              {
                id: "u-inactive",
                name: "User Nonaktif",
                username: "usernonaktif",
                email: "nonaktif@example.test",
                role: { id: "r1", key: "admin", name: "Admin", isSystem: true },
                branch: null,
                isActive: false,
                mustResetPassword: false,
                emailVerified: true,
                createdAt: "2026-01-01T00:00:00Z",
                updatedAt: "2026-01-01T00:00:00Z",
              },
            ],
          },
        })
      );
      await page.goto("/admin/users");
      const activeRow = page.getByRole("row").filter({ hasText: "User Aktif" });
      const inactiveRow = page.getByRole("row").filter({ hasText: "User Nonaktif" });
      await expect(activeRow.locator("[data-status-tone='success']")).toHaveText("Aktif");
      await expect(inactiveRow.locator("[data-status-tone='neutral']")).toHaveText("Nonaktif");
      await expect(page.getByText(/Hanya HQ/i)).toHaveCount(0);

      // 4. users/new tanpa double nested Card
      await page.goto("/admin/users/new");
      await expect(page.getByRole("heading", { level: 1, name: "Tambah Admin" })).toBeVisible();
      const nestedCardCount = await page.locator("main form").evaluate((form) => {
        let parent = form.parentElement;
        let cardWrappers = 0;
        while (parent && parent.tagName !== "MAIN") {
          if (parent.className.includes("border") && parent.className.includes("shadow")) {
            cardWrappers += 1;
          }
          parent = parent.parentElement;
        }
        return cardWrappers;
      });
      expect(nestedCardCount).toBe(0);
    } finally {
      await page.close();
    }
  });

  test("AC-3: error state nyata + Coba lagi di 5 halaman, FooterForm tanpa GripVertical palsu, preview tanpa min-h-screen & loading guard reviews", async () => {
    const page = await hqContext.newPage();
    try {
      await page.setViewportSize({ width: 1280, height: 800 });

      const errorEndpoints: Array<{
        pagePath: string;
        apiGlob: string;
        successBody: Record<string, unknown>;
        emptyText?: string;
      }> = [
        {
          pagePath: "/admin/branches",
          apiGlob: "**/api/admin/branches?*",
          successBody: { success: true, data: [], pagination: { page: 1, totalPages: 1 } },
          emptyText: "Belum ada cabang.",
        },
        {
          pagePath: "/admin/notifications",
          apiGlob: "**/api/admin/notifications?*",
          successBody: { success: true, data: [], pagination: { page: 1, totalPages: 1 } },
          emptyText: "Tidak ada notifikasi.",
        },
        {
          pagePath: "/admin/homepage",
          apiGlob: "**/api/admin/homepage",
          successBody: { success: true, data: [] },
          emptyText: "Belum ada section.",
        },
        {
          pagePath: "/admin/homepage/preview",
          apiGlob: "**/api/admin/homepage/preview-all",
          successBody: { success: true, data: [] },
          emptyText: "Tidak ada section untuk ditampilkan",
        },
        {
          pagePath: "/admin/products/prod-err-1",
          apiGlob: "**/api/admin/products/prod-err-1",
          successBody: {
            success: true,
            data: {
              id: "prod-err-1",
              name: "Produk Pulih",
              slug: "produk-pulih",
              description: null,
              basePrice: "100000",
              status: "aktif",
              thumbnail: null,
              images: [],
              jubelioItemGroupId: null,
              categories: [],
              variants: [],
              branchStock: { scope: "all", branches: [] },
            },
          },
          emptyText: "Produk tidak ditemukan.",
        },
      ];

      for (const item of errorEndpoints) {
        let shouldFail = true;
        await page.route(item.apiGlob, (route) => {
          if (shouldFail) {
            return route.fulfill({
              status: 500,
              json: { success: false, error: "Server gagal merespons" },
            });
          }
          return route.fulfill({ json: item.successBody });
        });

        await page.goto(item.pagePath);
        const errorBanner = page
          .getByRole("alert")
          .filter({ hasText: "Server gagal merespons" });
        await expect(errorBanner).toBeVisible();
        if (item.emptyText) {
          await expect(page.getByText(item.emptyText)).toHaveCount(0);
        }
        shouldFail = false;
        await page.getByRole("button", { name: "Coba lagi" }).click();
        await expect(errorBanner).toHaveCount(0);
        await page.unroute(item.apiGlob);
      }

      // homepage/preview bebas min-h-screen & doc overflow === 0
      await page.route("**/api/admin/homepage/preview-all", (route) =>
        route.fulfill({ json: { success: true, data: [] } })
      );
      await page.goto("/admin/homepage/preview");
      expect(await page.locator("main .min-h-screen").count()).toBe(0);
      expect(
        await page.evaluate(
          () => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight
        )
      ).toBe(0);

      // FooterForm tanpa ikon GripVertical palsu dan tanpa "Hanya HQ"
      await page.goto("/admin/footer");
      await expect(page.locator(".lucide-grip-vertical")).toHaveCount(0);
      await expect(page.getByText(/Hanya HQ/i)).toHaveCount(0);

      // orders/reviews tanpa double padding & tanpa bocor empty state saat loading
      let releaseReviews: () => void = () => {};
      const heldReviews = new Promise<void>((resolve) => {
        releaseReviews = resolve;
      });
      await page.route("**/api/admin/reviews/sales-operations", async (route) => {
        await heldReviews;
        await route.fulfill({
          json: {
            success: true,
            data: { operations: [], blockedOrders: [], checkoutAttempts: [] },
          },
        });
      });
      await page.goto("/admin/orders/reviews");
      await expect(page.getByText("Tidak ada checkout yang tertahan.")).toHaveCount(0);
      await expect(page.locator("main > .container.mx-auto.p-6")).toHaveCount(0);
      releaseReviews();
      await expect(page.getByText("Tidak ada checkout yang tertahan.")).toBeVisible();
    } finally {
      await page.close();
    }
  });

  test("AC-4: menyembunyikan Role Baru, Sync dari Jubelio, item Edit users, dan dropdown aksi kosong bila tanpa izin edit/delete", async () => {
    const page = await hqContext.newPage();
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.route("**/api/admin/policy/me", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: {
              user: {
                id: "view-only-user",
                name: "Viewer Only",
                email: "viewer@example.test",
                isActive: true,
                homeBranchId: null,
                homeBranch: null,
              },
              role: {
                id: "r-view",
                key: "viewer",
                name: "Viewer",
                isSystem: false,
                archived: false,
              },
              grants: [
                { module: "roles", action: "view", scope: "global" },
                { module: "products", action: "view", scope: "global" },
                { module: "branches", action: "view", scope: "global" },
                { module: "pages", action: "view", scope: "global" },
                { module: "users", action: "view", scope: "global" },
              ],
              policyVersion: 1,
              mustResetPassword: false,
            },
          },
        })
      );

      await page.route("**/api/admin/roles?*", (route) =>
        route.fulfill({ json: { success: true, data: [] } })
      );
      await page.goto("/admin/roles");
      await expect(page.getByRole("heading", { level: 1, name: "Hak Akses Role" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Role Baru" })).toHaveCount(0);

      await page.route("**/api/admin/products/prod-sync-1", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: {
              id: "prod-sync-1",
              name: "Produk Test",
              slug: "produk-test",
              description: null,
              basePrice: "100000",
              status: "aktif",
              thumbnail: null,
              images: [],
              jubelioItemGroupId: 999,
              categories: [],
              variants: [],
              branchStock: { scope: "all", branches: [] },
            },
          },
        })
      );
      await page.goto("/admin/products/prod-sync-1");
      await expect(page.getByRole("heading", { level: 1, name: "Produk Test" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Sync dari Jubelio" })).toHaveCount(0);

      await page.route("**/api/admin/branches?*", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: [{ id: "b1", name: "Cabang A", code: "A", city: "Jakarta", address: "Jl. A", status: "aktif" }],
            pagination: { page: 1, totalPages: 1 },
          },
        })
      );
      await page.goto("/admin/branches");
      await expect(page.getByText("Cabang A")).toBeVisible();
      await expect(page.getByRole("button", { name: "Buka menu aksi" })).toHaveCount(0);

      await page.route("**/api/admin/pages", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: [{ id: "p1", slug: "tentang", title: "Tentang", isPublished: true, displayOrder: 1, updatedAt: "2026-01-01T00:00:00Z" }],
          },
        })
      );
      await page.goto("/admin/pages");
      await expect(page.getByText("Tentang")).toBeVisible();
      await expect(page.getByRole("button", { name: "Buka menu aksi" })).toHaveCount(0);

      await page.route("**/api/admin/users?*", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: [{
              id: "u1",
              name: "Staff Satu",
              username: "staff1",
              email: "staff1@example.test",
              role: { id: "r1", key: "admin", name: "Admin", isSystem: true },
              branch: null,
              isActive: true,
              mustResetPassword: false,
              emailVerified: true,
              createdAt: "2026-01-01T00:00:00Z",
              updatedAt: "2026-01-01T00:00:00Z",
            }],
          },
        })
      );
      await page.goto("/admin/users");
      await expect(page.getByText("Staff Satu")).toBeVisible();
      await expect(page.getByRole("button", { name: "Buka menu aksi" })).toHaveCount(0);
    } finally {
      await page.close();
    }
  });

  test("AC-5: halaman customers/[id] 100% Bahasa Indonesia dan memakai label konsisten", async () => {
    const res = await hqContext.request.get("/api/admin/customers?limit=1");
    expect(res.ok()).toBe(true);
    const { data } = await res.json();
    expect(data.length).toBeGreaterThan(0);

    const page = await hqContext.newPage();
    try {
      await page.goto(`/admin/customers/${data[0].id}`);
      await expect(page.getByRole("heading", { level: 1, name: data[0].name })).toBeVisible();
      await expect(page.getByRole("link", { name: /Kembali ke daftar customer/i })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Informasi Profil" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Riwayat Pesanan" })).toBeVisible();
      await expect(page.getByText("Verifikasi email", { exact: true })).toBeVisible();
      await expect(page.getByText("Terakhir diperbarui", { exact: true })).toBeVisible();
      await expect(page.getByText("Back to customers")).toHaveCount(0);
      await expect(page.getByText("Order History")).toHaveCount(0);
    } finally {
      await page.close();
    }
  });
});
