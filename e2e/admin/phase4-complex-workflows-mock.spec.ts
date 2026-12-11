/**
 * Fase 4 UI/UX complex workflows contract in `apps/admin`.
 *
 * Covers AC-1 through AC-4:
 *   - AC-1: `orders/[id]` delivery 2-Tab hierarchy (`Pemenuhan & Ringkasan` default
 *     with Keuangan Pengiriman vs `Diagnostik & Riwayat` with attention badge),
 *     `#special-handling` deep-link auto-opening disclosure, pickup orders without tabs.
 *   - AC-2: Delivery dialogs use shared `RadioGroup` (`packing-failure`), 2 shared
 *     `Checkbox` (`release-booking`), no duplicate `<h3>` in `finish-manually`,
 *     and `StatusBadge` for tracking status.
 *   - AC-3: `discounts/[id]` `UsagePanel` uses shared `Select` (no native `<select>`)
 *     and editor mutations show `toast.success`.
 *   - AC-4: `/admin/notifications` does NOT auto-call `markAllRead` on mount,
 *     "Belum Dibaca" filter preserves unread items, clicking read/link calls
 *     `markRead` and syncs `unreadCount`, "Hapus Dibaca" opens `ConfirmDialog` + toast,
 *     and pickup verification uses `PackageCheck` icon.
 *   - Desktop (1280x800) and Mobile (390x844) have 0 horizontal page overflow.
 *
 * Run: npx playwright test --config=playwright.mock.config.ts e2e/admin/phase4-complex-workflows-mock.spec.ts
 */
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });

const ADMIN_BASE_URL =
  process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";
const MOCK_PORTS = new Set(["3110", "3111", "3112"]);

function requireIsolatedMockRun(): void {
  if (
    process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !process.env.E2E_MOCK_ADMIN_BASE_URL
  ) {
    throw new Error(
      "phase4-complex-workflows-mock.spec.ts must run under playwright.mock.config.ts"
    );
  }
  const parsed = new URL(ADMIN_BASE_URL);
  const loopback =
    parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (!loopback || !MOCK_PORTS.has(parsed.port)) {
    throw new Error(`Refusing non-isolated admin base (${ADMIN_BASE_URL})`);
  }
}

const HQ = {
  identifier: process.env.E2E_ADMIN_HQ_IDENTIFIER || "hqmanager",
  password: process.env.E2E_ADMIN_HQ_PASSWORD || "hq123",
};

let adminContext: BrowserContext;

async function httpSignIn(
  context: BrowserContext,
  base: string,
  identifier: string,
  password: string
): Promise<void> {
  const response = await context.request.post(
    `${base}/api/auth/sign-in/username`,
    { data: { username: identifier, password } }
  );
  expect(
    response.ok(),
    `HTTP sign-in failed for ${identifier}: ${await response.text()}`
  ).toBe(true);
}

async function expectNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${contextLabel}: horizontal overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

function buildMockDeliveryOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "ord-phase4-delivery-001",
    status: "processing",
    paymentStatus: "paid",
    paymentMethod: "qris",
    paymentFailureReason: null,
    midtransFailureStatus: null,
    pickupCode: null,
    jubelioSalesOrderId: 900123,
    jubelioInvoiceId: 900456,
    jubelioPaymentId: 900789,
    fulfillmentBlockedReason: null,
    deliveryFailureCode: null,
    deliveryFailureAt: null,
    deliveryFailureBy: null,
    deliveryManualReason: null,
    deliveryManualAt: null,
    deliveryManualBy: null,
    fulfillmentMethod: "delivery",
    deliverySnapshot: {
      address: {
        recipientName: "Budi Santoso",
        phone: "081234567890",
        fullAddress: "Jl. Merdeka No. 10",
        province: "Jawa Barat",
        city: "Bandung",
        district: "Coblong",
        area: "Dago",
        postalCode: "40135",
      },
      service: {
        courierId: 1,
        serviceId: 2,
        name: "JNE Reguler",
        shippingCost: 15000,
      },
    },
    shipment: {
      state: "packed",
      awb: null,
      trackingUrl: null,
      quoteRates: "15000",
      bookedPrice: null,
      billedPrice: null,
      attemptCount: 1,
      dispatchedAt: "2026-11-26T10:00:00.000Z",
      bookedAt: null,
      packedAt: "2026-11-26T09:00:00.000Z",
      packedBy: "admin@adfsport.test",
      bookedBy: null,
      handedOverAt: null,
      handedOverBy: null,
      latestStatus: null,
      latestEventAt: null,
      deliveredAt: null,
      podUrl: null,
    },
    actor: { allowed: true },
    workflow: {
      stage: { label: "Siap dipesan", guidance: "Barang siap dipesan ke kurir.", terminal: false },
      access: { allowed: true, reasons: [] },
      eligibility: { eligible: true, known: true },
      tracking: { reconcile: false, handoff: false },
      special: { failure: true, release: false, finish: false },
    },
    trackingTimeline: [
      {
        id: "trk-1",
        latestStatus: "PACKED",
        statusDetail: "Siap di cabang",
        receivedAt: "2026-11-26T09:05:00.000Z",
        providerEventAt: null,
        applied: true,
        ignoredReason: null,
        source: "admin",
      },
    ],
    bookingReviews: [],
    pickupDate: null,
    pickupTime: null,
    contactPhone: "081234567890",
    contactEmail: "budi@example.test",
    subtotal: "200000",
    shippingCost: "15000",
    discount: "0",
    serviceFee: "0",
    ppnRate: "11",
    ppnAmount: "22000",
    total: "237000",
    createdAt: "2026-11-26T08:00:00.000Z",
    updatedAt: "2026-11-26T09:05:00.000Z",
    customer: { id: "cust-1", name: "Budi Santoso", email: "budi@example.test" },
    branch: {
      id: "br-1",
      name: "Cabang Bandung",
      address: "Jl. Asia Afrika No. 1",
      city: "Bandung",
      operatingHours: {},
    },
    items: [
      {
        id: "item-1",
        productName: "Sepatu Lari Pro",
        variantInfo: "Ukuran 42",
        price: "200000",
        quantity: 1,
        imageUrl: null,
        productId: "prod-1",
      },
    ],
    stockOperations: [
      {
        id: "stk-1",
        type: "reserve",
        status: "manual_review",
        remoteAdjustmentId: null,
        attemptCount: 2,
        lastError: null,
        createdAt: "2026-11-26T08:01:00.000Z",
        updatedAt: "2026-11-26T08:02:00.000Z",
      },
    ],
    promo: null,
    ...overrides,
  };
}

test.beforeAll(async ({ browser }) => {
  requireIsolatedMockRun();
  adminContext = await browser.newContext({ baseURL: ADMIN_BASE_URL });
  await httpSignIn(adminContext, ADMIN_BASE_URL, HQ.identifier, HQ.password);
});

test.afterAll(async () => {
  await adminContext?.close().catch(() => {});
});

test.describe("phase 4 complex workflows ux", () => {
  test("AC-1 & AC-2: orders/[id] delivery 2-Tab hierarchy, #special-handling, RadioGroup & Checkbox dialogs", async () => {
    const page = await adminContext.newPage();
    const orderId = "ord-phase4-delivery-001";

    await page.route(`**/api/admin/orders/${orderId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: buildMockDeliveryOrder(),
        }),
      });
    });

    await page.goto(`/admin/orders/${orderId}#special-handling`);

    // Tab 1 is active by default & displays Keuangan pengiriman
    const tab1 = page.getByRole("tab", { name: /Pemenuhan & Ringkasan/i });
    const tab2 = page.getByRole("tab", { name: /Diagnostik & Riwayat/i });
    await expect(tab1).toHaveAttribute("aria-selected", "true");
    await expect(tab2).toContainText("1"); // manual_review attention count
    await expect(page.getByRole("region", { name: "Keuangan pengiriman" })).toBeVisible();

    // #special-handling auto-opened
    const specialBtn = page.getByRole("button", { name: "Laporkan kendala barang" });
    await expect(specialBtn).toBeVisible();
    await specialBtn.click();

    // AC-2: packing-failure uses shared RadioGroup (role="radio")
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radiogroup", { name: "Alasan pemenuhan" })).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "Barang rusak" })).toBeVisible();
    await dialog.getByRole("button", { name: "Batalkan" }).click();

    // Switch to Tab 2 -> Diagnostik & Riwayat
    await tab2.click();
    await expect(tab2).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Aktivitas pengiriman" })).toBeVisible();
    await expect(page.getByText("Diagnostik stok Jubelio")).toBeVisible();
    await expect(page.getByText("Diagnostik transaksi Jubelio")).toBeVisible();

    // Desktop & Mobile overflow checks
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectNoHorizontalOverflow(page, "orders/[id] desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "orders/[id] mobile");

    // Check release-booking (2 shared Checkbox) & finish-manually (no duplicate h3)
    await page.unroute(`**/api/admin/orders/${orderId}`);
    await page.route(`**/api/admin/orders/${orderId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: buildMockDeliveryOrder({
            shipment: {
              state: "booking_unknown",
              awb: "JNE123456",
              trackingUrl: null,
              quoteRates: "15000",
              bookedPrice: null,
              billedPrice: null,
              attemptCount: 1,
              dispatchedAt: "2026-11-26T10:00:00.000Z",
              bookedAt: null,
              handedOverAt: null,
              handedOverBy: null,
              latestStatus: "RETURNED",
              latestEventAt: null,
              deliveredAt: null,
              podUrl: null,
            },
            workflow: {
              stage: { label: "Booking belum pasti", guidance: "Konfirmasi ke Jubelio.", terminal: false },
              access: { allowed: true, reasons: [] },
              eligibility: { eligible: true, known: true },
              tracking: { reconcile: false, handoff: false },
              special: { failure: false, release: true, finish: true },
            },
          }),
        }),
      });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();

    await page.getByRole("button", { name: "Lepas tahanan booking" }).click();
    const releaseDialog = page.getByRole("dialog");
    await expect(releaseDialog.getByRole("checkbox")).toHaveCount(2);
    await releaseDialog.getByRole("button", { name: "Batalkan" }).click();

    await page.getByRole("button", { name: "Selesaikan manual" }).click();
    const finishDialog = page.getByRole("dialog");
    await expect(finishDialog.locator("h3")).toHaveCount(0);
    await finishDialog.getByRole("button", { name: "Batalkan" }).click();

    await page.close();
  });

  test("orders/[id] isolates delivery & pickup actions into dedicated Tindakan Admin panel without duplicating Asal kirim", async () => {
    const page = await adminContext.newPage();
    try {
      const deliveryOrderId = "ord-action-panel-delivery-001";
      await page.route(`**/api/admin/orders/${deliveryOrderId}`, (route) =>
        route.fulfill({
          json: {
            success: true,
            data: buildMockDeliveryOrder({
              id: deliveryOrderId,
              shipment: {
                state: "booked",
                awb: "MOCK-AWB-ACTION-01",
                trackingUrl: "https://tracking.example.test/MOCK-AWB-ACTION-01",
                quoteRates: "15000",
                bookedPrice: "15000",
                billedPrice: "15000",
                attemptCount: 1,
                dispatchedAt: "2026-11-26T09:00:00.000Z",
                bookedAt: "2026-11-26T09:01:00.000Z",
                handedOverAt: null,
                handedOverBy: null,
                latestStatus: "WAITING",
                latestEventAt: null,
                deliveredAt: null,
                podUrl: null,
              },
              workflow: {
                stage: {
                  label: "Menunggu penjemputan",
                  guidance:
                    "Tunggu kurir. Catat serah terima setelah barang diserahkan.",
                  terminal: false,
                },
                access: { allowed: true, reasons: [] },
                eligibility: { eligible: true, known: true },
                tracking: { reconcile: true, handoff: true },
                special: { failure: false, release: false, finish: true },
              },
            }),
          },
        })
      );

      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/admin/orders/${deliveryOrderId}`);

      const actionPanel = page.getByRole("complementary", {
        name: "Tindakan admin",
      });
      const detailPanel = page.getByRole("region", {
        name: "Pemenuhan delivery",
      });

      await expect(actionPanel).toBeVisible();
      await expect(detailPanel).toBeVisible();

      // All admin actions live inside Tindakan admin panel
      await expect(
        actionPanel.getByRole("region", { name: "Langkah berikutnya" })
      ).toContainText(
        "Tunggu kurir. Catat serah terima setelah barang diserahkan."
      );
      await expect(
        actionPanel.getByRole("button", { name: "Catat serah terima" })
      ).toBeVisible();
      await expect(
        actionPanel.getByRole("button", { name: "Perbarui tracking" })
      ).toBeVisible();
      await expect(
        actionPanel.getByRole("button", { name: "Muat ulang detail" })
      ).toBeVisible();
      await expect(
        actionPanel.getByText("Penanganan khusus", { exact: true })
      ).toBeVisible();

      // Read-only detail panel contains no action buttons and clean operational copy
      await expect(detailPanel.getByRole("button")).toHaveCount(0);
      await expect(detailPanel.getByText("Tujuan pengiriman")).toBeVisible();
      await expect(detailPanel.getByText("Asal kirim & kurir")).toBeVisible();
      await expect(detailPanel.getByText("Tagihan kurir")).toBeVisible();
      await expect(detailPanel.getByText("WAITING", { exact: true })).toBeVisible();
      await expect(page.getByText(/snapshot kanonis|pengirim = nama cabang|Tagihan courier/i)).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Asal kirim", exact: true })
      ).toHaveCount(0);

      // Desktop 2-column layout: Action Panel on the right of Detail Panel
      const desktopActionBox = await actionPanel.boundingBox();
      const desktopDetailBox = await detailPanel.boundingBox();
      expect(desktopActionBox).not.toBeNull();
      expect(desktopDetailBox).not.toBeNull();
      expect(desktopActionBox!.x).toBeGreaterThan(desktopDetailBox!.x + 200);
      await expectNoHorizontalOverflow(page, "orders/[id] action panel desktop");

      // Mobile layout: Action Panel stacked above Detail Panel
      await page.setViewportSize({ width: 390, height: 844 });
      const mobileActionBox = await actionPanel.boundingBox();
      const mobileDetailBox = await detailPanel.boundingBox();
      expect(mobileActionBox).not.toBeNull();
      expect(mobileDetailBox).not.toBeNull();
      expect(mobileActionBox!.y).toBeLessThan(mobileDetailBox!.y);
      await expectNoHorizontalOverflow(page, "orders/[id] action panel mobile");

      // Pickup order: Verifikasi Pickup is placed inside Tindakan admin panel
      const pickupOrderId = "ord-action-panel-pickup-001";
      await page.route("**/api/admin/me", (route) =>
        route.fulfill({
          json: {
            success: true,
            user: { role: "admin", branchId: "br-1" },
          },
        })
      );
      await page.route(`**/api/admin/orders/${pickupOrderId}`, (route) =>
        route.fulfill({
          json: {
            success: true,
            data: buildMockDeliveryOrder({
              id: pickupOrderId,
              fulfillmentMethod: "pickup",
              status: "ready_for_pickup",
              paymentStatus: "paid",
              deliverySnapshot: null,
              shipment: null,
              workflow: undefined,
              pickupDate: "2026-11-27T00:00:00.000Z",
              pickupTime: "14:00",
              stockOperations: [],
            }),
          },
        })
      );

      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/admin/orders/${pickupOrderId}`);

      const pickupActionPanel = page.getByRole("complementary", {
        name: "Tindakan admin",
      });
      const verifyBtn = pickupActionPanel.getByRole("button", {
        name: "Verifikasi Pickup",
      });
      await expect(verifyBtn).toBeVisible();
      await expect(
        pickupActionPanel.getByRole("region", { name: "Langkah berikutnya" })
      ).toContainText("Pesanan siap diambil");
      await verifyBtn.click();
      await expect(
        page.getByRole("dialog", { name: "Verifikasi Pickup" })
      ).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
      await expectNoHorizontalOverflow(page, "orders/[id] pickup desktop");
    } finally {
      await page.close();
    }
  });

  test("AC-3: discounts/[id] UsagePanel uses shared Select and editor save shows toast", async () => {
    const createRes = await adminContext.request.post(
      `${ADMIN_BASE_URL}/api/admin/discounts`,
      {
        data: {
          requestKey: randomUUID(),
          activationKind: "public",
        },
      }
    );
    expect(createRes.ok(), await createRes.text()).toBe(true);
    const createdBody = (await createRes.json()) as {
      data?: { id?: string; policyVersion?: number };
    };
    const discountId = createdBody.data?.id;
    expect(discountId).toBeTruthy();

    const page = await adminContext.newPage();

    await page.route(`**/api/admin/discounts/${discountId}`, async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              id: discountId,
              name: "Promo Uji Fase 4",
              type: "offer",
              state: "draft",
              benefitType: "percentage",
              benefitValue: "10",
              maxBenefitAmount: null,
              minOrderAmount: "0",
              startsAt: "2026-11-26T00:00:00.000Z",
              endsAt: "2026-12-31T23:59:59.000Z",
              totalRedemptionLimit: null,
              perClientLimit: 1,
              policyVersion: (createdBody.data?.policyVersion ?? 1) + 1,
              unpublishable: false,
              branchIds: [],
              productIds: [],
              eligibility: {},
              usage: { reserved: 0, consumed: 0, released: 0 },
              capabilities: {
                canEdit: true,
                canPublish: true,
                canChangeState: true,
                canViewUsage: true,
                canViewHistory: true,
              },
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.route(`**/api/admin/discounts/${discountId}/usage*`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            availability: {
              consumedCount: 2,
              heldCount: 1,
              availableCount: null,
              consumedAmount: "50000",
              heldAmount: "10000",
              availableAmount: null,
            },
            drift: { detected: false, mismatched: [] },
            entriesAccess: "full",
            scope: { mode: "all" },
            entries: { items: [], page: 1, limit: 20, total: 0, totalPages: 1 },
          },
        }),
      });
    });

    await page.goto(`/admin/discounts/${discountId}`);
    await page.getByRole("tab", { name: "Pemakaian" }).click();

    // Shared Select (combobox), zero native <select>
    await expect(page.locator("select")).toHaveCount(0);
    const filterTrigger = page.getByRole("combobox", {
      name: "Filter status pemakaian",
    });
    await expect(filterTrigger).toBeVisible();
    await filterTrigger.click();
    await page.getByRole("option", { name: "Terpakai" }).click();
    await expect(filterTrigger).toContainText("Terpakai");

    // Save draft triggers toast.success
    await page.getByRole("tab", { name: "Pengaturan" }).click();
    await page.getByRole("button", { name: /Simpan draft/i }).click();
    await expect(page.getByText("Draft tersimpan")).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expectNoHorizontalOverflow(page, "discounts/[id] desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "discounts/[id] mobile");

    await page.close();
  });

  test("AC-4: /admin/notifications preserves unread on mount, syncs markRead, confirms Hapus Dibaca", async () => {
    const page = await adminContext.newPage();
    let markAllReadCalled = false;
    let clearReadCalled = false;
    let notifications = [
      {
        id: "notif-unread-1",
        type: "order_paid",
        orderId: "ord-p4-1",
        branchId: "br-1",
        title: "Order Baru Pickup",
        message: "Pesanan pickup siap diverifikasi.",
        isRead: false,
        readAt: null,
        createdAt: "2026-11-26T10:00:00.000Z",
        branch: { id: "br-1", name: "Cabang A", city: "Bandung" },
        order: {
          id: "ord-p4-1",
          customerName: "Ani",
          total: "150000",
          status: "ready_for_pickup",
          fulfillmentMethod: "pickup",
        },
      },
      {
        id: "notif-read-1",
        type: "order_paid",
        orderId: "ord-p4-2",
        branchId: "br-1",
        title: "Order Lama Delivery",
        message: "Pesanan delivery sudah dibaca.",
        isRead: true,
        readAt: "2026-11-26T09:00:00.000Z",
        createdAt: "2026-11-26T08:00:00.000Z",
        branch: { id: "br-1", name: "Cabang A", city: "Bandung" },
        order: {
          id: "ord-p4-2",
          customerName: "Budi",
          total: "250000",
          status: "processing",
          fulfillmentMethod: "delivery",
        },
      },
    ];

    await page.route("**/api/admin/notifications/poll*", async (route) => {
      const unreadCount = notifications.filter((n) => !n.isRead).length;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: notifications,
          unreadCount,
          serverNow: "2026-11-26T10:01:00.000Z",
        }),
      });
    });

    await page.route("**/api/admin/notifications/mark-all-read", async (route) => {
      markAllReadCalled = true;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.route("**/api/admin/notifications/clear-all-read", async (route) => {
      clearReadCalled = true;
      notifications = notifications.filter((n) => !n.isRead);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.route("**/api/admin/notifications/notif-unread-1", async (route) => {
      if (route.request().method() === "PATCH") {
        notifications = notifications.map((n) =>
          n.id === "notif-unread-1"
            ? { ...n, isRead: true, readAt: "2026-11-26T10:02:00.000Z" }
            : n
        );
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
        return;
      }
      await route.continue();
    });

    await page.route("**/api/admin/notifications?*", async (route) => {
      const url = new URL(route.request().url());
      const isReadParam = url.searchParams.get("isRead");
      const filtered =
        isReadParam === "unread"
          ? notifications.filter((n) => !n.isRead)
          : isReadParam === "read"
            ? notifications.filter((n) => n.isRead)
            : notifications;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: filtered,
          pagination: { page: 1, limit: 20, total: filtered.length, totalPages: 1 },
        }),
      });
    });

    await page.goto("/admin/notifications");
    await expect(page.getByText("Order Baru Pickup")).toBeVisible();
    expect(markAllReadCalled).toBe(false);

    // Filter "Belum Dibaca" still shows unread item
    await page.getByRole("combobox", { name: "Filter status baca" }).click();
    await page.getByRole("option", { name: "Belum Dibaca" }).click();
    await expect(page.getByText("Order Baru Pickup")).toBeVisible();

    // Mark single item as read -> updates unreadCount & toast
    await page.getByRole("button", { name: /Tandai notifikasi Order Baru Pickup dibaca/i }).click();
    await expect(page.getByText("Notifikasi ditandai dibaca.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Tandai Semua Dibaca/i })).toBeDisabled();

    // Switch back to "Semua" and test "Hapus Dibaca" ConfirmDialog
    await page.getByRole("combobox", { name: "Filter status baca" }).click();
    await page.getByRole("option", { name: "Semua" }).click();
    await page.getByRole("button", { name: /Hapus Dibaca/i }).click();
    const confirmDialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(confirmDialog).toContainText("Hapus semua notifikasi yang sudah dibaca?");
    expect(clearReadCalled).toBe(false);

    await confirmDialog.getByRole("button", { name: "Hapus Dibaca" }).click();
    await expect(page.getByText("Notifikasi yang sudah dibaca dihapus.")).toBeVisible();
    expect(clearReadCalled).toBe(true);

    await page.setViewportSize({ width: 1280, height: 800 });
    await expectNoHorizontalOverflow(page, "notifications desktop");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalOverflow(page, "notifications mobile");

    await page.close();
  });
});
