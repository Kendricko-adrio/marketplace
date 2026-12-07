"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminPagination } from "@/components/admin/patterns/AdminPagination";
import {
  DELIVERY_STAGE_LABELS,
  type DeliveryStage,
} from "@/lib/delivery-workflow";
import { getPaymentStatusLabel } from "@/lib/admin-labels";
import { useAuth } from "@/providers/auth-provider";

const KINDS = {
  all: "Semua kendala",
  settlement: "Settlement tertahan",
  packing: "Packing gagal",
  booking: "Booking ambigu",
  shipment: "Kendala pengiriman",
};

const ALL_STAGE_SENTINEL = "__all__";

type Row = {
  orderId: string;
  kind: string;
  stage: DeliveryStage;
  paymentStatus: string;
  serviceName?: string | null;
  destinationSummary?: string | null;
};

export default function DeliveryFollowUpPage() {
  return (
    <Suspense fallback={<p>Memuat tindak lanjut…</p>}>
      <FollowUp />
    </Suspense>
  );
}

function FollowUp() {
  const router = useRouter();
  const query = useSearchParams();
  const { policyStatus, hasPermission } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    total: 0,
    baseTotal: 0,
    totalPages: 0,
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const currentUrl = `/admin/orders/follow-up?${query}`;
  const previous = query.get("returnTo");
  const backHref =
    previous && /^\/admin\/orders(?:\?|$)/.test(previous)
      ? previous
      : "/admin/orders";

  function change(key: string, value: string) {
    const next = new URLSearchParams(query.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    router.replace(`/admin/orders/follow-up?${next}`);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/admin/orders/follow-up?${query}`);
        const body = await response.json();
        if (!response.ok || !body.success) throw new Error("read failed");
        if (active) {
          setRows(body.data);
          setPagination(body.pagination);
          if (Number(query.get("page") ?? 1) !== body.pagination.page) {
            const next = new URLSearchParams(query.toString());
            next.set("page", String(body.pagination.page));
            router.replace(`/admin/orders/follow-up?${next}`);
          }
        }
      } catch {
        if (active) {
          setRows([]);
          setError("Daftar tindak lanjut belum berhasil dimuat.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [query, router, retryKey]);

  if (policyStatus !== "ready" || !hasPermission("orders", "view")) return null;

  const isFiltered = Boolean(
    (query.get("kind") && query.get("kind") !== "all") || query.get("stage"),
  );

  return (
    <div className="min-w-0 max-w-5xl space-y-4">
      <AdminPageHeader
        title="Tindak lanjut pengiriman"
        backHref={backHref}
        backLabel="Kembali ke Pesanan"
      />

      <div className="flex flex-wrap gap-3">
        <div className="grid gap-1 text-sm">
          <span className="text-xs font-medium">Jenis Kendala</span>
          <Select
            value={query.get("kind") ?? "all"}
            onValueChange={(value) => change("kind", value)}
          >
            <SelectTrigger aria-label="Jenis Kendala" className="w-[210px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(KINDS).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1 text-sm">
          <span className="text-xs font-medium">Tahap pengiriman</span>
          <Select
            value={query.get("stage") || ALL_STAGE_SENTINEL}
            onValueChange={(value) =>
              change("stage", value === ALL_STAGE_SENTINEL ? "" : value)
            }
          >
            <SelectTrigger aria-label="Tahap pengiriman" className="w-[220px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_STAGE_SENTINEL}>Semua tahap</SelectItem>
              {DELIVERY_STAGE_LABELS.map((label) => (
                <SelectItem key={label} value={label}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <p role="status" className="text-sm text-muted-foreground">
        {loading
          ? "Memuat tindak lanjut…"
          : `${pagination.total} hasil dari ${pagination.baseTotal} tanpa batas tanggal`}
      </p>

      {error && (
        <AdminErrorBanner
          message={error}
          onRetry={() => setRetryKey((k) => k + 1)}
        />
      )}

      {loading ? (
        <AdminLoadingState label="Memuat tindak lanjut..." />
      ) : !error && rows.length === 0 ? (
        <AdminEmptyState
          isFiltered={isFiltered}
          emptyMessage="Belum ada pesanan yang memerlukan tindak lanjut."
          filteredMessage="Tidak ada tindak lanjut yang cocok. Sesuaikan jenis kendala atau tahap."
        />
      ) : (
        rows.map((row) => (
          <article
            key={row.orderId}
            className="space-y-2 rounded-lg border bg-card p-4"
          >
            <p className="text-xs text-muted-foreground">
              {KINDS[row.kind as keyof typeof KINDS]} ·{" "}
              {getPaymentStatusLabel(row.paymentStatus)}
            </p>
            <h2 className="font-semibold">{row.stage.label}</h2>
            <p>{row.stage.guidance}</p>
            {row.serviceName && (
              <p className="text-sm text-muted-foreground">{row.serviceName}</p>
            )}
            {row.destinationSummary && (
              <p className="text-sm text-muted-foreground">
                {row.destinationSummary}
              </p>
            )}
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/admin/orders/${row.orderId}?returnTo=${encodeURIComponent(currentUrl)}#special-handling`}
              >
                Buka detail pesanan
              </Link>
            </Button>
          </article>
        ))
      )}

      <AdminPagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        total={pagination.total}
        itemLabel="kasus"
        disabled={loading}
        onPageChange={(nextPage) => change("page", String(nextPage))}
      />
    </div>
  );
}
