import { redirect } from "next/navigation";

export default function LegacySalesReviewRedirectPage() {
  redirect("/admin/orders?tab=all&issues=1");
}
