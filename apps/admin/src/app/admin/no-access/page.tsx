"use client";

import { PolicySafeState } from "@/components/PolicySafeState";

// This page renders INSIDE the admin shell (<main> of admin/layout.tsx), so
// it delegates directly to PolicySafeState without a second main landmark or
// min-h-screen block.
export default function NoAccessPage() {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <PolicySafeState />
    </div>
  );
}
