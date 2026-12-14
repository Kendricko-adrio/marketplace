"use client";

import { Suspense, useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, FilterX, Loader2 } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AdminEmptyState,
  AdminErrorBanner,
} from "@/components/admin/patterns/AdminStateFeedback";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminPagination } from "@/components/admin/patterns/AdminPagination";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import {
  DELIVERY_STAGE_LABELS,
  type DeliveryStage,
} from "@/lib/delivery-workflow";
import {
  ORDER_STATUS_LABELS,
  getOrderStatusLabel,
  getPaymentStatusLabel,
} from "@/lib/admin-labels";
import { cn } from "@/lib/utils";
import type { OrderIssueSummary } from "@/features/orders/order-issue-projection";
import { extractOrderExportFilters } from "@/features/orders/order-export-client";
import { canExportOrders } from "@/lib/rbac/order-export-access";
import { CheckoutAttemptsBanner } from "./checkout-attempts-banner";
import { OrderExportButton } from "./order-export-button";

type Row = {
  id: string;
  createdAt: string;
  status: string;
  paymentStatus: string;
  total: string;
  fulfillmentMethod: string;
  customer: { name: string };
  branch: { name: string } | null;
  stage?: DeliveryStage;
  stockNeedsReview?: boolean;
  issueSummary?: OrderIssueSummary;
};

const QUEUES = {
  actionable: "Perlu dikerjakan",
  followup: "Tindak lanjut",
  monitoring: "Monitoring",
  completed: "Selesai",
  all: "Semua pengiriman",
} as const;

const ALL_SENTINEL = "__all__";

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<p>Memuat pesanan…</p>}>
      <OrdersList />
    </Suspense>
  );
}

function OrdersList() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const query = useSearchParams();
  const { policy, policyStatus, hasPermission, refreshPolicy } = useAuth();
  const tab = query.get("tab") ?? "delivery";
  const queue = query.get("queue") ?? "actionable";
  const issuesOnly = query.get("issues") === "1";
  const page = Number(query.get("page") ?? 1);
  const urlSearch = query.get("search") ?? "";
  // Filter pengingat pengemasan (Fase 7 #6): URL spec
  // `/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing`.
  const reminderActive =
    tab === "delivery" && query.get("reminder") === "packing";
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [retryKey, setRetryKey] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [pagination, setPagination] = useState({
    total: 0,
    baseTotal: 0,
    totalPages: 0,
    page: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [exportDeniedNotice, setExportDeniedNotice] = useState(false);
  const allScope =
    policy?.grants.some(
      (grant) =>
        grant.module === "orders" &&
        grant.action === "view" &&
        grant.scope === "all_branches",
    ) || policy?.role.key === "system_owner";
  const canExport = policyStatus === "ready" && canExportOrders(policy);
  const exportFilters = extractOrderExportFilters(
    new URLSearchParams(query.toString()),
  );
  const exportDisabled =
    loading ||
    Boolean(error) ||
    rows.length === 0 ||
    isPending ||
    searchInput.trim() !== urlSearch;
  const currentUrl = `/admin/orders${query.toString() ? `?${query}` : ""}`;

  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlSearch) return;
    const handle = setTimeout(() => {
      const next = new URLSearchParams(query.toString());
      if (trimmed) next.set("search", trimmed);
      else next.delete("search");
      next.delete("page");
      startTransition(() => router.replace(`/admin/orders?${next}`));
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput, urlSearch, query, router]);

  function change(key: string, value: string) {
    const next = new URLSearchParams(query.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    if (key === "tab") {
      next.delete("stage");
      next.delete("status");
      next.delete("queue");
    }
    // Mengganti tab, antrean, tahap, atau rentang tanggal manual melepas
    // filter pengingat secara terlihat dan kembali ke halaman 1 — jangan
    // diam-diam menggabungkan dua aturan tanggal.
    if (
      reminderActive &&
      ["tab", "queue", "stage", "from", "to"].includes(key)
    ) {
      next.delete("reminder");
    }
    if (key === "queue" && value === "followup") {
      router.push(
        `/admin/orders/follow-up?returnTo=${encodeURIComponent(currentUrl)}`,
      );
      return;
    }
    startTransition(() => router.replace(`/admin/orders?${next}`));
  }

  useEffect(() => {
    if (!allScope || !hasPermission("branches", "view")) return;
    let active = true;
    fetch("/api/admin/branches?limit=100")
      .then((response) => response.json())
      .then((body) => {
        if (active && body.success) setBranches(body.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [allScope, hasPermission]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(query.toString());
    params.delete("tab");
    if (tab !== "all") params.set("fulfillment", tab);
    if (tab === "delivery") params.set("queue", queue);
    if (issuesOnly) params.set("issues", "1");
    params.set("limit", "20");
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/admin/orders?${params}`);
        const body = await response.json();
        if (!response.ok || !body.success) throw new Error("read failed");
        if (!active) return;
        setRows(body.data);
        setPagination({
          ...body.pagination,
          baseTotal: body.pagination.baseTotal ?? body.pagination.total,
        });
        if (body.pagination.page !== page) {
          const next = new URLSearchParams(query.toString());
          next.set("page", String(body.pagination.page));
          router.replace(`/admin/orders?${next}`);
        }
      } catch {
        if (active) {
          setRows([]);
          // Copy error mode pengingat sesuai spec; mode biasa memakai pola
          // existing halaman pesanan.
          setError(
            reminderActive
              ? "Pesanan gagal dimuat."
              : "Daftar pesanan belum berhasil dimuat."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [query, tab, queue, issuesOnly, page, router, retryKey]);

  if (policyStatus !== "ready" || !hasPermission("orders", "view")) return null;

  const hasActiveFilter = Boolean(
    urlSearch ||
      issuesOnly ||
      query.get("stage") ||
      query.get("status") ||
      query.get("branchId") ||
      query.get("from") ||
      query.get("to") ||
      query.get("pickupFrom") ||
      query.get("pickupTo") ||
      query.get("reminder") ||
      (tab === "delivery" && queue !== "actionable"),
  );
  // Error bukan nol: saat mode pengingat gagal memuat, baris jumlah tidak
  // dirender sama sekali — pesan error + Coba lagi ada di AdminErrorBanner.
  const reminderError = reminderActive && !loading && Boolean(error);

  return (
    <div className="min-w-0 space-y-4">
      <AdminPageHeader
        title="Pesanan"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link
              href={`/admin/orders/follow-up?returnTo=${encodeURIComponent(currentUrl)}`}
            >
              Tindak lanjut pengiriman
            </Link>
          </Button>
        }
      />

      <CheckoutAttemptsBanner />

      <Tabs value={tab} onValueChange={(value) => change("tab", value)}>
        <TabsList aria-label="Jenis pesanan" className="flex-wrap h-auto">
          <TabsTrigger value="delivery">Pengiriman</TabsTrigger>
          <TabsTrigger value="pickup">Ambil di Toko</TabsTrigger>
          <TabsTrigger value="all">Semua</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        {tab === "delivery" && (
          <>
            <div className="grid gap-1 text-xs font-medium">
              <span>Pekerjaan pengiriman</span>
              <Select
                value={queue}
                onValueChange={(value) => change("queue", value)}
              >
                <SelectTrigger
                  aria-label="Pekerjaan pengiriman"
                  className="w-[190px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(QUEUES).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1 text-xs font-medium">
              <span>Tahap pengiriman</span>
              <Select
                value={query.get("stage") || ALL_SENTINEL}
                onValueChange={(value) =>
                  change("stage", value === ALL_SENTINEL ? "" : value)
                }
              >
                <SelectTrigger
                  aria-label="Tahap pengiriman"
                  className="w-[210px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_SENTINEL}>Semua tahap</SelectItem>
                  {DELIVERY_STAGE_LABELS.map((label) => (
                    <SelectItem key={label} value={label}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}

        {tab !== "delivery" && (
          <div className="grid gap-1 text-xs font-medium">
            <span>Status pesanan</span>
            <Select
              value={query.get("status") || ALL_SENTINEL}
              onValueChange={(value) =>
                change("status", value === ALL_SENTINEL ? "" : value)
              }
            >
              <SelectTrigger aria-label="Status pesanan" className="w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>Semua status</SelectItem>
                {Object.entries(ORDER_STATUS_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="grid gap-1 text-xs font-medium">
          <span>Filter kendala</span>
          <Button
            type="button"
            variant={issuesOnly ? "default" : "outline"}
            size="sm"
            aria-pressed={issuesOnly}
            disabled={loading}
            onClick={() => change("issues", issuesOnly ? "" : "1")}
            className="h-9 gap-1.5"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Hanya bermasalah
          </Button>
        </div>

        <div className="grid min-w-[220px] flex-1 gap-1 text-xs font-medium">
          <span>Cari pesanan</span>
          <AdminSearchInput
            ariaLabel="Cari pesanan"
            placeholder="ID, nama customer, telepon"
            value={searchInput}
            onChange={setSearchInput}
            onClear={() => change("search", "")}
          />
        </div>

        {allScope && (
          <div className="grid gap-1 text-xs font-medium">
            <span>Cabang</span>
            <Select
              value={query.get("branchId") || ALL_SENTINEL}
              onValueChange={(value) =>
                change("branchId", value === ALL_SENTINEL ? "" : value)
              }
            >
              <SelectTrigger aria-label="Cabang" className="w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SENTINEL}>Semua cabang</SelectItem>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={branch.id}>
                    {branch.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {[
          ["from", "Tanggal order dari"],
          ["to", "Tanggal order sampai"],
          ...(tab === "pickup"
            ? [
                ["pickupFrom", "Tanggal pickup dari"],
                ["pickupTo", "Tanggal pickup sampai"],
              ]
            : []),
        ].map(([key, label]) => (
          <label key={key} className="grid gap-1 text-xs font-medium">
            {label}
            <Input
              aria-label={label}
              type="date"
              className="w-40"
              value={query.get(key) ?? ""}
              onChange={(event) => change(key, event.target.value)}
            />
          </label>
        ))}
      </div>

      {(query.get("from") || query.get("to")) && (
        <p
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            getStatusToneClassName("progress"),
          )}
        >
          Tanggal pembuatan {query.get("from") ?? "awal"} –{" "}
          {query.get("to") ?? "sekarang"} mempersempit hasil. Order lama yang
          belum selesai dapat tersembunyi. Bukan penilaian SLA.
        </p>
      )}

      {reminderActive && (
        <div
          className={cn(
            "flex flex-col gap-3 rounded-md border px-3 py-3 sm:flex-row sm:items-center sm:justify-between",
            getStatusToneClassName("info"),
          )}
        >
          <div className="space-y-1">
            <p className="text-sm font-medium">
              Filter aktif: Dibuat sebelum hari ini (WIB)
            </p>
            <p className="text-sm">
              Daftar ini menampilkan pesanan yang masih perlu dikemas. Jumlahnya
              bisa berubah sejak pengingat dikirim.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => change("reminder", "")}
            className="shrink-0"
          >
            <FilterX className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Hapus filter pengingat
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        {!reminderError && (
          <p role="status" className="text-sm text-muted-foreground">
            {loading
              ? reminderActive
                ? "Memuat pesanan..."
                : "Memuat pesanan…"
              : reminderActive
                ? `${pagination.total} pesanan yang masih perlu dikemas · 20 per halaman`
                : `${pagination.total} hasil dari ${pagination.baseTotal} tanpa batas tanggal · 20 per halaman`}
          </p>
        )}
        {canExport && (
          <OrderExportButton
            filters={exportFilters}
            disabled={exportDisabled}
            onAccessDenied={() => {
              setExportDeniedNotice(true);
              void refreshPolicy();
            }}
          />
        )}
      </div>

      {!canExport && exportDeniedNotice && (
        <p
          role="alert"
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            getStatusToneClassName("error"),
          )}
        >
          Anda tidak memiliki izin export pesanan.
        </p>
      )}

      {error && (
        <AdminErrorBanner
          message={error}
          onRetry={() => setRetryKey((k) => k + 1)}
        />
      )}

      {!loading && !error && rows.length === 0 ? (
        <AdminEmptyState
          isFiltered={hasActiveFilter}
          emptyMessage="Belum ada pesanan."
          filteredMessage={
            reminderActive
              ? urlSearch
                ? "Tidak ada pesanan yang sesuai dengan filter."
                : "Tidak ada pesanan dari hari sebelumnya yang perlu dikemas."
              : issuesOnly
                ? "Tidak ada pesanan bermasalah yang cocok. Sesuaikan filter atau pencarian."
                : "Tidak ada pesanan yang cocok. Sesuaikan pekerjaan, tahap, pencarian atau tanggal."
          }
        />
      ) : (
        <div className="min-w-0 max-w-full overflow-x-auto rounded-md border bg-card">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                {[
                  "Referensi / tanggal",
                  "Customer",
                  "Asal kirim",
                  "Pembayaran",
                  tab === "delivery" ? "Tahap pengiriman" : "Status",
                  "Langkah berikutnya",
                  "Aksi",
                ].map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center">
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      Memuat pesanan...
                    </span>
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <span className="font-mono font-semibold">
                        #{row.id.slice(0, 8)}
                      </span>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {new Date(row.createdAt).toLocaleDateString("id-ID")}
                      </div>
                    </TableCell>
                    <TableCell>{row.customer.name}</TableCell>
                    <TableCell>{row.branch?.name ?? "Belum tersedia"}</TableCell>
                    <TableCell>
                      <StatusBadge
                        tone={getStatusTone("payment", row.paymentStatus)}
                      >
                        {getPaymentStatusLabel(row.paymentStatus)}
                      </StatusBadge>
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        tone={
                          row.stage
                            ? getStatusTone("delivery-stage", row.stage.label)
                            : getStatusTone("order", row.status)
                        }
                      >
                        {row.stage?.label ?? getOrderStatusLabel(row.status)}
                      </StatusBadge>
                      {row.issueSummary?.hasIssue ? (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {row.issueSummary.badges.map((badge) => (
                            <StatusBadge
                              key={badge.kind}
                              tone={badge.tone}
                              className="w-fit"
                            >
                              {badge.label}
                            </StatusBadge>
                          ))}
                        </div>
                      ) : (
                        row.stockNeedsReview && (
                          <StatusBadge
                            tone="progress"
                            className="mt-1 block w-fit"
                          >
                            Review stok
                          </StatusBadge>
                        )
                      )}
                    </TableCell>
                    <TableCell className="max-w-72">
                      {row.issueSummary?.primaryMessage ? (
                        <div className="space-y-1">
                          <p
                            className={cn(
                              "line-clamp-2 text-xs font-medium",
                              row.issueSummary.badges.some(
                                (b) => b.tone === "error",
                              )
                                ? "text-[color:var(--status-error-foreground)]"
                                : "text-[color:var(--status-progress-foreground)]",
                            )}
                            title={row.issueSummary.primaryMessage}
                          >
                            {row.issueSummary.primaryMessage}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {row.stage?.guidance ?? "Periksa tab Diagnostik & Riwayat."}
                          </p>
                        </div>
                      ) : (
                        row.stage?.guidance ??
                        (row.status === "ready_for_pickup"
                          ? "Verifikasi pickup setelah customer hadir."
                          : "Lihat detail pesanan.")
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button asChild variant="outline" size="sm">
                          <Link
                            aria-disabled={isPending || loading}
                            onClick={(event) => {
                              if (isPending || loading) event.preventDefault();
                            }}
                            href={`/admin/orders/${row.id}?returnTo=${encodeURIComponent(currentUrl)}`}
                          >
                            Detail
                          </Link>
                        </Button>
                        {(row.issueSummary?.hasIssue || row.stockNeedsReview) && (
                          <Button asChild variant="outline" size="sm">
                            <Link
                              aria-disabled={isPending || loading}
                              onClick={(event) => {
                                if (isPending || loading) event.preventDefault();
                              }}
                              href={`/admin/orders/${row.id}?tab=diagnostics&returnTo=${encodeURIComponent(currentUrl)}`}
                            >
                              Lihat kendala
                            </Link>
                          </Button>
                        )}
                        {row.fulfillmentMethod === "pickup" &&
                          row.status === "ready_for_pickup" &&
                          hasPermission("orders", "edit") && (
                            <Button asChild variant="outline" size="sm">
                              <Link
                                href={`/admin/orders/${row.id}?verify=1&returnTo=${encodeURIComponent(currentUrl)}`}
                              >
                                Verifikasi Pickup
                              </Link>
                            </Button>
                          )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <AdminPagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        total={pagination.total}
        itemLabel="pesanan"
        disabled={loading}
        onPageChange={(nextPage) => change("page", String(nextPage))}
      />
    </div>
  );
}
