import { Suspense } from "react";
import { AdminLoadingState } from "@/components/admin/patterns/AdminStateFeedback";
import { RolesListClient } from "./roles-list-client";

// =========================================================
// /admin/roles — Role list (server gate: roles:view via layout)
// =========================================================
// Replaces the legacy HQ permission matrix. The searchable list shows the
// System Owner (visible but immutable), editable system Roles, and custom
// Roles; archived Roles are behind an explicit filter. Detail/editor lives
// at /admin/roles/[id].

export default function RolesPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat role..." />}>
      <RolesListClient />
    </Suspense>
  );
}
