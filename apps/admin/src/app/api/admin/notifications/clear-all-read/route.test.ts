import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authorizeLoaded, type LoadedPolicy } from "@/lib/rbac/resolver";
import type { Grant } from "@marketplace/db/src/rbac/catalog";

// =========================================================
// DELETE /api/admin/notifications/clear-all-read — aksi massal feed campuran
// (Fase 7 #6, scope C)
// =========================================================
// "Bersihkan dibaca" menghapus notifikasi order yang sudah dibaca (keras,
// perilaku lama) DAN pengingat pengemasan pribadi yang sudah dibaca (lunak,
// bukti idempotensi job tetap). Route membawa viewer pribadi; jumlah
// `deleted` gabungan. Library di-mock penuh.

const notif = vi.hoisted(() => ({
  clearRead: vi.fn(),
  scopeFromAuth: (authorization: {
    scope: string;
    homeBranchId?: string;
  }) => {
    if (authorization.scope === "own_branch") {
      return authorization.homeBranchId
        ? { mode: "own", branchId: authorization.homeBranchId }
        : null;
    }
    return { mode: "all" };
  },
}));

vi.mock("@/lib/notifications", () => ({
  clearReadNotifications: notif.clearRead,
  notificationScopeFromAuthorization: notif.scopeFromAuth,
}));

vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return { ...actual };
});

vi.mock("@/lib/rbac/guard", async () => {
  const helpers = await import("@/test-support/route-test");
  return { guard: helpers.guardMock };
});

vi.mock("@/lib/logger", async () => {
  const helpers = await import("@/test-support/route-test");
  return helpers.loggerModuleMock();
});

import { DELETE } from "./route";
import { guardMock } from "@/test-support/route-test";

type GrantInput = { module: string; action: string; scope: string };

async function allowGuard(
  grants: GrantInput[],
  options: { userId?: string; homeBranchId?: string | null } = {}
) {
  const loaded: LoadedPolicy = {
    user: {
      id: options.userId ?? "admin-1",
      name: "Admin Uji",
      email: "uji@example.test",
      isActive: true,
      homeBranchId: options.homeBranchId ?? null,
    },
    role: {
      id: "role-1",
      key: "custom",
      name: "Peran Uji",
      isSystem: false,
      archived: false,
      version: 1,
      grants: grants.map((grant) => ({
        module: grant.module as Grant["module"],
        action: grant.action as Grant["action"],
        scope: grant.scope as Grant["scope"],
      })),
    },
    policyVersion: 1,
  };
  const authorization = authorizeLoaded(
    loaded,
    "notifications",
    "view"
  ) as { allowed: true; scope: "own_branch" | "all_branches"; homeBranchId?: string };
  guardMock.mockResolvedValue({
    ok: true,
    ctx: { user: loaded.user, policy: loaded, authorization },
  });
}

function deleteRequest(): NextRequest {
  return new NextRequest(
    "http://localhost:3001/api/admin/notifications/clear-all-read",
    { method: "DELETE" }
  );
}

describe("DELETE /api/admin/notifications/clear-all-read", () => {
  beforeEach(() => {
    notif.clearRead.mockReset();
  });

  it("membawa viewer pribadi dan melaporkan jumlah gabungan yang dibersihkan", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "delete", scope: "all_branches" },
        { module: "notifications", action: "view", scope: "all_branches" },
        { module: "orders", action: "view", scope: "all_branches" },
      ],
      { homeBranchId: null }
    );
    // 4 notifikasi order dibaca + 2 pengingat pribadi dibaca.
    notif.clearRead.mockResolvedValueOnce(6);

    const response = await DELETE(deleteRequest());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true, deleted: 6 });

    expect(notif.clearRead).toHaveBeenCalledTimes(1);
    const [scope, viewer] = notif.clearRead.mock.calls[0];
    expect(scope).toEqual({ mode: "all" });
    expect(viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "all" },
    });
  });

  it("tanpa grant orders:view → viewer null: pengingat pribadi tidak ikut dibersihkan", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "delete", scope: "all_branches" },
        { module: "notifications", action: "view", scope: "all_branches" },
      ],
      { homeBranchId: null }
    );
    notif.clearRead.mockResolvedValueOnce(0);

    await DELETE(deleteRequest());
    const [, viewer] = notif.clearRead.mock.calls[0];
    expect(viewer).toEqual({ adminId: "admin-1", packingScope: null });
  });
});
