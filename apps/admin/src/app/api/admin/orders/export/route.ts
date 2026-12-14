import { NextResponse } from "next/server";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { guard } from "@/lib/rbac/guard";
import { canExportOrders } from "@/lib/rbac/order-export-access";
import { parseOrderListFilters } from "@/features/orders/order-list-filters";
import {
  exportOrders,
  type OrderExportCompletionStats,
} from "@/features/orders/export-orders-service";

export const dynamic = "force-dynamic";

const log = createModuleLogger("admin-orders-export");

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

const STREAM_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli DB/driver atau nilai
 * filter/baris tidak pernah masuk log.
 */
class ExportRouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportRouteLogError";
  }
}

function createAbortError(): Error {
  const error = new Error("Order export aborted");
  error.name = "AbortError";
  return error;
}

function withPrivateNoStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// GET /api/admin/orders/export   [order_exports:view + orders:view:all_branches]
async function exportOrdersHandler(request: Request): Promise<Response> {
  const startedAt = Date.now();

  const guardResult = await guard("order_exports", "view");
  if (!guardResult.ok) return withPrivateNoStore(guardResult.response);
  const { ctx } = guardResult;

  if (!canExportOrders(ctx.policy)) {
    log.warn(
      `orders export ditolak: izin tidak memenuhi syarat (userId ${ctx.user.id}, outcome denied)`
    );
    return NextResponse.json(
      { success: false, error: "Forbidden", code: "DENIED" },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const { searchParams } = new URL(request.url);
  const filters = parseOrderListFilters(searchParams, "export");
  if (!filters) {
    log.warn(
      `orders export ditolak: filter tidak valid (userId ${ctx.user.id}, outcome invalid_filter)`
    );
    return NextResponse.json(
      { success: false, error: "Invalid export filters", code: "INVALID_FILTER" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  let preflightResult: Awaited<ReturnType<typeof exportOrders>>;
  try {
    preflightResult = await exportOrders(
      { filters, actorId: ctx.user.id },
      request.signal
    );
  } catch {
    log.error(
      `orders export gagal sebelum stream (userId ${ctx.user.id}, durationMs ${Date.now() - startedAt}, outcome error)`,
      new ExportRouteLogError("orders export gagal sebelum stream")
    );
    return NextResponse.json(
      { success: false, error: "Failed to export orders", code: "INTERNAL" },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  if (preflightResult.kind === "empty") {
    log.info(
      `orders export kosong (userId ${ctx.user.id}, reminder ${filters.reminder ?? "none"}, items 0, orders 0, durationMs ${Date.now() - startedAt}, outcome empty)`
    );
    return new Response(null, {
      status: 204,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  if (preflightResult.kind === "capacity_exceeded") {
    log.info(
      `orders export ditolak: kapasitas terlampaui (userId ${ctx.user.id}, durationMs ${Date.now() - startedAt}, outcome capacity_exceeded)`
    );
    return NextResponse.json(
      {
        success: false,
        error: "Export capacity exceeded",
        code: "CAPACITY_EXCEEDED",
      },
      { status: 422, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  if (preflightResult.kind === "aborted") {
    log.info(
      `orders export dibatalkan sebelum stream (userId ${ctx.user.id}, durationMs ${Date.now() - startedAt}, outcome aborted)`
    );
    return new Response(null, {
      status: 499,
      headers: PRIVATE_NO_STORE_HEADERS,
    });
  }

  const { session } = preflightResult;
  const encoder = new TextEncoder();
  let streamLogged = false;
  let streamController: ReadableStreamDefaultController<Uint8Array> | null =
    null;

  const logStreamOutcome = (stats: OrderExportCompletionStats) => {
    if (streamLogged) return;
    streamLogged = true;
    const durationMs = Date.now() - startedAt;
    if (stats.outcome === "internal_error") {
      log.error(
        `orders export gagal saat stream (userId ${ctx.user.id}, items ${stats.items}, orders ${stats.orders}, durationMs ${durationMs}, outcome error)`,
        new ExportRouteLogError("orders export stream gagal")
      );
      return;
    }
    log.info(
      `orders export selesai (userId ${ctx.user.id}, reminder ${filters.reminder ?? "none"}, items ${stats.items}, orders ${stats.orders}, durationMs ${durationMs}, outcome ${stats.outcome})`
    );
  };

  const onRequestAbort = () => {
    try {
      streamController?.error(createAbortError());
    } catch {
      // Stream mungkin sudah ditutup atau sedang dibatalkan.
    }
    void session.close("aborted").then(logStreamOutcome);
  };

  const detachAbortListener = () => {
    request.signal.removeEventListener("abort", onRequestAbort);
  };

  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        streamController = controller;
        if (request.signal.aborted) {
          onRequestAbort();
          return;
        }
        request.signal.addEventListener("abort", onRequestAbort, { once: true });
      },

      async pull(controller) {
        const events = await session.pullNext();
        if (!events || events.length === 0) {
          detachAbortListener();
          if (!request.signal.aborted) {
            try {
              controller.close();
            } catch {
              // Stream mungkin sudah ditutup.
            }
          }
          logStreamOutcome(session.getStats());
          return;
        }

        const chunk =
          events.map((event) => JSON.stringify(event)).join("\n") + "\n";
        controller.enqueue(encoder.encode(chunk));

        const lastEvent = events[events.length - 1];
        if (lastEvent.type === "end" || lastEvent.type === "error") {
          detachAbortListener();
          try {
            controller.close();
          } catch {
            // Stream mungkin sudah ditutup.
          }
          logStreamOutcome(session.getStats());
        }
      },

      async cancel() {
        detachAbortListener();
        const stats = await session.close("aborted");
        logStreamOutcome(stats);
      },
    },
    { highWaterMark: 0 }
  );

  return new Response(stream, {
    status: 200,
    headers: STREAM_HEADERS,
  });
}

export const GET = withRequestContext(exportOrdersHandler, "admin-orders-export");
