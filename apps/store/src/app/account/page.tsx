"use client";
import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  User,
  Package,
  MapPin,
  LogOut,
  Loader2,
  PackageOpen,
} from "lucide-react";
import { AddressBookPanel } from "@/components/account/AddressBookPanel";
import {
  OrderHistoryCard,
  type OrderHistoryEntry,
} from "@/components/orders/OrderHistoryCard";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useSession, authClient, signOut } from "@/lib/auth-client";
import type { User as AuthUser } from "@/lib/auth";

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
  const [orders, setOrders] = useState<OrderHistoryEntry[]>([]);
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
  // Guard mounted: cookie cache session hanya terisi di client, jadi render SSR
  // dan pass hydration pertama harus identik agar nol React hydration
  // mismatch pada identitas user (AvatarFallback, nama, email).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  // Identitas kartu sidebar hanya memakai data user setelah mounted; sebelum
  // itu tampil `??` / "Memuat..." / "" — sama persis dengan hasil SSR.
  const displayUser = mounted ? user : undefined;
  const initials = displayUser?.name
    ? displayUser.name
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
                  <AvatarImage src={displayUser?.image ?? ""} />
                  <AvatarFallback className="text-2xl font-bold bg-primary text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </div>
              <h2 className="font-bold text-lg">
                {displayUser?.name ?? "Memuat..."}
              </h2>
              <p className="text-sm text-muted-foreground">
                {displayUser?.email ?? ""}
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
                <div className="space-y-4" role="status" aria-live="polite">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    <span className="text-sm font-medium">
                      Memuat riwayat pesanan…
                    </span>
                  </div>
                  <div className="animate-pulse space-y-4" aria-hidden>
                    {[0, 1].map((idx) => (
                      <Card key={idx} className="overflow-hidden">
                        <div className="border-b px-5 py-3 flex items-center justify-between">
                          <div className="h-4 w-44 rounded bg-border" />
                          <div className="h-5 w-28 rounded-full bg-border" />
                        </div>
                        <div className="p-5 space-y-4">
                          <div className="h-4 w-48 rounded bg-border" />
                          <div className="flex gap-3">
                            <div className="h-14 w-14 rounded-md bg-border shrink-0" />
                            <div className="flex-1 space-y-2">
                              <div className="h-4 w-2/3 rounded bg-border" />
                              <div className="h-3 w-1/3 rounded bg-border" />
                            </div>
                          </div>
                        </div>
                        <div className="border-t px-5 py-3.5 flex items-center justify-between">
                          <div className="space-y-1.5">
                            <div className="h-3 w-28 rounded bg-border" />
                            <div className="h-5 w-32 rounded bg-border" />
                          </div>
                          <div className="h-8 w-24 rounded-md bg-border" />
                        </div>
                      </Card>
                    ))}
                  </div>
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
                  {orders.map((order) => (
                    <OrderHistoryCard
                      key={order.id}
                      order={order}
                      onViewDetail={(orderId) =>
                        router.push(`/account/orders/${orderId}`)
                      }
                      onPayNow={(redirectUrl) => {
                        window.location.href = redirectUrl;
                      }}
                    />
                  ))}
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
