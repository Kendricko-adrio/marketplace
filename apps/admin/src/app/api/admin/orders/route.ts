import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { guard } from "@/lib/rbac/guard";
import { branchScopeFromAuthorization } from "@/lib/rbac/branch-scope";
import { parsePagination } from "@/lib/pagination";
import {
  listDeliveryWork,
  DELIVERY_QUEUES,
  type DeliveryQueue,
} from "@/lib/delivery-work-list";
import { DELIVERY_STAGE_LABELS } from "@/lib/delivery-workflow";
import { listOrders as listOrdersFromRepo } from "@/features/orders/list-orders-repository";

export const dynamic = "force-dynamic";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis
 * (`withRequestContext` di export handler membuka scope tersebut).
 */
const log = createModuleLogger("admin-orders-list");

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli dari DB/driver tidak
 * pernah masuk log, hanya pesan yang ditulis module ini.
 */
class RouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteLogError";
  }
}

// GET /api/admin/orders   [orders:view]
//
// Branch scope comes from the Current Policy: own-branch view is pinned to
// the Home Branch (a client `branchId` param cannot widen it); all-branch
// view may optionally filter by `branchId`.
async function listOrders(request: NextRequest): Promise<Response> {
  const guardResult = await guard("orders", "view");
  if (!guardResult.ok) return guardResult.response;
  const { ctx } = guardResult;

  try {
    const authorization = branchScopeFromAuthorization(ctx.authorization);
    if (!authorization) {
      log.warn(
        `orders list ditolak: branch scope tidak dapat ditentukan (userId ${ctx.user.id}, reason missing_home_branch, outcome denied)`
      );
      return NextResponse.json(
        { success: false, error: "Forbidden", code: "DENIED" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const fulfillment = searchParams.get("fulfillment");
    const issuesOnly =
      searchParams.get("issues") === "1" ||
      searchParams.get("issues") === "true";

    if (fulfillment && !["delivery", "pickup"].includes(fulfillment)) {
      return NextResponse.json(
        { success: false, error: "Invalid fulfillment" },
        { status: 400 }
      );
    }

    if (fulfillment === "delivery") {
      const queue = searchParams.get("queue") ?? "actionable";
      const stage = searchParams.get("stage");
      const dates = [searchParams.get("from"), searchParams.get("to")];
      if (
        !DELIVERY_QUEUES.includes(queue as DeliveryQueue) ||
        (stage && !DELIVERY_STAGE_LABELS.includes(stage)) ||
        dates.some(
          (date) =>
            date &&
            (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
              !Number.isFinite(Date.parse(date)))
        )
      ) {
        log.warn(
          `orders list ditolak: filter pengiriman tidak valid (scope ${authorization.mode}, outcome denied)`
        );
        return NextResponse.json(
          { success: false, error: "Invalid delivery filters" },
          { status: 400 }
        );
      }
      const result = await listDeliveryWork(db, {
        scope: authorization,
        queue: queue as DeliveryQueue,
        issuesOnly,
        stage,
        branchId: searchParams.get("branchId"),
        search: searchParams.get("search"),
        from: dates[0],
        to: dates[1],
        page: parsePagination(searchParams.get("page"), "20").page,
      });
      log.info(
        `orders list delivery served (scope ${authorization.mode}, issuesOnly ${issuesOnly}, page ${result.pagination.page}, total ${result.pagination.total}, baseTotal ${result.pagination.baseTotal}, outcome success)`
      );
      return NextResponse.json({ success: true, ...result });
    }

    const { page: requestedPage, limit } = parsePagination(
      searchParams.get("page"),
      "20"
    );
    const result = await listOrdersFromRepo({
      scope: authorization,
      fulfillment: fulfillment === "pickup" ? "pickup" : null,
      status: searchParams.get("status"),
      branchId: searchParams.get("branchId"),
      from: searchParams.get("from"),
      to: searchParams.get("to"),
      pickupFrom: searchParams.get("pickupFrom"),
      pickupTo: searchParams.get("pickupTo"),
      search: searchParams.get("search"),
      issuesOnly,
      page: requestedPage,
      limit,
    });

    log.info(
      `orders list served (scope ${authorization.mode}, issuesOnly ${issuesOnly}, page ${result.pagination.page}, limit ${result.pagination.limit}, total ${result.pagination.total}, baseTotal ${result.pagination.baseTotal}, outcome success)`
    );
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch {
    log.error(
      "orders list gagal (outcome error)",
      new RouteLogError("orders list gagal")
    );
    return NextResponse.json(
      { success: false, error: "Failed to fetch orders" },
      { status: 500 }
    );
  }
}

/** HTTP entry: wrapper menambahkan `x-request-id` kanonik + satu baris completion. */
export const GET = withRequestContext(listOrders, "admin-orders-list");
