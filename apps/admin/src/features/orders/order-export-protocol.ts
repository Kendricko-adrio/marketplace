import {
  MAX_EXPORT_ITEMS,
  OrderExportCapacityError,
  type OrderExportEvent,
  type OrderExportRow,
} from "./order-export-contract";

export const ORDER_EXPORT_COLUMN_COUNT = 39;

export type OrderExportErrorCode =
  | "unauthorized"
  | "forbidden"
  | "invalid_filter"
  | "capacity"
  | "network"
  | "protocol"
  | "internal";

export class OrderExportStreamError extends Error {
  readonly code: OrderExportErrorCode;

  constructor(code: OrderExportErrorCode, message: string) {
    super(message);
    this.name = "OrderExportStreamError";
    this.code = code;
  }
}

export class OrderExportEmptyError extends Error {
  constructor(message = "Tidak ada item pesanan untuk diekspor.") {
    super(message);
    this.name = "OrderExportEmptyError";
  }
}

function createAbortError(): Error {
  const error = new Error("Export dibatalkan.");
  error.name = "AbortError";
  return error;
}

function isNonNegativeInt(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

function isPositiveInt(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= max
  );
}

function isValidExportRow(value: unknown): value is OrderExportRow {
  if (!Array.isArray(value) || value.length !== ORDER_EXPORT_COLUMN_COUNT) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    const cell = value[i];
    if (cell !== null && typeof cell !== "string") {
      return false;
    }
  }
  return true;
}

/**
 * Parse dan validasi satu baris NDJSON dari endpoint export pesanan.
 * Melempar OrderExportStreamError("protocol") bila struktur atau tipe melanggar kontrak.
 */
export function parseOrderExportEvent(rawLine: string): OrderExportEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawLine);
  } catch {
    throw new OrderExportStreamError(
      "protocol",
      "Baris NDJSON export tidak valid.",
    );
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new OrderExportStreamError(
      "protocol",
      "Record export harus berupa objek JSON.",
    );
  }

  const record = parsed as Record<string, unknown>;
  switch (record.type) {
    case "meta": {
      if (record.version !== 1) {
        throw new OrderExportStreamError(
          "protocol",
          "Versi kontrak export tidak didukung.",
        );
      }
      if (
        typeof record.generatedAt !== "string" ||
        record.generatedAt.length === 0 ||
        Number.isNaN(Date.parse(record.generatedAt))
      ) {
        throw new OrderExportStreamError(
          "protocol",
          "Timestamp generatedAt pada meta tidak valid.",
        );
      }
      if (
        record.totalItems !== undefined &&
        !isNonNegativeInt(record.totalItems, MAX_EXPORT_ITEMS)
      ) {
        throw new OrderExportStreamError(
          "protocol",
          "totalItems pada meta tidak valid atau melebihi kapasitas.",
        );
      }
      return record.totalItems === undefined
        ? { type: "meta", version: 1, generatedAt: record.generatedAt }
        : {
            type: "meta",
            version: 1,
            generatedAt: record.generatedAt,
            totalItems: record.totalItems,
          };
    }

    case "row": {
      if (!isPositiveInt(record.seq, MAX_EXPORT_ITEMS)) {
        throw new OrderExportStreamError(
          "protocol",
          "Nomor urut baris export tidak valid.",
        );
      }
      if (!isValidExportRow(record.row)) {
        throw new OrderExportStreamError(
          "protocol",
          "Baris export harus tepat 39 kolom bertipe string atau null.",
        );
      }
      if (
        typeof record.row[0] !== "string" ||
        record.row[0].trim().length === 0
      ) {
        throw new OrderExportStreamError(
          "protocol",
          "Nomor order pada kolom A tidak boleh kosong.",
        );
      }
      return {
        type: "row",
        seq: record.seq,
        row: record.row,
      };
    }

    case "end": {
      if (
        !isNonNegativeInt(record.items, MAX_EXPORT_ITEMS) ||
        !isNonNegativeInt(record.orders, MAX_EXPORT_ITEMS)
      ) {
        throw new OrderExportStreamError(
          "protocol",
          "Ringkasan jumlah pada event end tidak valid.",
        );
      }
      return {
        type: "end",
        items: record.items,
        orders: record.orders,
      };
    }

    case "error": {
      if (record.code !== "capacity" && record.code !== "internal") {
        throw new OrderExportStreamError(
          "protocol",
          "Kode error stream export tidak dikenal.",
        );
      }
      return {
        type: "error",
        code: record.code,
      };
    }

    default:
      throw new OrderExportStreamError(
        "protocol",
        "Tipe event stream export tidak dikenal.",
      );
  }
}

export interface StreamProgressUpdate {
  phase: "receiving" | "building";
  receivedItems: number;
  totalItems?: number;
}

export interface ConsumeOrderExportStreamOptions {
  stream: ReadableStream<Uint8Array>;
  buildWorkbook: (rows: AsyncIterable<OrderExportRow>) => Promise<ArrayBuffer>;
  onProgress?: (progress: StreamProgressUpdate) => void;
  signal?: AbortSignal;
}

export interface ConsumeOrderExportStreamResult {
  buffer: ArrayBuffer;
  generatedAt: string;
  items: number;
  orders: number;
}

const PROGRESS_ROW_INTERVAL = 100;
const PROGRESS_TIME_INTERVAL_MS = 100;

/**
 * Membaca stream NDJSON secara bertahap, memvalidasi urutan/jumlah/penanda akhir,
 * mengalirkan baris langsung ke buildWorkbook, dan mengumumkan fase "building"
 * tepat sebelum generator selesai.
 */
export async function consumeOrderExportStream(
  options: ConsumeOrderExportStreamOptions,
): Promise<ConsumeOrderExportStreamResult> {
  const { stream, buildWorkbook, onProgress, signal } = options;

  let generatedAt: string | null = null;
  let totalItems: number | undefined;
  let endItems: number | null = null;
  let endOrders: number | null = null;
  let receivedRows = 0;
  let receivedOrders = 0;
  let lastOrderId: string | null = null;

  async function* rowGenerator(): AsyncGenerator<OrderExportRow, void, void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let sawMeta = false;
    let sawEnd = false;
    let lastEmitAt = 0;
    let streamFinished = false;

    const processLine = (rawLine: string): OrderExportRow | null => {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0) return null;

      if (sawEnd) {
        throw new OrderExportStreamError(
          "protocol",
          "Terdapat data tambahan setelah penanda akhir stream.",
        );
      }

      const event = parseOrderExportEvent(trimmed);
      switch (event.type) {
        case "meta": {
          if (sawMeta) {
            throw new OrderExportStreamError(
              "protocol",
              "Event meta muncul lebih dari sekali.",
            );
          }
          sawMeta = true;
          generatedAt = event.generatedAt;
          totalItems = event.totalItems;
          return null;
        }
        case "row": {
          if (!sawMeta) {
            throw new OrderExportStreamError(
              "protocol",
              "Event row muncul sebelum event meta.",
            );
          }
          const expectedSeq = receivedRows + 1;
          if (event.seq !== expectedSeq) {
            throw new OrderExportStreamError(
              "protocol",
              `Urutan baris tidak sesuai: diharapkan ${expectedSeq}, diterima ${event.seq}.`,
            );
          }
          if (expectedSeq > MAX_EXPORT_ITEMS) {
            throw new OrderExportStreamError(
              "capacity",
              "Jumlah baris melebihi kapasitas maksimum satu sheet.",
            );
          }
          const orderId = event.row[0];
          if (typeof orderId !== "string" || orderId.trim().length === 0) {
            throw new OrderExportStreamError(
              "protocol",
              "Nomor order pada kolom A tidak boleh kosong.",
            );
          }
          if (orderId !== lastOrderId) {
            lastOrderId = orderId;
            receivedOrders += 1;
          }
          receivedRows = expectedSeq;
          const now = Date.now();
          if (
            receivedRows === 1 ||
            receivedRows % PROGRESS_ROW_INTERVAL === 0 ||
            now - lastEmitAt >= PROGRESS_TIME_INTERVAL_MS
          ) {
            lastEmitAt = now;
            onProgress?.({
              phase: "receiving",
              receivedItems: receivedRows,
              totalItems,
            });
          }
          return event.row;
        }
        case "end": {
          if (!sawMeta) {
            throw new OrderExportStreamError(
              "protocol",
              "Event end muncul sebelum event meta.",
            );
          }
          if (event.items !== receivedRows) {
            throw new OrderExportStreamError(
              "protocol",
              `Jumlah item tidak cocok: end=${event.items}, diterima=${receivedRows}.`,
            );
          }
          if (event.orders !== receivedOrders) {
            throw new OrderExportStreamError(
              "protocol",
              `Jumlah order tidak cocok: end=${event.orders}, diterima=${receivedOrders}.`,
            );
          }
          if (totalItems !== undefined && event.items !== totalItems) {
            throw new OrderExportStreamError(
              "protocol",
              `Jumlah item tidak cocok dengan total snapshot: meta=${totalItems}, end=${event.items}.`,
            );
          }
          sawEnd = true;
          endItems = event.items;
          endOrders = event.orders;
          return null;
        }
        case "error": {
          throw new OrderExportStreamError(
            event.code,
            event.code === "capacity"
              ? "Kapasitas export terlampaui."
              : "Terjadi kegagalan internal saat mengirim data export.",
          );
        }
      }
    };

    try {
      if (signal?.aborted) {
        throw createAbortError();
      }

      while (true) {
        if (signal?.aborted) {
          throw createAbortError();
        }
        const { done, value } = await reader.read();
        if (signal?.aborted) {
          throw createAbortError();
        }
        if (done) {
          streamFinished = true;
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex !== -1) {
          const line = buffer.slice(0, newlineIndex);
          buffer = buffer.slice(newlineIndex + 1);
          const row = processLine(line);
          if (row !== null) {
            yield row;
          }
          newlineIndex = buffer.indexOf("\n");
        }
      }

      buffer += decoder.decode();
      if (buffer.trim().length > 0) {
        const trailingLines = buffer.split("\n");
        for (const line of trailingLines) {
          const row = processLine(line);
          if (row !== null) {
            yield row;
          }
        }
      }

      if (!sawMeta || !sawEnd || endItems === null || endOrders === null) {
        throw new OrderExportStreamError(
          "protocol",
          "Stream export berhenti sebelum penanda akhir diterima.",
        );
      }

      if (endItems === 0 || receivedRows === 0) {
        throw new OrderExportEmptyError();
      }

      onProgress?.({
        phase: "building",
        receivedItems: receivedRows,
        totalItems,
      });
    } finally {
      if (!streamFinished) {
        await reader.cancel().catch(() => {});
      }
      reader.releaseLock();
    }
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await buildWorkbook(rowGenerator());
  } catch (error) {
    if (error instanceof OrderExportCapacityError) {
      throw new OrderExportStreamError(
        "capacity",
        error.message || "Kapasitas export terlampaui.",
      );
    }
    throw error;
  }

  if (signal?.aborted) {
    throw createAbortError();
  }

  if (generatedAt === null || endItems === null || endOrders === null) {
    throw new OrderExportStreamError(
      "protocol",
      "Stream export tidak selesai dengan metadata yang lengkap.",
    );
  }

  return {
    buffer,
    generatedAt,
    items: endItems,
    orders: endOrders,
  };
}
