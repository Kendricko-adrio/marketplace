import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { db } from "@/db";
import { branches } from "@/db";
import { EditUserClient } from "./edit-user-client";
import { pagePermissionOrRedirect } from "@/lib/rbac/page-guard";
import { getUserDetail } from "@/lib/rbac/users-service";

export const dynamic = "force-dynamic";

export default async function EditUserPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // Policy gate: editing users requires the `users:edit` grant from the
  // Current Policy (server-authoritative on every navigation).
  await pagePermissionOrRedirect("users", "edit", `/admin/users/${id}/edit`);

  const user = await getUserDetail(id);
  // `users.role_id` is NOT NULL with an FK to `admin_role`, so the current
  // Role object always resolves for an existing user.
  if (!user || !user.role) notFound();

  const activeBranches = await db
    .select({
      id: branches.id,
      name: branches.name,
      code: branches.code,
      city: branches.city,
    })
    .from(branches)
    .orderBy(branches.name);

  return (
    <div className="space-y-6 max-w-3xl">
      <AdminPageHeader
        title="Edit Pengguna"
        description={
          <div className="space-y-1">
            <p>
              Ubah informasi pengguna <strong>{user.name}</strong> ({user.email}).
            </p>
            {(user.username || user.mustResetPassword) && (
              <p className="text-xs">
                {user.username && (
                  <>
                    Username: <code className="font-mono">{user.username}</code>
                  </>
                )}
                {user.mustResetPassword && (
                  <span
                    className={
                      user.username
                        ? "ml-2 text-[color:var(--status-progress-foreground)]"
                        : "text-[color:var(--status-progress-foreground)]"
                    }
                  >
                    (pengguna belum mengganti kata sandi)
                  </span>
                )}
              </p>
            )}
          </div>
        }
        backHref="/admin/users"
        backLabel="Kembali ke daftar pengguna"
      />

      <EditUserClient
        userId={user.id}
        role={user.role}
        initialData={{
          name: user.name,
          email: user.email,
          roleId: user.role.id,
          branchId: user.branch?.id ?? null,
          username: user.username,
        }}
        branches={activeBranches}
      />
    </div>
  );
}