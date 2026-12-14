import { describe, expect, it } from "vitest";
import type { Grant, Policy } from "@marketplace/db/src/rbac/policy";
import { resolvePackingAccess } from "./packing-reminder-access";

// =========================================================
// resolvePackingAccess — irisan orders:view × notifications:view untuk
// pengingat pengemasan (Fase 7 #6, scope B, AC6).
//
// Modul murni tanpa DB: kebijakan dibangun manual dari bentuk Policy yang
// sama dengan resolver aplikasi. Nilai ekspektasi berasal dari kontrak spec:
// - irisan kedua grant, cakupan menyempit menang (own membatasi all);
// - System Owner bypass → semua cabang;
// - salah satu grant hilang/inactive/archived → null (fail closed);
// - own-branch tanpa Home Branch → null, bukan pelebaran all.
// =========================================================

const own = (module: Grant["module"]): Grant => ({ module, action: "view", scope: "own_branch" });
const all = (module: Grant["module"]): Grant => ({ module, action: "view", scope: "all_branches" });

function policy(input: {
  grants?: Grant[];
  roleKey?: string | null;
  isSystem?: boolean;
  archived?: boolean;
  isActive?: boolean;
  homeBranchId?: string | null;
}): Policy {
  return {
    user: {
      isActive: input.isActive ?? true,
      homeBranchId: input.homeBranchId === undefined ? "branch-jkt" : input.homeBranchId,
    },
    role: {
      key: input.roleKey ?? "custom",
      isSystem: input.isSystem ?? false,
      archived: input.archived ?? false,
      grants: input.grants ?? [],
    },
  };
}

describe("resolvePackingAccess (irisan orders:view × notifications:view)", () => {
  it("HQ dengan kedua grant all_branches mendapat cakupan semua cabang", () => {
    const scope = resolvePackingAccess(
      policy({ grants: [all("orders"), all("notifications")] })
    );
    expect(scope).toEqual({ mode: "all" });
  });

  it("System Owner tanpa baris grant tetap mendapat semua cabang (bypass kode)", () => {
    const scope = resolvePackingAccess(
      policy({ roleKey: "system_owner", isSystem: true, grants: [], homeBranchId: null })
    );
    expect(scope).toEqual({ mode: "all" });
  });

  it("admin cabang dengan kedua grant own_branch terikat Home Branch server", () => {
    const scope = resolvePackingAccess(
      policy({
        grants: [own("orders"), own("notifications")],
        homeBranchId: "branch-jkt",
      })
    );
    expect(scope).toEqual({ mode: "own", branchId: "branch-jkt" });
  });

  it("orders all × notifications own menyempit ke cabang sendiri", () => {
    const scope = resolvePackingAccess(
      policy({
        grants: [all("orders"), own("notifications")],
        homeBranchId: "branch-bdg",
      })
    );
    // Cakupan menyempit mengikuti notifikasi: feed cabang tidak boleh
    // menampilkan angka lintas cabang.
    expect(scope).toEqual({ mode: "own", branchId: "branch-bdg" });
  });

  it("orders own × notifications all menyempit ke cabang sendiri", () => {
    const scope = resolvePackingAccess(
      policy({
        grants: [own("orders"), all("notifications")],
        homeBranchId: "branch-jkt",
      })
    );
    // Tautan pesan membuka daftar pesanan yang di-scope orders; angka tidak
    // boleh melebihi akses pesanan pemiliknya.
    expect(scope).toEqual({ mode: "own", branchId: "branch-jkt" });
  });

  it("tanpa notifications:view → null (tidak mendapat pengingat)", () => {
    const scope = resolvePackingAccess(policy({ grants: [own("orders")] }));
    expect(scope).toBeNull();
  });

  it("tanpa orders:view → null (tidak mendapat pengingat)", () => {
    const scope = resolvePackingAccess(policy({ grants: [own("notifications")] }));
    expect(scope).toBeNull();
  });

  it("pengguna nonaktif → null meski grant lengkap", () => {
    const scope = resolvePackingAccess(
      policy({ grants: [all("orders"), all("notifications")], isActive: false })
    );
    expect(scope).toBeNull();
  });

  it("role terarsip → null (fail closed)", () => {
    const scope = resolvePackingAccess(
      policy({ grants: [all("orders"), all("notifications")], archived: true })
    );
    expect(scope).toBeNull();
  });

  it("grant own_branch tanpa Home Branch server → null, bukan pelebaran all", () => {
    const scope = resolvePackingAccess(
      policy({
        grants: [own("orders"), own("notifications")],
        homeBranchId: null,
      })
    );
    expect(scope).toBeNull();
  });
});
