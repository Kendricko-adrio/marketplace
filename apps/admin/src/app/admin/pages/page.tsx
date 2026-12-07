"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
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
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { useAuth } from "@/providers/auth-provider";

interface PageRow {
  id: string;
  slug: string;
  title: string;
  isPublished: boolean;
  displayOrder: number;
  updatedAt: string;
}

export default function AdminPagesPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat halaman..." />}>
      <PagesList />
    </Suspense>
  );
}

function PagesList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get("search") ?? "";

  const { hasPermission } = useAuth();
  const [pages, setPages] = useState<PageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [deleteTarget, setDeleteTarget] = useState<PageRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  const updateSearchUrl = useCallback(
    (value: string) => {
      const next = new URLSearchParams(searchParams.toString());
      if (value) next.set("search", value);
      else next.delete("search");
      const qs = next.toString();
      router.replace(qs ? `/admin/pages?${qs}` : "/admin/pages", {
        scroll: false,
      });
    },
    [router, searchParams],
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlSearch) return;
    const handle = setTimeout(() => {
      updateSearchUrl(trimmed);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput, urlSearch, updateSearchUrl]);

  const fetchPages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/pages");
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      setPages(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPages();
  }, [fetchPages]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/pages/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success)
        throw new Error(json.error || "Gagal menghapus");
      toast.success("Halaman berhasil dihapus");
      setDeleteTarget(null);
      void fetchPages();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menghapus";
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  const filtered = pages.filter(
    (p) =>
      p.title.toLowerCase().includes(urlSearch.toLowerCase()) ||
      p.slug.toLowerCase().includes(urlSearch.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Halaman Statis"
        description="Kelola halaman statis (Tentang, Syarat, dll) dengan markdown. Akses mengikuti pengaturan Hak Akses Role."
        actions={
          hasPermission("pages", "edit") ? (
            <Button asChild className="gap-2">
              <Link href="/admin/pages/new">
                <Plus className="h-4 w-4" aria-hidden /> Halaman Baru
              </Link>
            </Button>
          ) : null
        }
      />

      {error && (
        <AdminErrorBanner message={error} onRetry={() => void fetchPages()} />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Daftar Halaman</CardTitle>
          <CardDescription>
            Total {pages.length} halaman. Konten ditulis dalam markdown.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <AdminSearchInput
              value={searchInput}
              onChange={setSearchInput}
              onClear={() => updateSearchUrl("")}
              placeholder="Cari judul atau slug..."
              ariaLabel="Cari halaman berdasarkan judul atau slug"
              className="max-w-sm flex-1"
            />
          </div>

          {loading ? (
            <AdminLoadingState label="Memuat halaman..." />
          ) : filtered.length === 0 ? (
            <AdminEmptyState
              isFiltered={Boolean(urlSearch)}
              emptyMessage="Belum ada halaman statis."
              filteredMessage="Tidak ada halaman yang cocok dengan pencarian."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[300px]">Judul</TableHead>
                    <TableHead>Slug</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Urutan</TableHead>
                    <TableHead>Diperbarui</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((page) => (
                    <TableRow key={page.id}>
                      <TableCell className="font-medium">{page.title}</TableCell>
                      <TableCell>
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                          /pages/{page.slug}
                        </code>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          tone={getStatusTone(
                            "cms-page",
                            page.isPublished ? "published" : "draft",
                          )}
                        >
                          {page.isPublished ? "Dipublikasi" : "Draft"}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {page.displayOrder}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatRelative(page.updatedAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        {(hasPermission("pages", "edit") ||
                          hasPermission("pages", "delete")) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 p-0"
                                aria-label={`Aksi untuk ${page.title}`}
                              >
                                <MoreHorizontal
                                  className="h-4 w-4"
                                  aria-hidden
                                />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Aksi</DropdownMenuLabel>
                              {hasPermission("pages", "edit") && (
                                <DropdownMenuItem asChild>
                                  <Link href={`/admin/pages/${page.id}/edit`}>
                                    <Pencil
                                      className="mr-2 h-4 w-4"
                                      aria-hidden
                                    />{" "}
                                    Edit
                                  </Link>
                                </DropdownMenuItem>
                              )}
                              {hasPermission("pages", "delete") &&
                                hasPermission("pages", "edit") && (
                                  <DropdownMenuSeparator />
                                )}
                              {hasPermission("pages", "delete") && (
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  disabled={deleting}
                                  onClick={() => setDeleteTarget(page)}
                                >
                                  <Trash2
                                    className="mr-2 h-4 w-4"
                                    aria-hidden
                                  />{" "}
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
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Hapus Halaman"
        description={
          deleteTarget
            ? `Hapus halaman "${deleteTarget.title}"? Tindakan ini tidak dapat dibatalkan.`
            : null
        }
        confirmLabel="Hapus"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}

function formatRelative(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Baru saja";
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} hari lalu`;
  return date.toLocaleDateString("id-ID");
}
