import { describe, expect, it, vi } from "vitest";
import {
  buildOrderExportSearchParams,
  extractOrderExportFilters,
  formatOrderExportFilename,
  formatOrderExportProgress,
  getOrderExportErrorMessage,
  startOrderExport,
  type OrderExportProgress,
  type OrderExportWorkerLike,
} from "./order-export-client";
import type {
  OrderExportWorkerInMessage,
  OrderExportWorkerOutMessage,
} from "./order-export.worker";

function createFakeWorker() {
  const sent: OrderExportWorkerInMessage[] = [];
  let terminated = false;

  const worker: OrderExportWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message: OrderExportWorkerInMessage) {
      sent.push(message);
    },
    terminate() {
      terminated = true;
    },
  };

  return {
    worker,
    sent,
    isTerminated: () => terminated,
    emit(message: OrderExportWorkerOutMessage) {
      worker.onmessage?.({ data: message } as MessageEvent<OrderExportWorkerOutMessage>);
    },
    crash() {
      worker.onerror?.({
        type: "error",
        message: "worker crashed",
      } as ErrorEvent);
    },
  };
}

describe("filter parity helpers", () => {
  it("memetakan tab delivery, pickup, dan all tanpa menyertakan page atau limit", () => {
    const deliveryParams = buildOrderExportSearchParams(
      extractOrderExportFilters(
        new URLSearchParams(
          "tab=delivery&queue=monitoring&stage=Menunggu%20kurir&issues=1&branchId=b1&search=ORD&from=2026-12-01&to=2026-12-13&page=2&limit=20&status=paid&pickupFrom=2026-12-02",
        ),
      ),
    );
    expect(deliveryParams.get("fulfillment")).toBe("delivery");
    expect(deliveryParams.get("queue")).toBe("monitoring");
    expect(deliveryParams.get("stage")).toBe("Menunggu kurir");
    expect(deliveryParams.get("issues")).toBe("1");
    expect(deliveryParams.get("branchId")).toBe("b1");
    expect(deliveryParams.get("search")).toBe("ORD");
    expect(deliveryParams.get("from")).toBe("2026-12-01");
    expect(deliveryParams.get("to")).toBe("2026-12-13");
    expect(deliveryParams.has("page")).toBe(false);
    expect(deliveryParams.has("limit")).toBe(false);
    expect(deliveryParams.has("status")).toBe(false);
    expect(deliveryParams.has("pickupFrom")).toBe(false);

    const pickupParams = buildOrderExportSearchParams(
      extractOrderExportFilters(
        new URLSearchParams(
          "tab=pickup&status=processing&pickupFrom=2026-12-10&pickupTo=2026-12-14&page=3",
        ),
      ),
    );
    expect(pickupParams.get("fulfillment")).toBe("pickup");
    expect(pickupParams.get("status")).toBe("processing");
    expect(pickupParams.get("pickupFrom")).toBe("2026-12-10");
    expect(pickupParams.get("pickupTo")).toBe("2026-12-14");
    expect(pickupParams.has("queue")).toBe(false);
    expect(pickupParams.has("page")).toBe(false);

    const allParams = buildOrderExportSearchParams(
      extractOrderExportFilters(
        new URLSearchParams("tab=all&status=completed&branchId=b2&page=4"),
      ),
    );
    expect(allParams.has("fulfillment")).toBe(false);
    expect(allParams.get("status")).toBe("completed");
    expect(allParams.get("branchId")).toBe("b2");
    expect(allParams.has("queue")).toBe(false);
    expect(allParams.has("pickupFrom")).toBe(false);
  });

  it("meneruskan reminder=packing dari URL daftar ke query export dan menjaga paritas", () => {
    const reminderParams = buildOrderExportSearchParams(
      extractOrderExportFilters(
        new URLSearchParams(
          "tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing&search=ORD&page=2",
        ),
      ),
    );
    expect(reminderParams.get("fulfillment")).toBe("delivery");
    expect(reminderParams.get("queue")).toBe("actionable");
    expect(reminderParams.get("stage")).toBe("Siapkan barang");
    expect(reminderParams.get("reminder")).toBe("packing");
    expect(reminderParams.has("page")).toBe(false);
    expect(reminderParams.has("limit")).toBe(false);

    // Nilai reminder lain tidak pernah diteruskan (server menolaknya).
    const unknownParams = buildOrderExportSearchParams(
      extractOrderExportFilters(
        new URLSearchParams(
          "tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=daily",
        ),
      ),
    );
    expect(unknownParams.has("reminder")).toBe(false);

    // Tab bukan delivery tidak membawa reminder.
    const pickupParams = buildOrderExportSearchParams(
      extractOrderExportFilters(
        new URLSearchParams("tab=pickup&reminder=packing"),
      ),
    );
    expect(pickupParams.has("reminder")).toBe(false);
  });
});

describe("formatOrderExportFilename & formatOrderExportProgress", () => {
  it("memformat nama file pesanan-YYYYMMDD-HHmm.xlsx", () => {
    const filename = formatOrderExportFilename("2026-12-13T09:30:00.000Z");
    expect(filename).toMatch(/^pesanan-\d{8}-\d{4}\.xlsx$/);
  });

  it("memformat teks progres sesuai kontrak UX dengan dan tanpa totalItems", () => {
    expect(
      formatOrderExportProgress({ phase: "preparing", receivedItems: 0 }),
    ).toBe("Menyiapkan data pesanan...");

    expect(
      formatOrderExportProgress({ phase: "receiving", receivedItems: 12000 }),
    ).toBe("Mengambil data pesanan... 12.000 item");

    expect(
      formatOrderExportProgress({
        phase: "receiving",
        receivedItems: 12000,
        totalItems: 50000,
      }),
    ).toBe("Mengambil data pesanan... 12.000 / 50.000 item (24%)");

    expect(
      formatOrderExportProgress({
        phase: "building",
        receivedItems: 50000,
        totalItems: 50000,
      }),
    ).toBe("Membuat file Excel...");
  });

  it("memetakan pesan error sesuai blueprint UX", () => {
    expect(getOrderExportErrorMessage("forbidden")).toBe(
      "Anda tidak memiliki izin export pesanan.",
    );
    expect(getOrderExportErrorMessage("unauthorized")).toBe(
      "Anda tidak memiliki izin export pesanan.",
    );
    expect(getOrderExportErrorMessage("invalid_filter")).toBe(
      "Periksa filter pesanan.",
    );
    expect(getOrderExportErrorMessage("capacity")).toBe(
      "Data terlalu banyak untuk satu sheet. Persempit filter lalu coba lagi.",
    );
    expect(getOrderExportErrorMessage("protocol")).toBe(
      "Excel gagal dibuat. Coba lagi.",
    );
  });
});

describe("startOrderExport", () => {
  it("mengelola progres worker, memicu unduhan, dan membersihkan worker saat selesai", async () => {
    const fake = createFakeWorker();
    const downloads: Array<{ buffer: ArrayBuffer; filename: string }> = [];
    const progressEvents: OrderExportProgress[] = [];

    const handle = startOrderExport(
      { fulfillment: "delivery", queue: "actionable", branchId: "b1" },
      (progress) => progressEvents.push(progress),
      {
        createWorker: () => fake.worker,
        triggerDownload: (buffer, filename) =>
          downloads.push({ buffer, filename }),
      },
    );

    expect(fake.sent).toEqual([
      { type: "start", query: "fulfillment=delivery&queue=actionable&branchId=b1" },
    ]);

    fake.emit({
      type: "progress",
      phase: "receiving",
      receivedItems: 25,
      totalItems: 50,
    });
    fake.emit({
      type: "progress",
      phase: "building",
      receivedItems: 50,
      totalItems: 50,
    });

    const buffer = new Uint8Array([80, 75, 3, 4]).buffer;
    fake.emit({
      type: "done",
      buffer,
      generatedAt: "2026-12-13T10:15:00.000Z",
      items: 50,
      orders: 20,
    });

    const outcome = await handle.promise;
    expect(outcome.status).toBe("success");
    if (outcome.status === "success") {
      expect(outcome.filename).toMatch(/^pesanan-\d{8}-\d{4}\.xlsx$/);
      expect(outcome.items).toBe(50);
      expect(outcome.orders).toBe(20);
    }
    expect(downloads).toHaveLength(1);
    expect(downloads[0].buffer.byteLength).toBe(4);
    expect(fake.isTerminated()).toBe(true);
    expect(progressEvents.map((p) => p.phase)).toEqual([
      "preparing",
      "receiving",
      "building",
    ]);
  });

  it("mengabaikan pesan terlambat dan tidak mengunduh file setelah dibatalkan", async () => {
    const fake = createFakeWorker();
    const triggerDownload = vi.fn();

    const handle = startOrderExport(
      { fulfillment: "pickup" },
      () => {},
      {
        createWorker: () => fake.worker,
        triggerDownload,
      },
    );

    handle.cancel();

    // Pesan terlambat setelah batal harus diabaikan.
    fake.emit({
      type: "done",
      buffer: new Uint8Array([1, 2, 3]).buffer,
      generatedAt: "2026-12-13T10:15:00.000Z",
      items: 1,
      orders: 1,
    });

    const outcome = await handle.promise;
    expect(outcome).toEqual({ status: "cancelled" });
    expect(fake.sent).toContainEqual({ type: "cancel" });
    expect(fake.isTerminated()).toBe(true);
    expect(triggerDownload).not.toHaveBeenCalled();
  });

  it("menangani hasil kosong tanpa file dan error izin dengan revalidasi policy", async () => {
    const fakeEmpty = createFakeWorker();
    const triggerDownload = vi.fn();
    const emptyHandle = startOrderExport(
      {},
      () => {},
      {
        createWorker: () => fakeEmpty.worker,
        triggerDownload,
      },
    );
    fakeEmpty.emit({ type: "empty" });
    expect(await emptyHandle.promise).toEqual({ status: "empty" });
    expect(triggerDownload).not.toHaveBeenCalled();
    expect(fakeEmpty.isTerminated()).toBe(true);

    const fakeForbidden = createFakeWorker();
    const onPolicyForbidden = vi.fn();
    const forbiddenHandle = startOrderExport(
      {},
      () => {},
      {
        createWorker: () => fakeForbidden.worker,
        triggerDownload,
        onPolicyForbidden,
      },
    );
    fakeForbidden.emit({ type: "error", code: "forbidden" });
    expect(await forbiddenHandle.promise).toEqual({
      status: "error",
      code: "forbidden",
      message: "Anda tidak memiliki izin export pesanan.",
    });
    expect(onPolicyForbidden).toHaveBeenCalledTimes(1);
    expect(fakeForbidden.isTerminated()).toBe(true);
  });

  it("menangani crash worker tanpa mengunduh file parsial", async () => {
    const fake = createFakeWorker();
    const triggerDownload = vi.fn();
    const handle = startOrderExport(
      {},
      () => {},
      {
        createWorker: () => fake.worker,
        triggerDownload,
      },
    );
    fake.crash();
    expect(await handle.promise).toEqual({
      status: "error",
      code: "internal",
      message: "Excel gagal dibuat. Coba lagi.",
    });
    expect(triggerDownload).not.toHaveBeenCalled();
    expect(fake.isTerminated()).toBe(true);
  });
});
