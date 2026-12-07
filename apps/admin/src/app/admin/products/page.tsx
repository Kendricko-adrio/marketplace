"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/status-badge";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { toStoreUrl } from "@/lib/store-url";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminSearchInput } from "@/components/admin/patterns/AdminSearchInput";
import { AdminPagination } from "@/components/admin/patterns/AdminPagination";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminLoadingState,
} from "@/components/admin/patterns/AdminStateFeedback";

interface Product {
  id: string;
  name: string;
  slug: string;
  basePrice: string;
  status: string;
  variants: { id: string; price: string; isDefault: boolean }[];
  variantCount: number;
  totalStock: number;
  totalReserved: number;
  totalAvailable: number;
  categories: string[];
  images?: { url: string }[];
}

export default function AdminProductsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <ProductsList />
    </Suspense>
  );
}

function ProductsList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlSearch = searchParams.get("search") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState(urlSearch);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState<number | undefined>(undefined);

  useEffect(() => {
    setSearchTerm(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (trimmed === urlSearch) return;
    const handle = setTimeout(() => {
      const next = new URLSearchParams(searchParams.toString());
      if (trimmed) next.set("search", trimmed);
      else next.delete("search");
      next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `/admin/products?${qs}` : "/admin/products", {
        scroll: false,
      });
    }, 300);
    return () => clearTimeout(handle);
  }, [searchTerm, urlSearch, searchParams, router]);

  const setPageInUrl = (nextPage: number) => {
    const next = new URLSearchParams(searchParams.toString());
    if (nextPage > 1) next.set("page", String(nextPage));
    else next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `/admin/products?${qs}` : "/admin/products", {
      scroll: false,
    });
  };

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "10",
      });
      if (urlSearch) params.set("search", urlSearch);
      const res = await fetch(`/api/admin/products?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Gagal memuat daftar produk.");
      }
      setProducts(data.data);
      setTotalPages(Math.max(1, data.pagination.totalPages));
      setTotal(
        typeof data.pagination.total === "number"
          ? data.pagination.total
          : undefined,
      );
    } catch {
      setProducts([]);
      setError("Gagal memuat daftar produk.");
    } finally {
      setLoading(false);
    }
  }, [page, urlSearch]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Produk"
        description="Katalog disinkronkan dari Jubelio (source of truth). Buka detail untuk menyinkronkan ulang sebuah produk."
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Daftar Produk</CardTitle>
          <CardDescription>
            Kelola katalog produk, harga, dan stok inventaris Anda.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-4">
            <AdminSearchInput
              value={searchTerm}
              onChange={setSearchTerm}
              onClear={() => setSearchTerm("")}
              placeholder="Cari nama produk..."
              ariaLabel="Cari nama produk"
              className="max-w-sm flex-1"
            />
          </div>

          {loading ? (
            <AdminLoadingState label="Memuat produk..." />
          ) : error ? (
            <AdminErrorBanner
              message={error}
              onRetry={() => void fetchProducts()}
            />
          ) : products.length === 0 ? (
            <AdminEmptyState
              isFiltered={Boolean(urlSearch)}
              emptyMessage="Belum ada produk."
              filteredMessage={`Tidak ada produk yang cocok dengan pencarian "${urlSearch}".`}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Produk</TableHead>
                    <TableHead>Kategori</TableHead>
                    <TableHead className="text-right">Harga</TableHead>
                    <TableHead className="text-center">Varian</TableHead>
                    <TableHead className="text-right">Stok</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => (
                    <TableRow key={product.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/admin/products/${product.id}`}
                          className="font-medium hover:underline"
                        >
                          {product.name}
                        </Link>
                      </TableCell>
                      <TableCell>
                        {product.categories.length > 0
                          ? product.categories.join(", ")
                          : "-"}
                      </TableCell>
                      <TableCell className="text-right">
                        Rp{" "}
                        {parseFloat(product.basePrice).toLocaleString("id-ID")}
                      </TableCell>
                      <TableCell className="text-center">
                        {product.variantCount}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="font-medium">
                          {product.totalAvailable}
                        </div>
                        {product.totalReserved > 0 && (
                          <div className="text-xs text-muted-foreground">
                            {product.totalReserved} dipesan
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <StatusBadge
                          tone={getStatusTone("product", product.status)}
                          className="capitalize"
                        >
                          {product.status}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/admin/products/${product.id}`}>
                              Detail
                            </Link>
                          </Button>
                          <Button
                            asChild
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                          >
                            <a
                              href={toStoreUrl(`/products/${product.slug}`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Buka ${product.name} di toko (tab baru)`}
                            >
                              <ExternalLink
                                className="h-3.5 w-3.5"
                                aria-hidden
                              />
                            </a>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <AdminPagination
            page={page}
            totalPages={totalPages}
            total={total}
            itemLabel="produk"
            disabled={loading}
            onPageChange={setPageInUrl}
          />
        </CardContent>
      </Card>
    </div>
  );
}
