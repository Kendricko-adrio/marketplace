import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import {
  clients,
  db,
  orderGroups,
  orderItems,
  orderPaymentSessions,
  orders,
} from "@/db";
import { requireOnboardedApiSession } from "@/lib/route-access";
import { createCheckoutPayment, getMockPaymentResult } from "@/lib/midtrans";
import { buildPaymentItemDetails } from "@/lib/payment-item-details";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { initializeOrderPayment } from "@/features/payments/initialize-order-payment-service";
import {
  loadRepaymentOrderContext,
  loadSnapSessionRequest,
  readOwnedOrderPaymentRecovery,
} from "@/features/payments/order-payment-repository";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis
 * (`withRequestContext` di export handler membuka scope tersebut).
 */
const log = createModuleLogger("payments-midtrans-create");

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli dari Midtrans/DB
 * tidak pernah masuk log, hanya pesan yang ditulis module ini.
 */
class RouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteLogError";
  }
}

/**
 * Repayment adapter (spec TX-02 §13.1): parse/auth/ownership guard + map.
 * Every session is created by the SHARED durable initialize use case, so this
 * route and the legacy place-order path can never create two Snap sessions for
 * one order. No SQL lives here.
 */
async function createRepayment(request: NextRequest): Promise<Response> {
  log.info("repayment requested");
  try {
    const access = await requireOnboardedApiSession();
    if (!access.ok) return access.response;
    const { session } = access;

    const body = (await request.json()) as {
      orderId?: unknown;
      orderGroupId?: unknown;
    };
    const orderId =
      typeof body?.orderGroupId === "string" && body.orderGroupId
        ? body.orderGroupId
        : typeof body?.orderId === "string"
          ? body.orderId
          : "";
    if (!orderId) {
      log.warn("repayment rejected — orderId missing");
      return NextResponse.json({ success: false, error: "orderId is required" }, { status: 400 });
    }

    const context = await loadRepaymentOrderContext({ orderId, clientId: session.user.id });
    if (!context) {
      // Check if orderId refers to an owned Order Group.
      const [group] = await db
        .select()
        .from(orderGroups)
        .where(
          and(eq(orderGroups.id, orderId), eq(orderGroups.userId, session.user.id))
        )
        .limit(1);

      if (!group) {
        log.warn(`repayment rejected — order ${orderId} not owned or missing`);
        return NextResponse.json({ success: false, error: "Order not found" }, { status: 404 });
      }

      if (group.paymentStatus === "paid") {
        log.info(`repayment refused — orderGroup ${group.id} is already paid`);
        return NextResponse.json(
          { success: false, code: "PAYMENT_ALREADY_RECEIVED", error: "Pembayaran sudah diterima.", orderId: group.id },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (group.paymentStatus !== "pending") {
        return NextResponse.json(
          { success: false, code: "PAYMENT_NOT_ELIGIBLE", error: "Pesanan tidak lagi menunggu pembayaran.", orderId: group.id },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }

      const [existingSession] = await db
        .select()
        .from(orderPaymentSessions)
        .where(eq(orderPaymentSessions.orderGroupId, group.id))
        .limit(1);

      const existingRedirect =
        existingSession?.redirectUrl ?? group.snapRedirectUrl;
      if (existingRedirect) {
        log.info(`repayment session replayed (orderGroup ${group.id})`);
        return NextResponse.json({
          success: true,
          redirectUrl: existingRedirect,
          token: existingSession?.token ?? null,
          orderId: group.id,
        });
      }

      const childRows = await db
        .select({ id: orders.id, branchId: orders.branchId })
        .from(orders)
        .where(eq(orders.orderGroupId, group.id));
      const childIds = childRows.map((c) => c.id);
      const branchByOrderId = new Map(childRows.map((c) => [c.id, c.branchId]));
      const items =
        childIds.length > 0
          ? await db
              .select({
                orderId: orderItems.orderId,
                variantId: orderItems.variantId,
                productName: orderItems.productName,
                price: orderItems.price,
                quantity: orderItems.quantity,
              })
              .from(orderItems)
              .where(inArray(orderItems.orderId, childIds))
          : [];
      const [clientRow] = await db
        .select({ name: clients.name })
        .from(clients)
        .where(eq(clients.id, session.user.id))
        .limit(1);

      const now = new Date();
      const expiresAt = group.expiresAt ?? new Date(now.getTime() + 15 * 60_000);
      if (expiresAt.getTime() <= now.getTime()) {
        return NextResponse.json(
          { success: false, code: "PAYMENT_EXPIRED", error: "Batas waktu pembayaran telah berakhir.", orderId: group.id },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }

      const mockRequested =
        process.env.NODE_ENV !== "production" &&
        request.headers.get("x-e2e-payment-mock") === "true";
      const outcome = mockRequested
        ? {
            kind: "ready" as const,
            ...getMockPaymentResult(group.id, { MIDTRANS_E2E_MOCK: "true", NODE_ENV: "test" }),
          }
        : await createCheckoutPayment({
            orderId: group.id,
            grossAmount: Math.round(Number(group.total)),
            customerDetails: {
              first_name: clientRow?.name ?? "Customer",
              email: group.contactEmail,
              phone: group.contactPhone,
            },
            itemDetails: buildPaymentItemDetails({
              items: items.map((item) => ({
                id: item.variantId,
                branchId: branchByOrderId.get(item.orderId) ?? undefined,
                name: item.productName,
                price: item.price,
                quantity: item.quantity,
              })),
              discount: group.discount,
              shippingCost: group.shippingCost,
              serviceFee: group.serviceFee,
              ppnRatePercent: group.ppnRate,
              ppnAmount: group.ppnAmount,
              total: group.total,
            }),
            expiryMinutes: Math.max(
              1,
              Math.round((expiresAt.getTime() - now.getTime()) / 60_000)
            ),
            paymentStartedAt: now,
          });

      if (outcome.kind !== "ready") {
        log.warn(`repayment initialization deferred (orderGroup ${group.id}, kind ${outcome.kind})`);
        return NextResponse.json(
          {
            success: false,
            code: "PAYMENT_INITIALIZATION_UNKNOWN",
            error: "Status pembayaran belum dapat dipastikan. Periksa status pembayaran.",
            orderId: group.id,
          },
          { status: 202, headers: { "Cache-Control": "no-store" } }
        );
      }

      await db
        .update(orderGroups)
        .set({ snapRedirectUrl: outcome.redirectUrl, updatedAt: now })
        .where(eq(orderGroups.id, group.id));

      if (existingSession) {
        await db
          .update(orderPaymentSessions)
          .set({
            state: "ready",
            token: outcome.token,
            redirectUrl: outcome.redirectUrl,
            updatedAt: now,
          })
          .where(eq(orderPaymentSessions.id, existingSession.id));
      }

      log.info(`repayment session ready (orderGroup ${group.id})`);
      return NextResponse.json({
        success: true,
        redirectUrl: outcome.redirectUrl,
        token: outcome.token,
        orderId: group.id,
      });
    }

    // E2E-only seam: the mock redirect only exists outside production.
    const initializeCheckoutPayment = (paymentInput: Parameters<typeof createCheckoutPayment>[0]) => {
      const mockRequested =
        process.env.NODE_ENV !== "production" &&
        request.headers.get("x-e2e-payment-mock") === "true";
      const mock = mockRequested
        ? getMockPaymentResult(paymentInput.orderId, { MIDTRANS_E2E_MOCK: "true", NODE_ENV: "test" })
        : null;
      return mock ? Promise.resolve({ kind: "ready" as const, ...mock }) : createCheckoutPayment(paymentInput);
    };

    const result = await initializeOrderPayment(
      { orderId, clientId: session.user.id, source: "repayment" },
      {
        createSession: async (claim) => {
          const persisted = await loadSnapSessionRequest(orderId);
          if (!persisted) return { kind: "unknown", code: "order_unavailable" };
          const outcome = await initializeCheckoutPayment({
            orderId: claim.providerReference,
            grossAmount: Math.round(Number(claim.expectedAmount)),
            customerDetails: persisted.customer,
            itemDetails: persisted.items,
            expiryMinutes: Math.max(
              1,
              Math.round((claim.expiresAt.getTime() - claim.paymentStartedAt.getTime()) / 60_000)
            ),
            paymentStartedAt: claim.paymentStartedAt,
          });
          if (outcome.kind === "ready") {
            return { kind: "ready", token: outcome.token, redirectUrl: outcome.redirectUrl };
          }
          if (outcome.kind === "definitive_rejection") {
            return { kind: "definitive_rejection", code: "provider_rejected" };
          }
          return { kind: "unknown", code: "initialization_unknown" };
        },
      }
    );

    const recovery = await readOwnedOrderPaymentRecovery({
      orderId,
      clientId: session.user.id,
      now: new Date(),
    });

    if (result.kind === "ready") {
      log.info(
        `repayment session ready (order ${orderId}, replay ${result.replayed}, redirect ${
          result.redirectUrl ? "ada" : "kosong"
        })`
      );
      return NextResponse.json({
        success: true,
        redirectUrl: result.redirectUrl,
        token: result.token,
        orderId,
      });
    }
    // Claim loser / unknown: the session may already exist. Promise nothing new.
    if (result.kind === "processing") {
      log.warn(`repayment deferred (order ${orderId}, reason ${result.reason})`);
      return NextResponse.json(
        {
          success: false,
          code: "PAYMENT_INITIALIZATION_UNKNOWN",
          error:
            "Status pembayaran belum dapat dipastikan. Periksa status pembayaran dan jangan membuat pembayaran baru.",
          orderId,
          paymentRecovery: recovery,
        },
        { status: 202, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (result.kind === "manual_review") {
      log.warn(`repayment manual review (order ${orderId}, reason ${result.reason})`);
      return NextResponse.json(
        {
          success: false,
          code: "PAYMENT_MANUAL_REVIEW",
          error: "Status pembayaran sedang diperiksa. Jangan membuat pembayaran baru.",
          orderId,
          paymentRecovery: recovery,
        },
        { status: 202, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (result.kind === "rejected") {
      log.warn(`repayment definitively rejected (order ${orderId})`);
      return NextResponse.json(
        {
          success: false,
          code: "PAYMENT_INITIALIZATION_REJECTED",
          error: "Pembayaran belum dapat disiapkan. Pesanan belum dibuat. Periksa ulang pesanan lalu coba lagi.",
          orderId,
          retryAllowed: true,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (result.kind === "paid") {
      log.info(`repayment refused — order ${orderId} is already paid`);
      return NextResponse.json(
        { success: false, code: "PAYMENT_ALREADY_RECEIVED", error: "Pembayaran sudah diterima.", orderId },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (result.kind === "expired") {
      log.warn(`repayment refused — order ${orderId} expired`);
      return NextResponse.json(
        { success: false, code: "ORDER_EXPIRED", error: "Order has expired. Please create a new order." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (result.kind === "not_eligible") {
      log.warn(
        `repayment refused — order ${orderId} not eligible (${result.orderStatus}/${result.paymentStatus})`
      );
      return NextResponse.json(
        { success: false, error: "Order is not pending payment" },
        { status: 400 }
      );
    }
    log.warn(`repayment refused — order ${orderId} not found`);
    return NextResponse.json({ success: false, error: "Order not found" }, { status: 404 });
  } catch {
    log.error("repayment failed", new RouteLogError("repayment failed"));
    return NextResponse.json({ success: false, error: "Failed to create payment" }, { status: 500 });
  }
}

/** HTTP entry: wrapper menambahkan `x-request-id` kanonik + satu baris completion. */
export const POST = withRequestContext(createRepayment, "payments-midtrans-create");
