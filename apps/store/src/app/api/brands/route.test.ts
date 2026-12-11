import { describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => ({
  state: {
    rows: [] as Array<{ id: string; name: string; slug: string }>,
    fail: false,
  },
}));

vi.mock("@/features/products/list-storefront-brands", () => ({
  listStorefrontBrands: async () => {
    if (state.fail) {
      throw new Error("db failure");
    }
    return state.rows;
  },
}));

import { GET } from "./route";

describe("GET /api/brands", () => {
  it("mengembalikan daftar brand storefront (200) dengan x-request-id", async () => {
    state.rows = [
      { id: "b-1", name: "Adidas", slug: "adidas" },
      { id: "b-2", name: "Brooks", slug: "brooks" },
    ];
    state.fail = false;

    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: state.rows,
    });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  it("mengembalikan 500 saat query brand gagal", async () => {
    state.rows = [];
    state.fail = true;

    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      success: false,
      error: "Gagal memuat daftar merek.",
    });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});
