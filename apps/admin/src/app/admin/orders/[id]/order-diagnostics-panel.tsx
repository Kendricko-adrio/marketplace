"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  DatabaseZap,
  FileWarning,
  History,
  Loader2,
  ReceiptText,
  TriangleAlert,
  Truck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import {
  getStatusTone,
  type StatusTone,
} from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import {
  PACKING_FAILURE_REASON_LABELS,
  type OrderDetail,
} from "./order-summary-cards";

export interface OrderDiagnosticsPanelProps {
  order: OrderDetail;
  isDeliveryOrder: boolean;
  canEditOrders: boolean;
  canFulfillDelivery: boolean;
  recheckingOperationId: string | null;
  onStockRecheck: (operationId: string) => void;
}

const SALES_OP_TYPE_LABELS: Record<string, string> = {
  create: "Sales Order",
  cancel: "Pembatalan SO",
  invoice: "Konversi Invoice",
  payment: "Pembayaran Invoice",
};

const SALES_OP_STATUS_LABELS: Record<string, string> = {
  pending: "Menunggu",
  dispatched: "Dikirim",
  confirmed: "Terkonfirmasi",
  completed: "Selesai",
  manual_review: "Perlu pemeriksaan",
  failed: "Gagal",
};

function getSalesOpTone(status: string): StatusTone {
  switch (status) {
    case "confirmed":
    case "completed":
      return "success";
    case "manual_review":
      return "progress";
    case "failed":
      return "error";
    case "pending":
    case "dispatched":
      return "waiting";
    default:
      return "neutral";
  }
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function resolveActorDisplay(
  actorId: string | null | undefined,
  actorNames: Record<string, string> | undefined
): string {
  if (!actorId) return "Sistem";
  const resolved = actorNames?.[actorId]?.trim();
  if (resolved) return resolved;
  return `Admin #${actorId.slice(0, 8)}`;
}

/**
 * Menampilkan panel diagnostik & riwayat teknis pesanan dengan standar <Card>
 * yang konsisten dengan tab Pemenuhan & Ringkasan:
 * 1. Ringkasan Kendala & Error (kondisional bila ada kendala aktif)
 * 2. Transaksi Jubelio (grid ID remote + riwayat operasi sales + lastError)
 * 3. Riwayat Aktivitas Pengiriman (timeline vertikal dengan nama admin & event kurir)
 * 4. Siklus Stok Jubelio (bila ada operasi stok)
 * 5. Diagnostik Tracking (khusus pengiriman)
 */
export function OrderDiagnosticsPanel({
  order,
  isDeliveryOrder,
  canEditOrders,
  canFulfillDelivery,
  recheckingOperationId,
  onStockRecheck,
}: OrderDiagnosticsPanelProps) {
  const [showAllIgnored, setShowAllIgnored] = useState(false);

  const salesOperations = order.salesOperations ?? [];
  const manualSalesOps = salesOperations.filter(
    (op) => op.status === "manual_review"
  );
  const manualStockOps = order.stockOperations.filter(
    (op) => op.status === "manual_review"
  );
  const appliedEvents = (order.trackingTimeline ?? []).filter(
    (event) => event.applied
  );
  const ignoredEvents = (order.trackingTimeline ?? []).filter(
    (event) => !event.applied
  );

  // Kumpulkan seluruh kendala aktif untuk ditampilkan di bagian paling atas.
  const activeIssues: Array<{
    key: string;
    label: string;
    tone: "error" | "progress";
    detail: string;
  }> = [];

  for (const op of manualSalesOps) {
    activeIssues.push({
      key: `sales-${op.id}`,
      label: `Kendala Jubelio · ${SALES_OP_TYPE_LABELS[op.type] ?? op.type}`,
      tone: "progress",
      detail:
        op.lastError?.trim() ||
        `Operasi ${op.reference} berstatus perlu pemeriksaan manual (${op.attemptCount} percobaan).`,
    });
  }

  if (order.fulfillmentBlockedReason?.trim()) {
    activeIssues.push({
      key: "fulfillment-blocked",
      label: "Pemenuhan diblokir",
      tone: "progress",
      detail: order.fulfillmentBlockedReason.trim(),
    });
  }

  if (order.deliveryFailureCode?.trim()) {
    activeIssues.push({
      key: "delivery-failure",
      label: "Kendala pengiriman",
      tone: "error",
      detail:
        PACKING_FAILURE_REASON_LABELS[order.deliveryFailureCode] ??
        order.deliveryFailureCode,
    });
  }

  if (
    order.paymentStatus === "failed" ||
    Boolean(order.paymentFailureReason?.trim())
  ) {
    activeIssues.push({
      key: "payment-failure",
      label: "Pembayaran gagal",
      tone: "error",
      detail:
        order.paymentFailureReason?.trim() ||
        (order.midtransFailureStatus
          ? `Status Midtrans: ${order.midtransFailureStatus}`
          : "Pembayaran gagal diproses."),
    });
  }

  for (const op of manualStockOps) {
    activeIssues.push({
      key: `stock-${op.id}`,
      label: `Review stok · ${op.type.toUpperCase()}`,
      tone: "progress",
      detail:
        op.lastError?.trim() ||
        "Operasi penyesuaian stok Jubelio memerlukan pemeriksaan ulang aman.",
    });
  }

  const hasErrorTone = activeIssues.some((issue) => issue.tone === "error");

  const adminMilestones = [
    {
      key: "packed",
      label: "Barang disiapkan",
      at: order.shipment?.packedAt,
      actor: order.shipment?.packedBy,
    },
    {
      key: "booked",
      label: "Booking pengiriman dicatat",
      at: order.shipment?.bookedAt,
      actor: order.shipment?.bookedBy,
    },
    {
      key: "handedOver",
      label: "Serah terima manual dicatat",
      at: order.shipment?.handedOverAt,
      actor: order.shipment?.handedOverBy,
    },
    {
      key: "deliveryFailure",
      label: "Kendala barang dicatat",
      at: order.deliveryFailureAt,
      actor: order.deliveryFailureBy,
    },
    {
      key: "deliveryManual",
      label: "Pesanan ditutup manual",
      at: order.deliveryManualAt,
      actor: order.deliveryManualBy,
    },
  ].filter((item): item is { key: string; label: string; at: string; actor: string | null | undefined } =>
    Boolean(item.at)
  );

  const visibleIgnored = showAllIgnored
    ? ignoredEvents
    : ignoredEvents.slice(0, 5);

  return (
    <div className="space-y-5">
      {/* 1. Ringkasan Kendala & Error (kondisional) */}
      {activeIssues.length > 0 && (
        <Card
          className={cn(
            "overflow-hidden",
            hasErrorTone
              ? "border-[var(--status-error-border)]"
              : "border-[var(--status-progress-border)]"
          )}
        >
          <CardHeader
            className={cn(
              "border-b py-4",
              getStatusToneClassName(hasErrorTone ? "error" : "progress")
            )}
          >
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Ringkasan Kendala ({activeIssues.length})
            </CardTitle>
            <CardDescription className="text-current/80">
              Kendala aktif yang terdeteksi pada transaksi, pembayaran, stok, atau pemenuhan pesanan ini.
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {activeIssues.map((issue) => (
              <div key={issue.key} className="space-y-1.5 px-6 py-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={issue.tone}>{issue.label}</StatusBadge>
                </div>
                <p className="text-sm text-foreground">{issue.detail}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 2. Transaksi Jubelio (ID remote + riwayat sales operations) */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <ReceiptText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Transaksi Jubelio
          </CardTitle>
          <CardDescription>
            Referensi ID transaksi di Jubelio dan riwayat operasi Sales Order, Invoice, serta Pembayaran.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: "Sales Order ID", value: order.jubelioSalesOrderId },
              { label: "Invoice ID", value: order.jubelioInvoiceId },
              { label: "Payment ID", value: order.jubelioPaymentId },
            ].map((field) => (
              <div
                key={field.label}
                className="rounded-lg border bg-muted/30 px-4 py-3"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  {field.label}
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-foreground">
                  {field.value ?? "—"}
                </p>
              </div>
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-foreground">
                Riwayat Operasi Sales
              </h4>
              {salesOperations.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  {salesOperations.length} catatan
                </span>
              )}
            </div>

            {salesOperations.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                Belum ada catatan operasi sales Jubelio.
              </p>
            ) : (
              <div className="divide-y rounded-lg border">
                {salesOperations.map((op) => (
                  <div key={op.id} className="space-y-2 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">
                          {SALES_OP_TYPE_LABELS[op.type] ?? op.type}
                        </Badge>
                        <StatusBadge tone={getSalesOpTone(op.status)}>
                          {SALES_OP_STATUS_LABELS[op.status] ??
                            op.status.replaceAll("_", " ")}
                        </StatusBadge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {op.reference}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        Diperbarui {formatDateTime(op.updatedAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                      <span>Percobaan: {op.attemptCount}</span>
                      {op.dispatchedAt && (
                        <span>Dikirim: {formatDateTime(op.dispatchedAt)}</span>
                      )}
                      {op.confirmedAt && (
                        <span>
                          Dikonfirmasi: {formatDateTime(op.confirmedAt)}
                        </span>
                      )}
                    </div>

                    {op.lastError && (
                      <div
                        className={cn(
                          "flex items-start gap-2 rounded-md border px-3 py-2 text-xs",
                          getStatusToneClassName(
                            op.status === "failed" ? "error" : "progress"
                          )
                        )}
                      >
                        <FileWarning
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="break-words">{op.lastError}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 3. Riwayat Aktivitas Pengiriman (khusus delivery) */}
      {isDeliveryOrder && (
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Riwayat Aktivitas Pengiriman
            </CardTitle>
            <CardDescription>
              Urutan tindakan operator admin dan pembaruan status dari kurir.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {adminMilestones.length === 0 && appliedEvents.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                Belum ada aktivitas pengiriman tercatat.
              </p>
            ) : (
              <ol
                aria-label="Aktivitas pengiriman"
                className="relative space-y-5 border-l border-border pl-6"
              >
                {adminMilestones.map((fact) => (
                  <li key={fact.key} className="relative">
                    <span
                      className="absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary"
                      aria-hidden="true"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {fact.label}
                        </span>
                        <Badge variant="secondary" className="text-[11px]">
                          Admin
                        </Badge>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatDateTime(fact.at)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Oleh: {resolveActorDisplay(fact.actor, order.actorNames)}
                    </p>
                  </li>
                ))}

                {appliedEvents.map((event) => (
                  <li key={event.id} className="relative">
                    <span
                      className="absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-[var(--status-info-foreground)]"
                      aria-hidden="true"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold uppercase tracking-wide text-foreground">
                          {event.latestStatus ?? "UPDATE"}
                        </span>
                        <Badge variant="outline" className="text-[11px]">
                          Kurir · {event.source}
                        </Badge>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {event.providerEventAt
                          ? formatDateTime(event.providerEventAt)
                          : event.receivedAt
                            ? formatDateTime(event.receivedAt)
                            : "Waktu belum tersedia"}
                      </span>
                    </div>
                    {event.statusDetail && (
                      <p className="mt-1 text-sm text-foreground">
                        {event.statusDetail}
                      </p>
                    )}
                    {event.receivedAt && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Diterima sistem: {formatDateTime(event.receivedAt)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      )}

      {/* 4. Siklus Stok Jubelio (hanya tampil jika ada operasi stok) */}
      {order.stockOperations.length > 0 && (
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <DatabaseZap
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                Siklus Stok Jubelio
              </CardTitle>
              <Badge variant="secondary">
                {order.stockOperations.length} operasi
              </Badge>
            </div>
            <CardDescription>
              Catatan reservasi, pelepasan, atau penyesuaian stok ke Jubelio.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="divide-y rounded-lg border">
              {order.stockOperations.map((operation) => {
                const needsReview = operation.status === "manual_review";
                return (
                  <div
                    key={operation.id}
                    className="grid gap-3 p-4 md:grid-cols-[1fr_auto]"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono text-xs uppercase">
                          {operation.type}
                        </Badge>
                        <StatusBadge
                          tone={getStatusTone(
                            "stock-operation",
                            operation.status
                          )}
                        >
                          {needsReview && (
                            <TriangleAlert
                              className="mr-1 h-3 w-3"
                              aria-hidden="true"
                            />
                          )}
                          {operation.status.replaceAll("_", " ")}
                        </StatusBadge>
                      </div>
                      {operation.lastError && !isDeliveryOrder && (
                        <p className="text-xs text-destructive">
                          {operation.lastError}
                        </p>
                      )}
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        ID: {operation.id}
                      </p>
                    </div>
                    <div className="space-y-1 text-left text-xs text-muted-foreground md:text-right">
                      <p>Percobaan: {operation.attemptCount}</p>
                      <p>
                        ID Penyesuaian:{" "}
                        <span className="font-mono">
                          {operation.remoteAdjustmentId ?? "Belum dikonfirmasi"}
                        </span>
                      </p>
                      {needsReview &&
                        canEditOrders &&
                        (!isDeliveryOrder || canFulfillDelivery) && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-2 h-8 border-destructive/40 text-destructive hover:bg-destructive/10"
                            disabled={recheckingOperationId === operation.id}
                            onClick={() => onStockRecheck(operation.id)}
                          >
                            {recheckingOperationId === operation.id && (
                              <Loader2
                                className="mr-1 h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            Periksa ulang aman
                          </Button>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 5. Diagnostik Tracking (khusus delivery) */}
      {isDeliveryOrder && (
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                Diagnostik Tracking
              </CardTitle>
              {ignoredEvents.length > 0 && (
                <Badge variant="secondary">
                  {ignoredEvents.length} diabaikan
                </Badge>
              )}
            </div>
            <CardDescription>
              Catatan pembaruan webhook tracking kurir yang diabaikan sistem.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {ignoredEvents.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                Tidak ada update tracking yang diabaikan.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="divide-y rounded-lg border">
                  {visibleIgnored.map((event) => (
                    <div
                      key={event.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div className="space-y-0.5">
                        <p className="font-medium text-foreground">
                          Receipt diabaikan
                          {event.latestStatus ? ` · ${event.latestStatus}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Alasan: {event.ignoredReason ?? "Belum tersedia"}
                        </p>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {event.receivedAt
                          ? formatDateTime(event.receivedAt)
                          : "Waktu belum tersedia"}
                      </span>
                    </div>
                  ))}
                </div>

                {ignoredEvents.length > 5 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAllIgnored((prev) => !prev)}
                  >
                    {showAllIgnored
                      ? "Tampilkan lebih sedikit"
                      : `Tampilkan semua (${ignoredEvents.length})`}
                    <ChevronDown
                      className={cn(
                        "ml-1.5 h-3.5 w-3.5 transition-transform",
                        showAllIgnored && "rotate-180"
                      )}
                      aria-hidden="true"
                    />
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
