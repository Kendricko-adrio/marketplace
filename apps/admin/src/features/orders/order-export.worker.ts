import { OrderExportCapacityError } from "./order-export-contract";
import {
  OrderExportEmptyError,
  OrderExportStreamError,
  consumeOrderExportStream,
  type OrderExportErrorCode,
} from "./order-export-protocol";
import { buildOrderExportWorkbook } from "./order-export-workbook";

export type OrderExportWorkerInMessage =
  | { type: "start"; query: string }
  | { type: "cancel" };

export type OrderExportWorkerOutMessage =
  | {
      type: "progress";
      phase: "preparing" | "receiving" | "building";
      receivedItems: number;
      totalItems?: number;
    }
  | {
      type: "done";
      buffer: ArrayBuffer;
      generatedAt: string;
      items: number;
      orders: number;
    }
  | { type: "empty" }
  | { type: "cancelled" }
  | { type: "error"; code: OrderExportErrorCode };

interface WorkerScope {
  onmessage: ((event: MessageEvent<OrderExportWorkerInMessage>) => void) | null;
  postMessage: (
    message: OrderExportWorkerOutMessage,
    transfer?: Transferable[],
  ) => void;
}

const workerSelf = globalThis as unknown as WorkerScope;

let activeController: AbortController | null = null;

function mapHttpStatusToErrorCode(status: number): OrderExportErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 400) return "invalid_filter";
  if (status === 422) return "capacity";
  return "internal";
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

async function handleStart(query: string): Promise<void> {
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;

  workerSelf.postMessage({
    type: "progress",
    phase: "preparing",
    receivedItems: 0,
  });

  const url = query
    ? `/api/admin/orders/export?${query}`
    : "/api/admin/orders/export";

  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/x-ndjson" },
      signal: controller.signal,
    });

    if (controller.signal.aborted) {
      workerSelf.postMessage({ type: "cancelled" });
      return;
    }

    if (response.status === 204) {
      workerSelf.postMessage({ type: "empty" });
      return;
    }

    if (!response.ok) {
      workerSelf.postMessage({
        type: "error",
        code: mapHttpStatusToErrorCode(response.status),
      });
      return;
    }

    if (!response.body) {
      workerSelf.postMessage({ type: "error", code: "protocol" });
      return;
    }

    const result = await consumeOrderExportStream({
      stream: response.body,
      buildWorkbook: buildOrderExportWorkbook,
      signal: controller.signal,
      onProgress: (progress) => {
        if (controller.signal.aborted) return;
        workerSelf.postMessage({
          type: "progress",
          phase: progress.phase,
          receivedItems: progress.receivedItems,
          ...(progress.totalItems !== undefined
            ? { totalItems: progress.totalItems }
            : {}),
        });
      },
    });

    if (controller.signal.aborted) {
      workerSelf.postMessage({ type: "cancelled" });
      return;
    }

    workerSelf.postMessage(
      {
        type: "done",
        buffer: result.buffer,
        generatedAt: result.generatedAt,
        items: result.items,
        orders: result.orders,
      },
      [result.buffer],
    );
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      workerSelf.postMessage({ type: "cancelled" });
      return;
    }
    if (error instanceof OrderExportEmptyError) {
      workerSelf.postMessage({ type: "empty" });
      return;
    }
    if (error instanceof OrderExportCapacityError) {
      workerSelf.postMessage({ type: "error", code: "capacity" });
      return;
    }
    if (error instanceof OrderExportStreamError) {
      workerSelf.postMessage({ type: "error", code: error.code });
      return;
    }
    if (error instanceof TypeError) {
      workerSelf.postMessage({ type: "error", code: "network" });
      return;
    }
    workerSelf.postMessage({ type: "error", code: "internal" });
  } finally {
    if (activeController === controller) {
      activeController = null;
    }
  }
}

workerSelf.onmessage = (event: MessageEvent<OrderExportWorkerInMessage>) => {
  const message = event.data;
  if (!message) return;
  if (message.type === "cancel") {
    activeController?.abort();
    return;
  }
  if (message.type === "start") {
    void handleStart(message.query);
  }
};
