import { ORDER_STATUS_LABELS } from "@/lib/admin-labels";
import {
  DELIVERY_QUEUES,
  PACKING_REMINDER_STAGE,
  type DeliveryQueue,
} from "@/lib/delivery-work-list";
import { DELIVERY_STAGE_LABELS } from "@/lib/delivery-workflow";

export interface OrderListFilters {
  fulfillment: "pickup" | "delivery" | null;
  queue: DeliveryQueue;
  issuesOnly: boolean;
  stage: string | null;
  status: string | null;
  branchId: string | null;
  from: string | null;
  to: string | null;
  pickupFrom: string | null;
  pickupTo: string | null;
  search: string | null;
  /** Filter khusus pengingat pengemasan (Fase 7 #6): batas WIB dihitung server. */
  reminder: "packing" | null;
}

const supported = new Set(["fulfillment", "queue", "stage", "status", "branchId",
  "from", "to", "pickupFrom", "pickupTo", "issues", "search", "reminder"]);

function validDate(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value));
}

/** Daftar mempertahankan kompatibilitas URL lama; export menolak filter yang akan diabaikan. */
export function parseOrderListFilters(params: URLSearchParams, mode: "list" | "export"): OrderListFilters | null {
  const fulfillment = params.get("fulfillment") || null;
  if (fulfillment !== null && fulfillment !== "delivery" && fulfillment !== "pickup") return null;
  const queue = params.get("queue") ?? "actionable";
  const stage = params.get("stage");
  const status = params.get("status");
  const issues = params.get("issues");
  const from = params.get("from"), to = params.get("to");
  const pickupFrom = params.get("pickupFrom"), pickupTo = params.get("pickupTo");
  const delivery = fulfillment === "delivery";
  if (delivery && (!DELIVERY_QUEUES.includes(queue as DeliveryQueue) ||
    (stage && !DELIVERY_STAGE_LABELS.includes(stage)) ||
    [from, to].some(value => value && !validDate(value)))) return null;

  // Filter pengingat pengemasan: mode tidak dikenal, parameter berulang
  // ambigu, dan kombinasi bertentangan (tab/antrean/tahap lain, rentang
  // tanggal manual, atau filter lintas mode) ditolak — jangan pilih nilai
  // pertama atau perluas hasil secara diam-diam. `issues` tetap boleh menyempit.
  const reminderRaw = params.get("reminder");
  let reminder: "packing" | null = null;
  if (reminderRaw !== null) {
    if (reminderRaw !== "packing") return null;
    const ambiguousKeys = [
      "reminder", "fulfillment", "queue", "stage", "status", "issues",
      "from", "to", "pickupFrom", "pickupTo", "branchId", "search",
    ];
    if (ambiguousKeys.some((key) => params.getAll(key).length > 1)) return null;
    if (
      !delivery ||
      queue !== "actionable" ||
      stage !== PACKING_REMINDER_STAGE ||
      from !== null ||
      to !== null ||
      status !== null ||
      pickupFrom !== null ||
      pickupTo !== null
    ) return null;
    reminder = "packing";
  }

  if (mode === "export") {
    for (const [key, value] of params) {
      if (key === "page" || key === "limit") continue;
      if (!supported.has(key) || params.getAll(key).length !== 1 || !value.trim() || value.includes("\0")) return null;
    }
    if (delivery ? (status || pickupFrom || pickupTo) : (stage || params.has("queue"))) return null;
    if (status && !Object.hasOwn(ORDER_STATUS_LABELS, status)) return null;
    if (issues && !["true", "false", "1", "0"].includes(issues)) return null;
    for (const value of [from, to, pickupFrom, pickupTo]) {
      if (value && (!validDate(value) || new Date(value).toISOString().slice(0, 10) !== value)) return null;
    }
    if ((from && to && from > to) || (pickupFrom && pickupTo && pickupFrom > pickupTo)) return null;
  }
  return {
    fulfillment, queue: delivery ? queue as DeliveryQueue : "actionable", stage, status,
    issuesOnly: issues === "1" || issues === "true", branchId: params.get("branchId"),
    from, to, pickupFrom, pickupTo, search: params.get("search"), reminder,
  };
}
