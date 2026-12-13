import { ORDER_STATUS_LABELS } from "@/lib/admin-labels";
import { DELIVERY_QUEUES, type DeliveryQueue } from "@/lib/delivery-work-list";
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
}

const supported = new Set(["fulfillment", "queue", "stage", "status", "branchId",
  "from", "to", "pickupFrom", "pickupTo", "issues", "search"]);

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
    from, to, pickupFrom, pickupTo, search: params.get("search"),
  };
}
