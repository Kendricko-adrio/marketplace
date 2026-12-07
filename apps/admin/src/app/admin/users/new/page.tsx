import { SYSTEM_OWNER_KEY, type Grant } from "@marketplace/db/src/rbac/catalog";
import { withinCeiling } from "@marketplace/db/src/rbac/policy";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { db } from "@/db";
import { branches } from "@/db";
import { eq } from "drizzle-orm";
import { NewUserClient } from "./new-user-client";
import { pagePermissionOrRedirect } from "@/lib/rbac/page-guard";
import { listRoles } from "@/lib/rbac/roles-service";
import type { RoleOption } from "@/components/admin/UserForm";

export const dynamic = "force-dynamic";

export default async function NewUserPage() {
  // Policy gate: creating users requires the `users:edit` grant from the
  // Current Policy (server-authoritative on every navigation).
  const policy = await pagePermissionOrRedirect("users", "edit", "/admin/users/new");

  const activeBranches = await db
    .select({
      id: branches.id,
      name: branches.name,
      code: branches.code,
      city: branches.city,
    })
    .from(branches)
    .where(eq(branches.status, "aktif"))
    .orderBy(branches.name);

  // Assignable Roles for this actor: active Roles the actor may assign
  // (Owner Role only for an Owner actor, others within the Authorization
  // Ceiling). The API re-validates every assignment server-side.
  const isOwnerActor = policy.role.key === SYSTEM_OWNER_KEY;
  const allRoles = await listRoles({});
  const assignableRoles: RoleOption[] = allRoles
    .filter((role) => !role.archived)
    .filter(
      (role) => role.key !== SYSTEM_OWNER_KEY || isOwnerActor
    )
    .filter((role) =>
      withinCeiling(
        isOwnerActor,
        policy.role.grants,
        role.grants.map((g) => ({
          module: g.module as Grant["module"],
          action: g.action as Grant["action"],
          scope: (g.scope ?? "global") as Grant["scope"],
        }))
      )
    )
    .map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      isSystem: role.isSystem,
    }));

  return (
    <div className="space-y-6 max-w-3xl">
      <AdminPageHeader
        title="Tambah Admin"
        description="Buat akun admin baru. Kredensial akan ditampilkan satu kali setelah pembuatan dan pengguna wajib mengganti kata sandi pada login pertama."
        backHref="/admin/users"
        backLabel="Kembali ke daftar pengguna"
      />

      <NewUserClient
        roles={assignableRoles}
        branches={activeBranches}
      />
    </div>
  );
}