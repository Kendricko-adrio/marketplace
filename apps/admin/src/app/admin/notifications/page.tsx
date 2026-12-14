"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BellOff,
  CheckCheck,
  ExternalLink,
  Loader2,
  PackageCheck,
  Trash2,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useNotifications } from "@/providers/notification-provider";
import { useAuth } from "@/providers/auth-provider";
import { SYSTEM_OWNER_KEY } from "@marketplace/db/src/rbac/catalog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminPagination } from "@/components/admin/patterns/AdminPagination";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { PackingReminderContent, formatPackingCheckedAt } from "@/components/PackingReminderContent";
import { isPackingReminderItem } from "@/features/packing-reminders/packing-reminder-feed-types";
import { PACKING_REMINDER_LIST_URL } from "@/features/packing-reminders/packing-window";
import type { NotificationListItem } from "@/lib/notifications";
import {
  getFulfillmentMethodLabel,
  getOrderStatusLabel,
} from "@/lib/admin-labels";

export default function NotificationsPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat notifikasi..." />}>
      <NotificationsList />
    </Suspense>
  );
}

function NotificationsList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawFilter = searchParams.get("isRead");
  const filter: "all" | "read" | "unread" =
    rawFilter === "read" || rawFilter === "unread" ? rawFilter : "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);

  const isAllBranchViewer = useAllBranchViewer();
  const {
    notifications: liveNotifications,
    unreadCount,
    markRead,
    markAllRead,
    deleteNotification,
    clearRead,
    isMuted,
    toggleMute,
  } = useNotifications();
  const [items, setItems] = useState<NotificationListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState<number | undefined>(undefined);
  const [actionId, setActionId] = useState<string | null>(null);
  const [clearReadOpen, setClearReadOpen] = useState(false);
  const [clearingRead, setClearingRead] = useState(false);

  function updateUrl(updates: {
    isRead?: "all" | "read" | "unread";
    page?: number;
  }) {
    const next = new URLSearchParams(searchParams.toString());
    if (updates.isRead !== undefined) {
      if (updates.isRead === "all") next.delete("isRead");
      else next.set("isRead", updates.isRead);
    }
    if (updates.page !== undefined) {
      if (updates.page <= 1) next.delete("page");
      else next.set("page", String(updates.page));
    }
    const qs = next.toString();
    router.replace(
      qs ? `/admin/notifications?${qs}` : "/admin/notifications",
      { scroll: false },
    );
  }

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("isRead", filter);
      params.set("page", String(page));
      params.set("limit", "20");
      const res = await fetch(`/api/admin/notifications?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Gagal memuat daftar notifikasi.");
      }
      setItems(data.data);
      setTotalPages(data.pagination?.totalPages || 1);
      setTotal(
        typeof data.pagination?.total === "number"
          ? data.pagination.total
          : undefined,
      );
    } catch (err) {
      setItems([]);
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memuat daftar notifikasi.",
      );
    } finally {
      setLoading(false);
    }
  }, [filter, page]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  // Merge live updates into the list so new notifications appear without a full refetch.
  useEffect(() => {
    if (liveNotifications.length === 0) return;
    setItems((prev) => {
      const seen = new Set(prev.map((n) => n.id));
      const fresh = liveNotifications.filter((n) => !seen.has(n.id));
      if (fresh.length === 0) return prev;
      const combined = [...fresh, ...prev];
      combined.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      return combined.slice(0, 100);
    });
  }, [liveNotifications]);

  const handleMarkAllRead = async () => {
    const ok = await markAllRead();
    if (ok) {
      setItems((prev) =>
        prev.map((n) =>
          n.isRead ? n : { ...n, isRead: true, readAt: new Date().toISOString() },
        ),
      );
      toast.success("Semua notifikasi ditandai dibaca.");
    } else {
      toast.error("Gagal menandai semua notifikasi dibaca.");
    }
  };

  const handleMarkRead = async (id: string, showToast = true) => {
    setActionId(id);
    const ok = await markRead(id);
    if (ok) {
      setItems((prev) =>
        prev.map((n) =>
          n.id === id
            ? { ...n, isRead: true, readAt: new Date().toISOString() }
            : n,
        ),
      );
      if (showToast) {
        toast.success("Notifikasi ditandai dibaca.");
      }
    } else if (showToast) {
      toast.error("Gagal menandai notifikasi dibaca.");
    }
    setActionId(null);
  };

  const handleDelete = async (id: string) => {
    setActionId(id);
    const ok = await deleteNotification(id);
    if (ok) {
      setItems((prev) => prev.filter((n) => n.id !== id));
      toast.success("Notifikasi dihapus.");
    } else {
      toast.error("Gagal menghapus notifikasi.");
    }
    setActionId(null);
  };

  const handleClearRead = async () => {
    setClearingRead(true);
    const ok = await clearRead();
    if (ok) {
      setItems((prev) => prev.filter((n) => !n.isRead));
      setClearReadOpen(false);
      toast.success("Notifikasi yang sudah dibaca dihapus.");
    } else {
      toast.error("Gagal menghapus notifikasi yang sudah dibaca.");
    }
    setClearingRead(false);
  };

  const hasReadItems = items.some((n) => n.isRead);
  const disableClearRead =
    clearingRead ||
    (filter === "unread" && totalPages <= 1 && !hasReadItems) ||
    (items.length === 0 && totalPages <= 1) ||
    (filter === "all" && !hasReadItems && totalPages <= 1);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Notifikasi"
        description="Pantau pesanan yang sudah dibayar secara real-time."
        // Tiga tombol aksi memampatkan judul pada konten sempit akibat
        // sidebar (bukti visual 768px) — header menumpuk sampai xl.
        rowFrom="xl"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={toggleMute}>
              {isMuted ? (
                <>
                  <BellOff className="mr-2 h-4 w-4" aria-hidden /> Bunyikan
                </>
              ) : (
                <>
                  <Volume2 className="mr-2 h-4 w-4" aria-hidden /> Senyapkan
                </>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setClearReadOpen(true)}
              disabled={disableClearRead}
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden /> Hapus Dibaca
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleMarkAllRead}
              disabled={unreadCount === 0}
            >
              <CheckCheck className="mr-2 h-4 w-4" aria-hidden /> Tandai Semua
              Dibaca
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <CardTitle>Daftar Notifikasi</CardTitle>
              <CardDescription>
                {unreadCount > 0
                  ? `${unreadCount} notifikasi belum dibaca`
                  : "Tidak ada notifikasi baru"}
              </CardDescription>
            </div>
            <Select
              value={filter}
              onValueChange={(v) =>
                updateUrl({
                  isRead: v as "all" | "read" | "unread",
                  page: 1,
                })
              }
            >
              <SelectTrigger aria-label="Filter status baca" className="w-[160px]">
                <SelectValue placeholder="Filter" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua</SelectItem>
                <SelectItem value="unread">Belum Dibaca</SelectItem>
                <SelectItem value="read">Sudah Dibaca</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <AdminLoadingState label="Memuat notifikasi..." />
          ) : error ? (
            <AdminErrorBanner
              message={error}
              onRetry={() => void fetchList()}
            />
          ) : items.length === 0 ? (
            <AdminEmptyState
              isFiltered={filter !== "all"}
              emptyMessage="Belum ada notifikasi."
              filteredMessage="Tidak ada notifikasi yang sesuai dengan filter."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Judul</TableHead>
                    {isAllBranchViewer && <TableHead>Cabang</TableHead>}
                    <TableHead>Pesanan</TableHead>
                    <TableHead>Jenis Pesanan</TableHead>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((n) => (
                    <TableRow
                      key={n.id}
                      className={!n.isRead ? "bg-muted/30" : undefined}
                    >
                      <TableCell>
                        {isPackingReminderItem(n) ? (
                          // Baris ringkasan pengingat. Pesan selalu utuh
                          // (tanpa line-clamp); di <xl kolom Waktu dan aksi
                          // "Lihat pesanan" berada di luar scroll region,
                          // sehingga jam WIB dan CTA tampil di sel pertama
                          // (blok mobile di bawah). Tepat satu CTA dan satu
                          // jam dapat diakses pada setiap lebar — duplikat
                          // di kolom lain disembunyikan lewat CSS.
                          <>
                            <PackingReminderContent
                              item={n}
                              showCheckedAt={false}
                              clampMessage={false}
                            />
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 xl:hidden">
                              <span className="text-xs text-muted-foreground">
                                {`Diperiksa ${formatPackingCheckedAt(n.checkedAt)}`}
                              </span>
                              <Button
                                asChild
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  if (!n.isRead) void handleMarkRead(n.id, false);
                                }}
                              >
                                <Link href={PACKING_REMINDER_LIST_URL}>
                                  Lihat pesanan
                                </Link>
                              </Button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-medium">{n.title}</div>
                            {n.message && (
                              <div className="line-clamp-2 max-w-xs text-xs text-muted-foreground">
                                {n.message}
                              </div>
                            )}
                          </>
                        )}
                      </TableCell>
                      {isAllBranchViewer && (
                        <TableCell>
                          {!isPackingReminderItem(n) && n.branch ? (
                            <div className="text-sm">
                              {n.branch.name}
                              <div className="text-xs text-muted-foreground">
                                {n.branch.city}
                              </div>
                            </div>
                          ) : (
                            // Cakupan pengingat pribadi bukan cabang notifikasi —
                            // kolom yang tidak berlaku tampil "—" (spec riwayat).
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        {!isPackingReminderItem(n) && n.order ? (
                          <div className="text-sm">
                            <Link
                              href={`/admin/orders/${n.orderId}`}
                              className="font-mono hover:underline"
                              onClick={() => {
                                if (!n.isRead) void handleMarkRead(n.id, false);
                              }}
                            >
                              #{n.order.id.slice(0, 8).toUpperCase()}
                            </Link>
                            <div className="text-xs text-muted-foreground">
                              {n.order.customerName}
                            </div>
                            <div className="text-xs font-medium">
                              Rp{" "}
                              {parseFloat(n.order.total).toLocaleString(
                                "id-ID",
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {!isPackingReminderItem(n) && n.order?.fulfillmentMethod ? (
                          <Badge variant="outline">
                            {getFulfillmentMethodLabel(
                              n.order.fulfillmentMethod,
                            )}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {isPackingReminderItem(n) ? (
                          // Di <xl jam pemeriksaan tampil di sel pertama
                          // (blok mobile); jangan tampil dua kali.
                          <span className="hidden xl:inline">
                            {formatPackingCheckedAt(n.checkedAt)}
                          </span>
                        ) : (
                          new Date(n.createdAt).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        )}
                      </TableCell>
                      <TableCell>
                        {!isPackingReminderItem(n) && n.order ? (
                          <StatusBadge
                            tone={getStatusTone("order", n.order.status)}
                          >
                            {getOrderStatusLabel(n.order.status)}
                          </StatusBadge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {!n.isRead && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => handleMarkRead(n.id)}
                              disabled={actionId === n.id}
                              title="Tandai dibaca"
                              aria-label={`Tandai notifikasi ${
                                isPackingReminderItem(n)
                                  ? "Pengingat pengemasan"
                                  : n.title
                              } dibaca`}
                            >
                              {actionId === n.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCheck className="h-4 w-4" />
                              )}
                            </Button>
                          )}
                          {isPackingReminderItem(n) ? (
                            // Versi desktop aksi "Lihat pesanan"; di <xl CTA
                            // tampil di sel pertama baris pengingat.
                            <span className="hidden xl:inline-flex">
                              <Button
                                asChild
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                              >
                                <Link
                                  href={PACKING_REMINDER_LIST_URL}
                                  title="Lihat pesanan"
                                  aria-label="Lihat pesanan"
                                  onClick={() => {
                                    if (!n.isRead)
                                      void handleMarkRead(n.id, false);
                                  }}
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </Link>
                              </Button>
                            </span>
                          ) : n.order?.fulfillmentMethod === "delivery" ? (
                            <Button
                              asChild
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                            >
                              <Link
                                href={`/admin/orders/${n.orderId}`}
                                title="Buka pesanan"
                                aria-label={`Buka pesanan ${n.orderId.slice(0, 8).toUpperCase()}`}
                                onClick={() => {
                                  if (!n.isRead) void handleMarkRead(n.id, false);
                                }}
                              >
                                <ExternalLink className="h-4 w-4" />
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              asChild
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                            >
                              <Link
                                href={`/admin/orders/${n.orderId}?verify=1`}
                                title="Verifikasi pickup"
                                aria-label={`Verifikasi pickup ${n.orderId.slice(0, 8).toUpperCase()}`}
                                onClick={() => {
                                  if (!n.isRead) void handleMarkRead(n.id, false);
                                }}
                              >
                                <PackageCheck className="h-4 w-4" />
                              </Link>
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDelete(n.id)}
                            disabled={actionId === n.id}
                            title="Hapus"
                            aria-label={`Hapus notifikasi ${
                              isPackingReminderItem(n)
                                ? "Pengingat pengemasan"
                                : n.title
                            }`}
                          >
                            {actionId === n.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Trash2 className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {totalPages > 1 && (
            <AdminPagination
              page={page}
              totalPages={totalPages}
              total={total}
              itemLabel="notifikasi"
              disabled={loading}
              onPageChange={(nextPage) => updateUrl({ page: nextPage })}
            />
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={clearReadOpen}
        onOpenChange={setClearReadOpen}
        title="Hapus semua notifikasi yang sudah dibaca?"
        description="Notifikasi yang sudah dibaca akan dihapus permanen dari daftar."
        confirmLabel="Hapus Dibaca"
        variant="destructive"
        loading={clearingRead}
        onConfirm={handleClearRead}
      />
    </div>
  );
}

function useAllBranchViewer(): boolean {
  const { policy } = useAuth();
  return (
    policy?.role.key === SYSTEM_OWNER_KEY ||
    (policy?.grants ?? []).some(
      (grant) =>
        grant.module === "notifications" &&
        grant.action === "view" &&
        grant.scope === "all_branches",
    )
  );
}
