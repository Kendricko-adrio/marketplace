import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./product-filter-repository", () => ({
  readAvailableSizes: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  withRequestContext: (handler: unknown) => handler,
  createModuleLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import { readAvailableSizes } from "./product-filter-repository";
import { listProductSizes } from "./list-product-sizes-service";

import { GET } from "@/app/api/products/sizes/route";
import { NextRequest } from "next/server";

describe("GET /api/products/sizes", () => {
  const get = (query: string) => GET(new NextRequest("http://localhost/api/products/sizes?" + query));

  it("menerima ID cabang Jubelio dan menolak parameter ambigu", async () => {
    vi.mocked(readAvailableSizes).mockResolvedValue(["L"]);
    const result = await get("branch=jubelio%3Abranch%3A902ba3cda1883801594b6e1b");
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ success: true, data: ["L"] });
    for (const query of ["branch=", "brand=a&brand=b", "category=a%20b"]) {
      expect((await get(query)).status).toBe(400);
    }
  });

  it("tidak membocorkan detail kegagalan database", async () => {
    vi.mocked(readAvailableSizes).mockRejectedValueOnce(new Error("private database detail"));
    const response = await get("brand=adidas");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private database detail");
  });
});

describe("listProductSizes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mengurutkan opsi size memakai urutan katalog sortSizes untuk scope kosong (AC3, AC4)", async () => {
    vi.mocked(readAvailableSizes).mockResolvedValue([
      "XL",
      "42 1/2",
      "M",
      "40 2/3",
      "S",
      "39",
      "L",
    ]);

    const result = await listProductSizes({});

    expect(readAvailableSizes).toHaveBeenCalledWith({});
    expect(result).toEqual(["39", "40 2/3", "42 1/2", "S", "M", "L", "XL"]);
  });

  it("meneruskan kombinasi scope category, brand, dan branch ke repository serta mengembalikan [] saat kosong (AC3, AC6)", async () => {
    vi.mocked(readAvailableSizes).mockResolvedValue([]);

    const result = await listProductSizes({
      category: "apparel",
      brand: "adidas",
      branch: "branch-jakarta",
    });

    expect(readAvailableSizes).toHaveBeenCalledWith({
      category: "apparel",
      brand: "adidas",
      branch: "branch-jakarta",
    });
    expect(result).toEqual([]);
  });

  it("mempertahankan label sumber persis termasuk A/L, AL, A/L AB, pecahan, spasi internal, dan tanda kutip serta membuang kosong/duplikat (AC4)", async () => {
    vi.mocked(readAvailableSizes).mockResolvedValue([
      "A/L AB",
      "AL",
      "A/L",
      "A/L",
      "",
      "   ",
      '32"',
      "42 1/2",
    ]);

    const result = await listProductSizes({});

    expect(result).toEqual(["42 1/2", '32"', "A/L", "A/L AB", "AL"]);
  });

  it("meneruskan kegagalan repository tanpa mengubahnya menjadi daftar kosong (AC5)", async () => {
    vi.mocked(readAvailableSizes).mockRejectedValue(
      new Error("db connection lost")
    );

    await expect(
      listProductSizes({ branch: "branch-jakarta" })
    ).rejects.toThrow("db connection lost");
  });
});
