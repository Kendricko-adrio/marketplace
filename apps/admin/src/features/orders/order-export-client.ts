import { POLICY_REVALIDATE_EVENT } from "@/lib/rbac/policy-client";
import type { OrderExportErrorCode } from "./order-export-protocol";
import type {
  OrderExportWorkerInMessage,
  OrderExportWorkerOutMessage,
} from "./order-export.worker";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const ID_NUMBER_FORMATTER = new Intl.NumberFormat("id-ID");

export interface OrderExportFilters {
  fulfillment?: "delivery" | "pickup";
  queue?: string;
  stage?: string;
  status?: string;
  issues?: "1";
  branchId?: string;
  search?: string;
  from?: string;
  to?: string;
  pickupFrom?: string;
  pickupTo?: string;
  /** Filter khusus pengingat pengemasan (Fase 7 #6): batas WIB dihitung server. */
  reminder?: "packing";
}

export interface OrderExportProgress {
  phase: "preparing" | "receiving" | "building";
  receivedItems: number;
  totalItems?: number;
}

export type OrderExportOutcome =
  | { status: "success"; filename: string; items: number; orders: number }
  | { status: "empty" }
  | { status: "cancelled" }
  | { status: "error"; code: OrderExportErrorCode; message: string };

export interface OrderExportHandle {
  cancel: () => void;
  promise: Promise<OrderExportOutcome>;
}

export interface OrderExportWorkerLike {
  onmessage:
    | ((event: MessageEvent<OrderExportWorkerOutMessage>) => void)
    | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage: (message: OrderExportWorkerInMessage) => void;
  terminate: () => void;
}

export interface StartOrderExportDeps {
  createWorker?: () => OrderExportWorkerLike;
  triggerDownload?: (buffer: ArrayBuffer, filename: string) => void;
  onPolicyForbidden?: () => void;
}

/**
 * Ekstrak filter export dari query URL `/admin/orders` yang sudah diterapkan,
 * mempertahankan paritas tab & filter tanpa pagination.
 */
export function extractOrderExportFilters(
  query: URLSearchParams,
): OrderExportFilters {
  const tab = query.get("tab") ?? "delivery";
  const filters: OrderExportFilters = {};

  if (tab === "delivery" || tab === "pickup") {
    filters.fulfillment = tab;
  }

  if (tab === "delivery") {
    filters.queue = query.get("queue") ?? "actionable";
    const stage = query.get("stage");
    if (stage) filters.stage = stage;
    // Filter pengingat ikut ke export bila pengguna memang berhak — jangan
    // mengunduh semua tanggal karena parameter diabaikan (Fase 7 #6).
    if (query.get("reminder") === "packing") filters.reminder = "packing";
  } else {
    const status = query.get("status");
    if (status) filters.status = status;
  }

  if (query.get("issues") === "1") {
    filters.issues = "1";
  }

  const branchId = query.get("branchId");
  if (branchId) filters.branchId = branchId;

  const search = query.get("search");
  if (search) filters.search = search;

  const from = query.get("from");
  if (from) filters.from = from;

  const to = query.get("to");
  if (to) filters.to = to;

  if (tab === "pickup") {
    const pickupFrom = query.get("pickupFrom");
    if (pickupFrom) filters.pickupFrom = pickupFrom;

    const pickupTo = query.get("pickupTo");
    if (pickupTo) filters.pickupTo = pickupTo;
  }

  return filters;
}

/**
 * Serialisasi filter export ke query string untuk `GET /api/admin/orders/export`.
 * Tidak pernah mengirim `page` atau `limit`.
 */
export function buildOrderExportSearchParams(
  filters: OrderExportFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.fulfillment) params.set("fulfillment", filters.fulfillment);
  if (filters.fulfillment === "delivery") {
    if (filters.queue) params.set("queue", filters.queue);
    if (filters.stage) params.set("stage", filters.stage);
    if (filters.reminder) params.set("reminder", "packing");
  } else if (filters.status) {
    params.set("status", filters.status);
  }
  if (filters.issues === "1") params.set("issues", "1");
  if (filters.branchId) params.set("branchId", filters.branchId);
  if (filters.search) params.set("search", filters.search);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.fulfillment === "pickup") {
    if (filters.pickupFrom) params.set("pickupFrom", filters.pickupFrom);
    if (filters.pickupTo) params.set("pickupTo", filters.pickupTo);
  }
  return params;
}

export function formatOrderExportFilename(generatedAt: string): string {
  const parsedMs = Date.parse(generatedAt);
  const date = Number.isNaN(parsedMs) ? new Date() : new Date(parsedMs);
  const pad = (value: number) => String(value).padStart(2, "0");
  const ymd = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const hm = `${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `pesanan-${ymd}-${hm}.xlsx`;
}

export function formatOrderExportProgress(
  progress: OrderExportProgress,
): string {
  if (progress.phase === "preparing") {
    return "Menyiapkan data pesanan...";
  }
  if (progress.phase === "building") {
    return "Membuat file Excel...";
  }
  const receivedLabel = ID_NUMBER_FORMATTER.format(progress.receivedItems);
  if (progress.totalItems !== undefined && progress.totalItems > 0) {
    const totalLabel = ID_NUMBER_FORMATTER.format(progress.totalItems);
    const percent = Math.min(
      100,
      Math.round((progress.receivedItems / progress.totalItems) * 100),
    );
    return `Mengambil data pesanan... ${receivedLabel} / ${totalLabel} item (${percent}%)`;
  }
  return `Mengambil data pesanan... ${receivedLabel} item`;
}

export function getOrderExportErrorMessage(code: OrderExportErrorCode): string {
  switch (code) {
    case "unauthorized":
    case "forbidden":
      return "Anda tidak memiliki izin export pesanan.";
    case "invalid_filter":
      return "Periksa filter pesanan.";
    case "capacity":
      return "Data terlalu banyak untuk satu sheet. Persempit filter lalu coba lagi.";
    case "network":
    case "protocol":
    case "internal":
      return "Excel gagal dibuat. Coba lagi.";
  }
}

function defaultCreateWorker(): OrderExportWorkerLike {
  if (typeof Worker === "undefined") {
    throw new Error("Web Worker tidak didukung oleh browser ini.");
  }
  return new Worker(new URL("./order-export.worker.ts", import.meta.url), {
    type: "module",
  });
}

function defaultTriggerDownload(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], { type: XLSX_MIME });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

function defaultOnPolicyForbidden(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(POLICY_REVALIDATE_EVENT));
  }
}

export function startOrderExport(
  filters: OrderExportFilters,
  onProgress: (progress: OrderExportProgress) => void,
  deps: StartOrderExportDeps = {},
): OrderExportHandle {
  const createWorker = deps.createWorker ?? defaultCreateWorker;
  const triggerDownload = deps.triggerDownload ?? defaultTriggerDownload;
  const onPolicyForbidden = deps.onPolicyForbidden ?? defaultOnPolicyForbidden;

  onProgress({ phase: "preparing", receivedItems: 0 });

  let worker: OrderExportWorkerLike | null = null;
  try {
    worker = createWorker();
  } catch {
    return {
      cancel: () => {},
      promise: Promise.resolve({
        status: "error",
        code: "internal",
        message: getOrderExportErrorMessage("internal"),
      }),
    };
  }

  let settled = false;
  let cancelled = false;
  let resolvePromise!: (outcome: OrderExportOutcome) => void;

  const promise = new Promise<OrderExportOutcome>((resolve) => {
    resolvePromise = resolve;
  });

  const cleanup = () => {
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      worker = null;
    }
  };

  const finish = (outcome: OrderExportOutcome) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolvePromise(outcome);
  };

  worker.onmessage = (event: MessageEvent<OrderExportWorkerOutMessage>) => {
    if (cancelled || settled) return;
    const message = event.data;
    if (!message) return;

    switch (message.type) {
      case "progress": {
        onProgress({
          phase: message.phase,
          receivedItems: message.receivedItems,
          ...(message.totalItems !== undefined
            ? { totalItems: message.totalItems }
            : {}),
        });
        break;
      }
      case "done": {
        const filename = formatOrderExportFilename(message.generatedAt);
        try {
          triggerDownload(message.buffer, filename);
        } catch {
          finish({
            status: "error",
            code: "internal",
            message: getOrderExportErrorMessage("internal"),
          });
          return;
        }
        finish({
          status: "success",
          filename,
          items: message.items,
          orders: message.orders,
        });
        break;
      }
      case "empty": {
        finish({ status: "empty" });
        break;
      }
      case "cancelled": {
        finish({ status: "cancelled" });
        break;
      }
      case "error": {
        if (message.code === "forbidden" || message.code === "unauthorized") {
          onPolicyForbidden();
        }
        finish({
          status: "error",
          code: message.code,
          message: getOrderExportErrorMessage(message.code),
        });
        break;
      }
    }
  };

  worker.onerror = () => {
    if (cancelled || settled) return;
    finish({
      status: "error",
      code: "internal",
      message: getOrderExportErrorMessage("internal"),
    });
  };

  const query = buildOrderExportSearchParams(filters).toString();
  worker.postMessage({ type: "start", query });

  const cancel = () => {
    if (settled || cancelled) return;
    cancelled = true;
    try {
      worker?.postMessage({ type: "cancel" });
    } catch {
      // Abaikan jika worker sudah tertutup.
    }
    finish({ status: "cancelled" });
  };

  return { cancel, promise };
}
