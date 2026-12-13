import { describe, expect, it } from "vitest";
import type { Grant } from "@marketplace/db/src/rbac/catalog";
import type { Policy } from "@marketplace/db/src/rbac/policy";
import { HQ_SEED_GRANTS, seedGrantToGrant } from "@marketplace/db/src/rbac/seed-defaults";
import type { ClientPolicy } from "./policy-client";
import type { LoadedPolicy } from "./resolver";
import { canExportOrders } from "./order-export-access";

const g = (module: string, action: string, scope: string): Grant =>
  ({ module, action, scope }) as Grant;

function makeServerPolicy(
  grants: Grant[],
  opts: {
    roleKey?: string | null;
    isSystem?: boolean;
    isActive?: boolean;
    archived?: boolean;
    homeBranchId?: string | null;
  } = {}
): LoadedPolicy {
  return {
    user: {
      id: "user-1",
      name: "Staff",
      email: "staff@example.com",
      isActive: opts.isActive ?? true,
      homeBranchId:
        opts.homeBranchId === undefined ? "branch-hq" : opts.homeBranchId,
    },
    role: {
      id: "role-1",
      key: opts.roleKey === undefined ? null : opts.roleKey,
      name: opts.roleKey === "hq" ? "HQ" : "Finance",
      isSystem: opts.isSystem ?? false,
      archived: opts.archived ?? false,
      version: 1,
      grants,
    },
    policyVersion: 1,
  };
}

function makeClientPolicy(
  grants: Grant[],
  opts: {
    roleKey?: string | null;
    isSystem?: boolean;
    isActive?: boolean;
    archived?: boolean;
    homeBranchId?: string | null;
  } = {}
): ClientPolicy {
  return {
    user: {
      id: "user-1",
      name: "Staff",
      email: "staff@example.com",
      isActive: opts.isActive ?? true,
      homeBranchId:
        opts.homeBranchId === undefined ? "branch-hq" : opts.homeBranchId,
    },
    role: {
      id: "role-1",
      key: opts.roleKey === undefined ? null : opts.roleKey,
      name: opts.roleKey === "hq" ? "HQ" : "Finance",
      isSystem: opts.isSystem ?? false,
      archived: opts.archived ?? false,
    },
    grants,
    policyVersion: 1,
    mustResetPassword: false,
  };
}

describe("canExportOrders", () => {
  it("returns false when policy is missing, inactive, or archived", () => {
    const validGrants = [
      g("orders", "view", "all_branches"),
      g("order_exports", "view", "global"),
    ];
    expect(canExportOrders(null)).toBe(false);
    expect(canExportOrders(undefined)).toBe(false);
    expect(
      canExportOrders(makeServerPolicy(validGrants, { isActive: false }))
    ).toBe(false);
    expect(
      canExportOrders(makeServerPolicy(validGrants, { archived: true }))
    ).toBe(false);
    expect(
      canExportOrders(
        makeServerPolicy([], {
          roleKey: "system_owner",
          isSystem: true,
          isActive: false,
        })
      )
    ).toBe(false);
  });

  it("allows System Owner via code-owned bypass across Policy, LoadedPolicy, and ClientPolicy", () => {
    const purePolicy: Policy = {
      user: { isActive: true, homeBranchId: null },
      role: {
        key: "system_owner",
        isSystem: true,
        archived: false,
        grants: [],
      },
    };
    const loadedPolicy = makeServerPolicy([], {
      roleKey: "system_owner",
      isSystem: true,
      homeBranchId: null,
    });
    const clientPolicy = makeClientPolicy([], {
      roleKey: "system_owner",
      isSystem: true,
      homeBranchId: null,
    });

    expect(canExportOrders(purePolicy)).toBe(true);
    expect(canExportOrders(loadedPolicy)).toBe(true);
    expect(canExportOrders(clientPolicy)).toBe(true);
  });

  it("denies default seeded HQ until order_exports:view:global is granted manually", () => {
    const defaultHqGrants = HQ_SEED_GRANTS.map(seedGrantToGrant);
    expect(
      canExportOrders(
        makeServerPolicy(defaultHqGrants, { roleKey: "hq", isSystem: true })
      )
    ).toBe(false);
    expect(
      canExportOrders(
        makeClientPolicy(defaultHqGrants, { roleKey: "hq", isSystem: true })
      )
    ).toBe(false);

    const grantedHqGrants = [
      ...defaultHqGrants,
      g("order_exports", "view", "global"),
    ];
    expect(
      canExportOrders(
        makeServerPolicy(grantedHqGrants, { roleKey: "hq", isSystem: true })
      )
    ).toBe(true);
    expect(
      canExportOrders(
        makeClientPolicy(grantedHqGrants, { roleKey: "hq", isSystem: true })
      )
    ).toBe(true);
  });

  it("allows a custom Finance role only when it has both orders:view:all_branches and order_exports:view:global", () => {
    const fullGrants = [
      g("orders", "view", "all_branches"),
      g("order_exports", "view", "global"),
    ];
    expect(canExportOrders(makeServerPolicy(fullGrants))).toBe(true);
    expect(canExportOrders(makeClientPolicy(fullGrants))).toBe(true);

    // Orders view all_branches alone is not enough.
    expect(
      canExportOrders(makeServerPolicy([g("orders", "view", "all_branches")]))
    ).toBe(false);

    // order_exports alone without orders:view:all_branches is not enough.
    expect(
      canExportOrders(makeServerPolicy([g("order_exports", "view", "global")]))
    ).toBe(false);

    // Own-branch orders view + order_exports is not enough.
    expect(
      canExportOrders(
        makeServerPolicy([
          g("orders", "view", "own_branch"),
          g("order_exports", "view", "global"),
        ])
      )
    ).toBe(false);
  });

  it("always denies the system admin role even if both grants are present", () => {
    const grants = [
      g("orders", "view", "all_branches"),
      g("order_exports", "view", "global"),
    ];
    expect(
      canExportOrders(
        makeServerPolicy(grants, { roleKey: "admin", isSystem: true })
      )
    ).toBe(false);
    expect(
      canExportOrders(
        makeClientPolicy(grants, { roleKey: "admin", isSystem: true })
      )
    ).toBe(false);
  });
});
