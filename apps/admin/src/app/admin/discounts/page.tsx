import { Suspense } from "react";
import { AdminLoadingState } from "@/components/admin/patterns/AdminStateFeedback";
import { DiscountsListClient } from "./discounts-list-client";

// =========================================================
// /admin/discounts — Offer list (server gate: discounts:view via layout)
// =========================================================
// The list shows the live revision and draft state of every public Offer. The
// detail editor at /admin/discounts/[id] owns draft save, review, publish,
// pause/archive, capacity policy, simulation, usage and history.

export default function DiscountsPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat diskon..." />}>
      <DiscountsListClient />
    </Suspense>
  );
}
