"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, ShoppingCart } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { buildLoadMoreProductsUrl } from "@/lib/infinite-products";
import type { ProductQuery } from "@/lib/product-filters";
import Link from "next/link";

export interface Product {
  id: string;
  name: string;
  slug: string;
  price: string;
  /** Source (Jubelio base) price of the SAME variant; present even on fallback. */
  sourcePrice?: string | null;
  /** True only when this variant's Markdown is effective (target < source). */
  markdownActive?: boolean;
  /** Legacy group RRP — no longer used for the card strikethrough. */
  basePrice: string;
  image: string | null;
  collection: string | null;
  gender: string | null;
  /** True bila minimal satu cabang aktif/mapped memiliki sellable > 0. */
  hasStock: boolean;
  /** Last-known availability only; checkout always confirms live. */
  lastKnownInStock?: boolean;
  /** Ketersediaan size informatif untuk kartu katalog. */
  sizeAvailability?: Array<{ size: string; available: boolean }>;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface ProductsResponse {
  success: boolean;
  data: Product[];
  pagination: Pagination;
}

interface InfiniteProductGridProps {
  initialProducts: Product[];
  initialPagination: Pagination;
  /** Active URL filters — used to build the "load more" request. */
  searchParams: ProductQuery;
  /** Judul halaman katalog yang ditampilkan sejajar dengan counter live. */
  heading?: string;
  /** Slot chip filter aktif yang dirender di atas grid (termasuk saat kosong). */
  activeFilters?: ReactNode;
}

const PAGE_SIZE = 20;

export default function InfiniteProductGrid({
  initialProducts,
  initialPagination,
  searchParams,
  heading = "Semua Produk",
  activeFilters,
}: InfiniteProductGridProps) {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [page, setPage] = useState<number>(initialPagination.page);
  const [total, setTotal] = useState<number>(initialPagination.total);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(
    initialPagination.page < initialPagination.totalPages
  );

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  // Latest mutable refs so the IntersectionObserver callback reads current
  // state without being re-attached on every state change.
  const loadingRef = useRef(loading);
  const hasMoreRef = useRef(hasMore);
  const pageRef = useRef(page);
  const loadErrorRef = useRef(loadError);
  loadingRef.current = loading;
  hasMoreRef.current = hasMore;
  pageRef.current = page;
  loadErrorRef.current = loadError;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || !hasMoreRef.current) return;

    const nextPage = pageRef.current + 1;
    const url = buildLoadMoreProductsUrl(searchParams, nextPage, PAGE_SIZE);
    const requestId = ++requestSeqRef.current;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!isMountedRef.current || requestId !== requestSeqRef.current) {
        return;
      }
      if (!res.ok) {
        setLoadError("Gagal memuat produk berikutnya.");
        return;
      }
      const data: ProductsResponse = await res.json();
      if (!isMountedRef.current || requestId !== requestSeqRef.current) {
        return;
      }
      if (data.success && Array.isArray(data.data)) {
        setProducts((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const appended = data.data.filter((item) => !existingIds.has(item.id));
          return [...prev, ...appended];
        });
        setPage(data.pagination.page);
        setTotal(data.pagination.total);
        setHasMore(data.pagination.page < data.pagination.totalPages);
      } else {
        setLoadError("Gagal memuat produk berikutnya.");
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        !isMountedRef.current ||
        requestId !== requestSeqRef.current
      ) {
        return;
      }
      console.error("Error loading more products:", error);
      setLoadError("Gagal memuat produk berikutnya.");
    } finally {
      if (isMountedRef.current && requestId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [searchParams]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0]?.isIntersecting &&
          hasMoreRef.current &&
          !loadingRef.current &&
          !loadErrorRef.current
        ) {
          loadMore();
        }
      },
      { rootMargin: "300px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore]);

  const headerBlock = (
    <div className="mb-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b min-w-0">
      <h1
        id="catalog-results-title"
        tabIndex={-1}
        className="min-w-0 rounded-sm text-2xl font-bold break-words [overflow-wrap:anywhere] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {heading}
      </h1>
      <div className="flex items-center gap-4 w-full sm:w-auto sm:shrink-0">
        <span className="text-muted-foreground whitespace-nowrap">
          Menampilkan {products.length} dari {total} produk
        </span>
      </div>
    </div>
  );

  if (products.length === 0) {
    return (
      <div className="min-w-0">
        {headerBlock}
        {activeFilters}
        <div className="text-center py-16">
          <p className="text-muted-foreground text-lg">
            Tidak ada produk yang ditemukan.
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/products">Lihat Semua Produk</Link>
          </Button>
        </div>
      </div>
    );
  }

  const rawBranch = Array.isArray(searchParams.branch)
    ? searchParams.branch[0]
    : searchParams.branch;
  const activeBranchId =
    typeof rawBranch === "string" ? rawBranch.trim() || undefined : undefined;

  return (
    <div className="min-w-0">
      {headerBlock}
      {activeFilters}
      <div
        data-testid="product-grid"
        className="grid grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3 lg:gap-4"
      >
        {products.map((product) => {
          const price = parseFloat(product.price || product.basePrice);
          // Only an ACTIVE Markdown shows a strikethrough, and the original is
          // the same variant's source price — never the group RRP.
          const sourcePrice = product.sourcePrice
            ? parseFloat(product.sourcePrice)
            : undefined;
          const originalPrice =
            product.markdownActive && sourcePrice && sourcePrice > price
              ? sourcePrice
              : undefined;
          return (
            <ProductCard
              key={product.id}
              slug={product.slug}
              title={product.name}
              price={price}
              originalPrice={originalPrice}
              image={product.image || ""}
              gender={product.gender ?? undefined}
              collection={product.collection ?? undefined}
              outOfStock={!product.hasStock}
              sizeAvailability={product.sizeAvailability}
              branchId={activeBranchId}
              variant="compact"
            />
          );
        })}
      </div>

      {/* Sentinel + footer states */}
      <div ref={sentinelRef} className="mt-10 min-h-[1px]" />

      {loading && (
        <div className="mt-8 flex items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Memuat lebih banyak produk...</span>
        </div>
      )}

      {loadError && !loading && (
        <div
          role="alert"
          className="mt-8 flex flex-col items-center justify-center gap-3 text-center"
        >
          <p className="text-sm text-destructive">{loadError}</p>
          <Button variant="outline" onClick={loadMore}>
            Coba muat lagi
          </Button>
        </div>
      )}

      {!hasMore && !loading && products.length > 0 && (
        <div className="mt-8 flex items-center justify-center gap-2 text-muted-foreground text-sm">
          <ShoppingCart className="h-4 w-4" />
          <span>
            Semua {products.length} dari {total} produk telah ditampilkan
          </span>
        </div>
      )}
    </div>
  );
}