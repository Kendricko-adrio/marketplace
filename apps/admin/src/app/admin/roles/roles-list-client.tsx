"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import type { RoleDetail } from "@/lib/rbac/roles-service";
import { useAuth } from "@/providers/auth-provider";

// =========================================================
// Role list client — searchable, archived filter, immutable Owner
// =========================================================
// Data comes from GET /api/admin/roles (roles:view). System Roles show a
// "Sistem" badge; the System Owner additionally shows an immutable badge and
// no edit affordance. Archived Roles appear only behind the explicit filter.

export function RolesListClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";
  const showArchived = searchParams.get("archived") === "true";

  const { hasPermission } = useAuth();
  const [roles, setRoles] = useState<RoleDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queryInput, setQueryInput] = useState(urlQuery);

  useEffect(() => {
    setQueryInput(urlQuery);
  }, [urlQuery]);

  const updateUrl = useCallback(
    (updates: { q?: string; archived?: boolean }) => {
      const next = new URLSearchParams(searchParams.toString());
      if (updates.q !== undefined) {
        if (updates.q) next.set("q", updates.q);
        else next.delete("q");
      }
      if (updates.archived !== undefined) {
        if (updates.archived) next.set("archived", "true");
        else next.delete("archived");
      }
      const qs = next.toString();
      router.replace(qs ? `/admin/roles?${qs}` : "/admin/roles", {
        scroll: false,
      });
    },
    [router, searchParams],
  );

  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === urlQuery) return;
    const timer = setTimeout(() => {
      updateUrl({ q: trimmed });
    }, 300);
    return () => clearTimeout(timer);
  }, [queryInput, urlQuery, updateUrl]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (urlQuery) params.set("q", urlQuery);
      if (showArchived) params.set("archived", "true");
      const res = await fetch(`/api/admin/roles?${params.toString()}`);
      const body = await res.json();
      if (!res.ok || !body.success) {
        throw new Error(body.error || "Gagal memuat daftar role");
      }
      setRoles(body.data as RoleDetail[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan.");
    } finally {
      setLoading(false);
    }
  }, [urlQuery, showArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  const isFiltered = Boolean(urlQuery) || showArchived;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Hak Akses Role"
        description="Kelola Role dan hak aksesnya. Kombinasi izin mengikuti katalog tetap; cakupan cabang ditentukan per aksi."
        actions={
          hasPermission("roles", "edit") ? (
            <Button asChild data-testid="roles-new">
              <Link href="/admin/roles/new">
                <Plus className="mr-2 h-4 w-4" aria-hidden /> Role Baru
              </Link>
            </Button>
          ) : null
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Daftar Role</CardTitle>
          <CardDescription>
            Role aktif ditampilkan; role yang diarsipkan hanya muncul dengan
            filter eksplisit.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <AdminSearchInput
              value={queryInput}
              onChange={setQueryInput}
              onClear={() => updateUrl({ q: "" })}
              placeholder="Cari role…"
              ariaLabel="Cari role"
              className="flex-1"
            />
            <div className="flex items-center gap-2">
              <Switch
                id="roles-archived-filter"
                checked={showArchived}
                onCheckedChange={(checked) => updateUrl({ archived: checked })}
              />
              <Label htmlFor="roles-archived-filter" className="text-sm">
                Tampilkan arsip
              </Label>
            </div>
          </div>

          {loading ? (
            <AdminLoadingState label="Memuat role..." />
          ) : error ? (
            <AdminErrorBanner message={error} onRetry={() => void load()} />
          ) : roles.length === 0 ? (
            <AdminEmptyState
              isFiltered={isFiltered}
              emptyMessage="Belum ada role."
              filteredMessage="Tidak ada role yang cocok."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama</TableHead>
                    <TableHead className="w-28">Tipe</TableHead>
                    <TableHead className="w-20 text-center">Versi</TableHead>
                    <TableHead className="w-24 text-center">Pengguna</TableHead>
                    <TableHead className="w-24 text-center">Izin</TableHead>
                    <TableHead className="w-20 text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roles.map((role) => {
                    const isOwner = role.key === "system_owner";
                    return (
                      <TableRow key={role.id} data-testid="role-row">
                        <TableCell>
                          <Link
                            href={`/admin/roles/${role.id}`}
                            className="font-medium hover:underline"
                          >
                            {role.name}
                          </Link>
                          {role.archived && (
                            <StatusBadge
                              tone={getStatusTone("role", "archived")}
                              className="ml-2 gap-1"
                            >
                              <Archive className="h-3 w-3" aria-hidden /> Arsip
                            </StatusBadge>
                          )}
                          {role.description && (
                            <p className="text-xs text-muted-foreground">
                              {role.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          {isOwner ? (
                            <Badge variant="outline">Sistem · Owner</Badge>
                          ) : role.isSystem ? (
                            <Badge variant="secondary">Sistem</Badge>
                          ) : (
                            <Badge variant="outline">Kustom</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center text-sm">
                          {role.version}
                        </TableCell>
                        <TableCell className="text-center text-sm">
                          {role.userCount}
                        </TableCell>
                        <TableCell className="text-center text-sm">
                          {role.grants.length}
                        </TableCell>
                        <TableCell className="text-right">
                          {isOwner ? (
                            <span
                              className="text-xs text-muted-foreground"
                              data-testid="owner-immutable"
                            >
                              Tetap
                            </span>
                          ) : (
                            <Button asChild variant="outline" size="sm">
                              <Link href={`/admin/roles/${role.id}`}>Buka</Link>
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
