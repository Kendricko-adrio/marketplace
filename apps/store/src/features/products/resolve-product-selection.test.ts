import { describe, expect, it } from "vitest";
import type {
  ProductBranchStockDto,
  ProductVariantDto,
} from "./get-product-detail";
import {
  firstAvailableBranchId,
  resolveProductSelection,
} from "./resolve-product-selection";

function makeBranchStock(
  overrides: Partial<ProductBranchStockDto> & {
    branchId: string;
    name: string;
    available: number;
  }
): ProductBranchStockDto {
  return {
    code: overrides.branchId.toUpperCase(),
    city: overrides.name,
    stock: overrides.available,
    reservedStock: 0,
    pendingRemoteStock: 0,
    availableStock: overrides.available,
    ...overrides,
  };
}

function makeVariant(
  overrides: Partial<ProductVariantDto> & { id: string }
): ProductVariantDto {
  return {
    sku: `SKU-${overrides.id}`,
    color: "Hitam",
    size: "M",
    price: "250000",
    sourcePrice: "250000",
    storedTarget: null,
    markdownActive: false,
    markdownRevisionId: null,
    isDefault: false,
    images: [`https://cdn.example.com/${overrides.id}.jpg`],
    branchStock: [],
    ...overrides,
  };
}

const bandungAvailable = (available = 2) =>
  makeBranchStock({
    branchId: "branch-bandung",
    name: "Bandung",
    available,
  });

const jakartaAvailable = (available = 3) =>
  makeBranchStock({
    branchId: "branch-jakarta",
    name: "Jakarta",
    available,
  });

describe("firstAvailableBranchId", () => {
  it("memilih cabang pertama yang tersedia sesuai urutan tampilan", () => {
    const variant = makeVariant({
      id: "var-m",
      branchStock: [bandungAvailable(2), jakartaAvailable(5)],
    });

    expect(firstAvailableBranchId(variant)).toBe("branch-bandung");
  });

  it("memilih satu-satunya cabang yang memiliki stok", () => {
    const variant = makeVariant({
      id: "var-s",
      branchStock: [jakartaAvailable(1)],
    });

    expect(firstAvailableBranchId(variant)).toBe("branch-jakarta");
  });

  it("melewati cabang dengan stok nol atau negatif dan memilih cabang pertama yang tersedia", () => {
    const variant = makeVariant({
      id: "var-l",
      branchStock: [
        bandungAvailable(0),
        makeBranchStock({
          branchId: "branch-depok",
          name: "Depok",
          available: -1,
        }),
        jakartaAvailable(4),
      ],
    });

    expect(firstAvailableBranchId(variant)).toBe("branch-jakarta");
  });

  it("mengembalikan null saat tidak ada cabang dengan stok yang bisa dijual", () => {
    const emptyBranchVariant = makeVariant({
      id: "var-empty",
      branchStock: [],
    });
    const zeroStockVariant = makeVariant({
      id: "var-zero",
      branchStock: [bandungAvailable(0), jakartaAvailable(0)],
    });

    expect(firstAvailableBranchId(emptyBranchVariant)).toBeNull();
    expect(firstAvailableBranchId(zeroStockVariant)).toBeNull();
  });
});

describe("resolveProductSelection", () => {
  describe("masuk langsung atau tanpa filter (preferredBranchId = null)", () => {
    it("memilih varian default dan cabang pertama yang tersedia (AC4)", () => {
      const variants = [
        makeVariant({
          id: "var-s",
          size: "S",
          isDefault: false,
          branchStock: [jakartaAvailable(3)],
        }),
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(2), jakartaAvailable(4)],
        }),
      ];

      expect(resolveProductSelection(variants, null)).toEqual({
        variantId: "var-m",
        branchId: "branch-bandung",
      });
    });

    it("memilih cabang otomatis walaupun hanya ada satu cabang tersedia (AC4)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [jakartaAvailable(1)],
        }),
      ];

      expect(resolveProductSelection(variants, null)).toEqual({
        variantId: "var-m",
        branchId: "branch-jakarta",
      });
    });

    it("memilih varian pertama yang bisa dijual saat tidak ada varian default", () => {
      const variants = [
        makeVariant({
          id: "var-s",
          size: "S",
          isDefault: false,
          branchStock: [bandungAvailable(1), jakartaAvailable(2)],
        }),
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: false,
          branchStock: [jakartaAvailable(5)],
        }),
      ];

      expect(resolveProductSelection(variants, null)).toEqual({
        variantId: "var-s",
        branchId: "branch-bandung",
      });
    });

    it("melewati varian default yang habis dan memilih varian pertama yang bisa dijual", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(0)],
        }),
        makeVariant({
          id: "var-l",
          size: "L",
          isDefault: false,
          branchStock: [jakartaAvailable(2)],
        }),
      ];

      expect(resolveProductSelection(variants, null)).toEqual({
        variantId: "var-l",
        branchId: "branch-jakarta",
      });
    });

    it("mengembalikan null untuk varian dan cabang saat seluruh produk habis (AC7)", () => {
      expect(resolveProductSelection([], null)).toEqual({
        variantId: null,
        branchId: null,
      });

      const outOfStockVariants = [
        makeVariant({
          id: "var-m",
          isDefault: true,
          branchStock: [bandungAvailable(0), jakartaAvailable(0)],
        }),
      ];

      expect(resolveProductSelection(outOfStockVariants, null)).toEqual({
        variantId: null,
        branchId: null,
      });
    });
  });

  describe("masuk dari katalog berfilter (preferredBranchId diisi)", () => {
    it("memprioritaskan cabang dari filter pada varian default meski bukan urutan pertama (AC5)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(2), jakartaAvailable(3)],
        }),
        makeVariant({
          id: "var-l",
          size: "L",
          isDefault: false,
          branchStock: [bandungAvailable(2), jakartaAvailable(1)],
        }),
      ];

      expect(resolveProductSelection(variants, "branch-jakarta")).toEqual({
        variantId: "var-m",
        branchId: "branch-jakarta",
      });
    });

    it("memilih varian yang cocok dengan cabang filter saat varian default tidak tersedia di cabang tersebut (AC5 edge case 1)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(5)],
        }),
        makeVariant({
          id: "var-l",
          size: "L",
          isDefault: false,
          branchStock: [bandungAvailable(2), jakartaAvailable(1)],
        }),
      ];

      expect(resolveProductSelection(variants, "branch-jakarta")).toEqual({
        variantId: "var-l",
        branchId: "branch-jakarta",
      });
    });

    it("memilih varian pertama yang cocok dalam urutan detail saat beberapa varian cocok dan bukan default (AC5 edge case 1)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(5)],
        }),
        makeVariant({
          id: "var-s",
          size: "S",
          isDefault: false,
          branchStock: [jakartaAvailable(3)],
        }),
        makeVariant({
          id: "var-l",
          size: "L",
          isDefault: false,
          branchStock: [bandungAvailable(2), jakartaAvailable(4)],
        }),
      ];

      expect(resolveProductSelection(variants, "branch-jakarta")).toEqual({
        variantId: "var-s",
        branchId: "branch-jakarta",
      });
    });

    it("mengabaikan cabang URL yang tidak dikenal atau kosong dan kembali ke pemilihan tanpa filter (AC5 edge case 2)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(2), jakartaAvailable(3)],
        }),
      ];

      expect(resolveProductSelection(variants, "branch-tidak-valid")).toEqual({
        variantId: "var-m",
        branchId: "branch-bandung",
      });
      expect(resolveProductSelection(variants, "   ")).toEqual({
        variantId: "var-m",
        branchId: "branch-bandung",
      });
    });

    it("mengabaikan cabang URL yang stoknya sudah habis dan kembali ke pemilihan tanpa filter (AC5 edge case 2)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(2), jakartaAvailable(0)],
        }),
        makeVariant({
          id: "var-l",
          size: "L",
          isDefault: false,
          branchStock: [bandungAvailable(1), jakartaAvailable(0)],
        }),
      ];

      expect(resolveProductSelection(variants, "branch-jakarta")).toEqual({
        variantId: "var-m",
        branchId: "branch-bandung",
      });
    });

    it("mengembalikan null bila preferredBranchId diisi tetapi seluruh stok produk habis (AC5 & AC7)", () => {
      const variants = [
        makeVariant({
          id: "var-m",
          size: "M",
          isDefault: true,
          branchStock: [bandungAvailable(0), jakartaAvailable(0)],
        }),
      ];

      expect(resolveProductSelection(variants, "branch-jakarta")).toEqual({
        variantId: null,
        branchId: null,
      });
    });
  });

  describe("pemisahan preferensi awal dan pergantian varian (AC6)", () => {
    it("masuk dari filter Jakarta memilih Jakarta untuk M, lalu pergantian ke L memilih Bandung yang tampil pertama", () => {
      const variantM = makeVariant({
        id: "var-m",
        size: "M",
        isDefault: true,
        branchStock: [bandungAvailable(2), jakartaAvailable(3)],
      });
      const variantL = makeVariant({
        id: "var-l",
        size: "L",
        isDefault: false,
        branchStock: [bandungAvailable(2), jakartaAvailable(1)],
      });

      expect(
        resolveProductSelection([variantM, variantL], "branch-jakarta")
      ).toEqual({
        variantId: "var-m",
        branchId: "branch-jakarta",
      });
      expect(firstAvailableBranchId(variantL)).toBe("branch-bandung");
    });
  });
});
