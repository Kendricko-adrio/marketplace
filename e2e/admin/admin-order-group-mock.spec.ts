import { expect, test, type BrowserContext } from "@playwright/test";

const baseURL = process.env.E2E_MOCK_ADMIN_BASE_URL ?? "http://localhost:3111";
let context: BrowserContext;

function makeOrderPayload(
  orderGroup: {
    id: string;
    total: string;
    paymentStatus: string;
    midtransTransactionId: string | null;
    siblingOrders: Array<{
      id: string;
      branchId: string | null;
      branchName: string | null;
      status: string;
      total: string;
    }>;
  } | null
) {
  return {
    success: true,
    data: {
      id: "ord-jkt-1",
      status: "processing",
      paymentStatus: "paid",
      paymentMethod: "qris",
      paymentFailureReason: null,
      midtransFailureStatus: null,
      pickupCode: null,
      jubelioSalesOrderId: 101,
      jubelioInvoiceId: 201,
      jubelioPaymentId: 301,
      fulfillmentBlockedReason: null,
      deliveryFailureCode: null,
      deliveryFailureAt: null,
      deliveryFailureBy: null,
      deliveryManualReason: null,
      deliveryManualAt: null,
      deliveryManualBy: null,
      fulfillmentMethod: "pickup",
      deliverySnapshot: null,
      shipment: null,
      actor: { allowed: true },
      pickupDate: "2040-01-03",
      pickupTime: "10:00",
      contactPhone: "081234567890",
      contactEmail: "customer@example.invalid",
      subtotal: "200000",
      shippingCost: "0",
      discount: "0",
      serviceFee: "0",
      ppnRate: "0",
      ppnAmount: "0",
      total: "200000",
      createdAt: "2026-12-07T10:00:00Z",
      updatedAt: "2026-12-07T10:00:00Z",
      customer: {
        id: "client-1",
        name: "Customer Test",
        email: "customer@example.invalid",
      },
      branch: {
        id: "branch-jkt",
        name: "Cabang Jakarta",
        address: "Jl. Sudirman No. 1",
        city: "Jakarta",
        operatingHours: {},
      },
      items: [
        {
          id: "oi-1",
          productName: "Sepatu Lari Jakarta",
          variantInfo: "Hitam / 42",
          price: "200000",
          quantity: 1,
          imageUrl: null,
          productId: "prod-1",
        },
      ],
      stockOperations: [],
      promo: null,
      orderGroup,
    },
  };
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ baseURL });
  const signIn = await context.request.post("/api/auth/sign-in/username", {
    data: { username: "hqmanager", password: "hq123" },
  });
  expect(signIn.ok()).toBe(true);
});

test.afterAll(async () => {
  await context?.close();
});

test.describe("Admin Order Detail — Transaksi Gabungan (AC-08)", () => {
  test("all_branches melihat section Transaksi Gabungan dan link ke cabang saudara", async () => {
    const page = await context.newPage();
    try {
      await page.route("**/api/admin/orders/ord-jkt-1", (route) =>
        route.fulfill({
          json: makeOrderPayload({
            id: "grp-12345678",
            total: "350000",
            paymentStatus: "paid",
            midtransTransactionId: "mt-1",
            siblingOrders: [
              {
                id: "ord-bdg-2",
                branchId: "branch-bdg",
                branchName: "Cabang Bandung",
                status: "processing",
                total: "150000",
              },
            ],
          }),
        })
      );

      await page.goto("/admin/orders/ord-jkt-1");
      const section = page.getByRole("region", { name: "Transaksi Gabungan" });
      await expect(section).toBeVisible();
      await expect(section.getByText("Transaksi Gabungan")).toBeVisible();
      await expect(section.getByText("#GRP-1234")).toBeVisible();
      await expect(section.getByText("Rp 350.000")).toBeVisible();
      await expect(section.getByText("Cabang Bandung")).toBeVisible();
      await expect(section.getByText("Rp 150.000")).toBeVisible();

      const siblingLink = section.getByRole("link", { name: "Lihat detail" });
      await expect(siblingLink).toHaveAttribute(
        "href",
        "/admin/orders/ord-bdg-2"
      );
    } finally {
      await page.close();
    }
  });

  test("own_branch menerima orderGroup: null dan tidak melihat section Transaksi Gabungan", async () => {
    const page = await context.newPage();
    try {
      await page.route("**/api/admin/orders/ord-jkt-1", (route) =>
        route.fulfill({
          json: makeOrderPayload(null),
        })
      );

      await page.goto("/admin/orders/ord-jkt-1");
      await expect(
        page.getByRole("heading", { name: /Pesanan #ORD-JKT-/i })
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Transaksi Gabungan" })
      ).toHaveCount(0);
      await expect(page.getByText("Cabang Bandung")).toHaveCount(0);
    } finally {
      await page.close();
    }
  });
});
