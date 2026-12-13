import type { Grant } from "@marketplace/db/src/rbac/catalog";
import { authorize, type Policy } from "@marketplace/db/src/rbac/policy";

// =========================================================
// RBAC: Order Excel Export access predicate (shared UI & server)
// =========================================================
// Pure, client-safe policy check for Fase 5A (AC1).
//
// Access rules:
// - System Owner retains its code-owned full bypass (active, non-archived).
// - System branch `admin` role is never eligible for cross-branch order export.
// - HQ and custom roles (e.g. Finance) require BOTH:
//     1) `orders:view:all_branches`
//     2) `order_exports:view:global`
// - Inactive users, archived roles, and missing/unloaded policies fail closed.

export type OrderExportPolicyInput =
  | Policy
  | {
      user: {
        isActive: boolean;
        homeBranchId: string | null;
      };
      role: {
        key: string | null;
        isSystem: boolean;
        archived: boolean;
        grants?: readonly Grant[];
      };
      grants?: readonly Grant[];
    }
  | null
  | undefined;

function toNormalizedPolicy(
  input: NonNullable<OrderExportPolicyInput>
): Policy {
  const grants =
    input.role.grants ??
    ("grants" in input ? input.grants : undefined) ??
    [];
  return {
    user: {
      isActive: input.user.isActive,
      homeBranchId: input.user.homeBranchId,
    },
    role: {
      key: input.role.key ?? "",
      isSystem: input.role.isSystem,
      archived: input.role.archived,
      grants,
    },
  };
}

/**
 * Returns true when the given policy (pure `Policy`, server `LoadedPolicy`, or
 * browser `ClientPolicy`) is allowed to export cross-branch orders to Excel.
 */
export function canExportOrders(policy: OrderExportPolicyInput): boolean {
  if (!policy) return false;

  const normalized = toNormalizedPolicy(policy);
  if (normalized.role.key === "admin") {
    return false;
  }

  const ordersViewAll = authorize(
    normalized,
    "orders",
    "view",
    "all_branches"
  );
  if (!ordersViewAll.allowed || ordersViewAll.scope !== "all_branches") {
    return false;
  }

  const orderExportView = authorize(normalized, "order_exports", "view");
  return orderExportView.allowed && orderExportView.scope === "global";
}
