"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ShieldQuestion, RefreshCw } from "lucide-react";
import { getOrderStatusLabel, getPaymentStatusLabel } from "@/lib/admin-labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type SalesOperation = {
  id: string;
  orderId: string;
  type: "create" | "cancel" | "invoice" | "payment";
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
  orderStatus: string;
  orderPaymentStatus: string;
  orderTotal: string;
  branchName: string | null;
  customerName: string;
  customerEmail: string;
};

type CheckoutAttempt = {
  attemptId: string;
  requestKey: string;
  state: string;
  paymentState: string;
  stockHoldState: string;
  failureCode: string | null;
  stage: "sales_order" | "payment" | "compensation";
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  branchName: string | null;
  customerName: string;
  customerEmail: string;
};

type BlockedOrder = {
  orderId: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  paymentFailureReason: string | null;
  total: string;
  jubelioSalesOrderId: number | null;
  jubelioInvoiceId: number | null;
  jubelioPaymentId: number | null;
  fulfillmentBlockedReason: string | null;
  updatedAt: string;
  branchName: string | null;
  customerName: string;
  customerEmail: string;
};

const ATTEMPT_STATE_LABEL: Record<string, string> = {
  preparing: "Belum selesai",
  compensating: "Pembatalan SO",
  processing: "Diproses",
  manual_review: "Perlu pemeriksaan",
};

const ATTEMPT_STAGE_LABEL: Record<CheckoutAttempt["stage"], string> = {
  sales_order: "Sales Order",
  payment: "Pembayaran",
  compensation: "Pembatalan Sales Order",
};

const TYPE_LABEL: Record<string, string> = {
  create: "Sales Order",
  cancel: "Pembatalan SO",
  invoice: "Konversi Invoice",
  payment: "Pembayaran Invoice",
};

function formatRupiah(value: string): string {
  return `Rp ${parseFloat(value).toLocaleString("id-ID")}`;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export default function SalesReviewQueuePage() {
  const [operations, setOperations] = useState<SalesOperation[]>([]);
  const [blockedOrders, setBlockedOrders] = useState<BlockedOrder[]>([]);
  const [checkoutAttempts, setCheckoutAttempts] = useState<CheckoutAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/reviews/sales-operations");
      const body = await res.json();
      if (!res.ok || !body.success) {
        throw new Error(body.error || "Gagal memuat antrean review");
      }
      setOperations(body.data.operations);
      setBlockedOrders(body.data.blockedOrders);
      setCheckoutAttempts(body.data.checkoutAttempts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat antrean review");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShieldQuestion className="h-6 w-6" /> Antrean Review Jubelio
          </h1>
          <p className="text-sm text-muted-foreground">
            Operasi Sales Order/Invoice/Pembayaran yang butuh konfirmasi manual,
            dan pesanan paid yang diblokir dari pengambilan.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Muat ulang
        </Button>
      </div>

      {error && (
        <Card className="border-destructive/40 bg-destructive/10">
          <CardContent className="flex items-center gap-2 py-3 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4" /> {error}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Checkout belum selesai</CardTitle>
          <CardDescription>
            Checkout yang belum menghasilkan pesanan. Tidak ada tautan pesanan
            karena baris pesanan memang belum dibuat; periksa bukti Sales Order
            di bawah sebelum mengambil tindakan.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat antrean review…</p>
          ) : checkoutAttempts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Tidak ada checkout yang tertahan.
            </p>
          ) : (
            <div className="space-y-3">
              {checkoutAttempts.map((attempt) => (
                <div key={attempt.attemptId} className="rounded border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">Checkout belum selesai</Badge>
                    <StatusBadge tone={getStatusTone("checkout-attempt", attempt.state)}>
                      {ATTEMPT_STATE_LABEL[attempt.state] ?? attempt.state}
                    </StatusBadge>
                    <span className="text-muted-foreground">
                      Tahap: {ATTEMPT_STAGE_LABEL[attempt.stage]}
                    </span>
                  </div>
                  <div className="mt-2">
                    Referensi checkout: {attempt.requestKey}
                    {attempt.branchName ? ` — ${attempt.branchName}` : ""}
                  </div>
                  <div>
                    {attempt.customerName} ({attempt.customerEmail})
                  </div>
                  <div>
                    Diperbarui {formatDate(attempt.updatedAt)} · kedaluwarsa{" "}
                    {formatDate(attempt.expiresAt)}
                  </div>
                  {attempt.failureCode && (
                    <div className={`mt-2 rounded border p-2 text-xs ${getStatusToneClassName("progress")}`}>
                      Kode kegagalan: {attempt.failureCode}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Operasi dalam status manual review</CardTitle>
          <CardDescription>
            Hasil operasi Jubelio tidak diketahui (timeout/gagal verifikasi).
            Investigasi read-only — jangan pernah menulis ulang ke Jubelio
            secara manual tanpa cek ID remote berikut.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat antrean review…</p>
          ) : operations.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ada antrean.</p>
          ) : (
            <div className="space-y-3">
              {operations.map((op) => (
                <div
                  key={op.id}
                  className="rounded-lg border p-4 text-sm space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{TYPE_LABEL[op.type] ?? op.type}</Badge>
                    <StatusBadge tone="progress">Perlu pemeriksaan</StatusBadge>
                    <span className="font-mono text-xs text-muted-foreground">
                      {op.reference}
                    </span>
                  </div>
                  <div className="grid gap-1 md:grid-cols-2">
                    <div>
                      Pesanan:{" "}
                      <Link
                        className="underline"
                        href={`/admin/orders/${op.orderId}`}
                      >
                        {op.orderId.slice(0, 8).toUpperCase()}
                      </Link>{" "}
                      — {op.customerName} ({op.customerEmail})
                      {op.branchName ? ` — ${op.branchName}` : ""}
                    </div>
                    <div>
                      Total: {formatRupiah(op.orderTotal)} · status pesanan{" "}
                      {getOrderStatusLabel(op.orderStatus)} / pembayaran{" "}
                      {getPaymentStatusLabel(op.orderPaymentStatus)}
                    </div>
                    <div>
                      ID remote: SO {op.salesOrderId ?? "—"} · Invoice{" "}
                      {op.invoiceId ?? "—"} · Payment {op.paymentId ?? "—"}
                    </div>
                    <div>
                      Percobaan: {op.attemptCount} · dikirim{" "}
                      {op.dispatchedAt ? formatDate(op.dispatchedAt) : "—"} ·
                      diperbarui {formatDate(op.updatedAt)}
                    </div>
                  </div>
                  {op.lastError && (
                    <div className={`rounded border p-2 text-xs ${getStatusToneClassName("progress")}`}>
                      {op.lastError}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pesanan paid tapi diblokir pengambilan</CardTitle>
          <CardDescription>
            Status pembayaran mengikuti Midtrans (authoritative), tetapi
            settlement Jubelio belum terverifikasi sehingga pesanan tidak
            mendapat kode pickup.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat antrean review…</p>
          ) : blockedOrders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ada antrean.</p>
          ) : (
            <div className="space-y-3">
              {blockedOrders.map((order) => (
                <div
                  key={order.orderId}
                  className="rounded-lg border p-4 text-sm space-y-1"
                >
                  <div className="flex items-center gap-2">
                    <Link
                      className="font-medium underline"
                      href={`/admin/orders/${order.orderId}`}
                    >
                      {order.orderId.slice(0, 8).toUpperCase()}
                    </Link>
                    <StatusBadge tone={getStatusTone("payment", order.paymentStatus)}>
                      {getPaymentStatusLabel(order.paymentStatus)}
                    </StatusBadge>
                    <StatusBadge tone={getStatusTone("order", order.status)}>
                      {getOrderStatusLabel(order.status)}
                    </StatusBadge>
                    {order.paymentMethod && (
                      <Badge variant="secondary">{order.paymentMethod}</Badge>
                    )}
                  </div>
                  <div>
                    {order.customerName} ({order.customerEmail})
                    {order.branchName ? ` — ${order.branchName}` : ""} ·{" "}
                    {formatRupiah(order.total)} · diperbarui{" "}
                    {formatDate(order.updatedAt)}
                  </div>
                  <div>
                    ID remote: SO {order.jubelioSalesOrderId ?? "—"} · Invoice{" "}
                    {order.jubelioInvoiceId ?? "—"} · Payment{" "}
                    {order.jubelioPaymentId ?? "—"}
                  </div>
                  <div className={`rounded border p-2 text-xs ${getStatusToneClassName("progress")}`}>
                    {order.fulfillmentBlockedReason ??
                      "Settlement belum diverifikasi (invoice/pembayaran belum dikonfirmasi)."}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}