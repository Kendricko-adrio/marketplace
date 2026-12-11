import { test, expect, type BrowserContext } from "@playwright/test";
import { TEST_USERS } from "../config";

const ADMIN_BASE_URL =
  process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";

let hqContext: BrowserContext;

async function httpSignIn(
  context: BrowserContext,
  identifier: string,
  password: string
) {
  const response = await context.request.post(
    `${ADMIN_BASE_URL}/api/auth/sign-in/username`,
    {
      data: { username: identifier, password },
    }
  );
  expect(
    response.ok(),
    `admin sign-in failed for ${identifier}: ${await response.text()}`
  ).toBe(true);
}

test.beforeAll(async ({ browser }) => {
  hqContext = await browser.newContext({ baseURL: ADMIN_BASE_URL });
  await httpSignIn(
    hqContext,
    TEST_USERS.admin.identifier,
    TEST_USERS.admin.password
  );
});

test.afterAll(async () => {
  await hqContext?.close().catch(() => {});
});

test("AC-01..AC-04: /admin/orders consolidates error badges, issues=1 backend filter resets pagination, and hides empty checkout banner", async () => {
  const page = await hqContext.newPage();
  try {
    const requestedUrls: string[] = [];
    await page.route("**/api/admin/reviews/sales-operations", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: { operations: [], blockedOrders: [], checkoutAttempts: [] },
        },
      })
    );
    await page.route("**/api/admin/orders?*", (route) => {
      const url = new URL(route.request().url());
      requestedUrls.push(url.search);
      const issues = url.searchParams.get("issues") === "1";
      const rows = issues
        ? [
            {
              id: "ord-issue-001",
              createdAt: "2026-12-10T01:00:00.000Z",
              status: "processing",
              paymentStatus: "paid",
              total: "250000",
              fulfillmentMethod: "delivery",
              customer: { name: "Rina Kusuma" },
              branch: { name: "Cabang Jakarta" },
              stage: {
                label: "Verifikasi tertunda",
                guidance: "Periksa status transaksi Jubelio.",
                terminal: false,
              },
              issueSummary: {
                hasIssue: true,
                badges: [
                  {
                    kind: "sales_manual_review",
                    label: "Kendala Jubelio",
                    tone: "progress",
                  },
                ],
                primaryMessage: "Timeout saat konversi invoice Jubelio",
              },
            },
          ]
        : [
            {
              id: "ord-normal-001",
              createdAt: "2026-12-10T00:30:00.000Z",
              status: "processing",
              paymentStatus: "paid",
              total: "150000",
              fulfillmentMethod: "delivery",
              customer: { name: "Andi Pratama" },
              branch: { name: "Cabang Jakarta" },
              stage: {
                label: "Siapkan barang",
                guidance: "Siapkan barang pesanan.",
                terminal: false,
              },
              issueSummary: {
                hasIssue: false,
                badges: [],
                primaryMessage: null,
              },
            },
          ];

      return route.fulfill({
        json: {
          success: true,
          data: rows,
          pagination: {
            page: Number(url.searchParams.get("page") ?? 1),
            limit: 20,
            total: rows.length,
            baseTotal: rows.length,
            totalPages: 1,
          },
        },
      });
    });

    await page.goto("/admin/orders?page=2");
    await expect(page.getByText("Andi Pratama")).toBeVisible();
    // Banner checkout tertahan tidak dirender bila 0
    await expect(
      page.getByRole("region", { name: "Checkout belum selesai" })
    ).toHaveCount(0);

    // Aktifkan filter Hanya bermasalah -> reset page & kirim issues=1 ke backend
    const issuesBtn = page.getByRole("button", { name: "Hanya bermasalah" });
    await issuesBtn.click();
    await expect(issuesBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/issues=1/);
    await expect(page).not.toHaveURL(/page=2/);
    expect(requestedUrls.some((s) => s.includes("issues=1"))).toBe(true);

    // Baris bermasalah menampilkan badge, ringkasan 1 baris, dan link Lihat kendala ke ?tab=diagnostics
    await expect(page.getByText("Rina Kusuma")).toBeVisible();
    await expect(page.getByText("Kendala Jubelio")).toBeVisible();
    await expect(
      page.getByText("Timeout saat konversi invoice Jubelio")
    ).toBeVisible();
    const issueLink = page.getByRole("link", { name: "Lihat kendala" });
    await expect(issueLink).toHaveAttribute(
      "href",
      /\/admin\/orders\/ord-issue-001\?tab=diagnostics&returnTo=/
    );
    if (process.env.CAPTURE_UX_REVIEW_DIR) {
      await page.screenshot({
        path: `${process.env.CAPTURE_UX_REVIEW_DIR}/orders-issues-desktop.png`,
        fullPage: true,
      });
    }
  } finally {
    await page.close();
  }
});

test("AC-05..AC-07: redesigned Diagnostik & Riwayat tab renders salesOperations errors, resolved admin names, and uniform 2 tabs on delivery & pickup", async () => {
  const page = await hqContext.newPage();
  try {
    const baseDetail = {
      id: "9b81e585-1111-4444-8888-1234567890ab",
      status: "processing",
      paymentStatus: "paid",
      paymentMethod: "qris",
      paymentFailureReason: null,
      midtransFailureStatus: null,
      pickupCode: null,
      jubelioSalesOrderId: 68466,
      jubelioInvoiceId: 45989,
      jubelioPaymentId: 89,
      fulfillmentBlockedReason: "Settlement Jubelio belum terverifikasi",
      deliveryFailureCode: null,
      deliveryFailureAt: null,
      deliveryFailureBy: null,
      deliveryManualReason: null,
      deliveryManualAt: null,
      deliveryManualBy: null,
      fulfillmentMethod: "delivery",
      deliverySnapshot: {
        address: {
          recipientName: "Rina Kusuma",
          phone: "08123456789",
          fullAddress: "Jl. Melati No. 10",
          province: "DKI Jakarta",
          city: "Jakarta Selatan",
          district: "Tebet",
          area: "Tebet Barat",
          postalCode: "12810",
        },
        service: {
          courierId: 1,
          serviceId: 2,
          name: "JNE REG",
          shippingCost: 15000,
        },
      },
      shipment: {
        state: "booked",
        awb: "JNE123456",
        trackingUrl: null,
        quoteRates: null,
        bookedPrice: "15000",
        billedPrice: null,
        attemptCount: 1,
        dispatchedAt: "2026-12-10T00:56:00.000Z",
        bookedAt: "2026-12-10T00:56:01.000Z",
        packedAt: "2026-12-10T00:55:39.000Z",
        packedBy: "d90c0a69-70c9-4bb9-b31e-0fb7ce2552c4",
        bookedBy: "d90c0a69-70c9-4bb9-b31e-0fb7ce2552c4",
        handedOverAt: null,
        handedOverBy: null,
        latestStatus: "WAITING",
        latestEventAt: "2026-12-10T00:56:00.000Z",
        deliveredAt: null,
        podUrl: null,
      },
      workflow: {
        stage: {
          label: "Menunggu penjemputan",
          guidance: "Tunggu kurir menjemput paket.",
          terminal: false,
        },
        access: { allowed: true, reasons: [] },
        eligibility: { eligible: true, known: true },
        tracking: { reconcile: false, handoff: false },
        special: { failure: false, release: false, finish: false },
      },
      trackingTimeline: [
        {
          id: "evt-1",
          latestStatus: "WAITING",
          statusDetail: "Resi pengiriman dibuat - menunggu kurir.",
          receivedAt: "2026-12-10T00:56:02.000Z",
          providerEventAt: "2026-12-10T00:56:00.000Z",
          applied: true,
          ignoredReason: null,
          source: "webhook",
        },
      ],
      pickupDate: null,
      pickupTime: null,
      contactPhone: "08123456789",
      contactEmail: "rina@example.test",
      subtotal: "200000",
      shippingCost: "15000",
      discount: "0",
      serviceFee: "0",
      ppnRate: "11",
      ppnAmount: "22000",
      total: "237000",
      createdAt: "2026-12-10T00:50:00.000Z",
      updatedAt: "2026-12-10T00:56:02.000Z",
      customer: { id: "c-1", name: "Rina Kusuma", email: "rina@example.test" },
      branch: {
        id: "b-1",
        name: "Cabang Jakarta",
        address: "Jl. Sudirman",
        city: "Jakarta",
        operatingHours: {},
      },
      items: [],
      stockOperations: [],
      salesOperations: [
        {
          id: "sop-1",
          type: "invoice",
          status: "manual_review",
          reference: "INV-9B81E585",
          salesOrderId: 68466,
          invoiceId: null,
          paymentId: null,
          attemptCount: 3,
          dispatchedAt: "2026-12-10T00:52:00.000Z",
          confirmedAt: null,
          lastError: "Timeout saat konversi invoice di Jubelio",
          updatedAt: "2026-12-10T00:54:00.000Z",
        },
      ],
      actorNames: {
        "d90c0a69-70c9-4bb9-b31e-0fb7ce2552c4": "Budi Santoso",
      },
      promo: null,
    };

    await page.route("**/api/admin/orders/delivery-diag-1", (route) =>
      route.fulfill({ json: { success: true, data: baseDetail } })
    );
    await page.route("**/api/admin/orders/pickup-diag-1", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            ...baseDetail,
            id: "pickup-diag-1",
            fulfillmentMethod: "pickup",
            shipment: null,
            workflow: null,
            trackingTimeline: [],
          },
        },
      })
    );

    // 1. Delivery order dibuka langsung dengan ?tab=diagnostics
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/orders/delivery-diag-1?tab=diagnostics");
    const diagTab = page.getByRole("tab", { name: /Diagnostik & Riwayat/ });
    await expect(diagTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Ringkasan Kendala (2)")).toBeVisible();
    await expect(page.getByText("Transaksi Jubelio")).toBeVisible();
    await expect(page.getByText("68466")).toBeVisible();
    await expect(page.getByText("INV-9B81E585")).toBeVisible();
    await expect(
      page.getByText("Timeout saat konversi invoice di Jubelio").first()
    ).toBeVisible();
    // Nama admin tampil (bukan UUID mentah) dan tidak ada baris "Serah terima manual: Belum tercatat"
    await expect(page.getByText("Oleh: Budi Santoso").first()).toBeVisible();
    await expect(
      page.getByText("d90c0a69-70c9-4bb9-b31e-0fb7ce2552c4")
    ).toHaveCount(0);
    await expect(
      page.getByText("Serah terima manual: Belum tercatat")
    ).toHaveCount(0);
    // Tidak ada <details> membungkus Card di tab diagnostik
    await expect(
      page.locator('[role="tabpanel"] details')
    ).toHaveCount(0);

    if (process.env.CAPTURE_UX_REVIEW_DIR) {
      await page.screenshot({
        path: `${process.env.CAPTURE_UX_REVIEW_DIR}/order-diagnostics-desktop.png`,
        fullPage: true,
      });
    }

    // Cek mobile 390px tanpa horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
    if (process.env.CAPTURE_UX_REVIEW_DIR) {
      await page.screenshot({
        path: `${process.env.CAPTURE_UX_REVIEW_DIR}/order-diagnostics-mobile.png`,
        fullPage: true,
      });
    }

    // 2. Pickup order memakai struktur 2 tab yang seragam + ?tab=diagnostics
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/orders/pickup-diag-1?tab=diagnostics");
    await expect(
      page.getByRole("tab", { name: "Pemenuhan & Ringkasan" })
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: /Diagnostik & Riwayat/ })
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Transaksi Jubelio")).toBeVisible();
    await expect(
      page.getByText("Timeout saat konversi invoice di Jubelio").first()
    ).toBeVisible();
  } finally {
    await page.close();
  }
});

test("AC-01 & AC-04: /admin/orders/reviews redirects to /admin/orders?tab=all&issues=1 and renders conditional checkoutAttempts banner when > 0", async () => {
  const page = await hqContext.newPage();
  try {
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
          data: {
            operations: [],
            blockedOrders: [],
            checkoutAttempts: [
              {
                attemptId: "att-001",
                requestKey: "REQ-CHECKOUT-001",
                state: "manual_review",
                paymentState: "none",
                stockHoldState: "held",
                failureCode: "JUBELIO_SO_TIMEOUT",
                stage: "sales_order",
                createdAt: "2026-12-10T00:40:00.000Z",
                updatedAt: "2026-12-10T00:41:00.000Z",
                expiresAt: "2026-12-10T00:55:00.000Z",
                branchName: "Cabang Jakarta",
                customerName: "Siti Aminah",
                customerEmail: "siti@example.test",
              },
            ],
          },
        },
      })
    );

    await page.goto("/admin/orders/reviews");
    await expect(page).toHaveURL(/\/admin\/orders\?tab=all&issues=1/);
    await expect(
      page.getByRole("navigation").getByRole("link", { name: "Review Jubelio" })
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Hanya bermasalah" })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByText("Ada 1 checkout belum selesai sebelum pesanan terbentuk")
    ).toBeVisible();
    await page.getByRole("button", { name: "Lihat detail" }).click();
    await expect(page.getByText("REQ-CHECKOUT-001")).toBeVisible();
    await expect(page.getByText("JUBELIO_SO_TIMEOUT")).toBeVisible();
    await expect(page.locator('a[href="/admin/orders/att-001"]')).toHaveCount(0);
  } finally {
    await page.close();
  }
});
