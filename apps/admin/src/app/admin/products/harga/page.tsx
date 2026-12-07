import { Suspense } from "react";
import { AdminLoadingState } from "@/components/admin/patterns/AdminStateFeedback";
import { PriceChangeClient } from "./price-change-client";

export default function PricesPage() {
  return (
    <Suspense fallback={<AdminLoadingState label="Memuat harga SKU…" />}>
      <PriceChangeClient />
    </Suspense>
  );
}
