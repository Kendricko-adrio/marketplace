import { and, asc, eq, gte, ilike, inArray, lt, or, type SQL } from "drizzle-orm";
import { db as appDb, orders, clients, branches, deliveryShipments, jubelioSalesOperations, jubelioStockOperations } from "@/db";
import { projectDeliveryStage } from "./delivery-workflow";
import { deliverySettlementVerified } from "./delivery-settlement";
import { deliverySnapshotValid } from "./shipment-fulfillment";
import { projectOrderIssueSummary } from "@/features/orders/order-issue-projection";

export const DELIVERY_QUEUES = ["actionable", "monitoring", "completed", "all"] as const;
export type DeliveryQueue = typeof DELIVERY_QUEUES[number];

/**
 * Tahap pekerjaan pengemasan untuk pengingat harian (Fase 7 #6): satu-satunya
 * tahap yang dihitung daftar/penghitung/export pengingat. Kontrak URL:
 * `/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing`.
 */
export const PACKING_REMINDER_STAGE = "Siapkan barang";

export interface DeliveryWorkSqlFilterInput {
  scope: { mode: "own"; branchId: string } | { mode: "all" };
  branchId?: string | null;
  search?: string | null;
  orderIds?: string[];
  /** Batas eksklusif khusus pengingat pengemasan (00.00 WIB dihitung server). */
  reminderBefore?: Date | null;
}

export function buildDeliveryWorkSqlConditions(input: DeliveryWorkSqlFilterInput): SQL[] {
  const conditions: SQL[] = [eq(orders.fulfillmentMethod, "delivery")];
  if (input.orderIds) {
    conditions.push(input.orderIds.length ? inArray(orders.id, input.orderIds) : eq(orders.id, ""));
  }
  if (input.scope.mode === "own") conditions.push(eq(orders.branchId, input.scope.branchId));
  else if (input.branchId) conditions.push(eq(orders.branchId, input.branchId));
  if (input.reminderBefore) conditions.push(lt(orders.createdAt, input.reminderBefore));
  if (input.search) {
    const searchCond = or(
      ilike(orders.id, `%${input.search}%`),
      ilike(clients.name, `%${input.search}%`),
      ilike(orders.contactPhone, `%${input.search}%`)
    );
    if (searchCond) conditions.push(searchCond);
  }
  return conditions;
}

/**
 * Predikat tanggal delivery (inklusif `from`, eksklusif `to + 1 hari` UTC),
 * menjaga paritas penuh dengan filter tanggal `listDeliveryWork`.
 */
export function buildDeliveryDateSqlConditions(
  from?: string | null,
  to?: string | null
): SQL[] {
  const conditions: SQL[] = [];
  if (from) {
    conditions.push(gte(orders.createdAt, new Date(`${from}T00:00:00Z`)));
  }
  if (to) {
    conditions.push(
      lt(orders.createdAt, new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000))
    );
  }
  return conditions;
}

/**
 * Bukti order minimum yang dibaca `evaluateDeliveryWorkRow`. Proyeksi query
 * (mis. penghitung pengingat) cukup menyediakan kolom ini — tanpa PII kontak
 * customer. Baris `orders` utuh memenuhi interface ini secara struktural.
 */
export interface DeliveryWorkOrderEvidence {
  status: string;
  paymentStatus: string;
  paymentFailureReason: string | null;
  fulfillmentBlockedReason: string | null;
  deliveryFailureCode: string | null;
  deliverySnapshot: typeof orders.$inferSelect["deliverySnapshot"];
  deliveryManualAt: typeof orders.$inferSelect["deliveryManualAt"];
  jubelioSalesOrderId: number | null;
  jubelioInvoiceId: number | null;
  jubelioPaymentId: number | null;
}

/** Bukti shipment minimum untuk evaluasi tahap/antrean (tanpa AWB/URL). */
export interface DeliveryWorkShipmentEvidence {
  state: string;
  latestStatus: string | null;
  handedOverAt: Date | null;
  attemptCount: number;
}

/** Bukti sales operation minimum: settlement + ringkasan kendala manual review. */
export interface DeliveryWorkSalesOpEvidence {
  type: string;
  status: string;
  salesOrderId: number | null;
  invoiceId: number | null;
  paymentId: number | null;
  lastError: string | null;
}

export function evaluateDeliveryWorkRow(
  order: DeliveryWorkOrderEvidence,
  shipment: DeliveryWorkShipmentEvidence | null,
  orderOps: DeliveryWorkSalesOpEvidence[],
  stockNeedsReview: boolean
) {
  const manualSalesOps = orderOps.filter((op) => op.status === "manual_review");
  const latestSalesError = manualSalesOps.find((op) => Boolean(op.lastError))?.lastError ?? null;
  const issueSummary = projectOrderIssueSummary({
    paymentStatus: order.paymentStatus,
    paymentFailureReason: order.paymentFailureReason,
    fulfillmentBlockedReason: order.fulfillmentBlockedReason,
    deliveryFailureCode: order.deliveryFailureCode,
    stockNeedsReview,
    salesManualReviewCount: manualSalesOps.length,
    latestSalesError,
  });
  const verified = deliverySettlementVerified(order, orderOps);
  const stage = projectDeliveryStage({ ...order, shipment, settlementVerified: verified });
  const actionable =
    order.status === "processing" &&
    order.paymentStatus === "paid" &&
    verified &&
    !order.fulfillmentBlockedReason &&
    !order.deliveryFailureCode &&
    deliverySnapshotValid(order.deliverySnapshot) &&
    (shipment === null ||
      shipment.state === "packed" ||
      (shipment.state === "booked" &&
        !shipment.handedOverAt &&
        (!shipment.latestStatus || shipment.latestStatus === "WAITING")));
  const monitoring =
    !stage.terminal &&
    order.status === "processing" &&
    order.paymentStatus === "paid" &&
    verified &&
    !order.fulfillmentBlockedReason &&
    !order.deliveryFailureCode &&
    !["RETURNED", "SHIPMENT_ISSUE"].includes(shipment?.latestStatus ?? "") &&
    shipment?.state === "booked" &&
    (!!shipment.handedOverAt ||
      ["PICKED_UP", "ON_DELIVERY", "ON_HOLD", "CANCELED"].includes(shipment.latestStatus ?? ""));
  return { stage, stockNeedsReview, issueSummary, actionable, monitoring };
}

export function matchesDeliveryWorkStageAndQueue(
  evaluated: ReturnType<typeof evaluateDeliveryWorkRow>,
  filter: { stage?: string | null; queue: DeliveryQueue; issuesOnly?: boolean; requireActionable?: boolean }
): boolean {
  if (filter.requireActionable) {
    // Mode pengingat pengemasan: antrean Perlu dikerjakan + tahap Siapkan
    // barang wajib. `issuesOnly` hanya MENYEMPIT (irisan), tidak pernah
    // menggantikan syarat antrean — jangan bypass actionable.
    return (
      (!filter.stage || filter.stage === evaluated.stage.label) &&
      evaluated.actionable &&
      (!filter.issuesOnly || evaluated.issueSummary.hasIssue)
    );
  }
  return (
    (!filter.stage || filter.stage === evaluated.stage.label) &&
    (filter.issuesOnly
      ? evaluated.issueSummary.hasIssue
      : filter.queue === "all" ||
        (filter.queue === "actionable" && evaluated.actionable) ||
        (filter.queue === "monitoring" && evaluated.monitoring) ||
        (filter.queue === "completed" &&
          ["Barang diterima", "Selesai manual"].includes(evaluated.stage.label)))
  );
}

// Public scoped read seam. The route supplies current server policy scope.
// All intersections and both totals precede pagination. No provider or writes.
// `reminderBefore` (batas eksklusif 00.00 WIB dari `getPackingWindow`) memakai
// predikat tahap/antrean yang sama dengan penghitung harian — lihat
// `@/features/orders/count-packing-orders-repository`.
export async function listDeliveryWork(database: typeof appDb, input: {
  scope: { mode: "own"; branchId: string } | { mode: "all" };
  branchId?: string | null;
  search?: string | null;
  stage?: string | null;
  queue: DeliveryQueue;
  issuesOnly?: boolean;
  from?: string | null;
  to?: string | null;
  page: number;
  orderIds?: string[];
  reminderBefore?: Date | null;
}) {
  const conditions = buildDeliveryWorkSqlConditions(input);
  return database.transaction(async (tx) => {
    const rows = await tx.select({ order: orders, customer: { id: clients.id, name: clients.name, email: clients.email }, branch: { id: branches.id, name: branches.name, city: branches.city }, shipment: deliveryShipments })
      .from(orders).innerJoin(clients, eq(orders.userId, clients.id)).leftJoin(branches, eq(orders.branchId, branches.id)).leftJoin(deliveryShipments, eq(deliveryShipments.orderId, orders.id))
      .where(and(...conditions)).orderBy(asc(orders.createdAt), asc(orders.id));
    const orderIds = rows.map((row) => row.order.id);
    const ops = orderIds.length ? await tx.select().from(jubelioSalesOperations).where(inArray(jubelioSalesOperations.orderId, orderIds)) : [];
    const stockManualRows = orderIds.length
      ? await tx.select({ orderId: jubelioStockOperations.orderId }).from(jubelioStockOperations).where(and(inArray(jubelioStockOperations.orderId, orderIds), eq(jubelioStockOperations.status, "manual_review")))
      : [];
    const stockReviewSet = new Set(stockManualRows.map((row) => row.orderId));
    const base = rows.map((row) => {
      const orderOps = ops.filter((op) => op.orderId === row.order.id);
      const evaluated = evaluateDeliveryWorkRow(
        row.order,
        row.shipment,
        orderOps,
        stockReviewSet.has(row.order.id)
      );
      return { ...row.order, customer: row.customer, branch: row.branch, ...evaluated };
    }).filter((row) => matchesDeliveryWorkStageAndQueue(row, {
      stage: input.stage,
      queue: input.queue,
      issuesOnly: input.issuesOnly,
      requireActionable: Boolean(input.reminderBefore),
    }));
    const from = input.from ? new Date(`${input.from}T00:00:00Z`).getTime() : -Infinity;
    const to = input.to ? new Date(`${input.to}T00:00:00Z`).getTime() + 86400000 : Infinity;
    const matching = base.filter((row) => row.createdAt.getTime() >= from && row.createdAt.getTime() < to);
    const totalPages = Math.ceil(matching.length / 20);
    const page = Math.min(Math.max(1, input.page), Math.max(1, totalPages));
    return { data: matching.slice((page - 1) * 20, page * 20).map((row) => ({ id: row.id, createdAt: row.createdAt, status: row.status, paymentStatus: row.paymentStatus, total: row.total, fulfillmentMethod: row.fulfillmentMethod, customer: row.customer, branch: row.branch, stage: row.stage, stockNeedsReview: row.stockNeedsReview, issueSummary: row.issueSummary })), pagination: { page, limit: 20, total: matching.length, baseTotal: base.length, totalPages } };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
