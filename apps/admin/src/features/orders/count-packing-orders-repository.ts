import { and, eq, inArray, lt } from "drizzle-orm";
import {
  db as appDb,
  deliveryShipments,
  jubelioSalesOperations,
  jubelioStockOperations,
  orders,
} from "@/db";
import {
  evaluateDeliveryWorkRow,
  matchesDeliveryWorkStageAndQueue,
  PACKING_REMINDER_STAGE,
} from "@/lib/delivery-work-list";

type DbClient = typeof appDb;
/** Klien transaksi turunan `db.transaction`; job pengingat membuka transaksinya sendiri. */
export type PackingCountTx = Parameters<Parameters<DbClient["transaction"]>[0]>[0];

/** Batas ukuran satu query IN agar batch tetap terbatas pada volume berapa pun. */
const OPS_CHUNK_SIZE = 500;

/** Kolom order yang dibaca evaluasi — tanpa PII kontak customer. */
type PackingOrderRow = Pick<
  typeof orders.$inferSelect,
  | "id"
  | "branchId"
  | "status"
  | "paymentStatus"
  | "paymentFailureReason"
  | "fulfillmentBlockedReason"
  | "deliveryFailureCode"
  | "deliverySnapshot"
  | "deliveryManualAt"
  | "jubelioSalesOrderId"
  | "jubelioInvoiceId"
  | "jubelioPaymentId"
>;

/** Kolom shipment yang dibaca evaluasi — tanpa AWB/tracking URL. */
type PackingShipmentRow = Pick<
  typeof deliveryShipments.$inferSelect,
  "state" | "latestStatus" | "handedOverAt" | "attemptCount"
>;

/** Kolom sales operation yang dibaca evaluasi settlement + ringkasan kendala. */
type PackingSalesOpRow = Pick<
  typeof jubelioSalesOperations.$inferSelect,
  "orderId" | "type" | "status" | "salesOrderId" | "invoiceId" | "paymentId" | "lastError"
>;

type PackingCandidateRow = {
  order: PackingOrderRow;
  shipment: PackingShipmentRow | null;
};

/** Hasil select flat: kolom shipment left-join hadir semua atau semua null. */
type PackingSqlRow = {
  order: PackingOrderRow;
  shipmentState: string | null;
  shipmentLatestStatus: string | null;
  shipmentHandedOverAt: Date | null;
  shipmentAttemptCount: number | null;
};

function toCandidate(row: PackingSqlRow): PackingCandidateRow {
  const shipment: PackingShipmentRow | null =
    row.shipmentState === null || row.shipmentAttemptCount === null
      ? null
      : {
          state: row.shipmentState,
          latestStatus: row.shipmentLatestStatus,
          handedOverAt: row.shipmentHandedOverAt,
          attemptCount: row.shipmentAttemptCount,
        };
  return { order: row.order, shipment };
}

/**
 * Hitung pekerjaan pengemasan per cabang pada satu snapshot konsisten
 * (Fase 7 #6, kontrak job harian):
 * - `before` = `getPackingWindow(now).before` (00.00 WIB, eksklusif, tanpa
 *   batas bawah). Satu Branch Order unik per cabang, dedup per order ID.
 * - Predikat sama dengan daftar kerja: delivery Perlu dikerjakan tahap
 *   Siapkan barang. Kandidat dibatasi SQL (`status processing`, `createdAt <
 *   before` — aman: baris non-processing tidak pernah actionable) dan fakta
 *   operasional dibaca batch IN terbatas. Tanpa PII, tanpa query per order.
 * - Panggil SEKALI per pemeriksaan di dalam transaksi repeatable read milik
 *   job; cakupan HQ = jumlah seluruh nilai peta. Tanpa cabang diabaikan.
 */
export async function countPackingOrdersByBranch(
  tx: PackingCountTx,
  before: Date
): Promise<Map<string, number>> {
  const sqlRows: PackingSqlRow[] = await tx
    .select({
      order: {
        id: orders.id,
        branchId: orders.branchId,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        paymentFailureReason: orders.paymentFailureReason,
        fulfillmentBlockedReason: orders.fulfillmentBlockedReason,
        deliveryFailureCode: orders.deliveryFailureCode,
        deliverySnapshot: orders.deliverySnapshot,
        deliveryManualAt: orders.deliveryManualAt,
        jubelioSalesOrderId: orders.jubelioSalesOrderId,
        jubelioInvoiceId: orders.jubelioInvoiceId,
        jubelioPaymentId: orders.jubelioPaymentId,
      },
      shipmentState: deliveryShipments.state,
      shipmentLatestStatus: deliveryShipments.latestStatus,
      shipmentHandedOverAt: deliveryShipments.handedOverAt,
      shipmentAttemptCount: deliveryShipments.attemptCount,
    })
    .from(orders)
    .leftJoin(deliveryShipments, eq(deliveryShipments.orderId, orders.id))
    .where(
      and(
        eq(orders.fulfillmentMethod, "delivery"),
        eq(orders.status, "processing"),
        lt(orders.createdAt, before)
      )
    );
  const rows = sqlRows.map(toCandidate);

  // Deduplikasi per order ID: join shipment tidak boleh menggandakan pesanan.
  const uniqueRows = new Map<string, PackingCandidateRow>();
  for (const row of rows) {
    if (!uniqueRows.has(row.order.id)) uniqueRows.set(row.order.id, row);
  }

  const orderIds = Array.from(uniqueRows.keys());
  const opsRows: PackingSalesOpRow[] = [];
  const stockOrderIds: string[] = [];
  for (let start = 0; start < orderIds.length; start += OPS_CHUNK_SIZE) {
    const chunk = orderIds.slice(start, start + OPS_CHUNK_SIZE);
    if (chunk.length === 0) continue;
    const [opsChunk, stockChunk] = await Promise.all([
      tx
        .select({
          orderId: jubelioSalesOperations.orderId,
          type: jubelioSalesOperations.type,
          status: jubelioSalesOperations.status,
          salesOrderId: jubelioSalesOperations.salesOrderId,
          invoiceId: jubelioSalesOperations.invoiceId,
          paymentId: jubelioSalesOperations.paymentId,
          lastError: jubelioSalesOperations.lastError,
        })
        .from(jubelioSalesOperations)
        .where(inArray(jubelioSalesOperations.orderId, chunk)),
      tx
        .select({ orderId: jubelioStockOperations.orderId })
        .from(jubelioStockOperations)
        .where(
          and(
            inArray(jubelioStockOperations.orderId, chunk),
            eq(jubelioStockOperations.status, "manual_review")
          )
        ),
    ]);
    opsRows.push(...opsChunk);
    stockOrderIds.push(...stockChunk.map((row) => row.orderId));
  }

  const opsByOrder = new Map<string, PackingSalesOpRow[]>();
  for (const op of opsRows) {
    if (!op.orderId) continue;
    const list = opsByOrder.get(op.orderId) ?? [];
    list.push(op);
    opsByOrder.set(op.orderId, list);
  }
  const stockReviewSet = new Set(stockOrderIds);

  const counts = new Map<string, number>();
  for (const [orderId, row] of uniqueRows) {
    const evaluated = evaluateDeliveryWorkRow(
      row.order,
      row.shipment,
      opsByOrder.get(orderId) ?? [],
      stockReviewSet.has(orderId)
    );
    if (
      !matchesDeliveryWorkStageAndQueue(evaluated, {
        stage: PACKING_REMINDER_STAGE,
        queue: "actionable",
        requireActionable: true,
      })
    ) {
      continue;
    }
    const branchId = row.order.branchId;
    if (!branchId) continue;
    counts.set(branchId, (counts.get(branchId) ?? 0) + 1);
  }
  return counts;
}
