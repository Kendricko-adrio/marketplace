import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authorizeLoaded, type LoadedPolicy } from "@/lib/rbac/resolver";
import type { Grant } from "@marketplace/db/src/rbac/catalog";

// =========================================================
// GET /api/admin/notifications/poll — long-poll feed campuran (Fase 7 #6)
// =========================================================
// Kontrak HTTP yang diperkuat scope C:
// - initial/catch-up membawa viewer pribadi (pengingat ikut badge dan
//   catch-up dengan watermark yang sama);
// - SETELAH penantian, hak diperiksa ulang (loadPolicy nyata di-mock): grant
//   yang dicabut/dipersempit di tengah poll tidak membocorkan jumlah lama
//   (AC6) — respons dibangun dari pembacaan ulang sejak watermark, bukan
//   dari payload kanal broadcaster.

const notif = vi.hoisted(() => ({
  list: vi.fn(),
  unread: vi.fn(),
  now: vi.fn(),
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

const broadcaster = vi.hoisted(() => ({ wait: vi.fn() }));
const resolverState = vi.hoisted(() => ({ loadPolicy: vi.fn() }));

vi.mock("@/lib/notifications", () => ({
  listNotifications: notif.list,
  getUnreadCount: notif.unread,
  getDbNow: notif.now,
  notificationScopeFromAuthorization: notif.scopeFromAuth,
}));

vi.mock("@/lib/notification-broadcaster", () => ({
  waitForNotification: broadcaster.wait,
  startDbListener: vi.fn(),
}));

vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return { ...actual };
});

// loadPolicy di-mock; toPolicy/authorizeLoaded tetap nyata (murni).
vi.mock("@/lib/rbac/resolver", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rbac/resolver")>();
  return { ...actual, loadPolicy: resolverState.loadPolicy };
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
import { guardMock } from "@/test-support/route-test";

type GrantInput = { module: string; action: string; scope: string };

function loadedPolicy(
  grants: GrantInput[],
  options: { userId?: string; homeBranchId?: string | null } = {}
): LoadedPolicy {
  return {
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
}

const HQ_GRANTS: GrantInput[] = [
  { module: "notifications", action: "view", scope: "all_branches" },
  { module: "orders", action: "view", scope: "all_branches" },
];
const OWN_GRANTS: GrantInput[] = [
  { module: "notifications", action: "view", scope: "own_branch" },
  { module: "orders", action: "view", scope: "own_branch" },
];

function allowGuardWithPolicy(loaded: LoadedPolicy) {
  // Autorisasi dihitung NYATA dari policy yang sama dengan yang akan dipakai
  // resolusi ulang setelah penantian (authorizeLoaded tidak di-mock).
  const authorization = authorizeLoaded(loaded, "notifications", "view") as {
    allowed: true;
    scope: "own_branch" | "all_branches";
    homeBranchId?: string;
  };
  guardMock.mockResolvedValue({
    ok: true,
    ctx: { user: loaded.user, policy: loaded, authorization },
  });
  resolverState.loadPolicy.mockResolvedValue(loaded);
}

function pollRequest(query = ""): NextRequest {
  return new NextRequest(
    `http://localhost:3001/api/admin/notifications/poll${query}`
  );
}

const SERVER_NOW = "2026-12-14T01:00:30.000Z";

describe("GET /api/admin/notifications/poll", () => {
  beforeEach(() => {
    notif.list.mockReset();
    notif.unread.mockReset();
    notif.now.mockReset();
    broadcaster.wait.mockReset();
    resolverState.loadPolicy.mockReset();
    notif.now.mockResolvedValue(new Date(SERVER_NOW));
    broadcaster.wait.mockResolvedValue(null);
  });

  it("initial (tanpa since): snapshot otoritatif recent + unread dengan viewer terkini", async () => {
    allowGuardWithPolicy(loadedPolicy(HQ_GRANTS));
    const reminder = {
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
    notif.list.mockResolvedValueOnce({ items: [reminder], total: 1 });
    notif.unread.mockResolvedValueOnce(4);

    const response = await GET(pollRequest());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual([]);
    // Snapshot otoritatif: klien membangun ulang daftar lonceng dari sini
    // (menggantikan fetch preload terpisah yang berpotensi race).
    expect(body.recent).toEqual([reminder]);
    expect(body.unreadCount).toBe(4);
    expect(body.serverNow).toBe(SERVER_NOW);

    expect(notif.list).toHaveBeenCalledTimes(1);
    const [listScope, listOptions] = notif.list.mock.calls[0];
    expect(listScope).toEqual({ mode: "all" });
    expect(listOptions.page).toBe(1);
    expect(listOptions.limit).toBe(10);
    expect(listOptions.since).toBeUndefined();
    expect(listOptions.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "all" },
    });

    expect(notif.unread).toHaveBeenCalledTimes(1);
    const [scope, viewer] = notif.unread.mock.calls[0];
    expect(scope).toEqual({ mode: "all" });
    expect(viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "all" },
    });
  });

  it("catch-up membaca feed campuran sejak watermark + snapshot otoritatif recent", async () => {
    allowGuardWithPolicy(loadedPolicy(OWN_GRANTS, { homeBranchId: "br-1" }));
    const reminder = {
      id: "packing-reminder:2026-12-14:admin-1",
      type: "packing_reminder",
      dayKey: "2026-12-14",
      count: 5,
      checkedAt: "2026-12-14T01:00:00.000Z",
      createdAt: "2026-12-14T01:00:00.000Z",
      updatedAt: "2026-12-14T01:00:00.000Z",
      scope: { mode: "own", branchId: "br-1" },
      scopeLabel: "Jakarta Pusat",
      isRead: false,
      readAt: null,
    };
    // Panggilan 1: delta sejak watermark; panggilan 2: snapshot recent tanpa
    // filter since (top 10 otoritatif).
    notif.list
      .mockResolvedValueOnce({ items: [reminder], total: 1 })
      .mockResolvedValueOnce({ items: [reminder], total: 1 });
    notif.unread.mockResolvedValueOnce(1);

    const response = await GET(
      pollRequest("?since=2026-12-14T00%3A59%3A00.000Z")
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual([reminder]);
    expect(body.recent).toEqual([reminder]);
    expect(body.unreadCount).toBe(1);
    expect(body.serverNow).toBe(SERVER_NOW);

    expect(notif.list).toHaveBeenCalledTimes(2);
    const [scope, options] = notif.list.mock.calls[0];
    expect(scope).toEqual({ mode: "own", branchId: "br-1" });
    expect(options.since).toEqual(new Date("2026-12-14T00:59:00.000Z"));
    expect(options.limit).toBe(20);
    expect(options.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
    const [recentScope, recentOptions] = notif.list.mock.calls[1];
    expect(recentScope).toEqual({ mode: "own", branchId: "br-1" });
    expect(recentOptions.since).toBeUndefined();
    expect(recentOptions.limit).toBe(10);
    expect(recentOptions.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
  });

  it("AC6: grant dicabut selama penantian → 403 DENIED, tanpa membocorkan jumlah lama", async () => {
    // Masuk sebagai HQ; selama menunggu, seluruh grant dicabut.
    allowGuardWithPolicy(loadedPolicy(HQ_GRANTS));
    resolverState.loadPolicy.mockResolvedValueOnce(loadedPolicy([]));

    notif.list.mockResolvedValueOnce({ items: [], total: 0 }); // catch-up kosong

    const response = await GET(
      pollRequest("?since=2026-12-14T00%3A59%3A00.000Z")
    );
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.code).toBe("DENIED");
    // Tidak ada pembacaan ulang / jumlah yang dikirim setelah penantian.
    expect(notif.unread).not.toHaveBeenCalled();
  });

  it("setelah penantian: pembacaan ulang sejak watermark dengan hak terkini (sinyal hanya memicu baca ulang)", async () => {
    // Masuk sebagai HQ; selama menunggu, akses menyempit ke cabang Jakarta.
    allowGuardWithPolicy(loadedPolicy(HQ_GRANTS));
    resolverState.loadPolicy.mockResolvedValueOnce(
      loadedPolicy(OWN_GRANTS, { homeBranchId: "br-1" })
    );

    notif.list
      .mockResolvedValueOnce({ items: [], total: 0 }) // catch-up kosong
      .mockResolvedValueOnce({ items: [], total: 0 }) // baca ulang pasca-wait
      .mockResolvedValueOnce({ items: [], total: 0 }); // snapshot recent terkini
    notif.unread.mockResolvedValueOnce(1);

    const response = await GET(
      pollRequest("?since=2026-12-14T00%3A59%3A00.000Z")
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.unreadCount).toBe(1);
    expect(Array.isArray(body.recent)).toBe(true);

    // Panggilan kedua (pasca-penantian) memakai scope dan viewer TERKINI,
    // bukan yang dibekukan saat mulai menunggu; panggilan ketiga adalah
    // snapshot otoritatif recent (tanpa filter since, limit 10).
    expect(notif.list).toHaveBeenCalledTimes(3);
    const [wakeupScope, wakeupOptions] = notif.list.mock.calls[1];
    expect(wakeupScope).toEqual({ mode: "own", branchId: "br-1" });
    expect(wakeupOptions.since).toEqual(new Date("2026-12-14T00:59:00.000Z"));
    expect(wakeupOptions.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
    const [recentScope, recentOptions] = notif.list.mock.calls[2];
    expect(recentScope).toEqual({ mode: "own", branchId: "br-1" });
    expect(recentOptions.since).toBeUndefined();
    expect(recentOptions.limit).toBe(10);
    expect(recentOptions.viewer).toEqual({
      adminId: "admin-1",
      packingScope: { mode: "own", branchId: "br-1" },
    });
    const [unreadScope, unreadViewer] = notif.unread.mock.calls[0];
    expect(unreadScope).toEqual({ mode: "own", branchId: "br-1" });
    expect(unreadViewer.packingScope).toEqual({ mode: "own", branchId: "br-1" });
  });

  it("wakeup menjaring item baru sejak watermark — termasuk pengingat tanpa NOTIFY", async () => {
    allowGuardWithPolicy(loadedPolicy(HQ_GRANTS));
    const reminder = {
      id: "packing-reminder:2026-12-14:admin-1",
      type: "packing_reminder",
      dayKey: "2026-12-14",
      count: 2,
      checkedAt: "2026-12-14T01:00:05.000Z",
      createdAt: "2026-12-14T01:00:05.000Z",
      updatedAt: "2026-12-14T01:00:05.000Z",
      scope: { mode: "all" },
      scopeLabel: "Semua cabang",
      isRead: false,
      readAt: null,
    };
    notif.list
      .mockResolvedValueOnce({ items: [], total: 0 }) // catch-up kosong
      .mockResolvedValueOnce({ items: [reminder], total: 1 }) // baca ulang pasca-wait
      .mockResolvedValueOnce({ items: [reminder], total: 1 }); // snapshot recent
    notif.unread.mockResolvedValueOnce(1);

    const response = await GET(
      pollRequest("?since=2026-12-14T01%3A00%3A02.000Z")
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual([reminder]);
    expect(body.recent).toEqual([reminder]);
    expect(body.serverNow).toBe(SERVER_NOW);
  });

  it("kegagalan tak terduga saat resolusi ulang → 500 envelope lama tanpa detail", async () => {
    allowGuardWithPolicy(loadedPolicy(HQ_GRANTS));
    resolverState.loadPolicy.mockRejectedValueOnce(new Error("db down"));
    notif.list.mockResolvedValueOnce({ items: [], total: 0 });

    const response = await GET(
      pollRequest("?since=2026-12-14T00%3A59%3A00.000Z")
    );
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error).toBe("Failed to poll notifications");
    expect(JSON.stringify(body)).not.toContain("db down");
  });
});
