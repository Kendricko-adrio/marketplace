/**
 * Halaman Riwayat Pesanan customer (`/account?tab=orders`) — spec presentasi mock-only.
 *
 * Fixture deterministik lewat route interception GET `/api/orders` (dan
 * `/api/orders/[id]` untuk navigasi kembali): tanpa mutasi DB atau provider call.
 *
 * Cakupan AC:
 * - AC-01: Multi-cabang status seragam hanya menampilkan 1 badge status di header
 * - AC-02: Multi-cabang status berbeda menampilkan badge status per cabang
 * - AC-03: Single-branch & multi-branch menampilkan cabang, metode pemenuhan, dan maks 2 produk (+ N produk lainnya)
 * - AC-04: Struktur 3 zona (Header · Body · Footer total & CTA kondisional)
 * - AC-05: Konsistensi label Bahasa Indonesia, skeleton loading, dan kembali dari detail ke /account?tab=orders
 * - AC-06: Tanpa horizontal overflow pada desktop 1440px dan mobile 390px
 */
import { expect, test, type Page } from "@playwright/test";
import { TEST_USERS } from "../config";

const MOCK_PORTS = new Set(["3110", "3111", "3112"]);
const STORE_BASE_URL =
  process.env.E2E_MOCK_STORE_BASE_URL ?? "http://localhost:3110";
const MOCK_BASE_URL =
  process.env.E2E_MOCK_API_BASE_URL ?? "http://127.0.0.1:3112";

function requireIsolatedMockRun(): void {
  if (
    process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !process.env.E2E_MOCK_STORE_BASE_URL ||
    !process.env.E2E_MOCK_API_BASE_URL
  ) {
    throw new Error(
      "order-history-presentation-mock.spec.ts harus dijalankan lewat playwright.mock.config.ts"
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

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
  );
  expect(
    overflow,
    "halaman tidak boleh overflow horizontally"
  ).toBeLessThanOrEqual(0);
}

type Reply = { status: number; body: unknown };
const ok = (data: unknown): Reply => ({
  status: 200,
  body: { success: true, data },
});

function buildMultiBranchUniformOrder(
  overrides: {
    id: string;
    status: "pending_payment" | "paid_blocked";
    paymentStatus: "pending" | "paid";
    snapRedirectUrl: string | null;
    blockedReason: string | null;
  }
) {
  const itemBintaro = {
    id: `${overrides.id}-item-1`,
    orderId: `${overrides.id}-ord-1`,
    variantId: "var-1",
    productName: "Sepatu Lari ADF Pro Runner",
    variantInfo: "Hitam / 42",
    price: "850000",
    quantity: 1,
    createdAt: "2026-12-09T09:00:00Z",
    productId: "prod-1",
    imageUrl: null,
  };
  const itemBogor = {
    id: `${overrides.id}-item-2`,
    orderId: `${overrides.id}-ord-2`,
    variantId: "var-2",
    productName: "Kaos Dry-Fit Training",
    variantInfo: "Navy / L",
    price: "472000",
    quantity: 1,
    createdAt: "2026-12-09T09:00:00Z",
    productId: "prod-2",
    imageUrl: null,
  };

  const childStatus =
    overrides.status === "pending_payment" ? "pending_payment" : "processing";

  return {
    id: overrides.id,
    orderGroupId: overrides.id,
    isOrderGroup: true,
    userId: "client-e2e",
    status: overrides.status,
    paymentMethod: overrides.paymentStatus === "paid" ? "qris" : null,
    paymentStatus: overrides.paymentStatus,
    subtotal: "1322000",
    shippingCost: "0",
    discount: "0",
    serviceFee: "0",
    total: "1322000",
    snapRedirectUrl: overrides.snapRedirectUrl,
    createdAt: "2026-12-09T09:00:00Z",
    branches: [
      {
        orderId: `${overrides.id}-ord-1`,
        branchId: "branch-bintaro",
        branchName: "ADF OUTLET BINTARO",
        city: "Tangerang Selatan",
        status: childStatus,
        fulfillmentMethod: "pickup",
        fulfillmentBlockedReason: overrides.blockedReason,
        itemCount: 1,
        total: "850000",
        items: [itemBintaro],
      },
      {
        orderId: `${overrides.id}-ord-2`,
        branchId: "branch-bogor",
        branchName: "ADF OUTLET BOGOR",
        city: "Bogor",
        status: childStatus,
        fulfillmentMethod: "delivery",
        fulfillmentBlockedReason: overrides.blockedReason,
        itemCount: 1,
        total: "472000",
        items: [itemBogor],
      },
    ],
    items: [itemBintaro, itemBogor],
  };
}

function buildMultiBranchMixedOrderWithThreeItems() {
  const bintaroItems = [
    {
      id: "mix-item-1",
      orderId: "mix-ord-1",
      variantId: "var-m1",
      productName: "Raket Badminton Carbon Pro",
      variantInfo: "4U / Hitam",
      price: "550000",
      quantity: 1,
      createdAt: "2026-12-08T08:00:00Z",
      productId: "prod-m1",
      imageUrl: null,
    },
    {
      id: "mix-item-2",
      orderId: "mix-ord-1",
      variantId: "var-m2",
      productName: "Grip Overgrip Anti Slip",
      variantInfo: "Putih",
      price: "45000",
      quantity: 2,
      createdAt: "2026-12-08T08:00:00Z",
      productId: "prod-m2",
      imageUrl: null,
    },
    {
      id: "mix-item-3",
      orderId: "mix-ord-1",
      variantId: "var-m3",
      productName: "Shuttlecock Tournament Grade",
      variantInfo: "Isi 12",
      price: "190000",
      quantity: 1,
      createdAt: "2026-12-08T08:00:00Z",
      productId: "prod-m3",
      imageUrl: null,
    },
  ];

  const bogorItems = [
    {
      id: "mix-item-4",
      orderId: "mix-ord-2",
      variantId: "var-m4",
      productName: "Tas Raket Thermo 6R",
      variantInfo: "Biru",
      price: "320000",
      quantity: 1,
      createdAt: "2026-12-08T08:00:00Z",
      productId: "prod-m4",
      imageUrl: null,
    },
  ];

  return {
    id: "mixed9988-1111-2222-3333-444455556666",
    orderGroupId: "mixed9988-1111-2222-3333-444455556666",
    isOrderGroup: true,
    userId: "client-e2e",
    status: "partially_completed",
    paymentMethod: "qris",
    paymentStatus: "paid",
    subtotal: "1150000",
    shippingCost: "20000",
    discount: "0",
    serviceFee: "0",
    total: "1170000",
    snapRedirectUrl: null,
    createdAt: "2026-12-08T08:00:00Z",
    branches: [
      {
        orderId: "mix-ord-1",
        branchId: "branch-bintaro",
        branchName: "ADF OUTLET BINTARO",
        city: "Tangerang Selatan",
        status: "completed",
        fulfillmentMethod: "pickup",
        fulfillmentBlockedReason: null,
        itemCount: 4,
        total: "830000",
        items: bintaroItems,
      },
      {
        orderId: "mix-ord-2",
        branchId: "branch-bogor",
        branchName: "ADF OUTLET BOGOR",
        city: "Bogor",
        status: "processing",
        fulfillmentMethod: "delivery",
        fulfillmentBlockedReason: null,
        itemCount: 1,
        total: "340000",
        items: bogorItems,
      },
    ],
    items: [...bintaroItems, ...bogorItems],
  };
}

function buildSingleBranchOrder() {
  const item = {
    id: "single-item-1",
    orderId: "single123-aaaa-bbbb-cccc-dddddddddddd",
    variantId: "var-s1",
    productName: "Celana Pendek Lari Lightweight",
    variantInfo: "Abu-abu / M",
    price: "215000",
    quantity: 2,
    createdAt: "2026-12-07T07:00:00Z",
    productId: "prod-s1",
    imageUrl: null,
  };

  return {
    id: "single123-aaaa-bbbb-cccc-dddddddddddd",
    orderGroupId: null,
    isOrderGroup: false,
    userId: "client-e2e",
    status: "ready_for_pickup",
    paymentMethod: "bank_transfer",
    paymentStatus: "paid",
    subtotal: "430000",
    shippingCost: "0",
    discount: "0",
    serviceFee: "0",
    total: "430000",
    snapRedirectUrl: null,
    createdAt: "2026-12-07T07:00:00Z",
    branches: [
      {
        orderId: "single123-aaaa-bbbb-cccc-dddddddddddd",
        branchId: "branch-depok",
        branchName: "ADF OUTLET DEPOK",
        city: "Depok",
        status: "ready_for_pickup",
        fulfillmentMethod: "pickup",
        fulfillmentBlockedReason: null,
        itemCount: 2,
        total: "430000",
        items: [item],
      },
    ],
    items: [item],
  };
}

test.beforeEach(async ({ page }) => {
  requireIsolatedMockRun();
  await signIn(page);
});

test("multi-cabang status seragam hanya menampilkan 1 badge dan tetap menampilkan preview produk", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });

  const paidBlockedOrder = buildMultiBranchUniformOrder({
    id: "c3d557c6-45a2-4c09-b811-1234567890ab",
    status: "paid_blocked",
    paymentStatus: "paid",
    snapRedirectUrl: null,
    blockedReason: "Sedang diverifikasi toko",
  });

  const pendingOrder = buildMultiBranchUniformOrder({
    id: "a1b2c3d4-1111-2222-3333-444455556666",
    status: "pending_payment",
    paymentStatus: "pending",
    snapRedirectUrl: "https://app.sandbox.midtrans.com/snap/v4/redirection/mock",
    blockedReason: null,
  });

  await page.route("**/api/orders", async (route) => {
    await route.fulfill({
      status: 200,
      json: ok([paidBlockedOrder, pendingOrder]).body,
    });
  });

  await page.goto("/account?tab=orders");
  await expect(
    page.getByRole("heading", { name: "Riwayat Pesanan" })
  ).toBeVisible();

  // Card 1: paid_blocked seragam — hanya 1 badge "Menunggu verifikasi" (bukan 3)
  const blockedCard = page.getByLabel("Pesanan #C3D557C6");
  await expect(blockedCard).toBeVisible();
  await expect(
    blockedCard.getByText("Menunggu verifikasi", { exact: true })
  ).toHaveCount(1);
  await expect(
    blockedCard.getByText(
      "Pembayaran sudah diterima. Pesanan sedang diverifikasi tim kami, tidak perlu membayar ulang."
    )
  ).toBeVisible();
  await expect(blockedCard.getByText("2 cabang")).toBeVisible();
  await expect(blockedCard.getByText("ADF OUTLET BINTARO")).toBeVisible();
  await expect(blockedCard.getByText("Sepatu Lari ADF Pro Runner")).toBeVisible();
  await expect(blockedCard.getByText("Hitam / 42 · 1 barang")).toBeVisible();
  await expect(blockedCard.getByText("ADF OUTLET BOGOR")).toBeVisible();
  await expect(blockedCard.getByText("Kaos Dry-Fit Training")).toBeVisible();
  await expect(blockedCard.getByText("Total Belanja (2 barang)")).toBeVisible();
  await expect(
    blockedCard.getByRole("button", { name: "Bayar Sekarang" })
  ).toHaveCount(0);
  await expect(
    blockedCard.getByRole("button", { name: "Lihat Detail" })
  ).toBeVisible();

  // Card 2: pending_payment seragam — hanya 1 badge Bahasa Indonesia + CTA Bayar Sekarang
  const pendingCard = page.getByLabel("Pesanan #A1B2C3D4");
  await expect(pendingCard).toBeVisible();
  await expect(
    pendingCard.getByText("Menunggu pembayaran", { exact: true })
  ).toHaveCount(1);
  await expect(pendingCard.getByText("Pending Payment")).toHaveCount(0);
  await expect(
    pendingCard.getByRole("button", { name: "Bayar Sekarang" })
  ).toBeVisible();

  await expectNoHorizontalOverflow(page);
});

test("multi-cabang status berbeda menampilkan badge cabang dan membatasi maks 2 produk per cabang", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const mixedOrder = buildMultiBranchMixedOrderWithThreeItems();
  const singleOrder = buildSingleBranchOrder();

  await page.route("**/api/orders", async (route) => {
    await route.fulfill({
      status: 200,
      json: ok([mixedOrder, singleOrder]).body,
    });
  });

  await page.goto("/account?tab=orders");

  // Card multi-cabang status campuran
  const mixedCard = page.getByLabel("Pesanan #MIXED998");
  await expect(mixedCard).toBeVisible();
  await expect(
    mixedCard.getByLabel("Status pesanan")
  ).toHaveText("Sebagian selesai");

  const bintaroSection = mixedCard.getByLabel("Cabang ADF OUTLET BINTARO");
  await expect(
    bintaroSection.getByLabel("Status ADF OUTLET BINTARO")
  ).toHaveText("Pesanan selesai");
  await expect(
    bintaroSection.getByText("Raket Badminton Carbon Pro")
  ).toBeVisible();
  await expect(
    bintaroSection.getByText("Grip Overgrip Anti Slip")
  ).toBeVisible();
  // Item ke-3 diringkas menjadi "+ 1 produk lainnya"
  await expect(
    bintaroSection.getByText("Shuttlecock Tournament Grade")
  ).toHaveCount(0);
  await expect(bintaroSection.getByText("+ 1 produk lainnya")).toBeVisible();

  const bogorSection = mixedCard.getByLabel("Cabang ADF OUTLET BOGOR");
  await expect(
    bogorSection.getByLabel("Status ADF OUTLET BOGOR")
  ).toHaveText("Pesanan diproses");
  await expect(bogorSection.getByText("Tas Raket Thermo 6R")).toBeVisible();

  // Card single-branch konsisten: 1 badge header, tanpa badge cabang tambahan
  const singleCard = page.getByLabel("Pesanan #SINGLE12");
  await expect(singleCard).toBeVisible();
  await expect(singleCard.getByText("Siap diambil", { exact: true })).toHaveCount(
    1
  );
  await expect(singleCard.getByText("ADF OUTLET DEPOK")).toBeVisible();
  await expect(singleCard.getByText("Celana Pendek Lari Lightweight")).toBeVisible();
  await expect(singleCard.getByText("Abu-abu / M · 2 barang")).toBeVisible();
  await expect(singleCard.getByText("Total Belanja (2 barang)")).toBeVisible();

  await expectNoHorizontalOverflow(page);
});

test("loading skeleton, error retry, empty state, dan tombol kembali detail pesanan ke tab orders", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });

  let phase: "loading" | "error" | "empty" = "loading";
  let releaseLoading: (() => void) | null = null;
  const loadingGate = new Promise<void>((resolve) => {
    releaseLoading = resolve;
  });

  await page.route("**/api/orders", async (route) => {
    if (phase === "loading") {
      await loadingGate;
      await route.fulfill({
        status: 500,
        json: { success: false, error: "Gagal memuat data pesanan." },
      });
      return;
    }
    if (phase === "error") {
      await route.fulfill({
        status: 500,
        json: { success: false, error: "Gagal memuat data pesanan." },
      });
      return;
    }
    await route.fulfill({ status: 200, json: ok([]).body });
  });

  await page.goto("/account?tab=orders");
  await expect(
    page.getByText("Memuat riwayat pesanan…", { exact: true })
  ).toBeVisible();

  phase = "error";
  releaseLoading?.();
  await expect(page.getByText("Gagal memuat data pesanan.")).toBeVisible();

  phase = "empty";
  await page.getByRole("button", { name: "Coba Lagi" }).click();
  await expect(page.getByText("Belum ada pesanan")).toBeVisible();

  // Navigasi kembali dari Detail Pesanan harus menuju /account?tab=orders
  await page.route("**/api/orders/single123", async (route) => {
    await route.fulfill({
      status: 404,
      json: { success: false, error: "Order not found" },
    });
  });

  await page.goto("/account/orders/single123");
  await expect(
    page.getByRole("heading", { name: "Pesanan tidak ditemukan" })
  ).toBeVisible();
  await page.getByRole("button", { name: /Kembali ke riwayat pesanan/ }).click();
  await expect(page).toHaveURL(/\/account\?tab=orders/);
  await expect(
    page.getByRole("heading", { name: "Riwayat Pesanan" })
  ).toBeVisible();
});
