import { describe, expect, it } from "vitest";
import {
  ALL_GOODS_TARGET,
  areGoodsTargetsEqual,
  buildRevisionGoodsTarget,
  describeTargetMismatchMessage,
  formatGoodsTargetSummary,
  normalizeGoodsTarget,
  parseRevisionGoodsTarget,
  resolveGoodsTarget,
  type GoodsTarget,
  type TargetLine,
} from "./discount-target";

const line = (overrides: Partial<TargetLine> & Pick<TargetLine, "lineKey" | "effectiveLineAmount">): TargetLine => ({
  variantId: overrides.variantId ?? overrides.lineKey,
  productId: overrides.productId ?? `prod-${overrides.lineKey}`,
  brandId: overrides.brandId === undefined ? "brand-adidas" : overrides.brandId,
  ...overrides,
});

describe("resolveGoodsTarget — kontrak kecocokan target barang", () => {
  it("mode all mencocokkan semua baris termasuk produk tanpa brand", () => {
    const result = resolveGoodsTarget(ALL_GOODS_TARGET, [
      line({ lineKey: "jkt:v1", variantId: "v1", productId: "p1", brandId: "brand-adidas", effectiveLineAmount: "200000" }),
      line({ lineKey: "jkt:v2", variantId: "v2", productId: "p2", brandId: null, effectiveLineAmount: "300000" }),
    ]);

    expect(result).toEqual({
      mode: "all",
      restricted: false,
      hasMatch: true,
      matchedLineKeys: ["jkt:v1", "jkt:v2"],
      matchedVariantIds: ["v1", "v2"],
      targetSubtotal: "500000",
    });
  });

  it("keranjang campur Adidas 200.000 + Nike 300.000 hanya menghitung Adidas 200.000", () => {
    const result = resolveGoodsTarget(
      { mode: "brands", brandIds: ["brand-adidas"] },
      [
        line({ lineKey: "jkt:v-adidas", variantId: "v-adidas", productId: "p-adidas", brandId: "brand-adidas", effectiveLineAmount: "200000" }),
        line({ lineKey: "jkt:v-nike", variantId: "v-nike", productId: "p-nike", brandId: "brand-nike", effectiveLineAmount: "300000" }),
      ]
    );

    expect(result).toEqual({
      mode: "brands",
      restricted: true,
      hasMatch: true,
      matchedLineKeys: ["jkt:v-adidas"],
      matchedVariantIds: ["v-adidas"],
      targetSubtotal: "200000",
    });
  });

  it("lintas cabang menggabungkan Jakarta Adidas 150.000 + Bandung Adidas 250.000 = 400.000 dan mengabaikan Nike 100.000", () => {
    const result = resolveGoodsTarget(
      { mode: "brands", brandIds: ["brand-adidas"] },
      [
        line({ lineKey: "jkt\u0000v-a1", variantId: "v-a1", productId: "p-a1", brandId: "brand-adidas", effectiveLineAmount: "150000" }),
        line({ lineKey: "bdg\u0000v-a2", variantId: "v-a2", productId: "p-a2", brandId: "brand-adidas", effectiveLineAmount: "250000" }),
        line({ lineKey: "bdg\u0000v-n1", variantId: "v-n1", productId: "p-n1", brandId: "brand-nike", effectiveLineAmount: "100000" }),
      ]
    );

    expect(result).toEqual({
      mode: "brands",
      restricted: true,
      hasMatch: true,
      matchedLineKeys: ["jkt\u0000v-a1", "bdg\u0000v-a2"],
      matchedVariantIds: ["v-a1", "v-a2"],
      targetSubtotal: "400000",
    });
  });

  it("mode brands mengabaikan produk tanpa brand dan hanya mencocokkan brand terkini", () => {
    const target: GoodsTarget = { mode: "brands", brandIds: ["brand-adidas", "brand-puma"] };
    const result = resolveGoodsTarget(target, [
      line({ lineKey: "l1", productId: "p-null", brandId: null, effectiveLineAmount: "120000" }),
      line({ lineKey: "l2", productId: "p-moved-to-nike", brandId: "brand-nike", effectiveLineAmount: "180000" }),
      line({ lineKey: "l3", productId: "p-puma", brandId: "brand-puma", effectiveLineAmount: "90000" }),
    ]);

    expect(result.hasMatch).toBe(true);
    expect(result.matchedLineKeys).toEqual(["l3"]);
    expect(result.targetSubtotal).toBe("90000");
  });

  it("mode products mencocokkan semua varian termasuk varian baru dan tetap cocok meski brand produk berubah atau kosong", () => {
    const target: GoodsTarget = { mode: "products", productIds: ["prod-ultraboost"] };
    const result = resolveGoodsTarget(target, [
      line({ lineKey: "l-old-var", variantId: "var-41", productId: "prod-ultraboost", brandId: "brand-nike", effectiveLineAmount: "150000" }),
      line({ lineKey: "l-new-var", variantId: "var-44-new", productId: "prod-ultraboost", brandId: null, effectiveLineAmount: "200000" }),
      line({ lineKey: "l-other", variantId: "var-other", productId: "prod-pegasus", brandId: "brand-adidas", effectiveLineAmount: "300000" }),
    ]);

    expect(result).toEqual({
      mode: "products",
      restricted: true,
      hasMatch: true,
      matchedLineKeys: ["l-old-var", "l-new-var"],
      matchedVariantIds: ["var-41", "var-44-new"],
      targetSubtotal: "350000",
    });
  });

  it("tidak ada barang cocok menghasilkan hasMatch false dan targetSubtotal 0", () => {
    const result = resolveGoodsTarget(
      { mode: "brands", brandIds: ["brand-adidas"] },
      [line({ lineKey: "l-nike", brandId: "brand-nike", effectiveLineAmount: "250000" })]
    );

    expect(result).toEqual({
      mode: "brands",
      restricted: true,
      hasMatch: false,
      matchedLineKeys: [],
      matchedVariantIds: [],
      targetSubtotal: "0",
    });
  });

  it("target kosong atau rusak fail-closed dan tidak pernah diperlakukan sebagai semua produk", () => {
    const lines = [
      line({ lineKey: "l1", productId: "p1", brandId: "brand-adidas", effectiveLineAmount: "200000" }),
    ];

    expect(resolveGoodsTarget({ mode: "brands", brandIds: [] }, lines)).toEqual({
      mode: "brands",
      restricted: true,
      hasMatch: false,
      matchedLineKeys: [],
      matchedVariantIds: [],
      targetSubtotal: "0",
    });

    expect(resolveGoodsTarget({ mode: "products", productIds: [] }, lines)).toEqual({
      mode: "products",
      restricted: true,
      hasMatch: false,
      matchedLineKeys: [],
      matchedVariantIds: [],
      targetSubtotal: "0",
    });

    expect(
      resolveGoodsTarget({ mode: "unknown" } as unknown as GoodsTarget, lines)
    ).toEqual({
      mode: "all",
      restricted: true,
      hasMatch: false,
      matchedLineKeys: [],
      matchedVariantIds: [],
      targetSubtotal: "0",
    });
  });
});

describe("normalizeGoodsTarget & revisi target", () => {
  it("menghapus duplikat dan mengurutkan ID secara stabil", () => {
    const normalized = normalizeGoodsTarget({
      mode: "brands",
      brandIds: ["brand-z", "brand-a", "brand-z"],
    });
    expect(normalized).toEqual({
      ok: true,
      target: { mode: "brands", brandIds: ["brand-a", "brand-z"] },
    });
  });

  it.each([
    { name: "mode asing", input: { mode: "categories", categoryIds: ["c1"] } },
    { name: "campuran brand dan produk", input: { mode: "brands", brandIds: ["b1"], productIds: ["p1"] } },
    { name: "mode all dengan brandIds", input: { mode: "all", brandIds: ["b1"] } },
    { name: "daftar kosong tanpa allowEmpty", input: { mode: "brands", brandIds: [] } },
    { name: "ID tidak valid", input: { mode: "products", productIds: ["prod bad!"] } },
  ])("menolak bentuk tidak sah: $name", ({ input }) => {
    expect(normalizeGoodsTarget(input).ok).toBe(false);
  });

  it("mengizinkan daftar kosong saat allowEmptySelection aktif untuk draft parsial", () => {
    expect(
      normalizeGoodsTarget({ mode: "products", productIds: [] }, { allowEmptySelection: true })
    ).toEqual({
      ok: true,
      target: { mode: "products", productIds: [] },
    });
  });

  it("parseRevisionGoodsTarget mengenali legacy v1 null sebagai all dan fail-closed pada v2 kosong atau korup", () => {
    expect(parseRevisionGoodsTarget({ schemaVersion: 1, goodsTarget: null })).toEqual({
      valid: true,
      target: { mode: "all" },
      labels: [],
    });

    const built = buildRevisionGoodsTarget(
      { mode: "brands", brandIds: ["b-2", "b-1"] },
      [
        { id: "b-2", name: "Puma" },
        { id: "b-1", name: "Adidas" },
      ]
    );
    expect(built).toEqual({
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: ["b-1", "b-2"],
        labels: [
          { id: "b-1", name: "Adidas" },
          { id: "b-2", name: "Puma" },
        ],
      },
    });
    expect(parseRevisionGoodsTarget(built)).toEqual({
      valid: true,
      target: { mode: "brands", brandIds: ["b-1", "b-2"] },
      labels: [
        { id: "b-1", name: "Adidas" },
        { id: "b-2", name: "Puma" },
      ],
    });

    // Fail-closed cases
    expect(parseRevisionGoodsTarget({ schemaVersion: 2, goodsTarget: null }).valid).toBe(false);
    expect(
      parseRevisionGoodsTarget({
        schemaVersion: 2,
        goodsTarget: { version: 1, mode: "brands", brandIds: [], labels: [] },
      }).valid
    ).toBe(false);
    expect(
      parseRevisionGoodsTarget({
        schemaVersion: 1,
        goodsTarget: { version: 1, mode: "brands", brandIds: ["b-1"], labels: [] },
      }).valid
    ).toBe(false);
    expect(parseRevisionGoodsTarget({ schemaVersion: 3, goodsTarget: null }).valid).toBe(false);
  });

  it("format ringkasan, pesan mismatch, dan kesetaraan target", () => {
    expect(formatGoodsTargetSummary(ALL_GOODS_TARGET)).toBe("Semua produk");
    expect(
      formatGoodsTargetSummary(
        { mode: "brands", brandIds: ["b-1"] },
        [{ id: "b-1", name: "Adidas" }]
      )
    ).toBe("Khusus Adidas");
    expect(
      formatGoodsTargetSummary({ mode: "products", productIds: ["p-1", "p-2", "p-3"] })
    ).toBe("Khusus 3 produk");

    expect(
      describeTargetMismatchMessage(
        { mode: "brands", brandIds: ["b-1"] },
        [{ id: "b-1", name: "Adidas" }]
      )
    ).toBe("Promo ini hanya berlaku untuk Adidas.");
    expect(
      describeTargetMismatchMessage({ mode: "products", productIds: ["p-1", "p-2", "p-3"] })
    ).toBe("Promo ini hanya berlaku untuk produk tertentu.");

    expect(
      areGoodsTargetsEqual(
        { mode: "brands", brandIds: ["b-1", "b-2"] },
        { mode: "brands", brandIds: ["b-1", "b-2"] }
      )
    ).toBe(true);
    expect(
      areGoodsTargetsEqual(
        { mode: "brands", brandIds: ["b-1"] },
        { mode: "products", productIds: ["b-1"] }
      )
    ).toBe(false);
  });
});
