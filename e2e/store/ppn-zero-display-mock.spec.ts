/**
 * Fase 4 — PPN 0% Default & Penyembunyian Baris PPN di UI Customer.
 *
 * Spec: `.scratch/storefront-user-feedback/plan/ppn-zero-dan-tampilan-harga-customer-spec.md`
 * (AC-3, AC-4, AC-5, AC-6).
 *
 * Semua data cart, branch, discounts, dan order detail dimock via `page.route()`
 * agar deterministik tanpa mutasi DB atau panggilan provider.
 *
 * Jalankan lewat konfigurasi mock terisolasi:
 *   npm run verify:batch:e2e -- e2e/store/ppn-zero-display-mock.spec.ts
 */
import { expect, test, type Page } from "@playwright/test";
import { TEST_USERS } from "../config";

const STORE_BASE_URL =
  process.env.E2E_MOCK_STORE_BASE_URL ?? "http://localhost:3110";
const MOCK_BASE_URL =
  process.env.E2E_MOCK_API_BASE_URL ?? "http://127.0.0.1:3112";
const MOCK_PORTS = new Set(["3110", "3111", "3112", "3210", "3211", "3212"]);

function requireIsolatedMockRun(): void {
  if (
    process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !process.env.E2E_MOCK_STORE_BASE_URL ||
    !process.env.E2E_MOCK_API_BASE_URL
  ) {
    throw new Error(
      "ppn-zero-display-mock.spec.ts harus dijalankan lewat playwright.mock.config.ts"
    );
  }
  for (const [name, raw] of [
    ["store", STORE_BASE_URL],
    ["mock", MOCK_BASE_URL],
  ] as const) {
    const parsed = new URL(raw);
    const loopback =
      parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    if (!loopback || !MOCK_PORTS.has(parsed.port)) {
      throw new Error(
        `spec ini menolak base ${name} non-loopback/port asing (${raw})`
      );
    }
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

function makeCartPayload(ppnRatePercent: number) {
  return {
    success: true,
    data: {
      id: "cart-ppn-test",
      itemCount: 1,
      subtotal: 100000,
      ppnRatePercent,
      items: [
        {
          id: "cart-item-1",
          quantity: 1,
          available: 10,
          variantId: "var-1",
          branchId: "branch-1",
          variant: {
            id: "var-1",
            sku: "ADF-TEE-BLK-M",
            color: "Hitam",
            size: "M",
            price: "100000.00",
          },
          branch: {
            id: "branch-1",
            name: "ADFSport Pusat",
            city: "Jakarta",
          },
          product: {
            id: "prod-1",
            name: "Kaos Lari ADFSport",
            slug: "kaos-lari-adfsport",
            basePrice: "100000.00",
          },
          image: null,
        },
      ],
    },
  };
}

function makeOrderDetailPayload(overrides: {
  id: string;
  ppnRate: string;
  ppnAmount: string;
  total: string;
}) {
  return {
    success: true,
    data: {
      id: overrides.id,
      userId: "user-1",
      status: "processing",
      paymentMethod: "qris",
      paymentStatus: "paid",
      paymentFailureReason: null,
      fulfillmentBlockedReason: null,
      pickupCode: "PKP-001",
      pickupDate: "2026-12-08",
      pickupTime: "10:00",
      contactPhone: "081234567890",
      contactEmail: TEST_USERS.store.email,
      subtotal: "100000.00",
      shippingCost: "0.00",
      discount: "0.00",
      serviceFee: "0.00",
      ppnRate: overrides.ppnRate,
      ppnAmount: overrides.ppnAmount,
      total: overrides.total,
      createdAt: "2026-12-07T10:00:00.000Z",
      snapRedirectUrl: null,
      paymentRecovery: null,
      fulfillmentMethod: "pickup",
      deliverySnapshot: null,
      promo: null,
      shipment: null,
      branch: {
        id: "branch-1",
        name: "ADFSport Pusat",
        address: "Jl. Sudirman No. 1",
        city: "Jakarta",
        operatingHours: {},
      },
      items: [
        {
          id: "order-item-1",
          orderId: overrides.id,
          variantId: "var-1",
          productName: "Kaos Lari ADFSport",
          variantInfo: "Hitam / M",
          price: "100000.00",
          quantity: 1,
          createdAt: "2026-12-07T10:00:00.000Z",
          productId: "prod-1",
          imageUrl: null,
          slug: "kaos-lari-adfsport",
        },
      ],
    },
  };
}

test.beforeEach(async ({ page }) => {
  requireIsolatedMockRun();
  await signIn(page);
});

test("AC-3 (/cart): sembunyikan baris PPN saat ppnRatePercent = 0 tanpa kedipan PPN (11%), tampilkan saat 11%", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.route("**/api/cart", async (route) => {
    await new Promise((r) => setTimeout(r, 250));
    await route.fulfill({ status: 200, json: makeCartPayload(0) });
  });

  await page.goto("/cart");
  // Pastikan selama loading awal tidak pernah muncul kedipan teks PPN (11%).
  await expect(page.getByText(/PPN\s*\(/i)).toHaveCount(0);

  await expect(page.getByText("Kaos Lari ADFSport")).toBeVisible();
  await page.getByRole("checkbox").nth(1).click();
  await expect(page.getByText("Subtotal (1 barang)")).toBeVisible();
  await expect(page.getByText(/PPN\s*\(/i)).toHaveCount(0);
  await expect(
    page.locator("div").filter({ hasText: /^Total BayarRp 100\.000$/ }).first()
  ).toBeVisible();

  // Skenario pembanding: PPN 11% tetap tampil bila dikonfigurasi > 0.
  await page.unroute("**/api/cart");
  await page.route("**/api/cart", async (route) => {
    await route.fulfill({ status: 200, json: makeCartPayload(11) });
  });

  await page.reload();
  await page.getByRole("checkbox").nth(1).click();
  await expect(page.getByText("PPN (11%)")).toBeVisible();
  await expect(page.getByText("Rp 11.000")).toBeVisible();
  await expect(
    page.locator("div").filter({ hasText: /^Total BayarRp 111\.000$/ }).first()
  ).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test("AC-4 (/checkout): sembunyikan baris PPN saat ppnRatePercent = 0 dan tampilkan saat 11%", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.addInitScript(() => {
    window.sessionStorage.setItem(
      "checkoutSelectedItemIds",
      JSON.stringify(["cart-item-1"])
    );
  });

  const openHours = { open: "09:00", close: "21:00" };
  await page.route("**/api/branches/**", async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        success: true,
        data: {
          id: "branch-1",
          name: "ADFSport Pusat",
          address: "Jl. Sudirman No. 1",
          city: "Jakarta",
          operatingHours: {
            sunday: openHours,
            monday: openHours,
            tuesday: openHours,
            wednesday: openHours,
            thursday: openHours,
            friday: openHours,
            saturday: openHours,
          },
        },
      },
    });
  });

  await page.route("**/api/checkout/validate-step-2", async (route) => {
    await route.fulfill({ status: 200, json: { success: true, data: {} } });
  });

  await page.route("**/api/discounts/available", async (route) => {
    await route.fulfill({
      status: 200,
      json: { success: true, data: { offers: [] } },
    });
  });

  const advanceToPaymentStep = async () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    await page.getByLabel("Tanggal Pickup *").fill(tomorrow);
    await page.getByRole("combobox", { name: /Waktu Pickup/i }).click();
    await page.getByRole("option", { name: "10:00" }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();
  };

  await page.route("**/api/cart", async (route) => {
    await new Promise((r) => setTimeout(r, 250));
    await route.fulfill({ status: 200, json: makeCartPayload(0) });
  });

  await page.goto("/checkout");
  await expect(page.getByText(/PPN\s*\(/i)).toHaveCount(0);
  await advanceToPaymentStep();

  await expect(page.getByText("Rincian Pembayaran")).toBeVisible();
  await expect(page.getByText("Gratis (Pickup)", { exact: true })).toBeVisible();
  await expect(page.getByText(/PPN\s*\(/i)).toHaveCount(0);
  await expect(
    page.locator("div").filter({ hasText: /^Total BayarRp 100\.000$/ }).first()
  ).toBeVisible();

  // Skenario pembanding: PPN 11% tetap tampil.
  await page.unroute("**/api/cart");
  await page.route("**/api/cart", async (route) => {
    await route.fulfill({ status: 200, json: makeCartPayload(11) });
  });

  await page.reload();
  await advanceToPaymentStep();
  await expect(page.getByText("Rincian Pembayaran")).toBeVisible();
  await expect(page.getByText("PPN (11%)")).toBeVisible();
  await expect(page.getByText("Rp 11.000")).toBeVisible();
  await expect(
    page.locator("div").filter({ hasText: /^Total BayarRp 111\.000$/ }).first()
  ).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test("AC-5 (/account/orders/[id]): order PPN 0% sembunyikan baris PPN, order historis 11% tetap tampil", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 375, height: 812 });

  // Order baru dengan PPN 0%
  await page.route("**/api/orders/ORDER-PPN-ZERO", async (route) => {
    await route.fulfill({
      status: 200,
      json: makeOrderDetailPayload({
        id: "ORDER-PPN-ZERO",
        ppnRate: "0",
        ppnAmount: "0.00",
        total: "100000.00",
      }),
    });
  });

  await page.goto("/account/orders/ORDER-PPN-ZERO");
  await expect(page.getByRole("heading", { name: "Pembayaran" })).toBeVisible();
  await expect(page.getByText("Subtotal")).toBeVisible();
  await expect(page.getByText("Ongkos Kirim")).toBeVisible();
  await expect(page.getByText(/PPN\s*\(/i)).toHaveCount(0);
  await expect(
    page.locator("div").filter({ hasText: /^TotalRp 100\.000$/ }).first()
  ).toBeVisible();

  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasHorizontalOverflow).toBe(false);

  // Order historis lama dengan PPN 11%
  await page.route("**/api/orders/ORDER-PPN-LEGACY", async (route) => {
    await route.fulfill({
      status: 200,
      json: makeOrderDetailPayload({
        id: "ORDER-PPN-LEGACY",
        ppnRate: "11",
        ppnAmount: "11000.00",
        total: "111000.00",
      }),
    });
  });

  await page.goto("/account/orders/ORDER-PPN-LEGACY");
  await expect(page.getByRole("heading", { name: "Pembayaran" })).toBeVisible();
  await expect(page.getByText("PPN (11%)")).toBeVisible();
  await expect(page.getByText("Rp 11.000")).toBeVisible();
  await expect(
    page.locator("div").filter({ hasText: /^TotalRp 111\.000$/ }).first()
  ).toBeVisible();

  expect(pageErrors).toEqual([]);
});
