import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  orderGroups: [] as Array<Record<string, unknown>>,
  orders: [] as Array<Record<string, unknown>>,
  branches: [] as Array<Record<string, unknown>>,
  orderItems: [] as Array<Record<string, unknown>>,
  shipments: [] as Array<Record<string, unknown>>,
  trackingEvents: [] as Array<Record<string, unknown>>,
  redemptions: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/route-access", () => ({
  requireOnboardedApiSession: async () => ({
    ok: true,
    session: { user: { id: "user-1", name: "Customer" } },
  }),
}));

vi.mock("@/features/payments/order-payment-repository", () => ({
  readOwnedOrderPaymentRecovery: vi.fn(async () => null),
  readOwnedOrderGroupPaymentRecovery: vi.fn(async () => null),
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

          if (table === "order_group") {
            rows = state.orderGroups.filter((g) => params.includes(g.id));
          } else if (table === "orders") {
            const matched = state.orders.filter((o) => {
              if (o.userId !== "user-1") return false;
              if (params.length === 1 && params[0] === "user-1") return true;
              if (o.orderGroupId && params.includes(o.orderGroupId)) return true;
              if (params.includes(o.id)) return true;
              return false;
            });
            if (projection && "order" in projection) {
              rows = matched.map((o) => ({
                order: o,
                branch:
                  state.branches.find((b) => b.id === o.branchId) ?? null,
              }));
            } else {
              rows = matched;
            }
          } else if (table === "order_item") {
            rows = state.orderItems.filter((item) =>
              params.includes(item.orderId)
            );
          } else if (table === "delivery_shipment") {
            rows = state.shipments.filter((s) => params.includes(s.orderId));
          } else if (table === "delivery_tracking_event") {
            rows = state.trackingEvents.filter((t) =>
              params.includes(t.shipmentId)
            );
          } else if (table === "discount_redemption") {
            rows = state.redemptions.filter(
              (r) =>
                params.includes(r.orderGroupId) || params.includes(r.orderId)
            );
          }

          return Promise.resolve(rows).then(resolve);
        },
      };
      return query;
    },
  };

  return { ...schema, db };
});

import { GET as listOrders } from "./route";
import { GET as getOrderDetail } from "./[id]/route";

describe("Store Orders API (Order Group + Legacy)", () => {
  beforeEach(() => {
    state.branches = [
      {
        id: "branch-a",
        name: "Cabang Jakarta",
        city: "Jakarta",
        address: "Jl. Sudirman",
        operatingHours: {},
      },
      {
        id: "branch-b",
        name: "Cabang Bandung",
        city: "Bandung",
        address: "Jl. Asia Afrika",
        operatingHours: {},
      },
    ];
    state.orderGroups = [
      {
        id: "group-1",
        userId: "user-1",
        contactPhone: "081234567890",
        contactEmail: "user@example.invalid",
        paymentStatus: "paid",
        paymentMethod: "qris",
        paymentFailureReason: null,
        subtotal: "300000",
        shippingCost: "20000",
        discount: "0",
        serviceFee: "0",
        ppnRate: "0",
        ppnAmount: "0",
        total: "320000",
        snapRedirectUrl: null,
        createdAt: new Date("2026-12-07T10:00:00Z"),
      },
    ];
    state.orders = [
      {
        id: "ord-a",
        orderGroupId: "group-1",
        userId: "user-1",
        branchId: "branch-a",
        status: "completed",
        paymentStatus: "paid",
        paymentMethod: "qris",
        paymentFailureReason: null,
        fulfillmentMethod: "pickup",
        fulfillmentBlockedReason: null,
        pickupCode: "PKP-111",
        pickupDate: "2026-12-08",
        pickupTime: "10:00",
        contactPhone: "081234567890",
        contactEmail: "user@example.invalid",
        subtotal: "200000",
        shippingCost: "0",
        discount: "0",
        serviceFee: "0",
        ppnRate: "0",
        ppnAmount: "0",
        total: "200000",
        pricingContractVersion: 0,
        pricingSnapshot: null,
        deliverySnapshot: null,
        snapRedirectUrl: null,
        createdAt: new Date("2026-12-07T10:00:00Z"),
      },
      {
        id: "ord-b",
        orderGroupId: "group-1",
        userId: "user-1",
        branchId: "branch-b",
        status: "processing",
        paymentStatus: "paid",
        paymentMethod: "qris",
        paymentFailureReason: null,
        fulfillmentMethod: "delivery",
        fulfillmentBlockedReason: null,
        pickupCode: null,
        pickupDate: null,
        pickupTime: null,
        contactPhone: "081234567890",
        contactEmail: "user@example.invalid",
        subtotal: "100000",
        shippingCost: "20000",
        discount: "0",
        serviceFee: "0",
        ppnRate: "0",
        ppnAmount: "0",
        total: "120000",
        pricingContractVersion: 0,
        pricingSnapshot: null,
        deliverySnapshot: null,
        snapRedirectUrl: null,
        createdAt: new Date("2026-12-07T10:00:01Z"),
      },
      {
        id: "ord-legacy",
        orderGroupId: null,
        userId: "user-1",
        branchId: "branch-a",
        status: "ready_for_pickup",
        paymentStatus: "paid",
        paymentMethod: "qris",
        paymentFailureReason: null,
        fulfillmentMethod: "pickup",
        fulfillmentBlockedReason: null,
        pickupCode: "PKP-LEG",
        pickupDate: "2026-12-08",
        pickupTime: "11:00",
        contactPhone: "081234567890",
        contactEmail: "user@example.invalid",
        subtotal: "150000",
        shippingCost: "0",
        discount: "0",
        serviceFee: "0",
        ppnRate: "0",
        ppnAmount: "0",
        total: "150000",
        pricingContractVersion: 0,
        pricingSnapshot: null,
        deliverySnapshot: null,
        snapRedirectUrl: null,
        createdAt: new Date("2026-12-06T10:00:00Z"),
      },
    ];
    state.orderItems = [
      {
        id: "oi-1",
        orderId: "ord-a",
        variantId: "var-1",
        productName: "Sepatu Lari",
        variantInfo: "42",
        price: "200000",
        quantity: 1,
        pricingContractVersion: 0,
        sourceUnitPrice: null,
        markdownAmount: null,
        goodsDiscountAmount: null,
        netLineAmount: null,
        createdAt: new Date("2026-12-07T10:00:00Z"),
        productId: "prod-1",
        thumbnail: null,
        slug: "sepatu-lari",
      },
      {
        id: "oi-2",
        orderId: "ord-b",
        variantId: "var-2",
        productName: "Kaos Lari",
        variantInfo: "M",
        price: "100000",
        quantity: 1,
        pricingContractVersion: 0,
        sourceUnitPrice: null,
        markdownAmount: null,
        goodsDiscountAmount: null,
        netLineAmount: null,
        createdAt: new Date("2026-12-07T10:00:01Z"),
        productId: "prod-2",
        thumbnail: null,
        slug: "kaos-lari",
      },
      {
        id: "oi-3",
        orderId: "ord-legacy",
        variantId: "var-3",
        productName: "Topi Lari",
        variantInfo: null,
        price: "150000",
        quantity: 1,
        pricingContractVersion: 0,
        sourceUnitPrice: null,
        markdownAmount: null,
        goodsDiscountAmount: null,
        netLineAmount: null,
        createdAt: new Date("2026-12-06T10:00:00Z"),
        productId: "prod-3",
        thumbnail: null,
        slug: "topi-lari",
      },
    ];
    state.shipments = [
      {
        id: "ship-1",
        orderId: "ord-b",
        state: "booked",
        awb: "AWB-BDG-1",
        trackingUrl: "https://track.example.invalid/AWB-BDG-1",
        latestStatus: "BOOKED",
        deliveredAt: null,
        podUrl: null,
      },
    ];
    state.trackingEvents = [];
    state.redemptions = [];
  });

  it("GET /api/orders mengelompokkan transaksi berdasarkan Order Group dan tetap mendukung order legacy", async () => {
    const response = await listOrders();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(2);

    const groupEntry = body.data.find((entry: { id: string }) => entry.id === "group-1");
    expect(groupEntry).toBeDefined();
    expect(groupEntry.status).toBe("partially_completed");
    expect(groupEntry.total).toBe("320000");
    expect(groupEntry.branches).toHaveLength(2);
    expect(groupEntry.branches.map((b: { branchName: string }) => b.branchName)).toEqual([
      "Cabang Jakarta",
      "Cabang Bandung",
    ]);

    const legacyEntry = body.data.find((entry: { id: string }) => entry.id === "ord-legacy");
    expect(legacyEntry).toBeDefined();
    expect(legacyEntry.status).toBe("ready_for_pickup");
    expect(legacyEntry.branches).toHaveLength(1);
  });

  it("GET /api/orders/[id] menerima orderGroupId dan mengembalikan DTO gabungan + branches[] lengkap", async () => {
    const response = await getOrderDetail(
      new NextRequest("http://localhost:3000/api/orders/group-1"),
      { params: Promise.resolve({ id: "group-1" }) }
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.id).toBe("group-1");
    expect(body.data.status).toBe("partially_completed");
    expect(body.data.branches).toHaveLength(2);
    expect(body.data.branches[0].pickupCode).toBe("PKP-111");
    expect(body.data.branches[1].shipment.awb).toBe("AWB-BDG-1");
  });

  it("GET /api/orders/[id] menandai paid_blocked bila salah satu cabang memiliki fulfillmentBlockedReason", async () => {
    state.orders[1].fulfillmentBlockedReason = "JUBELIO_SETTLEMENT_AMBIGUOUS";

    const response = await getOrderDetail(
      new NextRequest("http://localhost:3000/api/orders/group-1"),
      { params: Promise.resolve({ id: "group-1" }) }
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.status).toBe("paid_blocked");
    expect(body.data.fulfillmentBlockedReason).toBe("Sedang diverifikasi toko");
  });

  it("GET /api/orders/[id] tetap mendukung orderId legacy (order_group_id IS NULL)", async () => {
    const response = await getOrderDetail(
      new NextRequest("http://localhost:3000/api/orders/ord-legacy"),
      { params: Promise.resolve({ id: "ord-legacy" }) }
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.id).toBe("ord-legacy");
    expect(body.data.pickupCode).toBe("PKP-LEG");
    expect(body.data.branches).toHaveLength(1);
  });
});
