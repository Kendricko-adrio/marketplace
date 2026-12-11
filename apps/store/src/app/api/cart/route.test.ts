import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/route-access", () => ({
  requireOnboardedApiSession: async () => ({ ok: true, session: { user: { id: "client-1" } } }),
}));
vi.mock("@/lib/config", () => ({
  getDiscountsContractVersion: async () => 1,
  getPpnRatePercent: async () => "0",
}));
vi.mock("@/lib/variant-price-projection", () => ({
  readVariantProjections: async () => new Map(),
}));
vi.mock("@/db", async () => {
  const schema = await import("@marketplace/db/src/schema");
  const items = ["branch-a", "branch-b"].map((branchId, index) => ({
    id: `item-${index}`, quantity: index + 1, available: 5,
    variantId: "variant-1", branchId,
    variant: { id: "variant-1", sku: "SKU", color: null, size: null, price: "100000" },
    branch: { id: branchId, name: branchId, city: "Test" },
    product: { id: "product-1", name: "Produk", slug: "produk", basePrice: "100000", thumbnail: "image.jpg" },
  }));
  let selects = 0;
  return {
    ...schema,
    db: {
      insert: () => ({ values: () => ({ onConflictDoNothing: async () => [] }) }),
      select: () => {
        const rows = selects++ % 2 === 0 ? [{ id: "cart-1" }] : items;
        const query = {
          from: () => query, where: () => query, limit: () => query,
          innerJoin: () => query, leftJoin: () => query,
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
        };
        return query;
      },
    },
  };
});

import { GET } from "./route";

describe("GET /api/cart", () => {
  it("menjumlahkan varian sama dari cabang berbeda pada kontrak v1", async () => {
    const response = await GET(new NextRequest("http://localhost:3000/api/cart"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.pricingContractVersion).toBe(1);
    expect(body.data.items.map((item: { branchId: string }) => item.branchId)).toEqual(["branch-a", "branch-b"]);
    expect(body.data.itemCount).toBe(2);
    expect(body.data.subtotal).toBe(300000);
  });
});
