import { desc, eq, inArray } from "drizzle-orm";
import { db, jubelioSalesOperations, users } from "@/db";

export interface OrderSalesOperationRow {
  id: string;
  type: string;
  status: string;
  reference: string;
  salesOrderId: number | null;
  invoiceId: number | null;
  paymentId: number | null;
  attemptCount: number;
  dispatchedAt: string | null;
  confirmedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

/**
 * Memuat riwayat operasi sales Jubelio untuk satu pesanan beserta peta
 * nama admin (`userId -> name`) agar panel diagnostik tidak menampilkan UUID mentah.
 */
export async function loadOrderDiagnosticsExtras(input: {
  orderId: string;
  actorIds: Array<string | null | undefined>;
}): Promise<{
  salesOperations: OrderSalesOperationRow[];
  actorNames: Record<string, string>;
}> {
  const salesOpRows = await db
    .select({
      id: jubelioSalesOperations.id,
      type: jubelioSalesOperations.type,
      status: jubelioSalesOperations.status,
      reference: jubelioSalesOperations.reference,
      salesOrderId: jubelioSalesOperations.salesOrderId,
      invoiceId: jubelioSalesOperations.invoiceId,
      paymentId: jubelioSalesOperations.paymentId,
      attemptCount: jubelioSalesOperations.attemptCount,
      dispatchedAt: jubelioSalesOperations.dispatchedAt,
      confirmedAt: jubelioSalesOperations.confirmedAt,
      lastError: jubelioSalesOperations.lastError,
      updatedAt: jubelioSalesOperations.updatedAt,
    })
    .from(jubelioSalesOperations)
    .where(eq(jubelioSalesOperations.orderId, input.orderId))
    .orderBy(desc(jubelioSalesOperations.updatedAt));

  const salesOperations: OrderSalesOperationRow[] = salesOpRows.map((row) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    reference: row.reference,
    salesOrderId: row.salesOrderId ?? null,
    invoiceId: row.invoiceId ?? null,
    paymentId: row.paymentId ?? null,
    attemptCount: row.attemptCount,
    dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    lastError: row.lastError ?? null,
    updatedAt: row.updatedAt.toISOString(),
  }));

  const uniqueActorIds = Array.from(
    new Set(
      input.actorIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    )
  );

  const actorNames: Record<string, string> = {};
  if (uniqueActorIds.length > 0) {
    const userRows = await db
      .select({
        id: users.id,
        name: users.name,
      })
      .from(users)
      .where(inArray(users.id, uniqueActorIds));

    for (const user of userRows) {
      if (user.name?.trim()) {
        actorNames[user.id] = user.name.trim();
      }
    }
  }

  return { salesOperations, actorNames };
}
