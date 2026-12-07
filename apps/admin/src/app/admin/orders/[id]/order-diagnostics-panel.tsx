"use client";

import { ChevronDown, DatabaseZap, Loader2, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import type { OrderDetail } from "./order-summary-cards";

export interface OrderDiagnosticsPanelProps {
  order: OrderDetail;
  isDeliveryOrder: boolean;
  canEditOrders: boolean;
  canFulfillDelivery: boolean;
  recheckingOperationId: string | null;
  onStockRecheck: (operationId: string) => void;
}

/**
 * Menampilkan panel diagnostik & riwayat teknis pesanan (aktivitas pengiriman,
 * tracking diabaikan, operasi stok Jubelio, dan transaksi Jubelio).
 */
export function OrderDiagnosticsPanel({
  order,
  isDeliveryOrder,
  canEditOrders,
  canFulfillDelivery,
  recheckingOperationId,
  onStockRecheck,
}: OrderDiagnosticsPanelProps) {
  const ignoredEvents = (order.trackingTimeline ?? []).filter(
    (event) => !event.applied
  );

  return (
    <div className="space-y-4">
      {isDeliveryOrder && (
        <>
          <section
            aria-label="Aktivitas pengiriman"
            className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm"
          >
            <h3 className="font-semibold">Aktivitas pengiriman</h3>
            {[
              {
                label: "Barang siap",
                at: order.shipment?.packedAt,
                actor: order.shipment?.packedBy,
              },
              {
                label: "Booking dicatat",
                at: order.shipment?.bookedAt,
                actor: order.shipment?.bookedBy,
              },
              {
                label: "Serah terima manual",
                at: order.shipment?.handedOverAt,
                actor: order.shipment?.handedOverBy,
              },
              {
                label: "Kendala barang dicatat",
                at: order.deliveryFailureAt,
                actor: order.deliveryFailureBy,
              },
              {
                label: "Order ditutup manual",
                at: order.deliveryManualAt,
                actor: order.deliveryManualBy,
              },
            ]
              .filter((fact) => fact.at)
              .map((fact) => (
                <p key={fact.label}>
                  {fact.label} · Sumber: Admin · Actor:{" "}
                  {fact.actor ?? "Belum tersedia"} · Waktu tercatat:{" "}
                  {new Date(fact.at!).toLocaleString("id-ID")}
                </p>
              ))}
            <p>
              Serah terima manual:{" "}
              {order.shipment?.handedOverAt
                ? new Date(order.shipment.handedOverAt).toLocaleString("id-ID")
                : "Belum tercatat"}
            </p>
            {(order.trackingTimeline ?? [])
              .filter((event) => event.applied)
              .map((event) => (
                <div key={event.id} className="flex flex-wrap gap-2">
                  <span className="font-medium">
                    {event.latestStatus ?? "—"}
                  </span>
                  {event.statusDetail && (
                    <span className="text-muted-foreground">
                      {event.statusDetail}
                    </span>
                  )}
                  <div className="text-xs text-muted-foreground">
                    Sumber: Kurir ({event.source})
                    <p>
                      Waktu kejadian:{" "}
                      {event.providerEventAt
                        ? new Date(event.providerEventAt).toLocaleString(
                            "id-ID"
                          )
                        : "Belum tersedia"}
                    </p>
                    <p>
                      Update diterima sistem:{" "}
                      {event.receivedAt
                        ? new Date(event.receivedAt).toLocaleString("id-ID")
                        : "Belum tersedia"}
                    </p>
                  </div>
                </div>
              ))}
          </section>

          <details className="group rounded-lg border p-3 text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
              <span>
                Diagnostik tracking
                {ignoredEvents.length > 0 ? ` (${ignoredEvents.length})` : ""}
              </span>
              <ChevronDown
                className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 space-y-1">
              {ignoredEvents.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Tidak ada receipt tracking yang diabaikan.
                </p>
              ) : (
                ignoredEvents.map((event) => (
                  <p key={event.id}>
                    Receipt diabaikan · {event.ignoredReason ?? "Belum tersedia"}{" "}
                    · Diterima:{" "}
                    {event.receivedAt
                      ? new Date(event.receivedAt).toLocaleString("id-ID")
                      : "Belum tersedia"}
                  </p>
                ))
              )}
            </div>
          </details>
        </>
      )}

      {order.stockOperations.length > 0 && (
        <details open className="group rounded-lg border p-3">
          <summary className="flex cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
            <span>Diagnostik stok Jubelio</span>
            <ChevronDown
              className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <Card
            className={
              order.stockOperations.some(
                (operation) => operation.status === "manual_review"
              )
                ? `mt-3 overflow-hidden ${getStatusToneClassName("progress")}`
                : "mt-3 overflow-hidden"
            }
          >
            <CardContent className="p-0">
              <div className="flex items-center justify-between border-b bg-muted/50 px-5 py-3 text-foreground">
                <div className="flex items-center gap-2">
                  <DatabaseZap className="h-4 w-4 text-[color:var(--status-progress-foreground)]" />
                  <span className="text-sm font-semibold tracking-wide">
                    Siklus stok Jubelio
                  </span>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {order.stockOperations.length} operasi
                </span>
              </div>
              <div className="divide-y">
                {order.stockOperations.map((operation) => {
                  const needsReview = operation.status === "manual_review";
                  return (
                    <div
                      key={operation.id}
                      className="grid gap-3 px-5 py-4 md:grid-cols-[1fr_auto]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold uppercase tracking-wider">
                            {operation.type}
                          </span>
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
                          <p className="mt-2 text-sm text-destructive">
                            {operation.lastError}
                          </p>
                        )}
                        <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                          {operation.id}
                        </p>
                      </div>
                      <div className="text-left text-xs text-muted-foreground md:text-right">
                        <p>Percobaan: {operation.attemptCount}</p>
                        <p>
                          Penyesuaian:{" "}
                          {operation.remoteAdjustmentId ?? "belum dikonfirmasi"}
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
                                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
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
        </details>
      )}

      <details open className="group rounded-lg border p-3">
        <summary className="flex cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
          <span>Diagnostik transaksi Jubelio</span>
          <ChevronDown
            className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <Card className="mt-3">
          <CardHeader>
            <CardTitle className="text-base">
              Status Jubelio (Sales Order)
            </CardTitle>
            <CardDescription>Referensi ID transaksi Jubelio.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-x-8 gap-y-1">
              <span>
                Sales Order ID:{" "}
                <span className="font-mono">
                  {order.jubelioSalesOrderId ?? "—"}
                </span>
              </span>
              <span>
                Invoice ID:{" "}
                <span className="font-mono">
                  {order.jubelioInvoiceId ?? "—"}
                </span>
              </span>
              <span>
                Payment ID:{" "}
                <span className="font-mono">
                  {order.jubelioPaymentId ?? "—"}
                </span>
              </span>
            </div>
            {order.fulfillmentBlockedReason && (
              <div
                className={`rounded-md border p-3 text-xs ${getStatusToneClassName("progress")}`}
              >
                Pengambilan diblokir: {order.fulfillmentBlockedReason}
              </div>
            )}
          </CardContent>
        </Card>
      </details>
    </div>
  );
}
