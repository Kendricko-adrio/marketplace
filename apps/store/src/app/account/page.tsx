"use client";
import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import {
  User,
  Package,
  MapPin,
  LogOut,
  Loader2,
  PackageOpen,
} from "lucide-react";
import { AddressBookPanel } from "@/components/account/AddressBookPanel";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useSession, authClient, signOut } from "@/lib/auth-client";
import type { User as AuthUser } from "@/lib/auth";

interface OrderItem {
  id: string;
  orderId: string;
  variantId: string;
  productName: string;
  variantInfo: string | null;
  price: string;
  quantity: number;
  createdAt: string;
  productId: string;
  imageUrl: string | null;
}

interface OrderBranchSummary {
  orderId: string;
  branchId: string | null;
  branchName: string;
  city: string | null;
  status: string;
  fulfillmentMethod: string;
  fulfillmentBlockedReason: string | null;
  itemCount: number;
  total: string;
}

interface Order {
  id: string;
  userId: string;
  status: string;
  paymentMethod: string | null;
  paymentStatus: string;
  subtotal: string;
  shippingCost: string;
  discount: string;
  serviceFee: string;
  total: string;
  snapRedirectUrl?: string | null;
  createdAt: string;
  branches?: OrderBranchSummary[];
  items: OrderItem[];
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_payment: "Pending Payment",
  processing: "Processing",
  ready_for_pickup: "Ready for Pickup",
  partially_completed: "Sebagian Selesai",
  paid_blocked: "Menunggu Verifikasi",
  completed: "Completed",
  cancelled: "Cancelled",
  failed_payment: "Payment Failed",
};

function resolveOrderTone(status: string) {
  if (status === "partially_completed") return "info" as const;
  if (status === "paid_blocked") return "progress" as const;
  return getStatusTone("order", status);
}

/** Status asing/kosong tidak pernah ditampilkan sebagai identifier mentah. */
const UNKNOWN_ORDER_STATUS_LABEL = "Status pesanan belum tersedia";

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatRupiah(value: string) {
  return `Rp ${parseFloat(value).toLocaleString("id-ID")}`;
}

function validatePhone(phone: string): string | null {
  if (!phone) return "Nomor telepon wajib diisi.";
  if (!phone.startsWith("+62")) {
    return "Nomor telepon harus diawali dengan +62.";
  }
  if (!/^\+62\d{8,13}$/.test(phone)) {
    return "Format nomor telepon tidak valid. Gunakan +62 diikuti 8–13 digit.";
  }
  return null;
}

function AccountContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "orders"
      ? "orders"
      : tabParam === "addresses"
        ? "addresses"
        : "profile";
  const { data: session } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ordersRetryKey, setOrdersRetryKey] = useState(0);

  // Profile form state
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [phoneEditable, setPhoneEditable] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const phoneError = phoneEditable ? validatePhone(profilePhone) : null;

  const user = session?.user as (AuthUser & {
    phone?: string | null;
    onboardingCompleted?: boolean;
  }) | undefined;
  const initials = user?.name
    ? user.name
        .split(" ")
        .map((w) => w[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "??";

  useEffect(() => {
    if (user) {
      setProfileName(user.name ?? "");
      setProfilePhone(user.phone ?? "");
    }
  }, [user]);

  async function handleSaveProfile() {
    setSavingProfile(true);
    setProfileMessage(null);

    if (phoneEditable && phoneError) {
      setProfileMessage({ type: "error", text: phoneError });
      setSavingProfile(false);
      return;
    }

    try {
      const body: { name?: string; phone?: string } = {};
      if (profileName !== (user?.name ?? "")) {
        body.name = profileName;
      }
      if (phoneEditable && profilePhone !== (user?.phone ?? "")) {
        body.phone = profilePhone;
      }

      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.success) {
        setPhoneEditable(false);
        setProfileMessage({ type: "success", text: "Profil berhasil diperbarui." });
        // Refresh session so useSession reflects the new name/phone
        await authClient.getSession({ query: { disableCookieCache: true } });
      } else {
        setProfileMessage({
          type: "error",
          text: data.error ?? "Gagal memperbarui profil.",
        });
      }
    } catch {
      setProfileMessage({
        type: "error",
        text: "Terjadi kesalahan. Silakan coba lagi.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleLogout() {
    await signOut();
    document.cookie = "client.onboarding=; path=/; max-age=0";
    router.push("/");
    router.refresh();
  }

  useEffect(() => {
    if (activeTab !== "orders") return;

    let cancelled = false;
    async function fetchOrders() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/orders");
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.success) {
          setOrders(data.data);
        } else {
          setError(data.error || "Gagal memuat pesanan");
        }
      } catch {
        if (!cancelled) setError("Terjadi kesalahan. Silakan coba lagi.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchOrders();
    return () => {
      cancelled = true;
    };
  }, [activeTab, ordersRetryKey]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex flex-col md:flex-row gap-8">
        {/* Sidebar */}
        <aside className="w-full md:w-64 space-y-6">
          <Card className="border-none shadow-md bg-gradient-to-br from-primary/10 to-transparent">
            <CardContent className="flex flex-col items-center p-6 text-center">
              <div className="relative mb-4">
                <Avatar className="w-24 h-24 border-4 border-background">
                  <AvatarImage src={user?.image ?? ""} />
                  <AvatarFallback className="text-2xl font-bold bg-primary text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </div>
              <h2 className="font-bold text-lg">{user?.name ?? "Memuat..."}</h2>
              <p className="text-sm text-muted-foreground">
                {user?.email ?? ""}
              </p>
            </CardContent>
          </Card>

          <nav className="space-y-1">
            <Button
              variant={activeTab === "profile" ? "secondary" : "ghost"}
              className="w-full justify-start gap-3"
              onClick={() => router.replace("/account")}
            >
              <User className="h-4 w-4" /> Profil Saya
            </Button>
            <Button
              variant={activeTab === "orders" ? "secondary" : "ghost"}
              className="w-full justify-start gap-3"
              onClick={() => router.replace("/account?tab=orders")}
            >
              <Package className="h-4 w-4" /> Pesanan Saya
            </Button>
            <Button
              variant={activeTab === "addresses" ? "secondary" : "ghost"}
              className="w-full justify-start gap-3"
              onClick={() => router.replace("/account?tab=addresses")}
            >
              <MapPin className="h-4 w-4" /> Buku Alamat
            </Button>
            <div className="pt-4 mt-4 border-t">
              <Button
                variant="ghost"
                className="w-full justify-start gap-3 text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={handleLogout}
              >
                <LogOut className="h-4 w-4" /> Keluar
              </Button>
            </div>
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1">
          {activeTab === "addresses" && <AddressBookPanel />}

          {activeTab === "orders" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h1 className="text-2xl font-bold">Riwayat Pesanan</h1>
              </div>

              {/* Loading */}
              {loading && (
                <div className="flex items-center justify-center py-16">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              )}

              {/* Error */}
              {!loading && error && (
                <div className="text-center py-16 space-y-4">
                  <p className="text-muted-foreground">{error}</p>
                  <Button
                    variant="outline"
                    onClick={() => setOrdersRetryKey((k) => k + 1)}
                  >
                    Coba Lagi
                  </Button>
                </div>
              )}

              {/* Empty */}
              {!loading && !error && orders.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-4">
                  <PackageOpen className="h-16 w-16" />
                  <p className="text-lg">Belum ada pesanan</p>
                  <Button onClick={() => router.push("/products")}>
                    Mulai Belanja
                  </Button>
                </div>
              )}

              {/* Order List */}
              {!loading && !error && orders.length > 0 && (
                <div className="space-y-4">
                  {orders.map((order) => {
                    const statusLabel =
                      ORDER_STATUS_LABELS[order.status] ??
                      UNKNOWN_ORDER_STATUS_LABEL;
                    const statusTone = resolveOrderTone(order.status);
                    const firstItem = order.items[0];
                    const otherCount = order.items.length - 1;
                    const isMultiBranch =
                      Array.isArray(order.branches) &&
                      order.branches.length >= 2;

                    return (
                      <Card key={order.id} className="overflow-hidden">
                        <CardHeader className="bg-muted/30 py-3 px-6 flex flex-row items-center justify-between space-y-0">
                          <div className="flex items-center gap-4 text-sm">
                            <span className="font-semibold">
                              {formatDate(order.createdAt)}
                            </span>
                            <span className="text-muted-foreground font-mono text-xs">
                              {order.id.slice(0, 8)}...
                            </span>
                          </div>
                          <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
                        </CardHeader>
                        <CardContent className="p-6">
                          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                            {isMultiBranch ? (
                              <div className="w-full sm:flex-1 space-y-2">
                                {order.branches!.map((branch) => {
                                  const branchLabel =
                                    ORDER_STATUS_LABELS[branch.status] ??
                                    UNKNOWN_ORDER_STATUS_LABEL;
                                  const branchTone = branch.fulfillmentBlockedReason
                                    ? ("progress" as const)
                                    : resolveOrderTone(branch.status);
                                  return (
                                    <div
                                      key={branch.orderId}
                                      className="flex flex-wrap items-center justify-between gap-2 text-sm"
                                    >
                                      <span className="font-medium">
                                        {branch.branchName} · {branch.itemCount}{" "}
                                        barang
                                      </span>
                                      <StatusBadge tone={branchTone}>
                                        {branch.fulfillmentBlockedReason
                                          ? "Menunggu Verifikasi"
                                          : branchLabel}
                                      </StatusBadge>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="flex gap-4">
                                <div className="h-16 w-16 bg-muted rounded-md overflow-hidden flex items-center justify-center text-muted-foreground shrink-0">
                                  {firstItem?.imageUrl ? (
                                    <Image
                                      src={firstItem.imageUrl}
                                      alt={firstItem.productName}
                                      width={64}
                                      height={64}
                                      className="object-cover w-full h-full"
                                    />
                                  ) : (
                                    <Package className="h-6 w-6" />
                                  )}
                                </div>
                                <div>
                                  <h4 className="font-medium">
                                    {firstItem?.productName ?? "Produk"}
                                  </h4>
                                  {otherCount > 0 && (
                                    <p className="text-sm text-muted-foreground">
                                      + {otherCount} barang lainnya
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                            <div className="text-right shrink-0">
                              <p className="text-sm text-muted-foreground">
                                Total Belanja
                              </p>
                              <p className="font-bold text-lg">
                                {formatRupiah(order.total)}
                              </p>
                            </div>
                          </div>
                          <div className="flex justify-end gap-3 mt-6">
                            {order.status === "pending_payment" &&
                              order.snapRedirectUrl && (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    window.location.href =
                                      order.snapRedirectUrl!;
                                  }}
                                >
                                  Bayar Sekarang
                                </Button>
                              )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                router.push(`/account/orders/${order.id}`)
                              }
                            >
                              Lihat Detail
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === "profile" && (
            <Card>
              <CardHeader>
                <CardTitle>Profil Saya</CardTitle>
                <CardDescription>
                  Kelola informasi profil anda untuk mengontrol, melindungi dan
                  mengamankan akun.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {profileMessage && (
                  <div
                    className={`text-sm rounded-md px-3 py-2 border ${
                      profileMessage.type === "success"
                        ? getStatusToneClassName("success")
                        : getStatusToneClassName("error")
                    }`}
                  >
                    {profileMessage.text}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="text-sm font-medium">Nama Lengkap</div>
                    <Input
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-medium">Email</div>
                  <div className="flex gap-2">
                    <Input
                      defaultValue={user?.email ?? ""}
                      disabled
                      className="bg-muted"
                    />
                    <Button variant="outline" disabled>
                      Ubah
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-medium">Nomor Telepon</div>
                  <div className="flex gap-2">
                    <Input
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      disabled={!phoneEditable}
                      className={
                        phoneEditable
                          ? phoneError
                            ? "border-destructive focus-visible:ring-destructive"
                            : ""
                          : "bg-muted"
                      }
                      placeholder={phoneEditable ? "+628123456789" : ""}
                      aria-invalid={phoneEditable ? !!phoneError : undefined}
                      type="tel"
                    />
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (phoneEditable) {
                          setProfilePhone(user?.phone ?? "");
                        }
                        setPhoneEditable((v) => !v);
                      }}
                    >
                      {phoneEditable ? "Batal" : "Ubah"}
                    </Button>
                  </div>
                  {phoneEditable && (
                    <p className="text-xs text-muted-foreground">
                      Format: +62 diikuti 8–13 digit (contoh: +628123456789).
                    </p>
                  )}
                  {phoneEditable && phoneError && (
                    <p className="text-xs text-destructive">{phoneError}</p>
                  )}
                </div>
                <div className="flex justify-end mt-4">
                  <Button
                    onClick={handleSaveProfile}
                    disabled={savingProfile || !!phoneError}
                  >
                    {savingProfile ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : null}
                    Simpan Perubahan
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </main>
      </div>
    </div>
  );
}

export default function AccountPage() {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto px-4 py-8 text-muted-foreground">
          Memuat...
        </div>
      }
    >
      <AccountContent />
    </Suspense>
  );
}
