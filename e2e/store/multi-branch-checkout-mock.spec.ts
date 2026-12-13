import { expect, test, type Page } from "@playwright/test";
import { TEST_USERS } from "../config";

async function assertNoHorizontalOverflow(page: Page) {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    expect(fits, `Horizontal overflow detected at ${viewport.width}x${viewport.height}`).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function setupMultiBranchCart(page: Page, sameVariant = false) {
  if (process.env.E2E_PROVIDER_MOCKS !== "true") {
    throw new Error("Multi-branch checkout mock requires E2E_PROVIDER_MOCKS=true");
  }

  const signIn = await page.request.post("/api/auth/sign-in/email", {
    data: TEST_USERS.store,
  });
  expect(signIn.ok()).toBe(true);

  const validatePayloads: Array<{ selectedItemIds: string[] }> = [];
  let validateMode: "ok" | "stock-adjusted" = "ok";

  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let status = 200;
    let body: unknown = { success: true, data: [] };

    if (path === "/api/auth/get-session") {
      body = {
        user: {
          id: "client",
          name: "Customer",
          email: "test@example.invalid",
          phone: "081234567890",
          onboardingCompleted: true,
        },
        session: { id: "session", expiresAt: "2045-01-01T00:00:00Z" },
      };
    } else if (path === "/api/cart") {
      body = {
        success: true,
        data: {
          id: "cart-1",
          itemCount: 2,
          subtotal: sameVariant ? 400000 : 300000,
          ppnRatePercent: 0,
          items: [
            {
              id: "item-jkt",
              quantity: 1,
              available: 5,
              variantId: "var-jkt",
              branchId: "branch-jkt",
              variant: {
                id: "var-jkt",
                sku: "SKU-JKT",
                color: "Hitam",
                size: "42",
                price: "200000",
              },
              branch: {
                id: "branch-jkt",
                name: "Cabang Jakarta",
                city: "Jakarta",
              },
              product: {
                id: "prod-jkt",
                name: "Sepatu Lari Jakarta",
                slug: "sepatu-lari-jakarta",
                basePrice: "200000",
              },
              image: null,
            },
            {
              id: "item-bdg",
              quantity: 1,
              available: 4,
              variantId: sameVariant ? "var-jkt" : "var-bdg",
              branchId: "branch-bdg",
              variant: {
                id: sameVariant ? "var-jkt" : "var-bdg",
                sku: sameVariant ? "SKU-JKT" : "SKU-BDG",
                color: sameVariant ? "Hitam" : "Putih",
                size: sameVariant ? "42" : "M",
                price: sameVariant ? "200000" : "100000",
              },
              branch: {
                id: "branch-bdg",
                name: "Cabang Bandung",
                city: "Bandung",
              },
              product: {
                id: "prod-bdg",
                name: "Kaos Lari Bandung",
                slug: "kaos-lari-bandung",
                basePrice: "100000",
              },
              image: null,
            },
          ],
        },
      };
    } else if (path === "/api/cart/validate-checkout") {
      const payload = route.request().postDataJSON() as {
        selectedItemIds: string[];
      };
      validatePayloads.push(payload);
      if (validateMode === "stock-adjusted") {
        status = 409;
        body = {
          success: false,
          code: "CHECKOUT_STOCK_ADJUSTED",
          error:
            "Kaos Lari Bandung: jumlah diubah dari 2 menjadi 1 sesuai stok tersedia. Periksa kembali pesanan sebelum melanjutkan.",
          adjustments: [
            {
              cartItemId: "item-bdg",
              productName: "Kaos Lari Bandung",
              requestedQuantity: 2,
              availableQuantity: 1,
              branchId: "branch-bdg",
              branchName: "Cabang Bandung",
            },
          ],
        };
      } else {
        body = { success: true };
      }
    }

    await route.fulfill({ status, json: body });
  });

  return {
    validatePayloads,
    setValidateMode: (mode: "ok" | "stock-adjusted") => {
      validateMode = mode;
    },
  };
}

test.describe("Multi-branch /cart selection & validation", () => {
  test("varian sama dari dua cabang tetap tampil dan subtotal digabung", async ({ page }) => {
    await setupMultiBranchCart(page, true);
    await page.goto("/cart");
    await page.getByRole("checkbox", { name: /Pilih semua/i }).click();
    await expect(page.getByText("Cabang Jakarta (1 barang)")).toBeVisible();
    await expect(page.getByText("Cabang Bandung (1 barang)")).toBeVisible();
    await expect(page.getByText("Rp 400.000").last()).toBeVisible();
  });
  test("customer dapat memilih item dari 2 cabang via Pilih semua dan lanjut ke /checkout", async ({
    page,
  }) => {
    const fixture = await setupMultiBranchCart(page);
    await page.goto("/cart");

    await expect(
      page.getByText(
        "Pilih barang yang ingin di-checkout. Anda dapat memilih barang dari satu atau beberapa cabang sekaligus."
      )
    ).toBeVisible();

    const selectAll = page.getByRole("checkbox", { name: /Pilih semua/i });
    await expect(selectAll).toBeVisible();
    await selectAll.click();

    await expect(page.getByText("2 barang · 2 cabang", { exact: true }).last()).toBeVisible();
    await expect(page.getByText("Cabang Jakarta (1 barang)")).toBeVisible();
    await expect(page.getByText("Cabang Bandung (1 barang)")).toBeVisible();
    await expect(page.getByText("Rp 300.000").last()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("button", { name: "Checkout", exact: true }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    expect(fixture.validatePayloads).toEqual([
      { selectedItemIds: ["item-jkt", "item-bdg"] },
    ]);

    const selectedInStorage = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("checkoutSelectedItemIds") ?? "[]")
    );
    expect(selectedInStorage).toEqual(["item-jkt", "item-bdg"]);
  });

  test("dialog penyesuaian stok menampilkan item dikelompokkan per nama cabang", async ({
    page,
  }) => {
    const fixture = await setupMultiBranchCart(page);
    fixture.setValidateMode("stock-adjusted");
    await page.goto("/cart");

    await page.getByRole("checkbox", { name: /Pilih semua/i }).click();
    await page.getByRole("button", { name: "Checkout", exact: true }).click();

    await expect(page).toHaveURL(/\/cart$/);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Stok barang tidak mencukupi")).toBeVisible();
    await expect(dialog.getByText("Cabang Bandung", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Kaos Lari Bandung/)).toBeVisible();
    await expect(dialog.getByText(/sisa 1/)).toBeVisible();

    await dialog.getByRole("button", { name: "Mengerti", exact: true }).click();
    await expect(dialog).toBeHidden();
  });
});

test.describe("Multi-branch /checkout Step 1-2", () => {
  test("customer dapat mengatur Pickup pada Cabang Jakarta dan Delivery pada Cabang Bandung lalu preview gabungan", async ({
    page,
  }) => {
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: TEST_USERS.store,
    });
    expect(signIn.ok()).toBe(true);

    const previewPayloads: Array<Record<string, unknown>> = [];
    const promoPayloads: Array<Record<string, unknown>> = [];

    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      let status = 200;
      let body: unknown = { success: true, data: [] };

      if (path === "/api/auth/get-session") {
        body = {
          user: {
            id: "client",
            name: "Customer",
            email: "test@example.invalid",
            phone: "081234567890",
            onboardingCompleted: true,
          },
          session: { id: "session", expiresAt: "2045-01-01T00:00:00Z" },
        };
      } else if (path === "/api/cart") {
        body = {
          success: true,
          data: {
            id: "cart-1",
            itemCount: 2,
            subtotal: 300000,
            ppnRatePercent: 0,
            pricingContractVersion: 1,
            items: [
              {
                id: "item-jkt",
                quantity: 1,
                variantId: "var-jkt",
                branchId: "branch-jkt",
                variant: { id: "var-jkt", color: "Hitam", size: "42", price: "200000" },
                branch: { id: "branch-jkt", name: "Cabang Jakarta", city: "Jakarta" },
                product: { id: "prod-jkt", name: "Sepatu Lari Jakarta" },
                image: null,
              },
              {
                id: "item-bdg",
                quantity: 1,
                variantId: "var-bdg",
                branchId: "branch-bdg",
                variant: { id: "var-bdg", color: "Putih", size: "M", price: "100000" },
                branch: { id: "branch-bdg", name: "Cabang Bandung", city: "Bandung" },
                product: { id: "prod-bdg", name: "Kaos Lari Bandung" },
                image: null,
              },
            ],
          },
        };
      } else if (path.startsWith("/api/branches/")) {
        const branchId = path.split("/").pop();
        body = {
          success: true,
          data: {
            id: branchId,
            name: branchId === "branch-jkt" ? "Cabang Jakarta" : "Cabang Bandung",
            city: branchId === "branch-jkt" ? "Jakarta" : "Bandung",
            address: "Jl. Raya No. 1",
            operatingHours: {
              monday: { open: "09:00", close: "21:00" },
              tuesday: { open: "09:00", close: "21:00" },
              wednesday: { open: "09:00", close: "21:00" },
              thursday: { open: "09:00", close: "21:00" },
              friday: { open: "09:00", close: "21:00" },
              saturday: { open: "09:00", close: "21:00" },
              sunday: { open: "09:00", close: "21:00" },
            },
          },
        };
      } else if (path === "/api/addresses") {
        body = {
          success: true,
          data: [
            {
              id: "addr-1",
              recipientName: "Budi",
              phone: "081234567890",
              fullAddress: "Jl. Sudirman No. 10",
              provinceId: "31",
              province: "DKI Jakarta",
              cityId: "3171",
              city: "Jakarta Selatan",
              districtId: "317101",
              district: "Setiabudi",
              areaId: "31710101",
              area: "Karet",
              postalCode: "12920",
              isDefault: true,
            },
          ],
        };
      } else if (path === "/api/checkout/delivery-quote") {
        body = {
          success: true,
          data: {
            services: [
              {
                courierId: 13,
                serviceId: 1327,
                name: "JNE REG",
                shippingCost: 20000,
                serviceCategoryId: 1,
                validEta: { from: "2", to: "3" },
                originFingerprint: "a".repeat(64),
                pricing: {
                  subtotal: "100000",
                  discount: "0",
                  taxableBase: "100000",
                  shippingCost: "20000",
                  serviceFee: "0",
                  ppnRatePercent: "0",
                  ppnAmount: "0",
                  total: "120000",
                },
              },
            ],
          },
        };
      } else if (path === "/api/checkout/validate-step-2") {
        body = { success: true };
      } else if (path === "/api/discounts/available") {
        promoPayloads.push(route.request().postDataJSON() as Record<string, unknown>);
        body = {
          success: true,
          data: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1, selectedOffer: null, selectedOfferUnavailable: false,
            items: [{ offerId: "offer-1", name: "Promo gabungan", benefitAmount: "25000", benefitKind: "fixed_goods", rate: null, capAmount: null, minSubtotal: "250000", endsAt: null, eligible: true, reason: null, reasonMessage: null, estimatedSavings: "25000", estimatedTotal: "295000", recommended: true }] },
        };
      } else if (path === "/api/checkout/place-order") {
        status = 409;
        body = { success: false, code: "CHECKOUT_STOCK_ADJUSTED", error: "Stok berubah. Periksa kembali pesanan.", adjustments: [{ cartItemId: "item-bdg", productName: "Kaos Lari Bandung", requestedQuantity: 2, availableQuantity: 1, branchId: "branch-bdg", branchName: "Cabang Bandung" }] };
      } else if (path === "/api/checkout/preview") {
        previewPayloads.push(route.request().postDataJSON() as Record<string, unknown>);
        body = {
          success: true,
          data: {
            pricing: {
              subtotal: "300000",
              discount: "0",
              taxableBase: "300000",
              shippingBeforeSubsidy: "20000",
              shippingSubsidy: "0",
              shippingCost: "20000",
              serviceFee: "0",
              ppnRatePercent: "0",
              ppnAmount: "0",
              total: "320000",
            },
            promo: { kind: "none" },
            reviewToken: "token.sig",
            expiresAt: "2045-01-01T00:00:00Z",
            contextFingerprint: "b".repeat(64),
          },
        };
      }

      await route.fulfill({ status, json: body });
    });

    await page.addInitScript(() => {
      sessionStorage.setItem(
        "checkoutSelectedItemIds",
        JSON.stringify(["item-jkt", "item-bdg"])
      );
    });

    await page.goto("/checkout");
    await expect(page.getByText("Cabang Jakarta · Jakarta")).toBeVisible();
    await expect(page.getByText("Cabang Bandung · Bandung")).toBeVisible();

    // Blok alamat bersama belum muncul saat semua cabang masih Pickup
    await expect(
      page.getByRole("region", { name: "Alamat Pengiriman Bersama" })
    ).toBeHidden();

    // Set Cabang Bandung ke Kirim ke alamat -> blok alamat bersama muncul di atas
    const bandungCard = page.getByRole("region", { name: "Pengiriman Cabang Bandung" });
    await bandungCard.getByRole("button", { name: /Kirim ke alamat/i }).click();
    await expect(
      page.getByRole("region", { name: "Alamat Pengiriman Bersama" })
    ).toBeVisible();

    // Pilih kurir untuk Cabang Bandung
    await bandungCard.getByRole("radio", { name: /JNE REG/i }).click();

    // Set tanggal & jam pickup untuk Cabang Jakarta
    const jakartaCard = page.getByRole("region", { name: "Pengiriman Cabang Jakarta" });
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().split("T")[0];
    await jakartaCard.locator("#pickupDate-branch-jkt").fill(tomorrow);
    await jakartaCard.locator("#pickupTime-branch-jkt").click();
    await page.getByRole("option", { name: "10:00" }).click();

    await page.getByRole("button", { name: /Lanjut ke Pembayaran/i }).click();

    await expect(page.getByText("Ringkasan Pesanan per Cabang")).toBeVisible();
    await expect(page.getByText("Rp 320.000").last()).toBeVisible();
    expect(previewPayloads).toHaveLength(1);
    await page.getByRole("button", { name: "Pilih promo", exact: true }).click();
    const promoDialog = page.getByRole("dialog");
    await expect(promoDialog.getByText("Promo gabungan")).toBeVisible();
    expect(promoPayloads.some((payload) =>
      JSON.stringify(payload.selectedItemIds) === JSON.stringify(["item-jkt", "item-bdg"]) &&
      payload.fulfillmentMethod === "delivery" && payload.shippingBeforeSubsidy === "20000"
    )).toBe(true);
    await page.keyboard.press("Escape");
    await page.locator("#checkout-confirm").check();
    await page.getByRole("button", { name: /Bayar Sekarang/i }).click();
    await expect(page.getByText("Stok berubah. Periksa kembali pesanan.")).toBeVisible();
    await expect(bandungCard.getByRole("radio", { name: /JNE REG/i })).not.toBeChecked();
    await expect(page.getByRole("button", { name: /Lanjut ke Pembayaran/i })).toBeDisabled();
    await assertNoHorizontalOverflow(page);
  });
});

test.describe("Multi-branch post-checkout (/checkout/result, /account, /account/orders/[id])", () => {
  const groupDetailPayload = {
    id: "group-1",
    orderGroupId: "group-1",
    isOrderGroup: true,
    userId: "client",
    status: "processing",
    paymentStatus: "paid",
    paymentMethod: "qris",
    paymentFailureReason: null,
    fulfillmentBlockedReason: null,
    contactPhone: "081234567890",
    contactEmail: "test@example.invalid",
    subtotal: "300000",
    shippingCost: "20000",
    discount: "0",
    serviceFee: "0",
    ppnRate: "0",
    ppnAmount: "0",
    total: "320000",
    createdAt: "2026-12-07T10:00:00Z",
    snapRedirectUrl: null,
    paymentRecovery: null,
    promo: null,
    fulfillmentMethod: "pickup",
    deliverySnapshot: null,
    pickupCode: "PKP-JKT-1",
    pickupDate: "2040-01-03",
    pickupTime: "10:00",
    branch: {
      id: "branch-jkt",
      name: "Cabang Jakarta",
      address: "Jl. Sudirman",
      city: "Jakarta",
      operatingHours: {},
    },
    items: [],
    shipment: null,
    branches: [
      {
        orderId: "ord-jkt",
        branchId: "branch-jkt",
        branch: {
          id: "branch-jkt",
          name: "Cabang Jakarta",
          address: "Jl. Sudirman",
          city: "Jakarta",
          operatingHours: {},
        },
        status: "ready_for_pickup",
        fulfillmentMethod: "pickup",
        fulfillmentBlockedReason: null,
        pickupCode: "PKP-JKT-1",
        pickupDate: "2040-01-03",
        pickupTime: "10:00",
        subtotal: "200000",
        shippingCost: "0",
        discount: "0",
        total: "200000",
        deliverySnapshot: null,
        items: [
          {
            id: "oi-jkt",
            orderId: "ord-jkt",
            variantId: "var-jkt",
            productName: "Sepatu Lari Jakarta",
            variantInfo: "Hitam / 42",
            price: "200000",
            quantity: 1,
            createdAt: "2026-12-07T10:00:00Z",
            productId: "prod-jkt",
            imageUrl: null,
            slug: "sepatu-lari-jakarta",
          },
        ],
        shipment: null,
      },
      {
        orderId: "ord-bdg",
        branchId: "branch-bdg",
        branch: {
          id: "branch-bdg",
          name: "Cabang Bandung",
          address: "Jl. Asia Afrika",
          city: "Bandung",
          operatingHours: {},
        },
        status: "processing",
        fulfillmentMethod: "delivery",
        fulfillmentBlockedReason: null,
        pickupCode: null,
        pickupDate: null,
        pickupTime: null,
        subtotal: "100000",
        shippingCost: "20000",
        discount: "0",
        total: "120000",
        deliverySnapshot: {
          address: {
            recipientName: "Customer",
            phone: "081234567890",
            fullAddress: "Jl. Merdeka No. 1",
            provinceId: "1",
            province: "Jawa Barat",
            cityId: "2",
            city: "Bandung",
            districtId: "3",
            district: "Sumur Bandung",
            areaId: "4",
            area: "Braga",
            postalCode: "40111",
          },
          origin: {
            branchId: "branch-bdg",
            name: "Cabang Bandung",
            phone: "022123456",
            address: "Jl. Asia Afrika",
            zipcode: "40111",
            areaId: "4",
          },
          parcel: { weight: 500, items: [] },
          service: {
            courierId: 1,
            serviceId: 1,
            name: "JNE REG",
            shippingCost: 20000,
          },
          pricing: {
            subtotal: "100000",
            discount: "0",
            taxableBase: "120000",
            shippingCost: "20000",
            serviceFee: "0",
            ppnRatePercent: "0",
            ppnAmount: "0",
            total: "120000",
          },
        },
        items: [
          {
            id: "oi-bdg",
            orderId: "ord-bdg",
            variantId: "var-bdg",
            productName: "Kaos Lari Bandung",
            variantInfo: "Putih / M",
            price: "100000",
            quantity: 1,
            createdAt: "2026-12-07T10:00:00Z",
            productId: "prod-bdg",
            imageUrl: null,
            slug: "kaos-lari-bandung",
          },
        ],
        shipment: {
          awb: "AWB-BDG-999",
          trackingUrl: "https://track.example.invalid/AWB-BDG-999",
          latestStatus: "BOOKED",
          delivered: false,
          deliveredAt: null,
          podUrl: null,
          timeline: [],
        },
      },
    ],
  };

  test("/checkout/result menampilkan paid-blocked saat sebagian cabang tertahan verifikasi", async ({
    page,
  }) => {
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: TEST_USERS.store,
    });
    expect(signIn.ok()).toBe(true);

    await page.route("**/api/orders/group-1", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            ...groupDetailPayload,
            status: "paid_blocked",
            fulfillmentBlockedReason: "JUBELIO_SETTLEMENT_AMBIGUOUS",
            branches: groupDetailPayload.branches.map((b, idx) =>
              idx === 1
                ? { ...b, fulfillmentBlockedReason: "JUBELIO_SETTLEMENT_AMBIGUOUS" }
                : b
            ),
          },
        },
      })
    );

    await page.goto("/checkout/result?order_id=group-1");
    await expect(
      page.getByText("Pembayaran diterima, sebagian pesanan sedang diverifikasi")
    ).toBeVisible();
    await expect(
      page.getByText("Pembayaran sudah tercatat. Tidak perlu membayar ulang.")
    ).toBeVisible();
  });

  test("/account?tab=orders menampilkan 1 kartu Order Group dan /account/orders/[id] menampilkan kartu pemenuhan per cabang", async ({
    page,
  }) => {
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: TEST_USERS.store,
    });
    expect(signIn.ok()).toBe(true);

    await page.route("**/api/orders", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: [
            {
              id: "group-1",
              orderGroupId: "group-1",
              isOrderGroup: true,
              userId: "client",
              status: "processing",
              paymentMethod: "qris",
              paymentStatus: "paid",
              subtotal: "300000",
              shippingCost: "20000",
              discount: "0",
              serviceFee: "0",
              total: "320000",
              createdAt: "2026-12-07T10:00:00Z",
              branches: [
                {
                  orderId: "ord-jkt",
                  branchId: "branch-jkt",
                  branchName: "Cabang Jakarta",
                  city: "Jakarta",
                  status: "ready_for_pickup",
                  fulfillmentMethod: "pickup",
                  fulfillmentBlockedReason: null,
                  itemCount: 1,
                  total: "200000",
                },
                {
                  orderId: "ord-bdg",
                  branchId: "branch-bdg",
                  branchName: "Cabang Bandung",
                  city: "Bandung",
                  status: "processing",
                  fulfillmentMethod: "delivery",
                  fulfillmentBlockedReason: null,
                  itemCount: 1,
                  total: "120000",
                },
              ],
              items: [],
            },
          ],
        },
      })
    );
    await page.route("**/api/orders/group-1", (route) =>
      route.fulfill({ json: { success: true, data: groupDetailPayload } })
    );

    await page.goto("/account?tab=orders");
    const jakartaSection = page.getByRole("region", { name: "Cabang Cabang Jakarta" });
    await expect(jakartaSection.getByText("Cabang Jakarta", { exact: true })).toBeVisible();
    await expect(jakartaSection.getByText("1 barang", { exact: true })).toBeVisible();
    const bandungSection = page.getByRole("region", { name: "Cabang Cabang Bandung" });
    await expect(bandungSection.getByText("Cabang Bandung", { exact: true })).toBeVisible();
    await expect(bandungSection.getByText("1 barang", { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "Lihat Detail", exact: true }).click();

    await expect(page).toHaveURL(/\/account\/orders\/group-1$/);
    await expect(page.getByText("PKP-JKT-1")).toBeVisible();
    await expect(page.getByText("AWB-BDG-999")).toBeVisible();
    await expect(page.getByText("Rp 320.000").last()).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});

test.describe("Multi-branch Target Voucher (F6)", () => {
  test("AC6/AC9/AC12: promo brand lintas cabang 15k/25k/0, Lihat target, invalidasi memblokir bayar & 3 viewport", async ({
    page,
  }) => {
    if (process.env.E2E_PROVIDER_MOCKS !== "true") {
      throw new Error("Multi-branch checkout mock requires E2E_PROVIDER_MOCKS=true");
    }
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: TEST_USERS.store,
    });
    expect(signIn.ok()).toBe(true);

    const previewPayloads: Array<Record<string, unknown>> = [];

    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      let status = 200;
      let body: unknown = { success: true, data: [] };

      if (path === "/api/auth/get-session") {
        body = {
          user: {
            id: "client",
            name: "Customer",
            email: "test@example.invalid",
            phone: "081234567890",
            onboardingCompleted: true,
          },
          session: { id: "session", expiresAt: "2045-01-01T00:00:00Z" },
        };
      } else if (path === "/api/cart") {
        body = {
          success: true,
          data: {
            id: "cart-f6",
            itemCount: 3,
            subtotal: 500000,
            ppnRatePercent: 0,
            pricingContractVersion: 1,
            items: [
              {
                id: "item-jkt-adi",
                quantity: 1,
                variantId: "var-jkt-adi",
                branchId: "branch-jkt",
                variant: { id: "var-jkt-adi", color: "Hitam", size: "42", price: "150000" },
                branch: { id: "branch-jkt", name: "Cabang Jakarta", city: "Jakarta" },
                product: { id: "prod-adi-1", name: "Adidas Runner Jakarta" },
                image: null,
              },
              {
                id: "item-bdg-adi",
                quantity: 1,
                variantId: "var-bdg-adi",
                branchId: "branch-bdg",
                variant: { id: "var-bdg-adi", color: "Putih", size: "43", price: "250000" },
                branch: { id: "branch-bdg", name: "Cabang Bandung", city: "Bandung" },
                product: { id: "prod-adi-2", name: "Adidas Ultraboost Bandung" },
                image: null,
              },
              {
                id: "item-bdg-nke",
                quantity: 1,
                variantId: "var-bdg-nke",
                branchId: "branch-bdg",
                variant: { id: "var-bdg-nke", color: "Biru", size: "M", price: "100000" },
                branch: { id: "branch-bdg", name: "Cabang Bandung", city: "Bandung" },
                product: { id: "prod-nke-1", name: "Nike Tee Bandung" },
                image: null,
              },
            ],
          },
        };
      } else if (path.startsWith("/api/branches/")) {
        const branchId = path.split("/").pop();
        body = {
          success: true,
          data: {
            id: branchId,
            name: branchId === "branch-jkt" ? "Cabang Jakarta" : "Cabang Bandung",
            city: branchId === "branch-jkt" ? "Jakarta" : "Bandung",
            address: "Jl. Raya No. 1",
            operatingHours: {
              monday: { open: "09:00", close: "21:00" },
              tuesday: { open: "09:00", close: "21:00" },
              wednesday: { open: "09:00", close: "21:00" },
              thursday: { open: "09:00", close: "21:00" },
              friday: { open: "09:00", close: "21:00" },
              saturday: { open: "09:00", close: "21:00" },
              sunday: { open: "09:00", close: "21:00" },
            },
          },
        };
      } else if (path === "/api/addresses") {
        body = { success: true, data: [] };
      } else if (path === "/api/checkout/validate-step-2") {
        body = { success: true };
      } else if (path === "/api/discounts/available") {
        body = {
          success: true,
          data: {
            page: 1,
            pageSize: 10,
            totalItems: 1,
            totalPages: 1,
            selectedOffer: null,
            selectedOfferUnavailable: false,
            items: [
              {
                offerId: "offer-adidas-10",
                name: "Promo Khusus Adidas 10%",
                benefitAmount: "40000",
                benefitKind: "percentage_goods",
                rate: "10",
                capAmount: null,
                minSubtotal: "300000",
                endsAt: null,
                eligible: true,
                reason: null,
                reasonMessage: null,
                estimatedSavings: "40000",
                estimatedTotal: "460000",
                recommended: true,
                goodsTarget: {
                  mode: "brands",
                  summaryLabel: "Khusus Adidas",
                  targetNames: ["Adidas"],
                },
              },
            ],
          },
        };
      } else if (path === "/api/checkout/preview") {
        const reqBody = route.request().postDataJSON() as Record<string, unknown>;
        previewPayloads.push(reqBody);
        const promoSelection = (reqBody.promoSelection ?? { kind: "none" }) as {
          kind?: string;
          offerId?: string;
        };
        const withPromo = promoSelection.kind === "public" && promoSelection.offerId === "offer-adidas-10";
        body = {
          success: true,
          data: {
            pricing: {
              subtotal: "500000",
              discount: withPromo ? "40000" : "0",
              taxableBase: withPromo ? "460000" : "500000",
              shippingBeforeSubsidy: "0",
              shippingSubsidy: "0",
              shippingCost: "0",
              serviceFee: "0",
              ppnRatePercent: "0",
              ppnAmount: "0",
              total: withPromo ? "460000" : "500000",
            },
            promo: withPromo
              ? {
                  kind: "public",
                  offerId: "offer-adidas-10",
                  name: "Promo Khusus Adidas 10%",
                  benefitAmount: "40000",
                }
              : { kind: "none" },
            reviewToken: withPromo ? "token-adidas.sig" : "token-none.sig",
            expiresAt: "2045-01-01T00:00:00Z",
            contextFingerprint: (withPromo ? "c" : "d").repeat(64),
          },
        };
      } else if (path === "/api/checkout/place-order") {
        status = 409;
        body = {
          success: false,
          code: "PROMO_INELIGIBLE",
          error: "Promo ini hanya berlaku untuk Adidas.",
        };
      }

      await route.fulfill({ status, json: body });
    });

    await page.addInitScript(() => {
      sessionStorage.setItem(
        "checkoutSelectedItemIds",
        JSON.stringify(["item-jkt-adi", "item-bdg-adi", "item-bdg-nke"])
      );
    });

    await page.goto("/checkout");
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().split("T")[0];

    const jakartaCard = page.getByRole("region", { name: "Pengiriman Cabang Jakarta" });
    await jakartaCard.locator("#pickupDate-branch-jkt").fill(tomorrow);
    await jakartaCard.locator("#pickupTime-branch-jkt").click();
    await page.getByRole("option", { name: "10:00" }).click();

    const bandungCard = page.getByRole("region", { name: "Pengiriman Cabang Bandung" });
    await bandungCard.locator("#pickupDate-branch-bdg").fill(tomorrow);
    await bandungCard.locator("#pickupTime-branch-bdg").click();
    await page.getByRole("option", { name: "10:00" }).click();

    await page.getByRole("button", { name: /Lanjut ke Pembayaran/i }).click();
    await expect(page.getByText("Rp 500.000").last()).toBeVisible();

    // Open promo picker, inspect target detail, return, and apply
    await page.getByRole("button", { name: "Pilih promo", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Pilih promo", exact: true });
    await expect(dialog.getByText("Khusus Adidas", { exact: true })).toBeVisible();
    const detailBtn = dialog.getByRole("button", {
      name: "Lihat target Promo Khusus Adidas 10%",
    });
    await detailBtn.click();
    const targetDialog = page.getByRole("dialog", {
      name: "Promo Khusus Adidas 10%",
      exact: true,
    });
    await expect(targetDialog).toBeVisible();
    await expect(
      targetDialog
        .getByRole("region", { name: "Daftar target promo" })
        .getByText("Adidas", { exact: true })
    ).toBeVisible();
    await targetDialog.getByRole("button", { name: "Kembali", exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(detailBtn).toBeFocused();

    await dialog.getByRole("radio", { name: /Promo Khusus Adidas 10%/ }).check();
    await dialog.getByRole("button", { name: "Gunakan promo", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // Combined net total reflects 40.000 discount (15k JKT + 25k BDG, 0 Nike)
    const promoRegion = page.getByRole("region", { name: "Promo" });
    await expect(promoRegion.getByText("Promo Khusus Adidas 10%", { exact: true })).toBeVisible();
    await expect(page.getByText("Rp 460.000").last()).toBeVisible();
    expect(previewPayloads.length).toBeGreaterThanOrEqual(2);

    // Trigger place-order -> server invalidates promo -> payment disabled until explicit recovery
    await page.locator("#checkout-confirm").check();
    await page.getByRole("button", { name: /Bayar Sekarang/i }).click();
    await expect(
      promoRegion.getByText("Promo ini hanya berlaku untuk Adidas.", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Bayar Sekarang/i })).toBeDisabled();
    const continueWithoutPromoBtn = promoRegion.getByRole("button", {
      name: "Lanjut tanpa promo",
      exact: true,
    });
    await expect(continueWithoutPromoBtn).toBeVisible();

    // AC12 UX review instrumentation: invalidation multi branch terlihat di 3 viewport
    const originalViewport = page.viewportSize();
    for (const viewport of [
      { width: 360, height: 800 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      await continueWithoutPromoBtn.scrollIntoViewIfNeeded();
      const layout = await page.evaluate(() => ({
        pageFits: document.documentElement.scrollWidth <= window.innerWidth + 1,
        innerWidth: window.innerWidth,
      }));
      expect(
        layout.pageFits,
        `Multi-branch checkout overflow pada ${viewport.width}x${viewport.height}`
      ).toBe(true);
      const regionBox = await promoRegion.boundingBox();
      expect(
        regionBox,
        `Promo region box pada ${viewport.width}x${viewport.height}`
      ).not.toBeNull();
      expect(regionBox!.x).toBeGreaterThanOrEqual(-1);
      expect(regionBox!.x + regionBox!.width).toBeLessThanOrEqual(layout.innerWidth + 1);
      const ctaBox = await continueWithoutPromoBtn.boundingBox();
      expect(
        ctaBox,
        `Lanjut tanpa promo CTA box pada ${viewport.width}x${viewport.height}`
      ).not.toBeNull();
      expect(ctaBox!.x).toBeGreaterThanOrEqual(-1);
      expect(ctaBox!.x + ctaBox!.width).toBeLessThanOrEqual(layout.innerWidth + 1);
      await page.screenshot({
        path: test.info().outputPath(`ux-${viewport.width}.png`),
      });
    }
    if (originalViewport) {
      await page.setViewportSize(originalViewport);
    }
  });
});
