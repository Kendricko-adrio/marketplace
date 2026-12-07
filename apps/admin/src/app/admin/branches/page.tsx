"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Loader2,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import { AdminPagination } from "@/components/admin/patterns/AdminPagination";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { useAuth } from "@/providers/auth-provider";

interface Branch {
  id: string;
  name: string;
  code: string;
  city: string;
  address: string;
  status: string;
}

export default function AdminBranchesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <BranchesList />
    </Suspense>
  );
}

function BranchesList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get("search") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);

  const { hasPermission } = useAuth();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState(urlSearch);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState<number | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<Branch | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSearchTerm(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (trimmed === urlSearch) return;
    const handle = setTimeout(() => {
      const next = new URLSearchParams(searchParams.toString());
      if (trimmed) next.set("search", trimmed);
      else next.delete("search");
      next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `/admin/branches?${qs}` : "/admin/branches", {
        scroll: false,
      });
    }, 300);
    return () => clearTimeout(handle);
  }, [searchTerm, urlSearch, searchParams, router]);

  function setPageInUrl(nextPage: number) {
    const next = new URLSearchParams(searchParams.toString());
    if (nextPage > 1) next.set("page", String(nextPage));
    else next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `/admin/branches?${qs}` : "/admin/branches", {
      scroll: false,
    });
  }

  const fetchBranches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "10",
      });
      if (urlSearch) params.set("search", urlSearch);
      const res = await fetch(`/api/admin/branches?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Gagal memuat daftar cabang.");
      }
      setBranches(data.data);
      setTotalPages(Math.max(1, data.pagination.totalPages));
      setTotal(
        typeof data.pagination.total === "number"
          ? data.pagination.total
          : undefined,
      );
    } catch (err) {
      setBranches([]);
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar cabang.",
      );
    } finally {
      setLoading(false);
    }
  }, [page, urlSearch]);

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/branches/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Cabang berhasil dihapus");
        setDeleteTarget(null);
        void fetchBranches();
      } else {
        toast.error(data.error || "Gagal menghapus cabang");
      }
    } catch {
      toast.error("Gagal menghapus cabang");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Cabang"
        actions={
          hasPermission("branches", "edit") ? (
            <Button asChild className="gap-2">
              <Link href="/admin/branches/new">
                <Plus className="h-4 w-4" aria-hidden /> Tambah Cabang
              </Link>
            </Button>
          ) : null
        }
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Daftar Cabang</CardTitle>
          <CardDescription>
            Kelola lokasi cabang toko, alamat, dan jam operasional.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-4">
            <AdminSearchInput
              value={searchTerm}
              onChange={setSearchTerm}
              onClear={() => setSearchTerm("")}
              placeholder="Cari nama/kode/kota..."
              ariaLabel="Cari cabang berdasarkan nama, kode, atau kota"
              className="max-w-sm flex-1"
            />
          </div>

          {loading ? (
            <AdminLoadingState label="Memuat cabang..." />
          ) : error ? (
            <AdminErrorBanner
              message={error}
              onRetry={() => void fetchBranches()}
            />
          ) : branches.length === 0 ? (
            <AdminEmptyState
              isFiltered={Boolean(urlSearch)}
              emptyMessage="Belum ada cabang."
              filteredMessage={`Tidak ada cabang yang cocok dengan pencarian "${urlSearch}".`}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Cabang</TableHead>
                    <TableHead>Kode</TableHead>
                    <TableHead>Kota</TableHead>
                    <TableHead>Alamat</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                    <TableHead className="w-[80px] text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {branches.map((branch) => (
                    <TableRow key={branch.id}>
                      <TableCell className="font-medium">
                        <span className="inline-flex items-center gap-2">
                          <MapPin
                            className="h-4 w-4 text-muted-foreground"
                            aria-hidden
                          />
                          {branch.name}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-sm">
                        {branch.code}
                      </TableCell>
                      <TableCell>{branch.city}</TableCell>
                      <TableCell className="max-w-xs truncate text-muted-foreground">
                        {branch.address}
                      </TableCell>
                      <TableCell className="text-center">
                        <StatusBadge
                          tone={getStatusTone("branch", branch.status)}
                          className="capitalize"
                        >
                          {branch.status}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-right">
                        {(hasPermission("branches", "edit") ||
                          hasPermission("branches", "delete")) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 p-0"
                                aria-label={`Aksi untuk ${branch.name}`}
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Aksi</DropdownMenuLabel>
                              {hasPermission("branches", "edit") && (
                                <DropdownMenuItem
                                  className="cursor-pointer gap-2"
                                  onSelect={() =>
                                    router.push(
                                      `/admin/branches/${branch.id}/edit`,
                                    )
                                  }
                                >
                                  <Pencil className="h-4 w-4" aria-hidden /> Edit
                                </DropdownMenuItem>
                              )}
                              {hasPermission("branches", "delete") &&
                                hasPermission("branches", "edit") && (
                                  <DropdownMenuSeparator />
                                )}
                              {hasPermission("branches", "delete") && (
                                <DropdownMenuItem
                                  className="cursor-pointer gap-2 text-destructive focus:bg-destructive/10 focus:text-destructive"
                                  onSelect={() => setDeleteTarget(branch)}
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden />{" "}
                                  Hapus
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <AdminPagination
            page={page}
            totalPages={totalPages}
            total={total}
            itemLabel="cabang"
            disabled={loading}
            onPageChange={setPageInUrl}
          />
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Hapus Cabang"
        description={
          deleteTarget
            ? `Yakin ingin menghapus cabang "${deleteTarget.name}"? Tindakan ini tidak dapat dibatalkan.`
            : null
        }
        confirmLabel="Hapus"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
