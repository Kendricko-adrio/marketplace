import { Suspense } from "react";
import { CheckCircle2, Clock3, ShoppingBag, UsersRound } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminLoadingState } from "@/components/admin/patterns/AdminStateFeedback";
import { getCustomerSummary } from "@/features/customers/customer-list-repository";
import { CustomerTable } from "./customer-table";

export default async function CustomersPage() {
  const { registered, onboarded, pending, totalOrders } =
    await getCustomerSummary();

  const summary = [
    {
      label: "Customer terdaftar",
      value: registered,
      icon: UsersRound,
      tone: "bg-primary/10 text-primary",
    },
    {
      label: "Onboarding selesai",
      value: onboarded,
      icon: CheckCircle2,
      tone: getStatusToneClassName(getStatusTone("onboarding", "completed")),
      statusTone: getStatusTone("onboarding", "completed"),
    },
    {
      label: "Menunggu onboarding",
      value: pending,
      icon: Clock3,
      tone: getStatusToneClassName(getStatusTone("onboarding", "pending")),
      statusTone: getStatusTone("onboarding", "pending"),
    },
    {
      label: "Total pesanan",
      value: totalOrders,
      icon: ShoppingBag,
      tone: getStatusToneClassName("info"),
    },
  ];

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Direktori customer"
        title="Customer"
        description="Lihat seluruh customer terdaftar di ADFSport dan buka riwayat pembelian mereka."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summary.map(({ label, value, icon: Icon, tone, statusTone }) => (
          <Card key={label} className="overflow-hidden">
            <CardContent className="flex items-center justify-between p-5">
              <div>
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
              </div>
              <div
                className={`rounded-xl p-3 ${tone}`}
                data-status-tone={statusTone}
              >
                <Icon className="h-5 w-5" aria-hidden />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Daftar Customer</CardTitle>
          <CardDescription>
            Lihat profil customer dan riwayat pembelian.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<AdminLoadingState label="Memuat customer..." />}>
            <CustomerTable />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}
