import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./catalog-products-repository", () => ({
  readCatalogPage: vi.fn(),
}));

vi.mock("./list-product-size-availability-service", () => ({
  listProductSizeAvailability: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  createModuleLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import { readCatalogPage } from "./catalog-products-repository";
import { listProductSizeAvailability } from "./list-product-size-availability-service";
import { listCatalogProducts } from "./list-catalog-products-service";

describe("listCatalogProducts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("meneruskan parameter multi-size apa adanya tanpa normalisasi dan memproyeksikan harga normal pemenang tanpa badge diskon (AC4, AC7)", async () => {
    const createdAt = new Date("2026-10-01T00:00:00.000Z");
    vi.mocked(readCatalogPage).mockResolvedValue({
      page: 1,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
      branchId: "branch-jakarta",
      hasDiscount: false,
      total: 1,
      products: [
        {
          id: "prod-1",
          name: "Sepatu Lari Pro",
          slug: "sepatu-lari-pro",
          description: "Ringan dan nyaman",
          basePrice: "350000.00",
          status: "aktif",
          createdAt,
          collection: "Running",
          gender: "Unisex",
          thumbnail: "https://cdn.example.com/thumb-1.jpg",
          winnerVariantId: "var-m",
          winnerSourcePrice: "200000.00",
          winnerStoredTargetPrice: null,
          winnerMarkdownRevisionId: null,
          winnerRevisionVariantId: null,
        },
      ],
      stockRows: [
        {
          productId: "prod-1",
          stock: 10,
          pendingRemoteStock: 2,
          availableStock: 5,
        },
      ],
      fallbackImages: [],
    });
    vi.mocked(listProductSizeAvailability).mockResolvedValue(
      new Map([
        [
          "prod-1",
          [
            { size: "A/L", available: true },
            { size: "AL", available: false },
            { size: "A/L AB", available: true },
          ],
        ],
      ])
    );

    const params = new URLSearchParams();
    params.append("size", "A/L");
    params.append("size", "A/L AB");
    params.append("size", "42 1/2");
    params.set("branch", "branch-jakarta");
    params.set("page", "1");
    params.set("limit", "20");

    const result = await listCatalogProducts(params);

    expect(readCatalogPage).toHaveBeenCalledTimes(1);
    const passedParams = vi.mocked(readCatalogPage).mock.calls[0][0];
    expect(passedParams.getAll("size")).toEqual(["A/L", "A/L AB", "42 1/2"]);
    expect(passedParams.get("branch")).toBe("branch-jakarta");

    expect(listProductSizeAvailability).toHaveBeenCalledWith(
      ["prod-1"],
      "branch-jakarta"
    );

    expect(result).toEqual({
      success: true,
      data: [
        {
          id: "prod-1",
          name: "Sepatu Lari Pro",
          slug: "sepatu-lari-pro",
          description: "Ringan dan nyaman",
          basePrice: "350000.00",
          status: "aktif",
          createdAt,
          price: "200000",
          sourcePrice: "200000",
          markdownActive: false,
          markdownRevisionId: null,
          collection: "Running",
          gender: "Unisex",
          thumbnail: "https://cdn.example.com/thumb-1.jpg",
          image: "https://cdn.example.com/thumb-1.jpg",
          hasStock: true,
          lastKnownInStock: true,
          sizeAvailability: [
            { size: "A/L", available: true },
            { size: "AL", available: false },
            { size: "A/L AB", available: true },
          ],
        },
      ],
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      },
    });
  });

  it("memproyeksikan harga diskon, harga coret, dan revisionId dari varian pemenang Markdown aktif (AC7)", async () => {
    const createdAt = new Date("2026-10-02T00:00:00.000Z");
    vi.mocked(readCatalogPage).mockResolvedValue({
      page: 1,
      limit: 20,
      sortBy: "price",
      sortOrder: "asc",
      branchId: null,
      hasDiscount: true,
      total: 1,
      products: [
        {
          id: "prod-disc",
          name: "Jersey Diskon",
          slug: "jersey-diskon",
          description: null,
          basePrice: "350000.00",
          status: "aktif",
          createdAt,
          collection: null,
          gender: null,
          thumbnail: null,
          winnerVariantId: "var-l",
          winnerSourcePrice: "300000.00",
          winnerStoredTargetPrice: "250000.00",
          winnerMarkdownRevisionId: "rev-l-1",
          winnerRevisionVariantId: "var-l",
        },
      ],
      stockRows: [
        {
          productId: "prod-disc",
          stock: 4,
          pendingRemoteStock: 0,
          availableStock: 4,
        },
      ],
      fallbackImages: [
        {
          productId: "prod-disc",
          url: "https://cdn.example.com/fallback-disc.jpg",
        },
      ],
    });
    vi.mocked(listProductSizeAvailability).mockResolvedValue(
      new Map([
        [
          "prod-disc",
          [
            { size: "M", available: true },
            { size: "L", available: true },
          ],
        ],
      ])
    );

    const params = new URLSearchParams(
      "size=M&size=L&hasDiscount=true&sortBy=price&sortOrder=asc"
    );
    const result = await listCatalogProducts(params);

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      id: "prod-disc",
      price: "250000",
      sourcePrice: "300000",
      markdownActive: true,
      markdownRevisionId: "rev-l-1",
      image: "https://cdn.example.com/fallback-disc.jpg",
      hasStock: true,
      lastKnownInStock: true,
      sizeAvailability: [
        { size: "M", available: true },
        { size: "L", available: true },
      ],
    });
  });

  it("tidak menandai diskon aktif saat target Markdown tidak lebih rendah dari harga sumber pemenang (AC7)", async () => {
    const createdAt = new Date("2026-10-03T00:00:00.000Z");
    vi.mocked(readCatalogPage).mockResolvedValue({
      page: 1,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
      branchId: null,
      hasDiscount: false,
      total: 1,
      products: [
        {
          id: "prod-fake-disc",
          name: "Celana Training",
          slug: "celana-training",
          description: null,
          basePrice: "400000.00",
          status: "aktif",
          createdAt,
          collection: null,
          gender: null,
          thumbnail: null,
          winnerVariantId: "var-1",
          winnerSourcePrice: "200000.00",
          winnerStoredTargetPrice: "200000.00",
          winnerMarkdownRevisionId: "rev-stale",
          winnerRevisionVariantId: "var-1",
        },
      ],
      stockRows: [
        {
          productId: "prod-fake-disc",
          stock: 3,
          pendingRemoteStock: 3,
          availableStock: 3,
        },
      ],
      fallbackImages: [],
    });
    vi.mocked(listProductSizeAvailability).mockResolvedValue(new Map());

    const result = await listCatalogProducts(new URLSearchParams());

    expect(result.data[0]).toMatchObject({
      price: "200000",
      sourcePrice: "200000",
      markdownActive: false,
      markdownRevisionId: null,
      image: null,
      hasStock: false,
      lastKnownInStock: false,
      sizeAvailability: [],
    });
  });

  it("menghitung pagination dan mengembalikan daftar kosong tanpa error saat tidak ada kandidat (AC3, AC9)", async () => {
    vi.mocked(readCatalogPage).mockResolvedValue({
      page: 2,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
      branchId: "branch-bandung",
      hasDiscount: true,
      total: 0,
      products: [],
      stockRows: [],
      fallbackImages: [],
    });
    vi.mocked(listProductSizeAvailability).mockResolvedValue(new Map());

    const result = await listCatalogProducts(
      new URLSearchParams("branch=branch-bandung&hasDiscount=true&page=2&limit=20")
    );

    expect(listProductSizeAvailability).toHaveBeenCalledWith(
      [],
      "branch-bandung"
    );
    expect(result).toEqual({
      success: true,
      data: [],
      pagination: {
        page: 2,
        limit: 20,
        total: 0,
        totalPages: 0,
      },
    });
  });

  it("menghitung totalPages dengan pembulatan ke atas untuk halaman lebih dari 20 produk (AC3)", async () => {
    vi.mocked(readCatalogPage).mockResolvedValue({
      page: 2,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
      branchId: null,
      hasDiscount: false,
      total: 41,
      products: [],
      stockRows: [],
      fallbackImages: [],
    });
    vi.mocked(listProductSizeAvailability).mockResolvedValue(new Map());

    const result = await listCatalogProducts(
      new URLSearchParams("page=2&limit=20")
    );

    expect(result.pagination).toEqual({
      page: 2,
      limit: 20,
      total: 41,
      totalPages: 3,
    });
  });
});
