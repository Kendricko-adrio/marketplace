import { describe, expect, it } from "vitest";
import { buildPricingSnapshot } from "@marketplace/db/src/versioned-pricing";
import type { PricingSnapshotPayloadProviderV2 } from "@marketplace/db/src/schema/orders";
import {
  ORDER_EXPORT_COLUMN_COUNT,
  createOrderExportMapperState,
  mapOrderExportRow,
  type OrderExportItemInput,
} from "./order-export-mapper";

function buildV1SnapshotWithGoodsDiscount(input: {
  fulfillmentMethod: "pickup" | "delivery";
  lines: Array<{
    variantId: string;
    quantity: number;
    sourceUnitPrice: string;
    effectiveUnitPrice: string;
    goodsDiscountAmount: string;
    markdownRevisionId?: string | null;
  }>;
  shippingBeforeSubsidy?: string;
  shippingSubsidy?: string;
  ppnRatePercent?: string;
}): PricingSnapshotPayloadProviderV2 {
  const base = buildPricingSnapshot({
    fulfillmentMethod: input.fulfillmentMethod,
    ppnRatePercent: input.ppnRatePercent ?? "0",
    shippingBeforeSubsidy: input.shippingBeforeSubsidy ?? "0",
    lines: input.lines.map((l) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      sourceUnitPrice: l.sourceUnitPrice,
      effectiveUnitPrice: l.effectiveUnitPrice,
      markdownRevisionId: l.markdownRevisionId ?? null,
    })),
  }) as PricingSnapshotPayloadProviderV2;

  const shippingSubsidy = BigInt(input.shippingSubsidy ?? "0");
  const shippingBeforeSubsidy = BigInt(base.shippingBeforeSubsidy);
  const shippingCost = shippingBeforeSubsidy - shippingSubsidy;

  let totalGoodsDiscount = BigInt(0);
  let totalNetGoods = BigInt(0);
  const lines = base.lines.map((line, idx) => {
    const goodsDiscount = BigInt(input.lines[idx].goodsDiscountAmount);
    const effectiveLine = BigInt(line.sourceLineAmount) - BigInt(line.markdownAmount);
    const netLine = effectiveLine - goodsDiscount;
    totalGoodsDiscount += goodsDiscount;
    totalNetGoods += netLine;
    return {
      ...line,
      goodsDiscountAmount: goodsDiscount.toString(),
      netLineAmount: netLine.toString(),
    };
  });

  const ppnRateScaled = BigInt(Math.round(Number(input.ppnRatePercent ?? "0") * 1_000_000));
  const ppnAmount =
    ppnRateScaled === BigInt(0)
      ? BigInt(0)
      : (totalNetGoods * ppnRateScaled + BigInt(99_999_999)) / BigInt(100_000_000);
  const total = totalNetGoods + ppnAmount + shippingCost;

  return {
    ...base,
    goodsDiscount: totalGoodsDiscount.toString(),
    netGoods: totalNetGoods.toString(),
    shippingSubsidy: shippingSubsidy.toString(),
    shippingCost: shippingCost.toString(),
    merchantFunding: shippingSubsidy.toString(),
    taxableBase: totalNetGoods.toString(),
    ppnAmount: ppnAmount.toString(),
    total: total.toString(),
    expectedProviderPayable: (totalNetGoods + shippingCost).toString(),
    lines,
  };
}

describe("order-export-mapper", () => {
  it("maps grouped orders (spec G1) with 39 columns, once-per-order/group amounts, and Lengkap coverage", () => {
    const jakartaSnap = buildV1SnapshotWithGoodsDiscount({
      fulfillmentMethod: "pickup",
      lines: [
        {
          variantId: "var-kaus",
          quantity: 2,
          sourceUnitPrice: "100000",
          effectiveUnitPrice: "100000",
          goodsDiscountAmount: "0",
        },
        {
          variantId: "var-celana",
          quantity: 1,
          sourceUnitPrice: "100000",
          effectiveUnitPrice: "100000",
          goodsDiscountAmount: "0",
        },
      ],
    });
    const bandungSnap = buildV1SnapshotWithGoodsDiscount({
      fulfillmentMethod: "pickup",
      lines: [
        {
          variantId: "var-sepatu",
          quantity: 1,
          sourceUnitPrice: "200000",
          effectiveUnitPrice: "200000",
          goodsDiscountAmount: "0",
        },
      ],
    });

    const createdAtA = new Date("2026-12-13T16:50:00.000Z");
    const createdAtB = new Date("2026-12-13T16:45:00.000Z");
    const paidAt = new Date("2026-12-13T17:10:00.000Z");

    const group = {
      id: "GRP-001",
      total: "500000.00",
      paymentMethod: "qris",
      includedOrderCount: 2,
      totalOrderCount: 2,
    };

    const orderA = {
      id: "001-JKT",
      orderGroupId: "GRP-001",
      createdAt: createdAtA,
      branchName: "Jakarta",
      status: "processing",
      paymentStatus: "paid",
      paymentMethod: "qris",
      paidAt,
      fulfillmentMethod: "pickup",
      shippingCarrier: null,
      deliveryServiceName: null,
      pricingContractVersion: 1,
      pricingEngineVersion: 1,
      providerContractVersion: 2,
      pricingSnapshot: jakartaSnap,
      subtotal: "300000.00",
      discount: "0.00",
      shippingCost: "0.00",
      serviceFee: "0.00",
      ppnRate: "0.000000",
      ppnAmount: "0.00",
      total: "300000.00",
      sourceGoodsSubtotal: "300000.00",
      markdownTotal: "0.00",
      netGoods: "300000.00",
      shippingBeforeSubsidy: "0.00",
      shippingSubsidy: "0.00",
      hasLegacyVoucherId: false,
    };

    const orderB = {
      ...orderA,
      id: "002-BDG",
      createdAt: createdAtB,
      branchName: "Bandung",
      pricingSnapshot: bandungSnap,
      subtotal: "200000.00",
      total: "200000.00",
      sourceGoodsSubtotal: "200000.00",
      netGoods: "200000.00",
    };

    const state = createOrderExportMapperState();
    const row1 = mapOrderExportRow(
      {
        order: orderA,
        group,
        item: {
          id: "item-1",
          variantId: "var-kaus",
          productName: "Kaus",
          variantInfo: "Hitam / L",
          quantity: 2,
          price: "100000.00",
          pricingContractVersion: 1,
          sourceUnitPrice: "100000.00",
          markdownAmount: "0.00",
          goodsDiscountAmount: "0.00",
          netLineAmount: "200000.00",
          allocatedGoodsDiscount: null,
        },
        goodsPromo: null,
        shippingPromo: null,
      },
      state
    );
    const row2 = mapOrderExportRow(
      {
        order: orderA,
        group,
        item: {
          id: "item-2",
          variantId: "var-celana",
          productName: "Celana",
          variantInfo: "Navy / M",
          quantity: 1,
          price: "100000.00",
          pricingContractVersion: 1,
          sourceUnitPrice: "100000.00",
          markdownAmount: "0.00",
          goodsDiscountAmount: "0.00",
          netLineAmount: "100000.00",
          allocatedGoodsDiscount: null,
        },
        goodsPromo: null,
        shippingPromo: null,
      },
      state
    );
    const row3 = mapOrderExportRow(
      {
        order: orderB,
        group,
        item: {
          id: "item-3",
          variantId: "var-sepatu",
          productName: "Sepatu",
          variantInfo: "Putih / 42",
          quantity: 1,
          price: "200000.00",
          pricingContractVersion: 1,
          sourceUnitPrice: "200000.00",
          markdownAmount: "0.00",
          goodsDiscountAmount: "0.00",
          netLineAmount: "200000.00",
          allocatedGoodsDiscount: null,
        },
        goodsPromo: null,
        shippingPromo: null,
      },
      state
    );

    expect(row1).toHaveLength(ORDER_EXPORT_COLUMN_COUNT);
    expect(row2).toHaveLength(39);
    expect(row3).toHaveLength(39);

    // Row 1: first row of order A AND first row of group G1
    expect(row1[0]).toBe("001-JKT");
    expect(row1[1]).toBe("2026-12-13T16:50:00.000Z");
    expect(row1[2]).toBe("Jakarta");
    expect(row1[3]).toBe("300000"); // Total Bayar Order
    expect(row1[4]).toBe("Lunas");
    expect(row1[5]).toBe("GRP-001");
    expect(row1[6]).toBe("500000"); // Total Bayar Grup
    expect(row1[7]).toBe("Lengkap");
    expect(row1[8]).toBe("Diproses");
    expect(row1[9]).toBe("Kaus");
    expect(row1[10]).toBe("Hitam / L");
    expect(row1[11]).toBe("2");
    expect(row1[15]).toBe("200000"); // Subtotal Item
    expect(row1[27]).toBe("Ambil di Toko");
    expect(row1[28]).toBeNull(); // Kurir not applicable for pickup
    expect(row1[29]).toBeNull(); // Layanan not applicable for pickup
    expect(row1[35]).toBe("qris");
    expect(row1[36]).toBe("2026-12-13T17:10:00.000Z");
    expect(row1[37]).toBe("item-1");
    expect(row1[38]).toBeNull();

    // Row 2: second item of order A — order & group amounts are null
    expect(row2[0]).toBe("001-JKT");
    expect(row2[3]).toBeNull();
    expect(row2[5]).toBe("GRP-001");
    expect(row2[6]).toBeNull();
    expect(row2[7]).toBe("Lengkap");
    expect(row2[22]).toBeNull(); // W Harga Normal Barang Order
    expect(row2[24]).toBeNull(); // Y Subtotal Order
    expect(row2[30]).toBeNull(); // AE Ongkir Asli
    expect(row2[33]).toBeNull(); // AH PPN

    // Row 3: order B in same group G1 — order amounts present, group total null
    expect(row3[0]).toBe("002-BDG");
    expect(row3[3]).toBe("200000");
    expect(row3[5]).toBe("GRP-001");
    expect(row3[6]).toBeNull();
    expect(row3[7]).toBe("Lengkap");

    // Independent SUM verification (AC5)
    const sumOrderTotals = [row1, row2, row3].reduce(
      (acc, r) => acc + (r[3] ? Number(r[3]) : 0),
      0
    );
    const sumGroupTotals = [row1, row2, row3].reduce(
      (acc, r) => acc + (r[6] ? Number(r[6]) : 0),
      0
    );
    expect(sumOrderTotals).toBe(500000);
    expect(sumGroupTotals).toBe(500000);
  });

  it("marks partial group coverage when only a subset of group orders passes filter", () => {
    const bandungSnap = buildV1SnapshotWithGoodsDiscount({
      fulfillmentMethod: "pickup",
      lines: [
        {
          variantId: "var-sepatu",
          quantity: 1,
          sourceUnitPrice: "200000",
          effectiveUnitPrice: "200000",
          goodsDiscountAmount: "0",
        },
      ],
    });
    const state = createOrderExportMapperState();
    const row = mapOrderExportRow(
      {
        order: {
          id: "002-BDG",
          orderGroupId: "GRP-001",
          createdAt: new Date("2026-12-13T16:45:00.000Z"),
          branchName: "Bandung",
          status: "completed",
          paymentStatus: "paid",
          paymentMethod: "bca_va",
          paidAt: null,
          fulfillmentMethod: "pickup",
          shippingCarrier: null,
          deliveryServiceName: null,
          pricingContractVersion: 1,
          pricingEngineVersion: 1,
          providerContractVersion: 2,
          pricingSnapshot: bandungSnap,
          subtotal: "200000.00",
          discount: "0.00",
          shippingCost: "0.00",
          serviceFee: "0.00",
          ppnRate: "0.000000",
          ppnAmount: "0.00",
          total: "200000.00",
          sourceGoodsSubtotal: "200000.00",
          markdownTotal: "0.00",
          netGoods: "200000.00",
          shippingBeforeSubsidy: "0.00",
          shippingSubsidy: "0.00",
          hasLegacyVoucherId: false,
        },
        group: {
          id: "GRP-001",
          total: "500000.00",
          paymentMethod: "bca_va",
          includedOrderCount: 1,
          totalOrderCount: 2,
        },
        item: {
          id: "item-3",
          variantId: "var-sepatu",
          productName: "Sepatu",
          variantInfo: null,
          quantity: 1,
          price: "200000.00",
          pricingContractVersion: 1,
          sourceUnitPrice: "200000.00",
          markdownAmount: "0.00",
          goodsDiscountAmount: "0.00",
          netLineAmount: "200000.00",
          allocatedGoodsDiscount: null,
        },
        goodsPromo: null,
        shippingPromo: null,
      },
      state
    );

    expect(row[3]).toBe("200000");
    expect(row[6]).toBe("500000");
    expect(row[7]).toBe("Sebagian order grup masuk filter");
  });

  it("maps pricing control example Rp170.000 with Markdown, masked manual voucher, public shipping promo, and courier/service (AC6/AC7)", () => {
    const snap = buildV1SnapshotWithGoodsDiscount({
      fulfillmentMethod: "delivery",
      shippingBeforeSubsidy: "15000",
      shippingSubsidy: "5000",
      lines: [
        {
          variantId: "var-1",
          quantity: 2,
          sourceUnitPrice: "60000",
          effectiveUnitPrice: "50000",
          goodsDiscountAmount: "12000",
          markdownRevisionId: "md-rev-1",
        },
        {
          variantId: "var-2",
          quantity: 1,
          sourceUnitPrice: "80000",
          effectiveUnitPrice: "80000",
          goodsDiscountAmount: "8000",
        },
      ],
    });

    const baseInput: Omit<OrderExportItemInput, "item"> = {
      order: {
        id: "ORD-170K",
        orderGroupId: null,
        createdAt: new Date("2026-12-13T10:00:00.000Z"),
        branchName: "Surabaya",
        status: "processing",
        paymentStatus: "paid",
        paymentMethod: "gopay",
        paidAt: new Date("2026-12-13T10:05:00.000Z"),
        fulfillmentMethod: "delivery",
        shippingCarrier: "JNE",
        deliveryServiceName: "JNE REG",
        pricingContractVersion: 1,
        pricingEngineVersion: 1,
        providerContractVersion: 2,
        pricingSnapshot: snap,
        subtotal: "180000.00",
        discount: "20000.00",
        shippingCost: "10000.00",
        serviceFee: "0.00",
        ppnRate: "0.000000",
        ppnAmount: "0.00",
        total: "170000.00",
        sourceGoodsSubtotal: "200000.00",
        markdownTotal: "20000.00",
        netGoods: "160000.00",
        shippingBeforeSubsidy: "15000.00",
        shippingSubsidy: "5000.00",
        hasLegacyVoucherId: false,
      },
      group: null,
      goodsPromo: {
        activationKind: "manual_only",
        canonicalCode: "HEMAT17AGUSTUS",
        codeId: "code-goods-1",
        offerId: "offer-goods-1",
        offerName: "Diskon Merdeka",
      },
      shippingPromo: {
        activationKind: "public",
        canonicalCode: null,
        codeId: null,
        offerId: "offer-ship-1",
        offerName: "Gratis Ongkir",
      },
    };

    const state = createOrderExportMapperState();
    const row1 = mapOrderExportRow(
      {
        ...baseInput,
        item: {
          id: "item-a",
          variantId: "var-1",
          productName: "Jersey",
          variantInfo: "Merah / M",
          quantity: 2,
          price: "50000.00",
          pricingContractVersion: 1,
          sourceUnitPrice: "60000.00",
          markdownAmount: "20000.00",
          goodsDiscountAmount: "12000.00",
          netLineAmount: "88000.00",
          allocatedGoodsDiscount: "12000.00",
        },
      },
      state
    );
    const row2 = mapOrderExportRow(
      {
        ...baseInput,
        item: {
          id: "item-b",
          variantId: "var-2",
          productName: "Kaos Kaki",
          variantInfo: "Putih",
          quantity: 1,
          price: "80000.00",
          pricingContractVersion: 1,
          sourceUnitPrice: "80000.00",
          markdownAmount: "0.00",
          goodsDiscountAmount: "8000.00",
          netLineAmount: "72000.00",
          allocatedGoodsDiscount: "8000.00",
        },
      },
      state
    );

    // Ungrouped: F, G, H are null
    expect(row1[5]).toBeNull();
    expect(row1[6]).toBeNull();
    expect(row1[7]).toBeNull();

    // Item 1 pricing (M..R)
    expect(row1[12]).toBe("60000"); // Harga Normal Satuan
    expect(row1[13]).toBe("20000"); // Markdown Item (whole line!)
    expect(row1[14]).toBe("50000"); // Harga Satuan Setelah Markdown
    expect(row1[15]).toBe("100000"); // Subtotal Item
    expect(row1[16]).toBe("12000"); // Alokasi Voucher Barang Item
    expect(row1[17]).toBe("88000"); // Nilai Bersih Item

    // Voucher columns (S..V): masked code, NEVER literal!
    expect(row1[18]).toBe("HE••••••••••US");
    expect(row1[18]).not.toContain("HEMAT17AGUSTUS");
    expect(row1[19]).toBe("code-goods-1");
    expect(row1[20]).toBe("Promo publik");
    expect(row1[21]).toBeNull();

    // Repeated promo identity on row 2
    expect(row2[18]).toBe("HE••••••••••US");
    expect(row2[19]).toBe("code-goods-1");
    expect(row2[20]).toBe("Promo publik");
    expect(row2[21]).toBeNull();

    // Order-level pricing on row 1 (W..AA, AB..AI)
    expect(row1[3]).toBe("170000");
    expect(row1[22]).toBe("200000");
    expect(row1[23]).toBe("20000");
    expect(row1[24]).toBe("180000");
    expect(row1[25]).toBe("20000");
    expect(row1[26]).toBe("160000");
    expect(row1[27]).toBe("Pengiriman");
    expect(row1[28]).toBe("JNE");
    expect(row1[29]).toBe("JNE REG");
    expect(row1[30]).toBe("15000");
    expect(row1[31]).toBe("5000");
    expect(row1[32]).toBe("10000");
    expect(row1[33]).toBe("0");
    expect(row1[34]).toBe("0");
    expect(row1[38]).toContain("Promo ongkir: Gratis Ongkir (offer-ship-1)");
    expect(row1.join("|")).not.toContain("HEMAT17AGUSTUS");
  });

  it("handles legacy v0 cancelled-after-paid order with null historical fields and explicit notes (AC8)", () => {
    const state = createOrderExportMapperState();
    const row = mapOrderExportRow(
      {
        order: {
          id: "ORD-LEGACY-1",
          orderGroupId: null,
          createdAt: new Date("2025-11-01T08:00:00.000Z"),
          branchName: "Medan",
          status: "cancelled",
          paymentStatus: "paid",
          paymentMethod: null,
          paidAt: null,
          fulfillmentMethod: "delivery",
          shippingCarrier: null,
          deliveryServiceName: null,
          pricingContractVersion: 0,
          pricingEngineVersion: 0,
          providerContractVersion: 0,
          pricingSnapshot: null,
          subtotal: "150000.00",
          discount: "10000.00",
          shippingCost: "12000.00",
          serviceFee: "2500.00",
          ppnRate: "11.000000",
          ppnAmount: "15400.00",
          total: "169900.00",
          sourceGoodsSubtotal: null,
          markdownTotal: null,
          netGoods: null,
          shippingBeforeSubsidy: null,
          shippingSubsidy: null,
          hasLegacyVoucherId: true,
        },
        group: null,
        item: {
          id: "item-leg-1",
          variantId: "var-leg-1",
          productName: "Raket Legacy",
          variantInfo: "Biru",
          quantity: 1,
          price: "150000.00",
          pricingContractVersion: 0,
          sourceUnitPrice: null,
          markdownAmount: null,
          goodsDiscountAmount: null,
          netLineAmount: null,
          allocatedGoodsDiscount: null,
        },
        goodsPromo: null,
        shippingPromo: null,
      },
      state
    );

    expect(row[4]).toBe("Lunas");
    expect(row[8]).toBe("Dibatalkan");
    expect(row[12]).toBeNull(); // Harga normal tidak terekam (NOT "0")
    expect(row[13]).toBeNull(); // Markdown tidak terekam
    expect(row[14]).toBe("150000");
    expect(row[15]).toBe("150000");
    expect(row[16]).toBeNull(); // Alokasi voucher barang item tidak terekam
    expect(row[17]).toBeNull(); // Nilai bersih item tidak terekam
    expect(row[22]).toBeNull(); // Harga normal order tidak terekam
    expect(row[23]).toBeNull(); // Markdown order tidak terekam
    expect(row[24]).toBe("150000");
    expect(row[25]).toBe("10000");
    expect(row[26]).toBe("140000");
    expect(row[30]).toBeNull(); // Ongkir asli tidak terekam
    expect(row[31]).toBeNull(); // Subsidi ongkir tidak terekam
    expect(row[32]).toBe("12000");
    expect(row[33]).toBe("15400");
    expect(row[34]).toBe("2500");
    expect(row[36]).toBeNull(); // Tanggal Pembayaran kosong karena tidak ada bukti waktu valid
    expect(row[38]).toContain("Harga normal tidak terekam");
    expect(row[38]).toContain("Markdown tidak terekam");
    expect(row[38]).toContain("Voucher legacy tidak memiliki kode tersamar");
    expect(row[38]).toContain("Tanggal pembayaran tidak terekam");
  });

  it("fails closed when a v1 pricing snapshot is corrupt or disagrees with item allocation", () => {
    const state = createOrderExportMapperState();
    expect(() =>
      mapOrderExportRow(
        {
          order: {
            id: "ORD-CORRUPT",
            orderGroupId: null,
            createdAt: new Date("2026-12-13T10:00:00.000Z"),
            branchName: "Jakarta",
            status: "processing",
            paymentStatus: "paid",
            paymentMethod: "qris",
            paidAt: null,
            fulfillmentMethod: "pickup",
            shippingCarrier: null,
            deliveryServiceName: null,
            pricingContractVersion: 1,
            pricingEngineVersion: 1,
            providerContractVersion: 2,
            pricingSnapshot: { broken: true },
            subtotal: "100000.00",
            discount: "0.00",
            shippingCost: "0.00",
            serviceFee: "0.00",
            ppnRate: "0.000000",
            ppnAmount: "0.00",
            total: "100000.00",
            sourceGoodsSubtotal: "100000.00",
            markdownTotal: "0.00",
            netGoods: "100000.00",
            shippingBeforeSubsidy: "0.00",
            shippingSubsidy: "0.00",
            hasLegacyVoucherId: false,
          },
          group: null,
          item: {
            id: "item-c",
            variantId: "var-c",
            productName: "Produk",
            variantInfo: null,
            quantity: 1,
            price: "100000.00",
            pricingContractVersion: 1,
            sourceUnitPrice: "100000.00",
            markdownAmount: "0.00",
            goodsDiscountAmount: "0.00",
            netLineAmount: "100000.00",
            allocatedGoodsDiscount: null,
          },
          goodsPromo: null,
          shippingPromo: null,
        },
        state
      )
    ).toThrow();
  });
});
