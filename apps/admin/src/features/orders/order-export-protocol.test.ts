import { describe, expect, it, vi } from "vitest";
import {
  MAX_EXPORT_ITEMS,
  OrderExportCapacityError,
  type OrderExportEvent,
  type OrderExportRow,
} from "./order-export-contract";
import {
  ORDER_EXPORT_COLUMN_COUNT,
  OrderExportEmptyError,
  OrderExportStreamError,
  consumeOrderExportStream,
  parseOrderExportEvent,
} from "./order-export-protocol";

function makeRow(id: string): OrderExportRow {
  const row: OrderExportRow = Array.from(
    { length: ORDER_EXPORT_COLUMN_COUNT },
    () => null,
  );
  row[0] = id;
  row[1] = "2026-12-13T16:50:00.000Z";
  row[2] = "Jakarta";
  row[3] = "300000.00";
  row[9] = "Kaus Lari";
  row[11] = "2";
  return row;
}

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index++]));
      } else {
        controller.close();
      }
    },
  });
}

function ndjson(events: OrderExportEvent[]): string {
  return events.map((event) => JSON.stringify(event)).join("\n") + "\n";
}

describe("parseOrderExportEvent", () => {
  it("menerima meta, row 39 kolom, end, dan error yang valid", () => {
    const meta = parseOrderExportEvent(
      JSON.stringify({
        type: "meta",
        version: 1,
        generatedAt: "2026-12-13T17:00:00.000Z",
        totalItems: 2,
      }),
    );
    expect(meta).toEqual({
      type: "meta",
      version: 1,
      generatedAt: "2026-12-13T17:00:00.000Z",
      totalItems: 2,
    });

    const row = makeRow("ORD-001");
    const parsedRow = parseOrderExportEvent(
      JSON.stringify({ type: "row", seq: 1, row }),
    );
    expect(parsedRow).toEqual({ type: "row", seq: 1, row });

    expect(
      parseOrderExportEvent(
        JSON.stringify({ type: "end", items: 2, orders: 1 }),
      ),
    ).toEqual({ type: "end", items: 2, orders: 1 });

    expect(
      parseOrderExportEvent(JSON.stringify({ type: "error", code: "capacity" })),
    ).toEqual({ type: "error", code: "capacity" });
  });

  it("menolak versi kontrak tidak dikenal, panjang kolom salah, dan tipe sel ilegal", () => {
    expect(() =>
      parseOrderExportEvent(
        JSON.stringify({
          type: "meta",
          version: 2,
          generatedAt: "2026-12-13T17:00:00.000Z",
        }),
      ),
    ).toThrow(OrderExportStreamError);

    expect(() =>
      parseOrderExportEvent(
        JSON.stringify({ type: "row", seq: 1, row: ["ORD-1"] }),
      ),
    ).toThrow(OrderExportStreamError);

    const badCellRow = makeRow("ORD-1") as unknown[];
    badCellRow[3] = 300000;
    expect(() =>
      parseOrderExportEvent(
        JSON.stringify({ type: "row", seq: 1, row: badCellRow }),
      ),
    ).toThrow(OrderExportStreamError);

    const nullOrderIdRow = makeRow("ORD-1");
    nullOrderIdRow[0] = null;
    expect(() =>
      parseOrderExportEvent(
        JSON.stringify({ type: "row", seq: 1, row: nullOrderIdRow }),
      ),
    ).toThrow(OrderExportStreamError);

    const blankOrderIdRow = makeRow("   ");
    expect(() =>
      parseOrderExportEvent(
        JSON.stringify({ type: "row", seq: 1, row: blankOrderIdRow }),
      ),
    ).toThrow(OrderExportStreamError);

    expect(() =>
      parseOrderExportEvent(
        JSON.stringify({
          type: "meta",
          version: 1,
          generatedAt: "2026-12-13T17:00:00.000Z",
          totalItems: MAX_EXPORT_ITEMS + 1,
        }),
      ),
    ).toThrow(OrderExportStreamError);

    expect(() => parseOrderExportEvent("{broken json")).toThrow(
      OrderExportStreamError,
    );
  });
});

describe("consumeOrderExportStream", () => {
  it("memproses chunk terpotong di tengah baris, melaporkan progres receiving lalu building sebelum return", async () => {
    const row1 = makeRow("ORD-001");
    const row2 = makeRow("ORD-002");
    const payload = ndjson([
      {
        type: "meta",
        version: 1,
        generatedAt: "2026-12-13T17:05:00.000Z",
        totalItems: 2,
      },
      { type: "row", seq: 1, row: row1 },
      { type: "row", seq: 2, row: row2 },
      { type: "end", items: 2, orders: 2 },
    ]);

    // Potong di tengah baris JSON untuk memastikan buffering NDJSON bekerja.
    const splitA = payload.slice(0, 47);
    const splitB = payload.slice(47, 190);
    const splitC = payload.slice(190);

    const progressLog: Array<{
      phase: "receiving" | "building";
      receivedItems: number;
      totalItems?: number;
    }> = [];
    const collectedRows: OrderExportRow[] = [];

    const result = await consumeOrderExportStream({
      stream: streamFromChunks([splitA, splitB, splitC]),
      onProgress: (progress) => progressLog.push(progress),
      buildWorkbook: async (rows) => {
        for await (const row of rows) {
          collectedRows.push(row);
        }
        // Pastikan fase building sudah diumumkan saat generator selesai sebelum buildWorkbook return.
        expect(progressLog.at(-1)).toEqual({
          phase: "building",
          receivedItems: 2,
          totalItems: 2,
        });
        return new Uint8Array([80, 75, 3, 4]).buffer;
      },
    });

    expect(collectedRows).toEqual([row1, row2]);
    expect(result.generatedAt).toBe("2026-12-13T17:05:00.000Z");
    expect(result.items).toBe(2);
    expect(result.orders).toBe(2);
    expect(result.buffer.byteLength).toBe(4);
    expect(progressLog.some((p) => p.phase === "receiving")).toBe(true);
    expect(progressLog.at(-1)?.phase).toBe("building");
  });

  it("gagal jika stream terputus tanpa event end", async () => {
    const payload = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
    ]);

    const buildWorkbook = vi.fn(async (rows: AsyncIterable<OrderExportRow>) => {
      for await (const _row of rows) {
        // konsumsi stream
      }
      return new ArrayBuffer(0);
    });

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([payload]),
        buildWorkbook,
      }),
    ).rejects.toMatchObject({
      name: "OrderExportStreamError",
      code: "protocol",
    });
  });

  it("gagal jika nomor urut seq loncat atau jumlah item di end tidak cocok", async () => {
    const wrongSeq = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 2, row: makeRow("ORD-001") },
      { type: "end", items: 1, orders: 1 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([wrongSeq]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({ code: "protocol" });

    const wrongCount = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "end", items: 2, orders: 1 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([wrongCount]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({ code: "protocol" });

    // Jumlah order di end tidak cocok dengan transisi nomor order kolom A (2 item order sama tapi end.orders = 2).
    const wrongOrdersTooHigh = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "row", seq: 2, row: makeRow("ORD-001") },
      { type: "end", items: 2, orders: 2 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([wrongOrdersTooHigh]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({
      name: "OrderExportStreamError",
      code: "protocol",
    });

    // Jumlah order di end lebih kecil dari transisi nomor order kolom A (2 order berbeda tapi end.orders = 1).
    const wrongOrdersTooLow = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "row", seq: 2, row: makeRow("ORD-002") },
      { type: "end", items: 2, orders: 1 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([wrongOrdersTooLow]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({
      name: "OrderExportStreamError",
      code: "protocol",
    });

    // Nomor order kolom A kosong/null pada stream ditolak.
    const emptyOrderIdRow = makeRow("ORD-001");
    emptyOrderIdRow[0] = "";
    const emptyOrderIdStream = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: emptyOrderIdRow },
      { type: "end", items: 1, orders: 1 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([emptyOrderIdStream]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({
      name: "OrderExportStreamError",
      code: "protocol",
    });
  });

  it("menerima beberapa item dalam order yang sama saat end.orders cocok dengan transisi kolom A", async () => {
    const multiItemPayload = ndjson([
      {
        type: "meta",
        version: 1,
        generatedAt: "2026-12-13T17:05:00.000Z",
        totalItems: 3,
      },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "row", seq: 2, row: makeRow("ORD-001") },
      { type: "row", seq: 3, row: makeRow("ORD-002") },
      { type: "end", items: 3, orders: 2 },
    ]);

    const result = await consumeOrderExportStream({
      stream: streamFromChunks([multiItemPayload]),
      buildWorkbook: async (rows) => {
        for await (const _row of rows) {
          // konsumsi
        }
        return new Uint8Array([80, 75, 3, 4]).buffer;
      },
    });

    expect(result.items).toBe(3);
    expect(result.orders).toBe(2);
  });

  it("gagal jika ada data tambahan setelah penanda end", async () => {
    const trailing = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "end", items: 1, orders: 1 },
      { type: "row", seq: 2, row: makeRow("ORD-002") },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([trailing]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({ code: "protocol" });
  });

  it("meneruskan kode error kapasitas dari event error terminal", async () => {
    const capacityError = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "error", code: "capacity" },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([capacityError]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({
      name: "OrderExportStreamError",
      code: "capacity",
    });
  });

  it("memetakan OrderExportCapacityError dari buildWorkbook menjadi code capacity bukan internal", async () => {
    const validStream = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "row", seq: 1, row: makeRow("ORD-001") },
      { type: "end", items: 1, orders: 1 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([validStream]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          throw new OrderExportCapacityError("Melebihi batas baris Excel");
        },
      }),
    ).rejects.toMatchObject({
      name: "OrderExportStreamError",
      code: "capacity",
    });
  });

  it("melempar OrderExportEmptyError jika end menyatakan 0 item tanpa menghasilkan file kosong", async () => {
    const emptyStream = ndjson([
      { type: "meta", version: 1, generatedAt: "2026-12-13T17:05:00.000Z" },
      { type: "end", items: 0, orders: 0 },
    ]);

    await expect(
      consumeOrderExportStream({
        stream: streamFromChunks([emptyStream]),
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toThrow(OrderExportEmptyError);
  });

  it("menghentikan pembacaan dan melempar AbortError saat signal dibatalkan", async () => {
    const controller = new AbortController();
    const cancelSpy = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        const enc = new TextEncoder();
        c.enqueue(
          enc.encode(
            JSON.stringify({
              type: "meta",
              version: 1,
              generatedAt: "2026-12-13T17:05:00.000Z",
            }) + "\n",
          ),
        );
      },
      cancel: cancelSpy,
    });

    controller.abort();

    await expect(
      consumeOrderExportStream({
        stream,
        signal: controller.signal,
        buildWorkbook: async (rows) => {
          for await (const _row of rows) {
            // konsumsi
          }
          return new ArrayBuffer(0);
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelSpy).toHaveBeenCalled();
  });
});
