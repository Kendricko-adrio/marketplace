import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Mail,
  Phone,
  ReceiptText,
  ShoppingBag,
  UserRound,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatCustomerDate,
  getCustomerInitials,
} from "@/lib/customer-display";
import { getCustomerDetail } from "@/lib/customers";
import { getGenderLabel, getOrderStatusLabel } from "@/lib/admin-labels";

function formatRupiah(value: string | number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value));
}

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getCustomerDetail(id);
  if (!detail) notFound();

  const { customer, orders } = detail;
  const totalSpent = orders
    .filter((order) => order.paymentStatus === "paid")
    .reduce((sum, order) => sum + Number(order.total), 0);
  const completedOrders = orders.filter(
    (order) => order.status === "completed"
  ).length;

  const profileFields = [
    { label: "Email", value: customer.email, icon: Mail },
    { label: "Telepon", value: customer.phone || "—", icon: Phone },
    {
      label: "Tanggal lahir",
      value: formatCustomerDate(customer.birthDate, "date"),
      icon: CalendarDays,
    },
    {
      label: "Gender",
      value: getGenderLabel(customer.gender),
      icon: UserRound,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-7">
      <Button asChild variant="ghost" size="sm" className="-ml-3 gap-2">
        <Link href="/admin/customers">
          <ArrowLeft className="h-4 w-4" /> Kembali ke daftar customer
        </Link>
      </Button>

      <div className="flex flex-col gap-5 rounded-2xl border bg-card p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16 border-4 border-primary/10">
            <AvatarFallback className="bg-primary text-lg font-bold text-primary-foreground">
              {getCustomerInitials(customer.name)}
            </AvatarFallback>
          </Avatar>
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                Profil customer
              </p>
              <StatusBadge
                tone={getStatusTone(
                  "onboarding",
                  customer.onboardingCompleted ? "completed" : "pending"
                )}
              >
                {customer.onboardingCompleted
                  ? "Onboarding selesai"
                  : "Menunggu onboarding"}
              </StatusBadge>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              {customer.name}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Customer sejak {formatCustomerDate(customer.createdAt, "date")}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-5 border-t pt-4 text-center sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <div>
            <p className="text-xl font-bold tabular-nums">{orders.length}</p>
            <p className="text-xs text-muted-foreground">Pesanan</p>
          </div>
          <div>
            <p className="text-xl font-bold tabular-nums">{completedOrders}</p>
            <p className="text-xs text-muted-foreground">Selesai</p>
          </div>
          <div>
            <p className="text-sm font-bold tabular-nums">
              {formatRupiah(totalSpent)}
            </p>
            <p className="text-xs text-muted-foreground">Nilai lunas</p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[0.85fr_1.5fr]">
        <Card className="h-fit">
          <CardHeader className="border-b">
            <h3 className="text-lg font-semibold">Informasi Profil</h3>
            <p className="text-sm text-muted-foreground">
              Detail pendaftaran dan onboarding.
            </p>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
            {profileFields.map(({ label, value, icon: Icon }) => (
              <div key={label} className="flex items-start gap-3">
                <div className="rounded-lg bg-muted p-2 text-muted-foreground">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {label}
                  </p>
                  <p className="mt-0.5 break-words text-sm font-medium">
                    {value}
                  </p>
                </div>
              </div>
            ))}
            <div className="border-t pt-5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Verifikasi email</span>
                <StatusBadge
                  tone={getStatusTone(
                    "email-verification",
                    customer.emailVerified ? "verified" : "unverified"
                  )}
                >
                  {customer.emailVerified ? "Terverifikasi" : "Belum terverifikasi"}
                </StatusBadge>
              </div>
              <div className="mt-3 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Terakhir diperbarui</span>
                <span className="font-medium">
                  {formatCustomerDate(customer.updatedAt)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
                <ReceiptText className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-semibold">Riwayat Pesanan</h3>
                <p className="text-sm text-muted-foreground">
                  {orders.length} pesanan oleh customer ini.
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {orders.length === 0 ? (
              <div className="flex min-h-64 flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground">
                <ShoppingBag className="h-10 w-10" />
                <div>
                  <p className="font-medium text-foreground">Belum ada pesanan</p>
                  <p className="text-sm">
                    Customer ini belum pernah membuat pesanan.
                  </p>
                </div>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Pesanan</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Cabang</TableHead>
                    <TableHead className="text-center">Item</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-14" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="font-mono text-xs font-medium">
                        #{order.id.slice(0, 8).toUpperCase()}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatCustomerDate(order.createdAt, "date")}
                      </TableCell>
                      <TableCell className="max-w-36 truncate text-sm">
                        {order.branchName || "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        {order.itemCount}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatRupiah(order.total)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={getStatusTone("order", order.status)}>
                          {getOrderStatusLabel(order.status)}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>
                        <Button asChild variant="ghost" size="icon">
                          <Link
                            href={`/admin/orders/${order.id}`}
                            aria-label={`Buka pesanan ${order.id}`}
                          >
                            <ArrowUpRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
