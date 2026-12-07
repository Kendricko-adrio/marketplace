"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  KeyRound,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Trash2,
  UserPlus,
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
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { ResetPasswordDialog } from "@/components/admin/ResetPasswordDialog";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import { buildResetPasswordPayload } from "@/lib/reset-password-contract";
import { useAuth } from "@/providers/auth-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface UserRow {
  id: string;
  name: string;
  username: string | null;
  email: string;
  /** Dynamic Role object — authorization/display never uses role names. */
  role: {
    id: string;
    key: string | null;
    name: string;
    isSystem: boolean;
  } | null;
  branch: {
    id: string;
    name: string;
    code: string;
  } | null;
  isActive: boolean;
  mustResetPassword: boolean;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Active Role option for the filter select (GET /api/admin/roles). */
interface RoleFilterOption {
  id: string;
  name: string;
  archived: boolean;
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat pengguna..." />}>
      <UsersList />
    </Suspense>
  );
}

function UsersList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get("search") ?? "";
  const roleFilter = searchParams.get("roleId") ?? "all";

  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [roles, setRoles] = useState<RoleFilterOption[]>([]);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { hasPermission } = useAuth();

  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  const updateUrl = useCallback(
    (updates: { search?: string; roleId?: string }) => {
      const next = new URLSearchParams(searchParams.toString());
      if (updates.search !== undefined) {
        if (updates.search) next.set("search", updates.search);
        else next.delete("search");
      }
      if (updates.roleId !== undefined) {
        if (updates.roleId === "all") next.delete("roleId");
        else next.set("roleId", updates.roleId);
      }
      const qs = next.toString();
      router.replace(qs ? `/admin/users?${qs}` : "/admin/users", {
        scroll: false,
      });
    },
    [router, searchParams],
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlSearch) return;
    const handle = setTimeout(() => {
      updateUrl({ search: trimmed });
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput, urlSearch, updateUrl]);

  useEffect(() => {
    fetch("/api/admin/roles")
      .then(async (res) => {
        if (!res.ok) return;
        const body = await res.json();
        if (body.success) {
          setRoles(
            (
              body.data as Array<{
                id: string;
                name: string;
                archived: boolean;
              }>
            ).filter((role) => !role.archived),
          );
        }
      })
      .catch(() => {});
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const params = new URLSearchParams();
      if (urlSearch) params.set("search", urlSearch);
      if (roleFilter !== "all") params.set("roleId", roleFilter);
      const res = await fetch(`/api/admin/users?${params.toString()}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      setUsers(json.data);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "Gagal memuat data");
    } finally {
      setLoading(false);
    }
  }, [urlSearch, roleFilter]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  const handleResetPassword = async (
    passwordMode: "generate" | "manual",
    password?: string,
  ): Promise<{ password: string }> => {
    if (!resetTarget) throw new Error("Tidak ada target");
    const res = await fetch(
      `/api/admin/users/${resetTarget.id}/reset-password`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildResetPasswordPayload(passwordMode, password)),
      },
    );
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || "Gagal reset password");
    }
    return { password: json.data.password };
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/users/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Gagal menghapus pengguna");
      }
      toast.success("Pengguna berhasil dihapus");
      setDeleteTarget(null);
      void fetchUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus pengguna");
    } finally {
      setDeleting(false);
    }
  };

  const isFiltered = Boolean(urlSearch) || roleFilter !== "all";

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Pengguna & Akses"
        description="Kelola akun admin, peran, dan akses cabang."
        actions={
          hasPermission("users", "edit") ? (
            <Button asChild className="gap-2">
              <Link href="/admin/users/new">
                <UserPlus className="h-4 w-4" aria-hidden /> Tambah Admin
              </Link>
            </Button>
          ) : null
        }
      />

      {fetchError && (
        <AdminErrorBanner
          message={fetchError}
          onRetry={() => void fetchUsers()}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Daftar Pengguna</CardTitle>
          <CardDescription>
            Total {users.length} pengguna. Akses mengikuti pengaturan Hak Akses
            Role.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <AdminSearchInput
              value={searchInput}
              onChange={setSearchInput}
              onClear={() => updateUrl({ search: "" })}
              placeholder="Cari nama, email, username..."
              ariaLabel="Cari pengguna"
              className="max-w-sm flex-1"
            />
            <Select
              value={roleFilter}
              onValueChange={(value) => updateUrl({ roleId: value })}
            >
              <SelectTrigger aria-label="Filter peran" className="w-[180px]">
                <SelectValue placeholder="Filter peran" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Peran</SelectItem>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {loading ? (
            <AdminLoadingState label="Memuat pengguna..." />
          ) : users.length === 0 ? (
            <AdminEmptyState
              isFiltered={isFiltered}
              emptyMessage="Belum ada pengguna."
              filteredMessage="Tidak ada pengguna yang cocok dengan pencarian/filter."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[280px]">Pengguna</TableHead>
                    <TableHead>Peran</TableHead>
                    <TableHead>Cabang</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarFallback>
                              {user.name.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <div className="flex items-center gap-2 font-medium">
                              {user.name}
                              {user.mustResetPassword && (
                                <StatusBadge
                                  tone={getStatusTone(
                                    "admin-user",
                                    "reset_required",
                                  )}
                                >
                                  Reset diperlukan
                                </StatusBadge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {user.email}
                              {user.username && (
                                <span className="ml-1">
                                  · @{user.username}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge className="gap-1">
                          {user.role?.isSystem && (
                            <ShieldCheck className="h-3 w-3" aria-hidden />
                          )}
                          {user.role?.name ?? "—"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {user.branch ? (
                          <span className="text-sm">
                            {user.branch.name}
                            <span className="ml-1 text-xs text-muted-foreground">
                              ({user.branch.code})
                            </span>
                          </span>
                        ) : (
                          <span className="text-sm text-muted-foreground">
                            Semua Cabang
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          tone={getStatusTone(
                            "admin-user",
                            user.isActive ? "active" : "inactive",
                          )}
                        >
                          {user.isActive ? "Aktif" : "Nonaktif"}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-right">
                        {(hasPermission("users", "edit") ||
                          hasPermission("users", "delete")) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 p-0"
                                aria-label={`Aksi untuk ${user.name}`}
                              >
                                <MoreHorizontal
                                  className="h-4 w-4"
                                  aria-hidden
                                />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Aksi</DropdownMenuLabel>
                              {hasPermission("users", "edit") && (
                                <>
                                  <DropdownMenuItem asChild>
                                    <Link href={`/admin/users/${user.id}/edit`}>
                                      <Pencil
                                        className="mr-2 h-4 w-4"
                                        aria-hidden
                                      />{" "}
                                      Edit
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setResetTarget(user);
                                      setResetOpen(true);
                                    }}
                                  >
                                    <KeyRound
                                      className="mr-2 h-4 w-4"
                                      aria-hidden
                                    />{" "}
                                    Reset Password
                                  </DropdownMenuItem>
                                </>
                              )}
                              {hasPermission("users", "edit") &&
                                hasPermission("users", "delete") && (
                                  <DropdownMenuSeparator />
                                )}
                              {hasPermission("users", "delete") && (
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => setDeleteTarget(user)}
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

      <ResetPasswordDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        user={
          resetTarget
            ? {
                id: resetTarget.id,
                name: resetTarget.name,
                email: resetTarget.email,
                username: resetTarget.username,
              }
            : null
        }
        onConfirm={handleResetPassword}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Hapus Pengguna?"
        description={
          deleteTarget ? (
            <>
              Anda akan menghapus <strong>{deleteTarget.name}</strong> (
              {deleteTarget.email}). Tindakan ini tidak dapat dibatalkan. Semua
              sesi pengguna akan dihapus.
            </>
          ) : null
        }
        confirmLabel="Hapus"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  );
}
