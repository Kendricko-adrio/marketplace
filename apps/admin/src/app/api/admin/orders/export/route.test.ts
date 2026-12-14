import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";
import { OrderExportCapacityError } from "@/features/orders/order-export-contract";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  allowed: vi.fn(),
  rows: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  createModuleLogger: () => mocks,
  withRequestContext: (handler: unknown) => handler,
}));
vi.mock("@/lib/rbac/guard", () => ({ guard: mocks.guard }));
vi.mock("@/lib/rbac/order-export-access", () => ({
  canExportOrders: mocks.allowed,
}));
vi.mock("@/features/orders/order-export-repository", () => ({
  readOrderExportRows: mocks.rows,
}));

const request = (query = "", signal?: AbortSignal) =>
  GET(
    new Request("http://localhost/api/admin/orders/export?" + query, { signal })
  );
const row = ["001", ...Array<string | null>(37).fill(null), "akhir"];
beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue({
    ok: true,
    ctx: { policy: {}, user: { id: "staff" } },
  });
  mocks.allowed.mockReturnValue(true);
  mocks.rows.mockImplementation(async function* () {
    yield row;
  });
});

it("mengirim satu item lengkap, bukan attachment atau parameter pencarian", async () => {
  const response = await request(
    "fulfillment=pickup&page=2&limit=1&search=private"
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("content-type")).toContain("application/x-ndjson");
  expect(response.headers.get("content-disposition")).toBeNull();
  const body = await response.text();
  expect(
    body
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
  ).toEqual([
    { type: "meta", version: 1, generatedAt: expect.any(String) },
    { type: "row", seq: 1, row },
    { type: "end", items: 1, orders: 1 },
  ]);
  expect(body + JSON.stringify(mocks.info.mock.calls)).not.toContain(
    "private"
  );
  expect(mocks.rows.mock.calls[0][0]).not.toHaveProperty("page");
  expect(mocks.rows.mock.calls[0][0]).not.toHaveProperty("limit");
});

it("memeriksa ulang akses sebelum membaca data", async () => {
  mocks.guard.mockResolvedValueOnce({
    ok: false,
    response: new Response(null, { status: 401 }),
  });
  const unauthorized = await request();
  expect(unauthorized.status).toBe(401);
  expect(unauthorized.headers.get("cache-control")).toBe("private, no-store");

  mocks.guard.mockResolvedValueOnce({
    ok: false,
    response: new Response(JSON.stringify({ success: false, code: "DENIED" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }),
  });
  const guardForbidden = await request();
  expect(guardForbidden.status).toBe(403);
  expect(guardForbidden.headers.get("cache-control")).toBe("private, no-store");

  mocks.allowed.mockReturnValue(false);
  const forbidden = await request();
  expect(forbidden.status).toBe(403);
  expect(forbidden.headers.get("cache-control")).toBe("private, no-store");
  expect(mocks.rows).not.toHaveBeenCalled();
});

it.each([
  "from=2026-02-30",
  "to=bad",
  "status=unknown",
  "stage=bad",
  "issues=maybe",
  "branchId=a&branchId=b",
  "fulfillment=delivery&status=completed",
  "other=1",
  "fulfillment=pickup&queue=all",
  "from=2026-12-14&to=2026-12-13",
  // Fase 7 #6 — kombinasi reminder=packing yang bertentangan/ambigu.
  "reminder=packing&reminder=packing",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&reminder=packing",
  "fulfillment=delivery&queue=monitoring&stage=Siapkan%20barang&reminder=packing",
  "fulfillment=delivery&queue=actionable&stage=Barang%20siap&reminder=packing",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&from=2026-12-13",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&to=2026-12-13",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&status=completed",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&pickupFrom=2026-12-13",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=daily",
  "fulfillment=pickup&reminder=packing",
])("menolak %s", async (query) => {
  const response = await request(query);
  expect(response.status).toBe(400);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(mocks.rows).not.toHaveBeenCalled();
});

it("membedakan kosong, kapasitas dan gagal sebelum stream", async () => {
  mocks.rows
    .mockImplementationOnce(async function* () {
      return;
    })
    .mockImplementationOnce(async function* () {
      throw new OrderExportCapacityError();
    })
    .mockImplementationOnce(async function* () {
      throw Error("secret");
    });
  for (const status of [204, 422, 500]) {
    const response = await request();
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(JSON.stringify(mocks.error.mock.calls)).not.toContain("secret");
});

it("tidak mengirim end jika pembacaan gagal setelah header", async () => {
  mocks.rows.mockImplementation(async function* () {
    yield row;
    throw Error("private");
  });
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(body).toContain('"type":"error"');
  expect(body).toContain('"code":"internal"');
  expect(body).not.toMatch(/private|"end"/);
  expect(JSON.stringify(mocks.error.mock.calls)).not.toContain("private");
});

it("mengirim error capacity tanpa end jika kapasitas terlampaui setelah header", async () => {
  mocks.rows.mockImplementation(async function* () {
    yield row;
    throw new OrderExportCapacityError("batas terlampaui");
  });
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(
    body
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
  ).toEqual([
    { type: "meta", version: 1, generatedAt: expect.any(String) },
    { type: "row", seq: 1, row },
    { type: "error", code: "capacity" },
  ]);
});

it("meneruskan filter tab delivery dan semua ke repository tanpa pagination", async () => {
  const deliveryRes = await request(
    "fulfillment=delivery&queue=monitoring&stage=Dalam+pengiriman&issues=1&branchId=br-1&from=2026-12-13&to=2026-12-14&page=5&limit=50"
  );
  expect(deliveryRes.status).toBe(200);
  await deliveryRes.text();
expect(mocks.rows.mock.calls[0][0]).toEqual({
    fulfillment: "delivery",
    queue: "monitoring",
    issuesOnly: true,
    stage: "Dalam pengiriman",
    status: null,
    branchId: "br-1",
    from: "2026-12-13",
    to: "2026-12-14",
    pickupFrom: null,
    pickupTo: null,
    search: null,
    reminder: null,
  });

  const allRes = await request("status=cancelled&from=2026-12-13&to=2026-12-13");
  expect(allRes.status).toBe(200);
  await allRes.text();
  expect(mocks.rows.mock.calls[1][0]).toEqual({
    fulfillment: null,
    queue: "actionable",
    issuesOnly: false,
    stage: null,
    status: "cancelled",
    branchId: null,
    from: "2026-12-13",
    to: "2026-12-13",
    pickupFrom: null,
    pickupTo: null,
    search: null,
    reminder: null,
  });
});

it("menerima reminder=packing valid dan meneruskan filter pengingat ke repository tanpa pagination (Fase 7 #6)", async () => {
  const response = await request(
    "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&branchId=br-1&search=ORD"
  );
  expect(response.status).toBe(200);
  expect(mocks.rows).toHaveBeenCalledTimes(1);
  expect(mocks.rows.mock.calls[0][0]).toMatchObject({
    fulfillment: "delivery",
    queue: "actionable",
    stage: "Siapkan barang",
    reminder: "packing",
    branchId: "br-1",
    search: "ORD",
    from: null,
    to: null,
  });
  // Batas WIB dihitung repository dari waktu request (`now`), bukan dari
  // notifikasi/browser; route hanya membawa flag reminder.
  expect(mocks.rows.mock.calls[0][0]).not.toHaveProperty("page");
  expect(mocks.rows.mock.calls[0][0]).not.toHaveProperty("limit");
});

it.each(["reader", "signal"])(
  "membebaskan iterator walau pembaca lambat: %s",
  async (mode) => {
    const closed = vi.fn(),
      read = vi.fn();
    mocks.rows.mockImplementation(async function* () {
      try {
        for (;;) {
          read();
          yield row;
        }
      } finally {
        closed();
      }
    });
    const controller = new AbortController();
    const reader = (await request("", controller.signal)).body!.getReader();
    await reader.read();
    expect(read).toHaveBeenCalledTimes(1);
    if (mode === "reader") await reader.cancel();
    else controller.abort();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
  }
);
