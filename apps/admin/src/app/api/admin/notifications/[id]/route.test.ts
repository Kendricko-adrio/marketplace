import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authorizeLoaded, type LoadedPolicy } from "@/lib/rbac/resolver";
import type { Grant } from "@marketplace/db/src/rbac/catalog";

// =========================================================
// PATCH/DELETE /api/admin/notifications/{id} — kontrak HTTP aksi tunggal
// (Fase 7 #6, scope C)
// =========================================================
// Mutasi memilah jenis item di server: ID feed pengingat pribadi dan ID
// notifikasi order sama-sama lewat endpoint ini. Route harus meneruskan
// viewer pribadi (pemilik + cakupan terkini) ke library; kegagalan mutasi
// (baris milik orang lain / di luar cakupan / sudah dihapus) dipetakan 404
// yang sama tanpa membocorkan keberadaan pesan. Library di-mock penuh.

const notif = vi.hoisted(() => ({
  markRead: vi.fn(),
  delete: vi.fn(),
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
  markRead: notif.markRead,
  deleteNotification: notif.delete,
  notificationScopeFromAuthorization: notif.scopeFromAuth,
}));

vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return { ...actual };
});

vi.mock("@/lib/rbac/guard", async () => {
  const helpers = await import("@/test-support/route-test");
  return { guard: helpers.guardMock, crossBranchNotFound: vi.fn() };
});

vi.mock("@/lib/logger", async () => {
  const helpers = await import("@/test-support/route-test");
  return helpers.loggerModuleMock();
});

import { PATCH, DELETE } from "./route";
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

function detailRequest(method: "PATCH" | "DELETE", id: string): NextRequest {
  return new NextRequest(`http://localhost:3001/api/admin/notifications/${id}`, {
    method,
  });
}

const REMINDER_ID = "packing-reminder:2026-12-14:admin-1";

describe("PATCH /api/admin/notifications/{id} — tandai dibaca", () => {
  beforeEach(() => {
    notif.markRead.mockReset();
  });

  it("sukses membawa viewer pribadi (cakupan pengingat dari Current Policy)", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "edit", scope: "own_branch" },
        { module: "notifications", action: "view", scope: "own_branch" },
        { module: "orders", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    notif.markRead.mockResolvedValueOnce(true);

    const response = await PATCH(detailRequest("PATCH", REMINDER_ID), {
      params: Promise.resolve({ id: REMINDER_ID }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });

    expect(notif.markRead).toHaveBeenCalledTimes(1);
    const [id, scope, viewer] = notif.markRead.mock.calls[0];
    expect(id).toBe(REMINDER_ID);
    expect(scope).toEqual({ mode: "own", branchId: "br-1" });
    expect(viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
  });

  it("mutasi milik admin lain / di luar cakupan → 404 tanpa membocorkan keberadaan", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "edit", scope: "own_branch" },
        { module: "notifications", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    notif.markRead.mockResolvedValueOnce(false);

    const response = await PATCH(detailRequest("PATCH", REMINDER_ID), {
      params: Promise.resolve({ id: REMINDER_ID }),
    });
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error).toBe("Notification not found");
  });
});

describe("DELETE /api/admin/notifications/{id} — hapus (order: keras, pengingat: lunak)", () => {
  beforeEach(() => {
    notif.delete.mockReset();
  });

  it("sukses membawa viewer pribadi ke library", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "delete", scope: "own_branch" },
        { module: "notifications", action: "view", scope: "own_branch" },
        { module: "orders", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    notif.delete.mockResolvedValueOnce(true);

    const response = await DELETE(detailRequest("DELETE", REMINDER_ID), {
      params: Promise.resolve({ id: REMINDER_ID }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });

    const [id, scope, viewer] = notif.delete.mock.calls[0];
    expect(id).toBe(REMINDER_ID);
    expect(scope).toEqual({ mode: "own", branchId: "br-1" });
    expect(viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
  });

  it("baris sudah dihapus / bukan milik pemanggil → 404 (idempoten terhadap UI stale)", async () => {
    await allowGuard(
      [
        { module: "notifications", action: "delete", scope: "own_branch" },
        { module: "notifications", action: "view", scope: "own_branch" },
      ],
      { homeBranchId: "br-1" }
    );
    notif.delete.mockResolvedValueOnce(false);

    const response = await DELETE(detailRequest("DELETE", REMINDER_ID), {
      params: Promise.resolve({ id: REMINDER_ID }),
    });
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error).toBe("Notification not found");
  });
});
