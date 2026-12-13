import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  branches,
  clients,
  db,
  jubelioSalesOperations,
  jubelioStockOperations,
  orderItems,
  orders,
} from "@/db";
import type { BranchPredicateScope } from "@/lib/rbac/branch-scope";
import {
  projectOrderIssueSummary,
  type OrderIssueSummary,
} from "./order-issue-projection";

export interface ListOrdersInput {
  scope: BranchPredicateScope;
  fulfillment?: "pickup" | null;
  status?: string | null;
  branchId?: string | null;
  from?: string | null;
  to?: string | null;
  pickupFrom?: string | null;
  pickupTo?: string | null;
  search?: string | null;
  issuesOnly?: boolean;
  page: number;
  limit: number;
}

export interface OrderListRow {
  id: string;
  createdAt: Date;
  status: string;
  paymentStatus: string;
  total: string;
  fulfillmentMethod: string;
  customer: {
    id: string;
    name: string;
    email: string;
  };
  branch: {
    id: string;
    name: string;
    city: string;
  } | null;
  itemCount: number;
  stockNeedsReview: boolean;
  issueSummary: OrderIssueSummary;
  [key: string]: unknown;
}

export interface ListOrdersResult {
  data: OrderListRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    baseTotal: number;
    totalPages: number;
  };
}

export type OrderListPredicateInput = Omit<ListOrdersInput, "page" | "limit">;

/**
 * Ekstraksi predikat SQL bersama untuk daftar pesanan (pickup & all) dan
 * export Excel agar paritas filter tetap terjaga tanpa query berulang.
 */
export function buildOrderListPredicates(input: OrderListPredicateInput): {
  conditions: SQL[];
  dateConditions: SQL[];
  whereClause: SQL | undefined;
} {
  const conditions: SQL[] = [];
  const dateConditions: SQL[] = [];

  if (input.fulfillment === "pickup") {
    conditions.push(eq(orders.fulfillmentMethod, "pickup"));
  }

  if (input.scope.mode === "own") {
    conditions.push(eq(orders.branchId, input.scope.branchId));
  } else if (input.branchId) {
    conditions.push(eq(orders.branchId, input.branchId));
  }

  if (input.status) {
    conditions.push(eq(orders.status, input.status));
  }

  if (input.from) {
    dateConditions.push(gte(orders.createdAt, new Date(input.from)));
  }
  if (input.to) {
    const toDate = new Date(input.to);
    toDate.setDate(toDate.getDate() + 1);
    dateConditions.push(lte(orders.createdAt, toDate));
  }

  if (input.pickupFrom) {
    conditions.push(gte(orders.pickupDate, new Date(input.pickupFrom)));
  }
  if (input.pickupTo) {
    const pickupToDate = new Date(input.pickupTo);
    pickupToDate.setDate(pickupToDate.getDate() + 1);
    conditions.push(lte(orders.pickupDate, pickupToDate));
  }

  if (input.search) {
    const searchCond = or(
      ilike(orders.id, `%${input.search}%`),
      ilike(clients.name, `%${input.search}%`),
      ilike(orders.contactPhone, `%${input.search}%`)
    );
    if (searchCond) conditions.push(searchCond);
  }

  if (input.issuesOnly) {
    const salesManualReviewExists = exists(
      db
        .select({ id: sql`1` })
        .from(jubelioSalesOperations)
        .where(
          and(
            eq(jubelioSalesOperations.orderId, orders.id),
            eq(jubelioSalesOperations.status, "manual_review")
          )
        )
    );
    const stockManualReviewExists = exists(
      db
        .select({ id: sql`1` })
        .from(jubelioStockOperations)
        .where(
          and(
            eq(jubelioStockOperations.orderId, orders.id),
            eq(jubelioStockOperations.status, "manual_review")
          )
        )
    );
    const issueCond = or(
      salesManualReviewExists,
      stockManualReviewExists,
      isNotNull(orders.fulfillmentBlockedReason),
      isNotNull(orders.deliveryFailureCode),
      eq(orders.paymentStatus, "failed"),
      isNotNull(orders.paymentFailureReason)
    );
    if (issueCond) conditions.push(issueCond);
  }

  const whereClause =
    conditions.length + dateConditions.length > 0
      ? and(...conditions, ...dateConditions)
      : undefined;

  return { conditions, dateConditions, whereClause };
}

/**
 * Query berpaginasi untuk daftar pesanan admin (pickup & all) dengan
 * branch scope di dekat data, search backend, dan filter berbasis bukti `issuesOnly`.
 */
export async function listOrders(
  input: ListOrdersInput
): Promise<ListOrdersResult> {
  const { conditions, whereClause } = buildOrderListPredicates(input);

  const countResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(orders)
    .innerJoin(clients, eq(orders.userId, clients.id))
    .where(whereClause);
  const total = Number(countResult[0]?.count ?? 0);

  const baseResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(orders)
    .innerJoin(clients, eq(orders.userId, clients.id))
    .where(conditions.length ? and(...conditions) : undefined);
  const baseTotal = Number(baseResult[0]?.count ?? 0);

  const page = Math.min(
    input.page,
    Math.max(1, Math.ceil(total / input.limit))
  );
  const offset = (page - 1) * input.limit;

  let query = db
    .select({
      order: orders,
      customer: {
        id: clients.id,
        name: clients.name,
        email: clients.email,
      },
      branch: {
        id: branches.id,
        name: branches.name,
        city: branches.city,
      },
      itemCount: sql<number>`(
        select count(*) from ${orderItems}
        where ${orderItems.orderId} = ${orders.id}
      )`,
      stockNeedsReview: sql<boolean>`exists (
        select 1 from ${jubelioStockOperations}
        where ${jubelioStockOperations.orderId} = ${orders.id}
          and ${jubelioStockOperations.status} = 'manual_review'
      )`,
    })
    .from(orders)
    .innerJoin(clients, eq(orders.userId, clients.id))
    .leftJoin(branches, eq(orders.branchId, branches.id))
    .orderBy(asc(orders.createdAt), asc(orders.id))
    .limit(input.limit)
    .offset(offset);

  if (whereClause) {
    query = query.where(whereClause) as typeof query;
  }

  const allOrders = await query;
  const orderIds = allOrders.map((row) => row.order.id);

  const salesManualOps =
    orderIds.length > 0
      ? await db
          .select({
            orderId: jubelioSalesOperations.orderId,
            lastError: jubelioSalesOperations.lastError,
          })
          .from(jubelioSalesOperations)
          .where(
            and(
              inArray(jubelioSalesOperations.orderId, orderIds),
              eq(jubelioSalesOperations.status, "manual_review")
            )
          )
          .orderBy(desc(jubelioSalesOperations.updatedAt))
      : [];

  const salesOpsByOrder = new Map<
    string,
    { count: number; latestError: string | null }
  >();
  for (const op of salesManualOps) {
    if (!op.orderId) continue;
    const existing = salesOpsByOrder.get(op.orderId);
    if (!existing) {
      salesOpsByOrder.set(op.orderId, {
        count: 1,
        latestError: op.lastError ?? null,
      });
    } else {
      existing.count += 1;
      if (!existing.latestError && op.lastError) {
        existing.latestError = op.lastError;
      }
    }
  }

  const data: OrderListRow[] = allOrders.map((row) => {
    const stockNeedsReview = Boolean(row.stockNeedsReview);
    const salesInfo = salesOpsByOrder.get(row.order.id);
    const issueSummary = projectOrderIssueSummary({
      paymentStatus: row.order.paymentStatus,
      paymentFailureReason: row.order.paymentFailureReason,
      fulfillmentBlockedReason: row.order.fulfillmentBlockedReason,
      deliveryFailureCode: row.order.deliveryFailureCode,
      stockNeedsReview,
      salesManualReviewCount: salesInfo?.count ?? 0,
      latestSalesError: salesInfo?.latestError ?? null,
    });

    return {
      ...row.order,
      customer: row.customer,
      branch: row.branch,
      itemCount: Number(row.itemCount),
      stockNeedsReview,
      issueSummary,
    };
  });

  return {
    data,
    pagination: {
      page,
      limit: input.limit,
      total,
      baseTotal,
      totalPages: Math.ceil(total / input.limit),
    },
  };
}
