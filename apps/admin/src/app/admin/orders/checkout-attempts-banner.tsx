"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import { cn } from "@/lib/utils";

export interface CheckoutAttemptItem {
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
}

const ATTEMPT_STATE_LABEL: Record<string, string> = {
  preparing: "Belum selesai",
  compensating: "Pembatalan SO",
  processing: "Diproses",
  manual_review: "Perlu pemeriksaan",
};

const ATTEMPT_STAGE_LABEL: Record<CheckoutAttemptItem["stage"], string> = {
  sales_order: "Sales Order",
  payment: "Pembayaran",
  compensation: "Pembatalan Sales Order",
};

function formatDate(value: string): string {
  return new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Banner kondisional untuk checkout yang tertahan sebelum pesanan terbentuk.
 * Tidak dirender sama sekali ketika tidak ada attempt tertahan (halaman tetap bersih).
 */
export function CheckoutAttemptsBanner() {
  const [attempts, setAttempts] = useState<CheckoutAttemptItem[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch("/api/admin/reviews/sales-operations");
      const body = await response.json();
      if (!response.ok || !body.success) {
        throw new Error("failed");
      }
      setAttempts(Array.isArray(body.data?.checkoutAttempts) ? body.data.checkoutAttempts : []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!error && attempts.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Checkout belum selesai"
      className={cn(
        "rounded-lg border p-4 text-sm",
        getStatusToneClassName("progress")
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            {error ? (
              <p className="font-medium">
                Status checkout tertahan belum berhasil diperiksa.
              </p>
            ) : (
              <p className="font-medium">
                Ada {attempts.length} checkout belum selesai sebelum pesanan terbentuk
              </p>
            )}
            {!error && (
              <p className="text-xs opacity-90">
                Belum memiliki baris pesanan di tabel. Periksa bukti Sales Order sebelum mengambil tindakan.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            className="bg-background/80"
          >
            <RefreshCw
              className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden="true"
            />
            Muat ulang
          </Button>
          {!error && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="bg-background/80"
            >
              {expanded ? "Tutup" : "Lihat detail"}
              <ChevronDown
                className={cn(
                  "ml-1.5 h-3.5 w-3.5 transition-transform",
                  expanded && "rotate-180"
                )}
                aria-hidden="true"
              />
            </Button>
          )}
        </div>
      </div>

      {!error && expanded && (
        <div className="mt-4 space-y-2.5 border-t border-current/15 pt-3 text-foreground">
          {attempts.map((attempt) => (
            <div
              key={attempt.attemptId}
              className="rounded-md border bg-card p-3.5 text-sm shadow-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">Checkout belum selesai</Badge>
                <StatusBadge
                  tone={getStatusTone("checkout-attempt", attempt.state)}
                >
                  {ATTEMPT_STATE_LABEL[attempt.state] ?? attempt.state}
                </StatusBadge>
                <span className="text-xs text-muted-foreground">
                  Tahap: {ATTEMPT_STAGE_LABEL[attempt.stage]}
                </span>
              </div>

              <div className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">Referensi checkout: </span>
                  <span className="font-mono font-medium">{attempt.requestKey}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Customer: </span>
                  <span>
                    {attempt.customerName} ({attempt.customerEmail})
                  </span>
                </div>
                {attempt.branchName && (
                  <div>
                    <span className="text-muted-foreground">Cabang: </span>
                    <span>{attempt.branchName}</span>
                  </div>
                )}
                <div>
                  <span className="text-muted-foreground">Diperbarui: </span>
                  <span>
                    {formatDate(attempt.updatedAt)} · kedaluwarsa{" "}
                    {formatDate(attempt.expiresAt)}
                  </span>
                </div>
              </div>

              {attempt.failureCode && (
                <div
                  className={cn(
                    "mt-2 rounded border px-2.5 py-1.5 text-xs",
                    getStatusToneClassName("error")
                  )}
                >
                  Kode kegagalan: <span className="font-mono">{attempt.failureCode}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
