import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  scopeMode: "all" as "all" | "own",
  homeBranchId: null as string | null,
  orderGroupId: "group-1" as string | null,
  siblingOrders: [] as Array<{
    id: string;
    branchId: string | null;
    branchName: string | null;
    status: string;
    total: string;
  }>,
  orderGroupRow: null as {
    id: string;
    total: string;
    paymentStatus: string;
    midtransTransactionId: string | null;
  } | null,
}));

vi.mock("@/lib/rbac/guard", () => ({
  guard: async () => ({
    ok: true,
    ctx: {
      user: { id: "admin-1" },
      authorization: {
        branchScope: state.scopeMode,
        homeBranchId: state.homeBranchId,
      },
      policy: {
        user: { homeBranchId: state.homeBranchId },
        grants: [],
      },
    },
  }),
  crossBranchNotFound: vi.fn(),
}));

vi.mock("@/lib/rbac/branch-scope", () => ({
  branchScopeFromAuthorization: () =>
    state.scopeMode === "all"
      ? { mode: "all" }
      : { mode: "own", branchId: state.homeBranchId ?? "branch-a" },
}));

vi.mock("@/lib/admin-command", () => ({
  hasGlobalGrant: () => false,
}));

vi.mock("@/db", async () => {
  const schema = await import("@marketplace/db/src/schema");
  const dialect = new PgDialect();

  const db = {
    select: (projection?: Record<string, unknown>) => {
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
        leftJoin: () => query,
        orderBy: () => query,
        limit: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          const params = whereClause
            ? dialect.sqlToQuery(whereClause).params
            : [];
          let rows: unknown[] = [];
          if (table === "orders") {
            if (projection && "customer" in projection) {
              rows = [
                {
                  order: {
                    id: "ord-1",
                    orderGroupId: state.orderGroupId,
                    userId: "client-1",
                    branchId: "branch-a",
                    addressId: null,
                    status: "processing",
                    paymentMethod: "qris",
                    paymentStatus: "paid",
                    paymentFailureReason: null,
                    midtransFailureStatus: null,
                    pickupDate: null,
                    pickupTime: null,
                    contactPhone: "081234567890",
                    contactEmail: "client@example.invalid",
                    subtotal: "200000",
                    shippingCost: "0",
                    discount: "0",
                    serviceFee: "0",
                    ppnRate: "0",
                    ppnAmount: "0",
                    total: "200000",
                    pricingContractVersion: 0,
                    pricingEngineVersion: 0,
                    providerContractVersion: 0,
                    pricingSnapshot: null,
                    midtransTransactionId: "mt-1",
                    jubelioSalesOrderId: 101,
                    jubelioInvoiceId: 201,
                    jubelioPaymentId: 301,
                    fulfillmentBlockedReason: null,
                    fulfillmentMethod: "pickup",
                    deliverySnapshot: null,
                    deliveryFailureCode: null,
                    deliveryFailureAt: null,
                    deliveryFailureBy: null,
                    deliveryManualReason: null,
                    deliveryManualAt: null,
                    deliveryManualBy: null,
                    shippingCarrier: null,
                    trackingNumber: null,
                    createdAt: new Date("2026-12-07T10:00:00Z"),
                    updatedAt: new Date("2026-12-07T10:00:00Z"),
                  },
                  customer: {
                    id: "client-1",
                    name: "Customer",
                    email: "client@example.invalid",
                  },
                  branch: {
                    id: "branch-a",
                    name: "Cabang Jakarta",
                    address: "Jl. Sudirman",
                    city: "Jakarta",
                    operatingHours: {},
                  },
                  shipment: { state: null },
                },
              ];
            } else {
              // Sibling orders query
              rows = state.siblingOrders.filter((s) => !params.includes(s.id) || params.includes(state.orderGroupId));
              // Filter out current order ("ord-1")
              rows = state.siblingOrders.filter((s) => s.id !== "ord-1");
            }
          } else if (table === "order_group") {
            rows = state.orderGroupRow ? [state.orderGroupRow] : [];
          } else {
            rows = [];
          }
          return Promise.resolve(rows).then(resolve);
        },
      };
      return query;
    },
  };

  return { ...schema, db };
});

import { GET } from "./route";

function makeRequest(id = "ord-1") {
  return new NextRequest(`http://localhost:3001/api/admin/orders/${id}`);
}

describe("GET /api/admin/orders/[id] — orderGroup RBAC", () => {
  beforeEach(() => {
    state.scopeMode = "all";
    state.homeBranchId = null;
    state.orderGroupId = "group-1";
    state.orderGroupRow = {
      id: "group-1",
      total: "350000",
      paymentStatus: "paid",
      midtransTransactionId: "mt-1",
    };
    state.siblingOrders = [
      {
        id: "ord-2",
        branchId: "branch-b",
        branchName: "Cabang Bandung",
        status: "processing",
        total: "150000",
      },
    ];
  });

  it("all_branches menerima orderGroup & siblingOrders untuk transaksi multi-cabang", async () => {
    const response = await GET(makeRequest("ord-1"), {
      params: Promise.resolve({ id: "ord-1" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.orderGroup).toEqual({
      id: "group-1",
      total: "350000",
      paymentStatus: "paid",
      midtransTransactionId: "mt-1",
      siblingOrders: [
        {
          id: "ord-2",
          branchId: "branch-b",
          branchName: "Cabang Bandung",
          status: "processing",
          total: "150000",
        },
      ],
    });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  it("own_branch selalu menerima orderGroup: null tanpa kebocoran data cabang lain", async () => {
    state.scopeMode = "own";
    state.homeBranchId = "branch-a";

    const response = await GET(makeRequest("ord-1"), {
      params: Promise.resolve({ id: "ord-1" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.orderGroup).toBeNull();
  });

  it("all_branches menerima orderGroup: null untuk order tanpa sibling (1 cabang / legacy)", async () => {
    state.siblingOrders = [];

    const response = await GET(makeRequest("ord-1"), {
      params: Promise.resolve({ id: "ord-1" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.orderGroup).toBeNull();
  });

  it("own_branch menerima 404 saat mengakses order cabang lain", async () => {
    state.scopeMode = "own";
    state.homeBranchId = "branch-b";

    const response = await GET(makeRequest("ord-1"), {
      params: Promise.resolve({ id: "ord-1" }),
    });
    expect(response.status).toBe(404);
  });
});
