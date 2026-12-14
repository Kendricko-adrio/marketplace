import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getPackingWindow } from "@/features/packing-reminders/packing-window";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  scope: vi.fn(),
  deliveryList: vi.fn(),
  listOrders: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  createModuleLogger: () => mocks,
  withRequestContext: (handler: unknown) => handler,
}));
vi.mock("@/lib/rbac/guard", () => ({ guard: mocks.guard }));
vi.mock("@/lib/rbac/branch-scope", () => ({
  branchScopeFromAuthorization: mocks.scope,
}));
// Konstanta (DELIVERY_QUEUES, PACKING_REMINDER_STAGE) tetap asli untuk parser;
// hanya query daftar yang dimock agar tes HTTP tidak menyentuh DB.
vi.mock("@/lib/delivery-work-list", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/delivery-work-list")>();
  return { ...actual, listDeliveryWork: mocks.deliveryList };
});
vi.mock("@/features/orders/list-orders-repository", () => ({
  listOrders: mocks.listOrders,
}));

/** Pemeriksaan terkontrol: 15 Des 2026 pukul 08.00 WIB tepat. */
const FAKE_NOW = new Date("2026-12-15T01:00:00.000Z");

const request = (query = "") =>
  GET(new NextRequest("http://localhost/api/admin/orders?" + query));

const emptyPagination = {
  page: 1,
  limit: 20,
  total: 0,
  baseTotal: 0,
  totalPages: 0,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue({
    ok: true,
    ctx: { user: { id: "staff" }, authorization: {} },
  });
  mocks.scope.mockReturnValue({ mode: "own", branchId: "branch-1" });
  mocks.deliveryList.mockResolvedValue({ data: [], pagination: emptyPagination });
  mocks.listOrders.mockResolvedValue({ data: [], pagination: emptyPagination });
});

afterEach(() => {
  vi.useRealTimers();
});

it("menerima reminder=packing valid dan meneruskan batas WIB server (00.00 WIB hari klik) ke daftar", async () => {
  // Jam server dibekukan: route harus memakai waktu SERVER, bukan browser.
  vi.useFakeTimers({ now: FAKE_NOW, toFake: ["Date"] });

  const response = await request(
    "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&limit=20"
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.success).toBe(true);

  expect(mocks.deliveryList).toHaveBeenCalledTimes(1);
  const input = mocks.deliveryList.mock.calls[0][1];
  expect(input.scope).toEqual({ mode: "own", branchId: "branch-1" });
  expect(input.queue).toBe("actionable");
  expect(input.stage).toBe("Siapkan barang");
  // Batas eksklusif = 00.00 WIB hari pemeriksaan server (15 Des 00.00 WIB
  // = 2026-12-14T17:00Z), dihitung route dari jam server.
  expect(input.reminderBefore).toEqual(getPackingWindow(FAKE_NOW).before);
  expect(mocks.listOrders).not.toHaveBeenCalled();
});

it("request delivery tanpa reminder tidak membawa batas khusus", async () => {
  const response = await request("fulfillment=delivery&queue=actionable");
  expect(response.status).toBe(200);
  expect(mocks.deliveryList.mock.calls[0][1].reminderBefore).toBeNull();
});

it.each([
  // Parameter reminder berulang (ambigu).
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&reminder=packing",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&queue=monitoring",
  // Antrean/tahap bertentangan dengan kontrak pengingat.
  "fulfillment=delivery&queue=monitoring&stage=Siapkan%20barang&reminder=packing",
  "fulfillment=delivery&queue=actionable&stage=Barang%20siap&reminder=packing",
  "fulfillment=delivery&queue=actionable&reminder=packing",
  // Dua aturan tanggal tidak boleh digabung diam-diam.
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&from=2026-12-13",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&to=2026-12-13",
  // Filter lintas mode pada tab delivery.
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&status=completed",
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&pickupFrom=2026-12-13",
  // Mode tidak dikenal atau tab lain.
  "fulfillment=delivery&queue=actionable&stage=Siapkan%20barang&reminder=daily",
  "fulfillment=pickup&reminder=packing",
])("menolak kombinasi reminder tidak sah dengan 400: %s", async (query) => {
  const response = await request(query);
  expect(response.status).toBe(400);
  const body = await response.json();
  expect(body.success).toBe(false);
  expect(body.error).toBe(
    query.startsWith("fulfillment=pickup") ? "Invalid fulfillment" : "Invalid delivery filters"
  );
  expect(mocks.deliveryList).not.toHaveBeenCalled();
  expect(mocks.listOrders).not.toHaveBeenCalled();
});
