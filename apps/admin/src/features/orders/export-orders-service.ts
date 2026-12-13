import {
  MAX_EXPORT_ITEMS,
  ORDER_EXPORT_COLUMN_COUNT,
  OrderExportCapacityError,
  type OrderExportEvent,
  type OrderExportRow,
} from "./order-export-contract";
import type { OrderListFilters } from "./order-list-filters";
import { readOrderExportRows } from "./order-export-repository";

export interface ExportOrdersInput {
  filters: OrderListFilters;
  actorId: string;
  batchSize?: number;
  maxItems?: number;
  now?: () => Date;
  readRows?: typeof readOrderExportRows;
}

export type OrderExportOutcome =
  | "completed"
  | "aborted"
  | "capacity_error"
  | "internal_error";

export interface OrderExportCompletionStats {
  outcome: OrderExportOutcome;
  items: number;
  orders: number;
}

export interface OrderExportStreamSession {
  readonly generatedAt: string;
  /**
   * Mengambil event wire berikutnya secara pull-on-demand.
   * Mengembalikan `null` saat stream sudah berakhir atau dibatalkan.
   */
  pullNext(): Promise<OrderExportEvent[] | null>;
  /**
   * Membebaskan iterator repository dan listener abort secara idempoten.
   */
  close(reason?: "completed" | "aborted"): Promise<OrderExportCompletionStats>;
  /** Ringkasan statistik aman untuk logging server. */
  getStats(): OrderExportCompletionStats;
}

export type ExportOrdersResult =
  | { kind: "empty" }
  | { kind: "capacity_exceeded" }
  | { kind: "aborted" }
  | { kind: "ready"; session: OrderExportStreamSession };

function isValidOrderExportRow(value: unknown): value is OrderExportRow {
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

async function safeReturnIterator(
  iterator: AsyncGenerator<OrderExportRow>
): Promise<void> {
  try {
    await iterator.return?.(undefined);
  } catch {
    // Abaikan kegagalan cleanup agar pembatalan tetap deterministik.
  }
}

/**
 * Use case export pesanan HQ:
 * - Preflight satu baris sebelum header 200 dikirim (membedakan 204/422/500).
 * - Pull backpressure per permintaan konsumen agar antrean server tetap terbatas.
 * - Validasi bentuk 39 kolom, batas kapasitas MAX_EXPORT_ITEMS, dan pelepasan
 *   iterator segera saat signal dibatalkan atau stream ditutup.
 */
export async function exportOrders(
  input: ExportOrdersInput,
  signal: AbortSignal
): Promise<ExportOrdersResult> {
  if (signal.aborted) {
    return { kind: "aborted" };
  }

  const maxItems = input.maxItems ?? MAX_EXPORT_ITEMS;
  const readRows = input.readRows ?? readOrderExportRows;
  const internalAbort = new AbortController();

  let iterator: AsyncGenerator<OrderExportRow>;
  if (input.batchSize !== undefined) {
    iterator = readRows(input.filters, internalAbort.signal, input.batchSize);
  } else {
    iterator = readRows(input.filters, internalAbort.signal);
  }

  let closed = false;
  let closePromise: Promise<OrderExportCompletionStats> | null = null;
  let finished = false;
  let sentMeta = false;
  let items = 0;
  let orders = 0;
  let lastOrderId: string | null = null;
  let outcome: OrderExportOutcome = "completed";

  const onExternalAbort = () => {
    if (!internalAbort.signal.aborted) {
      internalAbort.abort(signal.reason);
    }
    void closeSession("aborted");
  };

  const detachAbortListener = () => {
    signal.removeEventListener("abort", onExternalAbort);
  };

  signal.addEventListener("abort", onExternalAbort, { once: true });

  const closeSession = (
    reason: "completed" | "aborted" = "aborted"
  ): Promise<OrderExportCompletionStats> => {
    if (closePromise) return closePromise;
    finished = true;
    if (reason === "aborted" && outcome === "completed") {
      outcome = "aborted";
    }
    closePromise = (async () => {
      detachAbortListener();
      if (!internalAbort.signal.aborted) {
        internalAbort.abort();
      }
      if (!closed) {
        closed = true;
        await safeReturnIterator(iterator);
      }
      return { outcome, items, orders };
    })();
    return closePromise;
  };

  let firstResult: IteratorResult<OrderExportRow>;
  try {
    firstResult = await iterator.next();
  } catch (error) {
    if (signal.aborted || internalAbort.signal.aborted) {
      await closeSession("aborted");
      return { kind: "aborted" };
    }
    await closeSession("completed");
    if (error instanceof OrderExportCapacityError) {
      return { kind: "capacity_exceeded" };
    }
    throw error;
  }

  if (signal.aborted || internalAbort.signal.aborted) {
    await closeSession("aborted");
    return { kind: "aborted" };
  }

  if (firstResult.done) {
    closed = true;
    detachAbortListener();
    return { kind: "empty" };
  }

  if (!isValidOrderExportRow(firstResult.value)) {
    await closeSession("completed");
    throw new Error("Invalid order export row");
  }

  if (maxItems < 1) {
    await closeSession("completed");
    return { kind: "capacity_exceeded" };
  }

  let pendingFirstRow: OrderExportRow | null = firstResult.value;
  const generatedAt = (input.now ?? (() => new Date()))().toISOString();

  const recordOrder = (row: OrderExportRow) => {
    const orderId = row[0];
    if (orderId !== null && orderId !== lastOrderId) {
      orders += 1;
      lastOrderId = orderId;
    }
  };

  const session: OrderExportStreamSession = {
    generatedAt,

    async pullNext(): Promise<OrderExportEvent[] | null> {
      if (finished) return null;
      if (signal.aborted || internalAbort.signal.aborted) {
        await closeSession("aborted");
        return null;
      }

      if (!sentMeta) {
        sentMeta = true;
        const firstRow = pendingFirstRow!;
        pendingFirstRow = null;
        items = 1;
        recordOrder(firstRow);
        return [
          { type: "meta", version: 1, generatedAt },
          { type: "row", seq: 1, row: firstRow },
        ];
      }

      let nextResult: IteratorResult<OrderExportRow>;
      try {
        nextResult = await iterator.next();
      } catch (error) {
        if (signal.aborted || internalAbort.signal.aborted) {
          await closeSession("aborted");
          return null;
        }
        const code =
          error instanceof OrderExportCapacityError ? "capacity" : "internal";
        outcome = code === "capacity" ? "capacity_error" : "internal_error";
        await closeSession("completed");
        return [{ type: "error", code }];
      }

      if (signal.aborted || internalAbort.signal.aborted) {
        await closeSession("aborted");
        return null;
      }

      if (nextResult.done) {
        closed = true;
        outcome = "completed";
        finished = true;
        detachAbortListener();
        return [{ type: "end", items, orders }];
      }

      if (!isValidOrderExportRow(nextResult.value)) {
        outcome = "internal_error";
        await closeSession("completed");
        return [{ type: "error", code: "internal" }];
      }

      if (items + 1 > maxItems) {
        outcome = "capacity_error";
        await closeSession("completed");
        return [{ type: "error", code: "capacity" }];
      }

      items += 1;
      recordOrder(nextResult.value);
      return [{ type: "row", seq: items, row: nextResult.value }];
    },

    close(reason?: "completed" | "aborted") {
      return closeSession(reason);
    },

    getStats(): OrderExportCompletionStats {
      return { outcome, items, orders };
    },
  };

  return { kind: "ready", session };
}
