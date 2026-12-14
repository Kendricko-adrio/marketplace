import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authorizeLoaded, type LoadedPolicy } from "@/lib/rbac/resolver";
import type { Grant } from "@marketplace/db/src/rbac/catalog";

// =========================================================
// POST /api/admin/notifications/mark-all-read — aksi massal feed campuran
// (Fase 7 #6, scope C)
// =========================================================
// Route harus meneruskan viewer pribadi: menandai semua dibaca milik
// pemanggil saja (notifikasi order dalam scope + pengingat pengemasan
// pribadi). `updated` adalah jumlah gabungan kedua jenis. Library di-mock
// penuh; resolusi viewer adalah kode nyata.

const notif = vi.hoisted(() => ({
  markAll: vi.fn(),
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
  markAllRead: notif.markAll,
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

import { POST } from "./route";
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

function postRequest(): NextRequest {
  return new NextRequest("http://localhost:3001/api/admin/notifications/mark-all-read", {
    method: "POST",
  });
}

describe("POST /api/admin/notifications/mark-all-read", () => {
  beforeEach(() => {
    notif.markAll.mockReset();
  });

  it("membawa viewer pribadi dan melaporkan jumlah gabungan kedua jenis", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "edit", scope: "own_branch" },
        { module: "notifications", action: "view", scope: "own_branch" },
        { module: "orders", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    // 2 notifikasi order + 1 pengingat pengemasan pribadi.
    notif.markAll.mockResolvedValueOnce(3);

    const response = await POST(postRequest());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true, updated: 3 });

    expect(notif.markAll).toHaveBeenCalledTimes(1);
    const [scope, viewer] = notif.markAll.mock.calls[0];
    expect(scope).toEqual({ mode: "own", branchId: "br-1" });
    expect(viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
  });

  it("hanya grant notifications tanpa orders → viewer null (pengingat tak tersentuh)", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "edit", scope: "own_branch" },
        { module: "notifications", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    notif.markAll.mockResolvedValueOnce(0);

    await POST(postRequest());
    const [, viewer] = notif.markAll.mock.calls[0];
    expect(viewer).toEqual({ adminId: "admin-1", packingScope: null });
  });

  it("own-branch tanpa Home Branch → 403 DENIED tanpa mutasi", async () => {
    // Autorisasi lewat tetapi scope tidak dapat dipin (Home Branch hilang).
    const loadedPolicy = {
      user: { id: "admin-1", name: "Admin Uji", email: "u@example.test", isActive: true, homeBranchId: null },
      role: { id: "role-1", key: "custom", name: "Peran Uji", isSystem: false, archived: false, version: 1, grants: [] as Grant[] },
      policyVersion: 1,
    } satisfies LoadedPolicy;
    guardMock.mockResolvedValue({
      ok: true,
      ctx: {
        user: loadedPolicy.user,
        policy: loadedPolicy,
        authorization: { allowed: true, scope: "own_branch" },
      },
    });

    const response = await POST(postRequest());
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("DENIED");
    expect(notif.markAll).not.toHaveBeenCalled();
  });
});
