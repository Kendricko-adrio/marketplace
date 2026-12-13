"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildProductsQuery,
  type ProductFilterState,
} from "@/lib/product-filters";

export interface ActiveProductFiltersProps {
  filters: ProductFilterState;
  labels: Partial<Record<"category" | "brand" | "branch", string>>;
}

interface FilterChipItem {
  key: string;
  label: string;
  removeLabel: string;
  nextFilters: ProductFilterState;
}

const idrFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

function formatPriceLabel(raw: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num) || raw.trim() === "") return raw;
  return idrFormatter.format(num);
}

function getSortLabel(sortBy: string, sortOrder: string): string | null {
  if (sortBy === "price" && sortOrder === "asc") return "Harga Termurah";
  if (sortBy === "price" && sortOrder === "desc") return "Harga Termahal";
  return null;
}

function hasAnyActiveFilter(filters: ProductFilterState): boolean {
  return Boolean(
    filters.search ||
      filters.category ||
      filters.brand ||
      filters.branch ||
      filters.sizes.length > 0 ||
      filters.hasDiscount ||
      filters.minPrice ||
      filters.maxPrice ||
      getSortLabel(filters.sortBy, filters.sortOrder)
  );
}

export default function ActiveProductFilters({
  filters,
  labels,
}: ActiveProductFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const chips: FilterChipItem[] = [];

  if (filters.search) {
    chips.push({
      key: "search",
      label: `Cari: "${filters.search}"`,
      removeLabel: `Hapus pencarian ${filters.search}`,
      nextFilters: { ...filters, search: "" },
    });
  }

  if (filters.category) {
    const categoryName = labels.category || filters.category;
    chips.push({
      key: "category",
      label: `Kategori: ${categoryName}`,
      removeLabel: `Hapus kategori ${categoryName}`,
      nextFilters: { ...filters, category: "" },
    });
  }

  if (filters.brand) {
    const brandName = labels.brand || filters.brand;
    chips.push({
      key: "brand",
      label: `Brand: ${brandName}`,
      removeLabel: `Hapus brand ${brandName}`,
      nextFilters: { ...filters, brand: "" },
    });
  }

  if (filters.branch) {
    const branchName = labels.branch || "Cabang tidak ditemukan";
    chips.push({
      key: "branch",
      label: `Cabang: ${branchName}`,
      removeLabel: `Hapus cabang ${branchName}`,
      nextFilters: { ...filters, branch: "" },
    });
  }

  for (const size of filters.sizes) {
    chips.push({
      key: `size:${size}`,
      label: `Size: ${size}`,
      removeLabel: `Hapus size ${size}`,
      nextFilters: {
        ...filters,
        sizes: filters.sizes.filter((s) => s !== size),
      },
    });
  }

  if (filters.hasDiscount) {
    chips.push({
      key: "hasDiscount",
      label: "Hanya Produk Diskon",
      removeLabel: "Hapus filter Hanya Produk Diskon",
      nextFilters: { ...filters, hasDiscount: false },
    });
  }

  if (filters.minPrice) {
    const formatted = formatPriceLabel(filters.minPrice);
    chips.push({
      key: "minPrice",
      label: `Harga min: ${formatted}`,
      removeLabel: `Hapus harga minimum ${formatted}`,
      nextFilters: { ...filters, minPrice: "" },
    });
  }

  if (filters.maxPrice) {
    const formatted = formatPriceLabel(filters.maxPrice);
    chips.push({
      key: "maxPrice",
      label: `Harga maks: ${formatted}`,
      removeLabel: `Hapus harga maksimum ${formatted}`,
      nextFilters: { ...filters, maxPrice: "" },
    });
  }

  const sortLabel = getSortLabel(filters.sortBy, filters.sortOrder);
  if (sortLabel) {
    chips.push({
      key: "sort",
      label: `Urutan: ${sortLabel}`,
      removeLabel: `Hapus urutan ${sortLabel}`,
      nextFilters: {
        ...filters,
        sortBy: "createdAt",
        sortOrder: "desc",
      },
    });
  }

  if (chips.length === 0) {
    return null;
  }

  const navigateWithFilters = (nextFilters: ProductFilterState) => {
    const targetUrl = hasAnyActiveFilter(nextFilters)
      ? `/products?${buildProductsQuery(nextFilters)}`
      : "/products";
    startTransition(() => {
      router.push(targetUrl);
    });
  };

  const resetAllFilters = () => {
    startTransition(() => {
      router.push("/products");
    });
  };

  return (
    <div
      data-testid="active-product-filters"
      role="region"
      aria-label="Filter aktif"
      className="mb-4 flex flex-wrap items-center gap-2"
    >
      {chips.map((chip) => (
        <Button
          key={chip.key}
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          aria-label={chip.removeLabel}
          onClick={() => navigateWithFilters(chip.nextFilters)}
          className="h-auto min-h-8 max-w-full whitespace-normal rounded-full border-border bg-card px-3 py-1 text-left text-xs font-medium text-foreground hover:bg-accent/15 hover:text-foreground"
        >
          <span className="break-words [overflow-wrap:anywhere]">
            {chip.label}
          </span>
          <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Button>
      ))}
      <Button
        type="button"
        variant="link"
        size="sm"
        disabled={isPending}
        onClick={resetAllFilters}
        className="h-8 px-2 text-xs font-medium text-secondary underline dark:text-foreground"
      >
        Reset Filter
      </Button>
    </div>
  );
}
