import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { guard } from "@/lib/rbac/guard";
import { branchScopeFromAuthorization } from "@/lib/rbac/branch-scope";
import { parsePagination } from "@/lib/pagination";
import { listDeliveryWork } from "@/lib/delivery-work-list";
import { parseOrderListFilters } from "@/features/orders/order-list-filters";
import { getPackingWindow } from "@/features/packing-reminders/packing-window";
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
    const filters = parseOrderListFilters(searchParams, "list");
    if (!filters) {
      const error = searchParams.get("fulfillment") === "delivery"
        ? "Invalid delivery filters" : "Invalid fulfillment";
      return NextResponse.json({ success: false, error }, { status: 400 });
    }
    const { fulfillment, issuesOnly, reminder } = filters;
    if (fulfillment === "delivery") {
      // Batas hari pengingat dihitung SERVER dari waktu request (WIB), bukan
      // dari tanggal pada notifikasi maupun browser (Fase 7 #6).
      const reminderBefore =
        reminder === "packing" ? getPackingWindow(new Date()).before : null;
      const result = await listDeliveryWork(db, {
        ...filters,
        scope: authorization,
        page: parsePagination(searchParams.get("page"), "20").page,
        reminderBefore,
      });
      log.info(
        `orders list delivery served (scope ${authorization.mode}, issuesOnly ${issuesOnly}, reminder ${reminder ?? "none"}, page ${result.pagination.page}, total ${result.pagination.total}, baseTotal ${result.pagination.baseTotal}, outcome success)`
      );
      return NextResponse.json({ success: true, ...result });
    }

    const { page: requestedPage, limit } = parsePagination(
      searchParams.get("page"),
      "20"
    );
    const result = await listOrdersFromRepo({
      ...filters,
      scope: authorization,
      fulfillment,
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
