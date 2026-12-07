"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import { AdminPagination } from "@/components/admin/patterns/AdminPagination";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";
import {
  formatCustomerDate,
  getCustomerInitials,
} from "@/lib/customer-display";
import type { CustomerListItem } from "@/lib/customers";
import { getGenderLabel } from "@/lib/admin-labels";

export function CustomerTable() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get("search") ?? "";
  const urlPage = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);

  const [search, setSearch] = useState(urlSearch);
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [pagination, setPagination] = useState({
    page: urlPage,
    totalPages: 1,
    total: undefined as number | undefined,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const requestVersion = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSearch(urlSearch);
  }, [urlSearch]);

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  function syncUrl(nextSearch: string, nextPage: number) {
    const next = new URLSearchParams(searchParams.toString());
    if (nextSearch) next.set("search", nextSearch);
    else next.delete("search");
    if (nextPage > 1) next.set("page", String(nextPage));
    else next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `/admin/customers?${qs}` : "/admin/customers", {
      scroll: false,
    });
  }

  useEffect(() => {
    const version = ++requestVersion.current;
    let active = true;
    const isCurrent = () => active && version === requestVersion.current;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    const params = new URLSearchParams({
      page: String(urlPage),
      limit: "10",
    });
    if (urlSearch) params.set("search", urlSearch);

    async function loadCustomers() {
      try {
        const response = await fetch(`/api/admin/customers?${params}`, {
          signal: controller.signal,
        });
        if (!isCurrent()) return;
        if (response.status === 401 || response.status === 403) {
          setCustomers([]);
          window.location.reload();
          return;
        }
        if (!response.ok) throw new Error("Customer list unavailable");
        const result = await response.json();
        if (!isCurrent()) return;
        if (!result.success) throw new Error("Customer list unavailable");
        setCustomers(result.data);
        setPagination({
          page: result.pagination.page,
          totalPages: result.pagination.totalPages,
          total:
            typeof result.pagination.total === "number"
              ? result.pagination.total
              : undefined,
        });
      } catch {
        if (isCurrent()) setError(true);
      } finally {
        if (isCurrent()) setLoading(false);
      }
    }
    void loadCustomers();
    return () => {
      active = false;
      controller.abort();
    };
  }, [urlPage, urlSearch, retry]);

  function searchCustomers(value: string) {
    setSearch(value);
    ++requestVersion.current;
    setLoading(true);
    setError(false);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      syncUrl(value.trim(), 1);
    }, 300);
  }

  function changePage(page: number) {
    setLoading(true);
    syncUrl(urlSearch, page);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <AdminSearchInput
          value={search}
          onChange={searchCustomers}
          onClear={() => {
            if (searchTimer.current) clearTimeout(searchTimer.current);
            syncUrl("", 1);
          }}
          placeholder="Cari nama/email/telepon..."
          ariaLabel="Cari customer berdasarkan nama, email, atau telepon"
          className="max-w-sm flex-1"
        />
      </div>

      <div aria-busy={loading}>
        {loading ? (
          <AdminLoadingState label="Memuat customer..." />
        ) : error ? (
          <AdminErrorBanner
            message="Gagal memuat customer."
            onRetry={() => setRetry((value) => value + 1)}
          />
        ) : customers.length === 0 ? (
          <AdminEmptyState
            isFiltered={Boolean(urlSearch)}
            emptyMessage="Belum ada customer."
            filteredMessage="Tidak ada customer yang cocok dengan pencarian ini."
          />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[220px]">Nama</TableHead>
                  <TableHead className="min-w-[210px]">Email</TableHead>
                  <TableHead className="min-w-[145px]">Telepon</TableHead>
                  <TableHead className="min-w-[125px]">Tanggal lahir</TableHead>
                  <TableHead>Gender</TableHead>
                  <TableHead>Onboarding</TableHead>
                  <TableHead className="min-w-[150px]">Dibuat</TableHead>
                  <TableHead className="min-w-[150px]">Diperbarui</TableHead>
                  <TableHead className="text-center">Pesanan</TableHead>
                  <TableHead className="w-[90px] text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.map((customer) => (
                  <TableRow key={customer.id} className="group">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-9 w-9 border">
                          <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                            {getCustomerInitials(customer.name)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-medium text-foreground">
                          {customer.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {customer.email}
                    </TableCell>
                    <TableCell>{customer.phone || "—"}</TableCell>
                    <TableCell>
                      {formatCustomerDate(customer.birthDate, "date")}
                    </TableCell>
                    <TableCell>{getGenderLabel(customer.gender)}</TableCell>
                    <TableCell>
                      <StatusBadge
                        tone={getStatusTone(
                          "onboarding",
                          customer.onboardingCompleted ? "completed" : "pending",
                        )}
                      >
                        {customer.onboardingCompleted
                          ? "Selesai"
                          : "Belum selesai"}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatCustomerDate(customer.createdAt)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatCustomerDate(customer.updatedAt)}
                    </TableCell>
                    <TableCell className="text-center font-medium">
                      {customer.orderCount}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="outline" size="sm">
                        <Link
                          href={`/admin/customers/${customer.id}`}
                          aria-label={`Lihat detail ${customer.name}`}
                        >
                          Detail
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <AdminPagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        total={pagination.total}
        itemLabel="customer"
        disabled={loading || error}
        onPageChange={changePage}
      />
    </div>
  );
}
