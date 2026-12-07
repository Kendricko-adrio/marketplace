"use client";
import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Package,
  ShoppingBag,
  Users,
  UserRoundSearch,
  Store,
  BarChart3,
  LayoutTemplate,
  FileText,
  Shield,
  ShieldQuestion,
  LogOut,
  Loader2,
  ChevronDown,
  PanelBottom,
  Bell,
  BadgeDollarSign,
  Percent,
  Menu,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Avatar,
  AvatarFallback,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/providers/auth-provider";
import { signOut } from "@/lib/auth-client";
import type { ModuleKey } from "@marketplace/db/src/rbac/catalog";

// Returns false during SSR and the first client render, then true.
// This is the React-recommended way to detect client-side mounting without
// a hydration mismatch or a set-state-in-effect lint error.
function useIsMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
}

type SidebarLink = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  /** Gating grant: policy-driven UI affordance only (server stays authoritative). */
  module?: ModuleKey;
};

type SidebarGroup = {
  label: string;
  links: SidebarLink[];
};

const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    label: "Operasional",
    links: [
      { href: "/admin/orders", label: "Pesanan", icon: ShoppingBag, module: "orders" },
      { href: "/admin/orders/reviews", label: "Review Jubelio", icon: ShieldQuestion, module: "orders" },
      { href: "/admin/notifications", label: "Notifikasi", icon: Bell, module: "notifications" },
      { href: "/admin/customers", label: "Customer", icon: UserRoundSearch, module: "customers" },
    ],
  },
  {
    label: "Katalog & Promo",
    links: [
      { href: "/admin/products", label: "Produk", icon: Package, module: "products" },
      { href: "/admin/products/harga", label: "Harga SKU", icon: BadgeDollarSign, module: "prices" },
      { href: "/admin/discounts", label: "Diskon", icon: Percent, module: "discounts" },
    ],
  },
  {
    label: "Konten Storefront",
    links: [
      { href: "/admin/homepage", label: "Homepage", icon: LayoutTemplate, module: "homepage" },
      { href: "/admin/pages", label: "Halaman", icon: FileText, module: "pages" },
      { href: "/admin/footer", label: "Footer", icon: PanelBottom, module: "footer" },
    ],
  },
  {
    label: "Analitik & Sistem",
    links: [
      { href: "/admin/analytics", label: "Analitik", icon: BarChart3, module: "analytics" },
      { href: "/admin/branches", label: "Cabang", icon: Store, module: "branches" },
      { href: "/admin/users", label: "Pengguna", icon: Users, module: "users" },
      { href: "/admin/roles", label: "Hak Akses", icon: Shield, module: "roles" },
    ],
  },
];

function matchActiveLink(pathname: string, links: SidebarLink[]): SidebarLink | undefined {
  return links
    .filter((link) => pathname === link.href || (link.href !== "/admin" && pathname.startsWith(`${link.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export function AdminTopBarContext() {
  const pathname = usePathname();
  const entries = SIDEBAR_GROUPS.flatMap((group) =>
    group.links.map((link) => ({ ...link, groupLabel: group.label }))
  );
  const matched = entries
    .filter(
      (entry) =>
        pathname === entry.href ||
        (entry.href !== "/admin" && pathname.startsWith(`${entry.href}/`))
    )
    .sort((a, b) => b.href.length - a.href.length)[0];

  return (
    <p className="text-sm font-medium text-foreground truncate">
      {matched ? `${matched.groupLabel} · ${matched.label}` : "Admin Dashboard"}
    </p>
  );
}

function AdminNavContent({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, hasPermission, permissionsLoading, branch, policy } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const mounted = useIsMounted();

  // Navigation is gated by the client policy mirror, never by Role names:
  // global modules (footer, roles) use their global view grant like every
  // other module. While the policy is loading, links render as a skeleton;
  // when the policy is unavailable/no-access, protected links disappear
  // (stale navigation never survives a failed refresh). Groups with zero
  // permitted links are hidden entirely.
  const visibleGroups = SIDEBAR_GROUPS.map((group) => ({
    label: group.label,
    links: group.links.filter((link) => {
      if (permissionsLoading) return true;
      if (!link.module) return false;
      return hasPermission(link.module, "view");
    }),
  })).filter((group) => group.links.length > 0);

  // Choose one most-specific visible route, with segment boundaries so
  // /orders/reviews does not also activate /orders (or match /reviews-extra).
  const activeHref = matchActiveLink(
    pathname,
    visibleGroups.flatMap((group) => group.links)
  )?.href;

  const handleLogout = async () => {
    setLoggingOut(true);
    // Clear the must-reset edge cookie first so the login page (which now
    // reads the session server-side) doesn't observe a stale reset flag if
    // the user re-authenticates as someone else within the 10-minute window.
    try {
      // Navigate inside fetchOptions.onSuccess (idiomatic Better Auth pattern)
      // rather than after `await signOut()`. The reactive `useSession()` state
      // is invalidated asynchronously (~10ms+) after signOut resolves, so
      // navigating before that invalidation can re-mount the login page and
      // let it observe stale session state — causing a redirect loop with the
      // server-side layout auth checks. A hard navigation (window.location)
      // also bypasses the Next.js Router Cache, which in production can hold a
      // cached "/admin -> /login" RSC redirect and make logout look broken.
      await signOut({
        fetchOptions: {
          onSuccess: () => {
            router.replace("/login");
            router.refresh();
          },
          onError: (ctx: { response: Response }) => {
            console.error("Logout failed:", ctx.response.status);
            setLoggingOut(false);
          },
        },
      });
    } catch (err) {
      console.error("Logout error:", err);
      setLoggingOut(false);
    }
  };

  // Until mounted, use stable placeholder values so SSR and the first client
  // render produce identical markup (avoids hydration mismatch).
  const initial = mounted ? (user?.name?.charAt(0) || "A").toUpperCase() : "A";
  const displayName = mounted ? user?.name || "Admin" : "Admin";
  // Role display comes from the Current Policy, not from legacy role strings.
  const roleLabel = mounted
    ? policy?.role.name ?? "Admin"
    : "Admin";
  const displayEmail = mounted ? user?.email || displayName : "";
  // Branch placement line: the server-pinned Home Branch from the policy.
  const branchLabel = mounted
    ? branch?.name ?? ""
    : "";

  return (
    <>
      <div className="p-6 text-xl font-bold text-foreground border-b shrink-0">
        Admin<span className="text-secondary dark:text-accent">Panel</span>
      </div>

      {/* The nav is the only scrollable region of the sidebar: with many
          modules (or a short viewport) the list scrolls instead of pushing
          the brand header and the account footer out of view. */}
      <nav aria-label="Navigasi admin" className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4">
        {visibleGroups.map((group) => (
          <div key={group.label} className="space-y-1">
            <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {group.label}
            </p>
            {group.links.map((link) => {
              const Icon = link.icon;
              const isActive = link.href === activeHref;

              return (
                <Button
                  key={link.href}
                  asChild
                  variant="ghost"
                  className={cn(
                    "w-full justify-start gap-3",
                    isActive
                      ? "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
                      : "hover:bg-muted hover:text-foreground",
                    permissionsLoading && link.module && "opacity-60"
                  )}
                >
                  <Link
                    href={link.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={onNavigate}
                  >
                    <Icon size={20} />
                    <span>{link.label}</span>
                  </Link>
                </Button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t shrink-0">
        {mounted ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex items-center gap-3 w-full text-left hover:bg-accent rounded-md p-2 transition-colors">
                <Avatar className="h-10 w-10">
                  <AvatarFallback className="bg-primary text-primary-foreground font-bold">
                    {initial}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">
                    {displayName}
                  </div>
                  <div className="text-xs truncate">{roleLabel}</div>
                  {branchLabel && (
                    <div className="text-xs truncate text-muted-foreground">
                      {branchLabel}
                    </div>
                  )}
                </div>
                <ChevronDown className="h-4 w-4 shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="truncate">
                {displayEmail || displayName}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive cursor-pointer"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <LogOut className="mr-2 h-4 w-4" />
                )}
                <span>Keluar</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="flex items-center gap-3 p-2">
            <Avatar className="h-10 w-10">
              <AvatarFallback className="bg-primary text-primary-foreground font-bold">
                {initial}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-foreground truncate">
                {displayName}
              </div>
              <div className="text-xs truncate">{roleLabel}</div>
              {branchLabel && (
                <div className="text-xs truncate text-muted-foreground">
                  {branchLabel}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default function AdminSidebar() {
  return (
    <aside className="hidden md:flex md:w-64 md:shrink-0 md:h-full bg-card text-muted-foreground flex-col border-r">
      <AdminNavContent />
    </aside>
  );
}

export function AdminMobileNavTrigger() {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="md:hidden shrink-0"
          aria-label="Buka menu navigasi"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 p-0 flex flex-col bg-card text-muted-foreground">
        <SheetTitle className="sr-only">Menu navigasi admin</SheetTitle>
        <SheetDescription className="sr-only">
          Daftar modul administrasi dan menu akun admin.
        </SheetDescription>
        <AdminNavContent onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
