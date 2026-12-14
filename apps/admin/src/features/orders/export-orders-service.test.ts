import { describe, expect, it, vi } from "vitest";
import {
  OrderExportCapacityError,
  type OrderExportEvent,
  type OrderExportRow,
} from "./order-export-contract";
import { exportOrders } from "./export-orders-service";
import type { OrderListFilters } from "./order-list-filters";

vi.mock("./order-export-repository", () => ({
  readOrderExportRows: vi.fn(),
}));

const baseFilters: OrderListFilters = {
  fulfillment: "pickup",
  queue: "actionable",
  issuesOnly: false,
  stage: null,
  status: null,
  branchId: null,
  from: "2026-12-13",
  to: "2026-12-13",
  pickupFrom: null,
  pickupTo: null,
  search: null,
  reminder: null,
};

function makeRow(orderId: string, itemLabel: string): OrderExportRow {
  return [orderId, ...Array<string | null>(37).fill(null), itemLabel];
}

async function drainEvents(
  pullNext: () => Promise<OrderExportEvent[] | null>
): Promise<OrderExportEvent[]> {
  const events: OrderExportEvent[] = [];
  for (;;) {
    const batch = await pullNext();
    if (!batch) break;
    events.push(...batch);
  }
  return events;
}

describe("exportOrders", () => {
  it("mengembalikan empty saat repository tidak menghasilkan baris", async () => {
    const readRows = vi.fn(async function* () {
      return;
    });
    const result = await exportOrders(
      { filters: baseFilters, actorId: "staff-1", readRows },
      new AbortController().signal
    );
    expect(result).toEqual({ kind: "empty" });
  });

  it("mengembalikan capacity_exceeded bila kapasitas terlampaui saat preflight", async () => {
    const readRows = vi.fn(async function* () {
      throw new OrderExportCapacityError("too many rows");
    });
    const result = await exportOrders(
      { filters: baseFilters, actorId: "staff-1", readRows },
      new AbortController().signal
    );
    expect(result).toEqual({ kind: "capacity_exceeded" });
  });

  it("meneruskan error tak terduga saat preflight ke caller", async () => {
    const readRows = vi.fn(async function* () {
      throw new Error("db connection refused");
    });
    await expect(
      exportOrders(
        { filters: baseFilters, actorId: "staff-1", readRows },
        new AbortController().signal
      )
    ).rejects.toThrow("db connection refused");
  });

  it("mengalirkan meta, row berurut mulai 1, dan end dengan hitungan order unik lintas item", async () => {
    const rowA1 = makeRow("ORD-001", "item-1");
    const rowA2 = makeRow("ORD-001", "item-2");
    const rowB1 = makeRow("ORD-002", "item-3");
    const readRows = vi.fn(async function* () {
      yield rowA1;
      yield rowA2;
      yield rowB1;
    });

    const result = await exportOrders(
      {
        filters: baseFilters,
        actorId: "staff-1",
        now: () => new Date("2026-12-13T10:00:00.000Z"),
        readRows,
      },
      new AbortController().signal
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const events = await drainEvents(() => result.session.pullNext());
    expect(events).toEqual([
      { type: "meta", version: 1, generatedAt: "2026-12-13T10:00:00.000Z" },
      { type: "row", seq: 1, row: rowA1 },
      { type: "row", seq: 2, row: rowA2 },
      { type: "row", seq: 3, row: rowB1 },
      { type: "end", items: 3, orders: 2 },
    ]);
    expect(result.session.getStats()).toEqual({
      outcome: "completed",
      items: 3,
      orders: 2,
    });
  });

  it("menerapkan pull backpressure: tidak membaca baris berikutnya sebelum diminta", async () => {
    let pulled = 0;
    const closed = vi.fn();
    const readRows = vi.fn(async function* () {
      try {
        for (let i = 1; i <= 5; i += 1) {
          pulled += 1;
          yield makeRow(`ORD-00${i}`, `item-${i}`);
        }
      } finally {
        closed();
      }
    });

    const result = await exportOrders(
      { filters: baseFilters, actorId: "staff-1", readRows },
      new AbortController().signal
    );
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    expect(pulled).toBe(1);
    const first = await result.session.pullNext();
    expect(first?.map((e) => e.type)).toEqual(["meta", "row"]);
    expect(pulled).toBe(1);

    const second = await result.session.pullNext();
    expect(second?.map((e) => e.type)).toEqual(["row"]);
    expect(pulled).toBe(2);

    const stats = await result.session.close("aborted");
    expect(stats).toEqual({ outcome: "aborted", items: 2, orders: 2 });
    expect(closed).toHaveBeenCalledOnce();
  });

  it("mengirim error capacity tanpa end jika batas item terlampaui di tengah stream", async () => {
    const closed = vi.fn();
    const readRows = vi.fn(async function* () {
      try {
        yield makeRow("ORD-001", "item-1");
        yield makeRow("ORD-001", "item-2");
        yield makeRow("ORD-002", "item-3");
      } finally {
        closed();
      }
    });

    const result = await exportOrders(
      { filters: baseFilters, actorId: "staff-1", maxItems: 2, readRows },
      new AbortController().signal
    );
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const events = await drainEvents(() => result.session.pullNext());
    expect(events).toEqual([
      { type: "meta", version: 1, generatedAt: expect.any(String) },
      { type: "row", seq: 1, row: makeRow("ORD-001", "item-1") },
      { type: "row", seq: 2, row: makeRow("ORD-001", "item-2") },
      { type: "error", code: "capacity" },
    ]);
    expect(events.some((event) => event.type === "end")).toBe(false);
    expect(result.session.getStats().outcome).toBe("capacity_error");
    expect(closed).toHaveBeenCalledOnce();
  });

  it("mengirim error internal tanpa end bila repository gagal di tengah stream", async () => {
    const readRows = vi.fn(async function* () {
      yield makeRow("ORD-001", "item-1");
      throw new Error("secret db detail");
    });

    const result = await exportOrders(
      { filters: baseFilters, actorId: "staff-1", readRows },
      new AbortController().signal
    );
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const events = await drainEvents(() => result.session.pullNext());
    expect(events).toEqual([
      { type: "meta", version: 1, generatedAt: expect.any(String) },
      { type: "row", seq: 1, row: makeRow("ORD-001", "item-1") },
      { type: "error", code: "internal" },
    ]);
    expect(result.session.getStats().outcome).toBe("internal_error");
  });

  it("menolak baris yang panjangnya bukan 39 kolom", async () => {
    const readRows = vi.fn(async function* () {
      yield ["ORD-001", "terlalu-pendek"];
    });

    await expect(
      exportOrders(
        { filters: baseFilters, actorId: "staff-1", readRows },
        new AbortController().signal
      )
    ).rejects.toThrow();
  });

  it("membebaskan iterator segera saat AbortSignal dibatalkan", async () => {
    const closed = vi.fn();
    const readRows = vi.fn(async function* () {
      try {
        for (;;) {
          yield makeRow("ORD-001", "item");
        }
      } finally {
        closed();
      }
    });

    const controller = new AbortController();
    const result = await exportOrders(
      { filters: baseFilters, actorId: "staff-1", readRows },
      controller.signal
    );
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    await result.session.pullNext();
    controller.abort();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(await result.session.pullNext()).toBeNull();
  });
});
