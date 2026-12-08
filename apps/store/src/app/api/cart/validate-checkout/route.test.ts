import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  cartItems: [] as Array<{
    id: string;
    cartId: string;
    branchId: string | null;
    variantId: string;
    quantity: number;
    productName: string;
    jubelioItemId: number | null;
  }>,
  branches: [] as Array<{
    id: string;
    name: string;
    status: string;
    jubelioLocationId: number | null;
  }>,
  deletedBranchIds: [] as string[],
  stockCheckByBranch: {} as Record<
    string,
    | { ok: true }
    | {
        ok: false;
        reason: "insufficient";
        shortages: never[];
        adjustments: Array<{
          cartItemId: string;
          productName: string;
          requestedQuantity: number;
          availableQuantity: number;
        }>;
      }
    | { ok: false; reason: "unavailable"; detail?: string }
  >,
}));

vi.mock("@/lib/route-access", () => ({
  requireOnboardedApiSession: async () => ({
    ok: true,
    session: { user: { id: "user-1", name: "Customer" } },
  }),
}));

vi.mock("@/features/checkout/verify-checkout-stock-service", () => ({
  verifyAndAdjustCheckoutStock: vi.fn(
    async (
      _db: unknown,
      _cartId: string,
      selections: Array<{ branchId: string }>
    ) => {
      const branchId = selections[0]?.branchId ?? "";
      return state.stockCheckByBranch[branchId] ?? { ok: true };
    }
  ),
}));

vi.mock("@/db", async () => {
  const schema = await import("@marketplace/db/src/schema");
  const dialect = new PgDialect();

  const db = {
    select: () => {
      let table = "";
      let whereClause: SQL | undefined;
      const query = {
        from: (value: Parameters<typeof getTableName>[0]) => {
          table = getTableName(value);
          return query;
        },
        where: (where: SQL) => {
          whereClause = where;
          return query;
        },
        innerJoin: () => query,
        limit: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          const params = whereClause ? dialect.sqlToQuery(whereClause).params : [];
          let rows: unknown[] = [];
          if (table === "cart") {
            rows = [{ id: "cart-1", userId: "user-1" }];
          } else if (table === "cart_item") {
            // If filtering by branchId (during inactive removal), return matching branch items
            const matchingById = state.cartItems.filter((item) =>
              params.includes(item.id)
            );
            const matchingByBranch = state.cartItems.filter(
              (item) => item.branchId && params.includes(item.branchId)
            );
            rows =
              matchingById.length > 0
                ? matchingById
                : matchingByBranch.length > 0
                  ? matchingByBranch
                  : state.cartItems;
          } else if (table === "branch") {
            rows = state.branches.filter((b) => params.includes(b.id));
          }
          return Promise.resolve(rows).then(resolve);
        },
      };
      return query;
    },
    delete: (table: Parameters<typeof getTableName>[0]) => ({
      where: (where: SQL) => {
        const params = dialect.sqlToQuery(where).params;
        if (getTableName(table) === "cart_item") {
          for (const branch of state.branches) {
            if (params.includes(branch.id)) {
              state.deletedBranchIds.push(branch.id);
            }
          }
          state.cartItems = state.cartItems.filter(
            (item) => !item.branchId || !params.includes(item.branchId)
          );
        }
        return Promise.resolve([]);
      },
    }),
    update: () => ({
      set: () => ({
        where: () => Promise.resolve([]),
      }),
    }),
  };

  return { ...schema, db };
});

import { POST } from "./route";

function makeRequest(selectedItemIds: string[]) {
  return new NextRequest("http://localhost:3000/api/cart/validate-checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ selectedItemIds }),
  });
}

describe("POST /api/cart/validate-checkout", () => {
  beforeEach(() => {
    state.deletedBranchIds = [];
    state.stockCheckByBranch = {};
    state.branches = [
      { id: "branch-a", name: "Cabang Jakarta", status: "aktif", jubelioLocationId: 101 },
      { id: "branch-b", name: "Cabang Bandung", status: "aktif", jubelioLocationId: 102 },
    ];
    state.cartItems = [
      {
        id: "item-1",
        cartId: "cart-1",
        branchId: "branch-a",
        variantId: "var-1",
        quantity: 2,
        productName: "Sepatu Lari A",
        jubelioItemId: 1001,
      },
      {
        id: "item-2",
        cartId: "cart-1",
        branchId: "branch-b",
        variantId: "var-2",
        quantity: 1,
        productName: "Kaos Olahraga B",
        jubelioItemId: 1002,
      },
    ];
  });

  it("mengembalikan 200 { success: true } untuk item dari 2 cabang aktif", async () => {
    const response = await POST(makeRequest(["item-1", "item-2"]));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  it("mengembalikan 409 CHECKOUT_STOCK_ADJUSTED dengan branchId dan branchName saat 1 dari 2 cabang stok berubah", async () => {
    state.stockCheckByBranch["branch-b"] = {
      ok: false,
      reason: "insufficient",
      shortages: [],
      adjustments: [
        {
          cartItemId: "item-2",
          productName: "Kaos Olahraga B",
          requestedQuantity: 3,
          availableQuantity: 1,
        },
      ],
    };

    const response = await POST(makeRequest(["item-1", "item-2"]));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("CHECKOUT_STOCK_ADJUSTED");
    expect(body.adjustments).toEqual([
      {
        cartItemId: "item-2",
        productName: "Kaos Olahraga B",
        requestedQuantity: 3,
        availableQuantity: 1,
        branchId: "branch-b",
        branchName: "Cabang Bandung",
      },
    ]);
  });

  it("mengembalikan BRANCH_INACTIVE dengan inactiveBranches terkelompok per cabang dan menghapus item cabang nonaktif", async () => {
    state.branches[1].status = "nonaktif";

    const response = await POST(makeRequest(["item-1", "item-2"]));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      success: false,
      code: "BRANCH_INACTIVE",
      branchName: "Cabang Bandung",
      removedItemCount: 1,
      inactiveBranches: [
        {
          branchId: "branch-b",
          branchName: "Cabang Bandung",
          removedItemCount: 1,
        },
      ],
    });
    expect(state.deletedBranchIds).toEqual(["branch-b"]);
  });

  it("mengembalikan 409 saat salah satu cabang belum terhubung Jubelio", async () => {
    state.branches[0].jubelioLocationId = null;

    const response = await POST(makeRequest(["item-1", "item-2"]));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.success).toBe(false);
  });

  it("mengembalikan 503 saat verifikasi stok Jubelio tidak tersedia", async () => {
    state.stockCheckByBranch["branch-a"] = {
      ok: false,
      reason: "unavailable",
      detail: "timeout",
    };

    const response = await POST(makeRequest(["item-1", "item-2"]));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.success).toBe(false);
  });
});
