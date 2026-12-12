import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./product-size-availability-repository", () => ({
  readProductSizeRows: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  createModuleLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import { readProductSizeRows } from "./product-size-availability-repository";
import { listProductSizeAvailability } from "./list-product-size-availability-service";

describe("listProductSizeAvailability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("melewati panggilan repository dan mengembalikan Map kosong saat productIds kosong", async () => {
    const result = await listProductSizeAvailability([], null);

    expect(result.size).toBe(0);
    expect(readProductSizeRows).not.toHaveBeenCalled();
  });

  it("menggabungkan ketersediaan lintas warna tanpa filter sesuai contoh spec (AC1)", async () => {
    vi.mocked(readProductSizeRows).mockResolvedValue([
      { productId: "prod-1", size: "XL", available: false },
      { productId: "prod-1", size: "M", available: false },
      { productId: "prod-1", size: "M", available: true },
      { productId: "prod-1", size: "L", available: true },
      { productId: "prod-1", size: "S", available: true },
    ]);

    const result = await listProductSizeAvailability(["prod-1"], null);

    expect(readProductSizeRows).toHaveBeenCalledWith(["prod-1"], null);
    expect(result.get("prod-1")).toEqual([
      { size: "S", available: true },
      { size: "M", available: true },
      { size: "L", available: true },
      { size: "XL", available: false },
    ]);
  });

  it("meneruskan branchId filter Jakarta dan menandai M serta XL habis sesuai contoh spec (AC2)", async () => {
    vi.mocked(readProductSizeRows).mockResolvedValue([
      { productId: "prod-1", size: "S", available: true },
      { productId: "prod-1", size: "M", available: false },
      { productId: "prod-1", size: "M", available: false },
      { productId: "prod-1", size: "L", available: true },
      { productId: "prod-1", size: "XL", available: false },
    ]);

    const result = await listProductSizeAvailability(
      ["prod-1"],
      "branch-jakarta"
    );

    expect(readProductSizeRows).toHaveBeenCalledWith(
      ["prod-1"],
      "branch-jakarta"
    );
    expect(result.get("prod-1")).toEqual([
      { size: "S", available: true },
      { size: "M", available: false },
      { size: "L", available: true },
      { size: "XL", available: false },
    ]);
  });

  it("mengabaikan label kosong atau spasi, mendeduplikasi setelah trim, dan mengembalikan [] bila tanpa label valid (AC1 & edge case 3)", async () => {
    vi.mocked(readProductSizeRows).mockResolvedValue([
      { productId: "prod-1", size: null, available: true },
      { productId: "prod-1", size: "", available: true },
      { productId: "prod-1", size: "   ", available: false },
      { productId: "prod-1", size: " M ", available: false },
      { productId: "prod-1", size: "M", available: true },
      { productId: "prod-2", size: null, available: false },
      { productId: "prod-2", size: "  ", available: true },
    ]);

    const result = await listProductSizeAvailability(
      ["prod-1", "prod-2"],
      null
    );

    expect(result.get("prod-1")).toEqual([{ size: "M", available: true }]);
    expect(result.get("prod-2")).toEqual([]);
  });

  it("mengurutkan ukuran numerik dan pecahan memakai urutan katalog sortSizes (AC3 & edge case 3)", async () => {
    vi.mocked(readProductSizeRows).mockResolvedValue([
      { productId: "prod-shoe", size: "41 1/3", available: true },
      { productId: "prod-shoe", size: "39", available: false },
      { productId: "prod-shoe", size: "40 2/3", available: true },
      { productId: "prod-shoe", size: "40.5", available: false },
    ]);

    const result = await listProductSizeAvailability(["prod-shoe"], null);

    expect(result.get("prod-shoe")).toEqual([
      { size: "39", available: false },
      { size: "40.5", available: false },
      { size: "40 2/3", available: true },
      { size: "41 1/3", available: true },
    ]);
  });

  it("mengelompokkan hasil batch per produk secara terpisah dan mengembalikan [] untuk produk tanpa baris", async () => {
    vi.mocked(readProductSizeRows).mockResolvedValue([
      { productId: "prod-a", size: "L", available: true },
      { productId: "prod-a", size: "S", available: false },
    ]);

    const result = await listProductSizeAvailability(
      ["prod-a", "prod-b"],
      null
    );

    expect(result.get("prod-a")).toEqual([
      { size: "S", available: false },
      { size: "L", available: true },
    ]);
    expect(result.get("prod-b")).toEqual([]);
  });
});
