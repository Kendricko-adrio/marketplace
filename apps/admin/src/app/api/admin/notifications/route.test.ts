import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authorizeLoaded } from "@/lib/rbac/resolver";
import type { LoadedPolicy } from "@/lib/rbac/resolver";
import type { Grant } from "@marketplace/db/src/rbac/catalog";

// =========================================================
// GET /api/admin/notifications — kontrak HTTP feed campuran (Fase 7 #6)
// =========================================================
// Route diuji pada seam publiknya: guard → resolusi scope + viewer feed
// pribadi (irisan orders:view × notifications:view dari Current Policy) →
// pemanggilan listNotifications → envelope yang tidak berubah. Library
// di-mock penuh (perilaku campuran dibuktikan oleh DB test disposable);
// resolusi viewer adalah kode NYATA yang dikunci di sini, termasuk fail
// closed own-branch tanpa Home Branch.

const notif = vi.hoisted(() => ({
  list: vi.fn(),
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
  listNotifications: notif.list,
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

import { GET } from "./route";

type GrantInput = { module: string; action: string; scope: string };

function grantsOf(items: GrantInput[]): Grant[] {
  return items.map((grant) => ({
    module: grant.module as Grant["module"],
    action: grant.action as Grant["action"],
    scope: grant.scope as Grant["scope"],
  }));
}

async function allowGuard(
  grants: GrantInput[],
  options: { userId?: string; homeBranchId?: string | null; authorization?: { allowed: true; scope: "own_branch" | "all_branches"; homeBranchId?: string } } = {}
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
      grants: grantsOf(grants),
    },
    policyVersion: 1,
  };
  const authorization =
    options.authorization ??
    (authorizeLoaded(loaded, "notifications", "view") as {
      allowed: true;
      scope: "own_branch" | "all_branches";
      homeBranchId?: string;
    });
  const { guardMock } = await import("@/test-support/route-test");
  guardMock.mockResolvedValue({
    ok: true,
    ctx: { user: loaded.user, policy: loaded, authorization },
  });
}

function listRequest(query = ""): NextRequest {
  return new NextRequest(
    `http://localhost:3001/api/admin/notifications${query}`
  );
}

describe("GET /api/admin/notifications — feed campuran notifikasi + pengingat", () => {
  beforeEach(() => {
    notif.list.mockReset();
  });

  it("meneruskan viewer pribadi (irisan orders:view × notifications:view) ke listNotifications", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "view", scope: "own_branch" },
        { module: "orders", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    notif.list.mockResolvedValueOnce({
      items: [],
      total: 0,
    });

    const response = await GET(listRequest("?isRead=unread&page=2"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);

    expect(notif.list).toHaveBeenCalledTimes(1);
    const [scope, options] = notif.list.mock.calls[0];
    expect(scope).toEqual({ mode: "own", branchId: "br-1" });
    expect(options.isRead).toBe("unread");
    expect(options.page).toBe(2);
    // Viewer: identitas penerima + cakupan pengingat dari Current Policy.
    expect(options.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
  });

  it("HQ (kedua grant all_branches) mendapat cakupan pengingat semua cabang", async () => {
    await allowGuard([
      { module: "notifications", action: "view", scope: "all_branches" },
      { module: "orders", action: "view", scope: "all_branches" },
    ]);
    notif.list.mockResolvedValueOnce({ items: [], total: 0 });

    await GET(listRequest());
    const [, options] = notif.list.mock.calls[0];
    expect(options.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "all" },
    });
  });

  it("grant orders:view hilang → packingScope null: feed pribadi tertutup tanpa mengubah kontrak HTTP", async () => {
    await allowGuard(
      [{ module: "notifications", action: "view", scope: "all_branches" }],
      { homeBranchId: null }
    );
    notif.list.mockResolvedValueOnce({ items: [], total: 0 });

    await GET(listRequest());
    const [, options] = notif.list.mock.calls[0];
    expect(options.viewer).toEqual({ adminId: "admin-1", packingScope: null });
  });

  it("envelope respons tidak berubah (data + pagination dari hasil library)", async () => {
    await allowGuard([
      { module: "notifications", action: "view", scope: "all_branches" },
      { module: "orders", action: "view", scope: "all_branches" },
    ]);
    const item = {
      id: "packing-reminder:2026-12-14:admin-1",
      type: "packing_reminder",
      dayKey: "2026-12-14",
      count: 5,
      checkedAt: "2026-12-14T01:00:00.000Z",
      createdAt: "2026-12-14T01:00:00.000Z",
      updatedAt: "2026-12-14T01:00:00.000Z",
      scope: { mode: "all" },
      scopeLabel: "Semua cabang",
      isRead: false,
      readAt: null,
    };
    notif.list.mockResolvedValueOnce({ items: [item], total: 1 });

    const response = await GET(listRequest("?limit=50"));
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual([item]);
    expect(body.pagination).toEqual({
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
    });
  });

  it("own-branch tanpa Home Branch gagal tertutup: 403 DENIED tanpa memanggil library", async () => {
    // Autorisasi terlewati guard (mock), tetapi scope tidak dapat ditentukan:
    // route harus menolak alih-alih melebar ke semua cabang.
    await allowGuard(
      [{ module: "notifications", action: "view", scope: "own_branch" }],
      {
        homeBranchId: null,
        authorization: {
          allowed: true,
          scope: "own_branch",
          // Home Branch hilang — fail closed di seam route.
        },
      }
    );

    const response = await GET(listRequest());
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("DENIED");
    expect(notif.list).not.toHaveBeenCalled();
  });
});
