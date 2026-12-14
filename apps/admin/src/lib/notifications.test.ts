import { describe, it, expect } from "vitest";

import {
  buildScopeCondition,
  notificationScopeFromAuthorization,
  mergeNotificationFeed,
  type OrderNotificationItem,
} from "./notifications";
import {
  mapPackingReminderRow,
  packingScopeCovers,
  personalFeedViewerFromPolicy,
  PACKING_REMINDER_FEED_TYPE,
  type PackingReminderItem,
} from "@/features/packing-reminders/personal-reminder-feed-repository";
import type { Policy } from "@marketplace/db/src/rbac/policy";

// =========================================================
// RBAC: notifications scope (slice 7)
// =========================================================
// The notification list/poll/mark-read/delete helpers scope every query by
// the caller's Current Policy, not by the legacy Role/nullable-branch
// inference. Own-branch scope is pinned to the server-pinned Home Branch;
// a missing Home Branch fails closed (never widens to all-branch).

type Authz = Parameters<typeof notificationScopeFromAuthorization>[0];

function ownAuthz(homeBranchId?: string): Authz {
  return { allowed: true, scope: "own_branch", homeBranchId };
}

describe("notificationScopeFromAuthorization", () => {
  it("maps own_branch policy scope to the Home Branch", () => {
    expect(notificationScopeFromAuthorization(ownAuthz("br-1"))).toEqual({
      mode: "own",
      branchId: "br-1",
    });
  });

  it("fails closed on own-branch scope without a Home Branch", () => {
    // A branch operator whose Home Branch is missing must not become an
    // all-scope reader: the route turns this into a denial.
    expect(notificationScopeFromAuthorization(ownAuthz(undefined))).toBeNull();
  });

  it("maps all-branch policy scope to all (no filter)", () => {
    expect(
      notificationScopeFromAuthorization({
        allowed: true,
        scope: "all_branches",
      })
    ).toEqual({ mode: "all" });
  });
});

describe("buildScopeCondition", () => {
  it("returns undefined for full scope (no filter)", () => {
    expect(buildScopeCondition({ mode: "all" })).toBeUndefined();
  });

  it("returns a branch equality condition for own scope", () => {
    const cond = buildScopeCondition({ mode: "own", branchId: "br-9" });
    expect(cond).toBeTruthy();
  });
});

// =========================================================
// Fase 7 #6 (scope C): feed campuran notifikasi + pengingat pengemasan
// =========================================================
// Merge terjadi SEBELUM sorting/pagination; urutan terbaru dahulu dengan ID
// stabil saat waktu sama (AC8: entri berbagi timestamp tidak hilang/berganda
// antarhalaman). Nilai harapan ditulis literal dari contoh acuan spec, bukan
// dihitung ulang dengan cara yang sama seperti implementasi.

function orderItem(
  id: string,
  createdAt: string,
  overrides: Partial<OrderNotificationItem> = {}
): OrderNotificationItem {
  return {
    id,
    type: "order_paid",
    orderId: `ord-${id}`,
    branchId: "br-1",
    title: `Order ${id}`,
    message: null,
    isRead: false,
    readAt: null,
    createdAt,
    updatedAt: createdAt,
    branch: null,
    order: null,
    ...overrides,
  };
}

function reminderItem(
  id: string,
  checkedAt: string
): PackingReminderItem {
  return {
    id,
    type: PACKING_REMINDER_FEED_TYPE,
    dayKey: "2026-12-14",
    count: 5,
    checkedAt,
    // Stempel kanonik feed pengingat selalu waktu pemeriksaan — watermark
    // poll dan urutan campuran memakai nilai yang sama.
    createdAt: checkedAt,
    updatedAt: checkedAt,
    scope: { mode: "all" },
    scopeLabel: "Semua cabang",
    isRead: false,
    readAt: null,
  };
}

describe("mergeNotificationFeed", () => {
  it("mengurutkan campuran terbaru dahulu lintas jenis item", () => {
    const merged = mergeNotificationFeed(
      [
        orderItem("n-old", "2026-12-14T01:00:00.000Z"),
        orderItem("n-new", "2026-12-14T05:00:00.000Z"),
      ],
      [reminderItem("packing-reminder:2026-12-14:adm", "2026-12-14T03:00:00.000Z")]
    );
    expect(merged.map((item) => item.id)).toEqual([
      "n-new",
      "packing-reminder:2026-12-14:adm",
      "n-old",
    ]);
  });

  it("stabil saat timestamp sama: urutan ID asc, tidak ada item hilang/berganda", () => {
    const merged = mergeNotificationFeed(
      [
        orderItem("n-b", "2026-12-14T01:00:00.000Z"),
        orderItem("n-a", "2026-12-14T01:00:00.000Z"),
        orderItem("n-c", "2026-12-14T01:00:00.000Z"),
      ],
      [
        reminderItem("packing-reminder:2026-12-14:adm", "2026-12-14T01:00:00.000Z"),
        reminderItem("packing-reminder:2026-12-13:adm", "2026-12-14T01:00:00.000Z"),
      ]
    );
    expect(merged.map((item) => item.id)).toEqual([
      "n-a",
      "n-b",
      "n-c",
      "packing-reminder:2026-12-13:adm",
      "packing-reminder:2026-12-14:adm",
    ]);
  });

  it("pengingat lama tertinggal di belakang notifikasi baru (waktu pemeriksaan adalah stempel feed)", () => {
    const merged = mergeNotificationFeed(
      [orderItem("n-new", "2026-12-15T09:00:00.000Z")],
      [reminderItem("packing-reminder:2026-12-14:adm", "2026-12-14T01:00:00.000Z")]
    );
    expect(merged[0].id).toBe("n-new");
  });
});

describe("packingScopeCovers", () => {
  it("cakupan all terkini meliputi semua asal", () => {
    expect(
      packingScopeCovers({ mode: "all" }, { scopeMode: "all", scopeBranchId: null })
    ).toBe(true);
    expect(
      packingScopeCovers({ mode: "all" }, { scopeMode: "own", scopeBranchId: "br-2" })
    ).toBe(true);
  });

  it("cakupan own terkini hanya meliputi asal own cabang yang sama", () => {
    expect(
      packingScopeCovers(
        { mode: "own", branchId: "br-1" },
        { scopeMode: "own", scopeBranchId: "br-1" }
      )
    ).toBe(true);
    expect(
      packingScopeCovers(
        { mode: "own", branchId: "br-1" },
        { scopeMode: "own", scopeBranchId: "br-2" }
      )
    ).toBe(false);
  });

  it("penyempitan all → own tidak membocorkan ringkasan lintas cabang lama", () => {
    expect(
      packingScopeCovers(
        { mode: "own", branchId: "br-1" },
        { scopeMode: "all", scopeBranchId: null }
      )
    ).toBe(false);
  });
});

function policyWith(
  grants: Array<{ module: string; action: string; scope: string }>,
  homeBranchId: string | null
): Policy {
  return {
    user: { isActive: true, homeBranchId },
    role: {
      key: "custom",
      isSystem: false,
      archived: false,
      grants: grants.map((grant) => ({
        module: grant.module as Policy["role"]["grants"][number]["module"],
        action: grant.action as Policy["role"]["grants"][number]["action"],
        scope: grant.scope as Policy["role"]["grants"][number]["scope"],
      })),
    },
  };
}

describe("personalFeedViewerFromPolicy", () => {
  it("irisan orders:view × notifications:view menghasilkan cakupan pengingat", () => {
    const viewer = personalFeedViewerFromPolicy(
      "adm-1",
      policyWith(
        [
          { module: "orders", action: "view", scope: "all_branches" },
          { module: "notifications", action: "view", scope: "all_branches" },
        ],
        null
      )
    );
    expect(viewer).toEqual({ adminId: "adm-1", packingScope: { mode: "all" } });
  });

  it("grant yang hilang pada salah satu modul → packingScope null (feed pribadi tertutup)", () => {
    const viewer = personalFeedViewerFromPolicy(
      "adm-1",
      policyWith(
        [{ module: "notifications", action: "view", scope: "all_branches" }],
        null
      )
    );
    expect(viewer).toEqual({ adminId: "adm-1", packingScope: null });
  });
});

describe("mapPackingReminderRow", () => {
  const baseRow = {
    id: "packing-reminder:2026-12-14:adm-1",
    kind: "packing",
    dayKey: "2026-12-14",
    adminId: "adm-1",
    scopeMode: "own",
    scopeBranchId: "br-1",
    status: "done",
    count: 5,
    checkedAt: new Date("2026-12-14T01:00:00.000Z"),
    isRead: false,
    readAt: null,
    deletedAt: null,
    createdAt: new Date("2026-12-14T00:58:00.000Z"),
    updatedAt: new Date("2026-12-14T01:00:00.000Z"),
    branchName: "Jakarta Pusat",
  };

  it("stempel feed = waktu pemeriksaan, dengan cakupan dan label cabang", () => {
    const item = mapPackingReminderRow(baseRow);
    expect(item.type).toBe(PACKING_REMINDER_FEED_TYPE);
    expect(item.createdAt).toBe("2026-12-14T01:00:00.000Z");
    expect(item.checkedAt).toBe(item.createdAt);
    expect(item.scope).toEqual({ mode: "own", branchId: "br-1" });
    expect(item.scopeLabel).toBe("Jakarta Pusat");
    expect(item.count).toBe(5);
  });

  it("cakupan all berlabel Semua cabang; cabang yang hilang berlabel —", () => {
    expect(
      mapPackingReminderRow({
        ...baseRow,
        scopeMode: "all",
        scopeBranchId: null,
      }).scopeLabel
    ).toBe("Semua cabang");
    expect(
      mapPackingReminderRow({ ...baseRow, branchName: null }).scopeLabel
    ).toBe("—");
  });
});