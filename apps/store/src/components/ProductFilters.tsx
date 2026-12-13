"use client";

import {
  useState,
  useEffect,
  useMemo,
  useRef,
  useTransition,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  usePathname,
  useRouter,
  useSearchParams,
  type ReadonlyURLSearchParams,
} from "next/navigation";
import {
  ChevronDown,
  ChevronsUpDown,
  Home,
  Loader2,
  MapPin,
  ShoppingBag,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import ProductSizeFilter from "@/components/ProductSizeFilter";
import {
  buildProductsQuery,
  parseProductFilters,
  type ProductFilterState,
} from "@/lib/product-filters";
import { cn } from "@/lib/utils";

interface Option {
  id: string;
  name: string;
  slug: string;
}

export interface ProductFiltersProps {
  onApplied: () => void;
  onNavigate?: () => void;
}

const selectClass =
  "flex h-10 w-full rounded-md border border-input bg-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function readInitialDraft(
  pathname: string,
  searchParams: ReadonlyURLSearchParams
): ProductFilterState {
  if (pathname !== "/products") {
    return parseProductFilters({});
  }
  return parseProductFilters({
    search: searchParams.get("search") ?? undefined,
    category: searchParams.get("category") ?? undefined,
    brand: searchParams.get("brand") ?? undefined,
    branch: searchParams.get("branch") ?? undefined,
    size: searchParams.getAll("size"),
    hasDiscount: searchParams.get("hasDiscount") ?? undefined,
    minPrice: searchParams.get("minPrice") ?? undefined,
    maxPrice: searchParams.get("maxPrice") ?? undefined,
    sortBy: searchParams.get("sortBy") ?? undefined,
    sortOrder: searchParams.get("sortOrder") ?? undefined,
  });
}

export default function ProductFilters({
  onApplied,
  onNavigate,
}: ProductFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [initialDraft] = useState<ProductFilterState>(() =>
    readInitialDraft(pathname, searchParams)
  );

  // Reference options
  const [categories, setCategories] = useState<Option[]>([]);
  const [brands, setBrands] = useState<Option[]>([]);
  const [branches, setBranches] = useState<Option[]>([]);
  const [isRefsLoading, setIsRefsLoading] = useState(true);
  const [refsError, setRefsError] = useState<string | null>(null);
  const [refsRetryCount, setRefsRetryCount] = useState(0);

  // Draft filter state
  const [searchQuery, setSearchQuery] = useState(initialDraft.search);
  const [selectedCategory, setSelectedCategory] = useState(
    initialDraft.category
  );
  const [selectedBrand, setSelectedBrand] = useState(initialDraft.brand);
  const [selectedBranch, setSelectedBranch] = useState(initialDraft.branch);
  const [selectedSizes, setSelectedSizes] = useState<string[]>(
    initialDraft.sizes
  );
  const [hasDiscount, setHasDiscount] = useState(initialDraft.hasDiscount);
  const [minPrice, setMinPrice] = useState(initialDraft.minPrice);
  const [maxPrice, setMaxPrice] = useState(initialDraft.maxPrice);
  const [sortBy, setSortBy] = useState(initialDraft.sortBy);
  const [sortOrder, setSortOrder] = useState(initialDraft.sortOrder);

  // Category combobox state
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState("");

  // Dynamic size options state
  const [sizeOptions, setSizeOptions] = useState<string[]>([]);
  const [isSizesLoading, setIsSizesLoading] = useState(true);
  const [sizesError, setSizesError] = useState<string | null>(null);
  const [prunedNotice, setPrunedNotice] = useState<string | null>(null);
  const [sizesRetryCount, setSizesRetryCount] = useState(0);

  // Advanced filters disclosure
  const [advancedOpen, setAdvancedOpen] = useState(
    Boolean(
      initialDraft.minPrice ||
        initialDraft.maxPrice ||
        initialDraft.sortBy !== "createdAt" ||
        initialDraft.sortOrder !== "desc"
    )
  );

  // Validation and submission state
  const [priceError, setPriceError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPending, startTransition] = useTransition();

  const minPriceRef = useRef<HTMLInputElement | null>(null);
  const maxPriceRef = useRef<HTMLInputElement | null>(null);
  const selectedSizesRef = useRef<string[]>(selectedSizes);
  const sizeRequestSeqRef = useRef(0);
  const hasFetchedSizesOnceRef = useRef(false);
  const lastSizesRetryCountRef = useRef(0);

  useEffect(() => {
    selectedSizesRef.current = selectedSizes;
  }, [selectedSizes]);

  // Fetch reference options (categories, brands, branches) when panel mounts
  useEffect(() => {
    let ignored = false;
    const controller = new AbortController();

    async function fetchReferenceOptions() {
      setIsRefsLoading(true);
      setRefsError(null);
      try {
        const [categoriesRes, brandsRes, branchesRes] = await Promise.all([
          fetch("/api/categories", { signal: controller.signal }),
          fetch("/api/brands", { signal: controller.signal }),
          fetch("/api/branches", { signal: controller.signal }),
        ]);

        if (!categoriesRes.ok || !brandsRes.ok || !branchesRes.ok) {
          throw new Error("Reference fetch failed");
        }

        const [cats, brs, brn] = await Promise.all([
          categoriesRes.json(),
          brandsRes.json(),
          branchesRes.json(),
        ]);

        if (ignored) return;
        if (!cats.success || !brs.success || !brn.success) {
          throw new Error("Reference payload invalid");
        }

        setCategories(Array.isArray(cats.data) ? cats.data : []);
        setBrands(Array.isArray(brs.data) ? brs.data : []);
        setBranches(
          Array.isArray(brn.data)
            ? brn.data.map((b: { id: string; name: string }) => ({
                id: b.id,
                name: b.name,
                slug: b.id,
              }))
            : []
        );
      } catch (error) {
        if (ignored || (error instanceof Error && error.name === "AbortError")) {
          return;
        }
        setRefsError("Gagal memuat pilihan filter.");
      } finally {
        if (!ignored) {
          setIsRefsLoading(false);
        }
      }
    }

    fetchReferenceOptions();

    return () => {
      ignored = true;
      controller.abort();
    };
  }, [refsRetryCount]);

  // Fetch available size options scoped to category, brand, branch
  useEffect(() => {
    let ignored = false;
    const controller = new AbortController();
    const seq = ++sizeRequestSeqRef.current;

    setIsSizesLoading(true);
    setSizesError(null);

    const isRetry = sizesRetryCount !== lastSizesRetryCountRef.current;
    lastSizesRetryCountRef.current = sizesRetryCount;
    const isImmediate = !hasFetchedSizesOnceRef.current || isRetry;
    const delayMs = isImmediate ? 0 : 150;

    const runFetch = async () => {
      hasFetchedSizesOnceRef.current = true;
      try {
        const params = new URLSearchParams();
        if (selectedCategory) params.set("category", selectedCategory);
        if (selectedBrand) params.set("brand", selectedBrand);
        if (selectedBranch) params.set("branch", selectedBranch);

        const queryString = params.toString();
        const url = queryString
          ? `/api/products/sizes?${queryString}`
          : "/api/products/sizes";

        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const payload = await response.json();

        if (ignored || seq !== sizeRequestSeqRef.current) return;
        if (!payload.success || !Array.isArray(payload.data) ||
            !payload.data.every((label: unknown) => typeof label === "string")) {
          throw new Error("Invalid size options payload");
        }

        const nextOptions: string[] = payload.data;
        setSizeOptions(nextOptions);
        setSizesError(null);

        const currentSelected = selectedSizesRef.current;
        if (currentSelected.length > 0) {
          const availableSet = new Set(nextOptions);
          const kept = currentSelected.filter((size) => availableSet.has(size));
          const removed = currentSelected.filter(
            (size) => !availableSet.has(size)
          );

          if (removed.length > 0) {
            setSelectedSizes(kept);
            const baseMessage = `Size ${removed.join(", ")} tidak tersedia untuk filter ini dan telah dihapus.`;
            setPrunedNotice(
              kept.length === 0
                ? `${baseMessage} Hasil tidak lagi dibatasi size.`
                : baseMessage
            );
          }
        }
      } catch (error) {
        if (
          ignored ||
          seq !== sizeRequestSeqRef.current ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        // Keep existing selectedSizes and sizeOptions on failure
        setSizesError("Gagal memuat size.");
      } finally {
        if (!ignored && seq === sizeRequestSeqRef.current) {
          setIsSizesLoading(false);
        }
      }
    };

    // Jadwalkan juga pemuatan pertama agar cleanup Strict Mode bisa membatalkannya.
    const timerId = window.setTimeout(runFetch, delayMs);

    return () => {
      ignored = true;
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [selectedCategory, selectedBrand, selectedBranch, sizesRetryCount]);

  // Close panel after navigation transition finishes
  useEffect(() => {
    if (isSubmitting && !isPending) {
      setIsSubmitting(false);
      onApplied();
    }
  }, [isSubmitting, isPending, onApplied]);

  const filteredCategories = useMemo(() => {
    const query = categorySearch.trim().toLowerCase();
    if (!query) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(query));
  }, [categories, categorySearch]);

  const selectedCategoryName = useMemo(() => {
    if (!selectedCategory) return "Semua kategori";
    return (
      categories.find((c) => c.slug === selectedCategory)?.name ??
      "Semua kategori"
    );
  }, [categories, selectedCategory]);

  const hasUnvalidatedSizes =
    selectedSizes.length > 0 && (isSizesLoading || sizesError !== null);
  const isApplying = isSubmitting || isPending;
  const isSubmitDisabled = isApplying || hasUnvalidatedSizes;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitDisabled) return;

    const minVal = minPrice.trim() === "" ? null : Number(minPrice);
    const maxVal = maxPrice.trim() === "" ? null : Number(maxPrice);

    if (minVal !== null && (Number.isNaN(minVal) || minVal < 0)) {
      setAdvancedOpen(true);
      setPriceError("Harga tidak boleh negatif.");
      window.requestAnimationFrame(() => minPriceRef.current?.focus());
      return;
    }

    if (maxVal !== null && (Number.isNaN(maxVal) || maxVal < 0)) {
      setAdvancedOpen(true);
      setPriceError("Harga tidak boleh negatif.");
      window.requestAnimationFrame(() => maxPriceRef.current?.focus());
      return;
    }

    if (minVal !== null && maxVal !== null && minVal > maxVal) {
      setAdvancedOpen(true);
      setPriceError("Harga minimum tidak boleh melebihi harga maksimum.");
      window.requestAnimationFrame(() => minPriceRef.current?.focus());
      return;
    }

    setPriceError(null);

    const query = buildProductsQuery({
      search: searchQuery,
      category: selectedCategory,
      brand: selectedBrand,
      branch: selectedBranch,
      sizes: selectedSizes,
      hasDiscount,
      minPrice: minPrice.trim(),
      maxPrice: maxPrice.trim(),
      sortBy,
      sortOrder,
    });

    const targetUrl = query ? `/products?${query}` : "/products";
    setIsSubmitting(true);
    startTransition(() => {
      router.push(targetUrl);
    });
  };

  const handleResetDraft = () => {
    setSearchQuery("");
    setSelectedCategory("");
    setSelectedBrand("");
    setSelectedBranch("");
    setSelectedSizes([]);
    setHasDiscount(false);
    setMinPrice("");
    setMaxPrice("");
    setSortBy("createdAt");
    setSortOrder("desc");
    setPriceError(null);
    setPrunedNotice(null);
  };

  const sortValue = `${sortBy}|${sortOrder}`;
  const handleSortChange = (value: string) => {
    const [by, order] = value.split("|");
    setSortBy(by);
    setSortOrder(order);
  };

  const handleNavClick = () => {
    (onNavigate ?? onApplied)();
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3 sm:space-y-5 sm:py-4">
        {isRefsLoading ? (
          <p
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-xs text-muted-foreground"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Memuat pilihan...
          </p>
        ) : null}

        {refsError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <span>{refsError}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => setRefsRetryCount((count) => count + 1)}
            >
              Coba lagi
            </Button>
          </div>
        ) : null}

        {/* Kategori */}
        <div className="space-y-1.5">
          <Label htmlFor="filter-category">Kategori</Label>
          <Popover
            open={!isRefsLoading && categoryOpen}
            onOpenChange={(nextOpen) => {
              if (isRefsLoading) return;
              setCategoryOpen(nextOpen);
              if (!nextOpen) setCategorySearch("");
            }}
          >
            <PopoverTrigger asChild>
              <Button
                id="filter-category"
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={!isRefsLoading && categoryOpen}
                aria-label="Kategori"
                disabled={isRefsLoading}
                className="w-full justify-between font-normal"
              >
                <span className="truncate">{selectedCategoryName}</span>
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              portalled={false}
              className="w-[var(--radix-popover-trigger-width)] p-0"
              align="start"
              onEscapeKeyDown={(event) => {
                event.stopPropagation();
              }}
            >
              <Command shouldFilter={false}>
                <CommandInput
                  placeholder="Cari kategori..."
                  value={categorySearch}
                  onValueChange={setCategorySearch}
                />
                <CommandList>
                  {filteredCategories.length === 0 && categorySearch.trim() ? (
                    <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                      Tidak ada kategori ditemukan.
                    </div>
                  ) : (
                    <CommandGroup>
                      {!categorySearch.trim() ? (
                        <CommandItem
                          value="__all__"
                          onSelect={() => {
                            setSelectedCategory("");
                            setPrunedNotice(null);
                            setCategoryOpen(false);
                          }}
                          className="cursor-pointer"
                        >
                          Semua kategori
                        </CommandItem>
                      ) : null}
                      {filteredCategories.map((category) => (
                        <CommandItem
                          key={category.id}
                          value={category.slug}
                          onSelect={() => {
                            setSelectedCategory(category.slug);
                            setPrunedNotice(null);
                            setCategoryOpen(false);
                          }}
                          className="cursor-pointer"
                        >
                          {category.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  )}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>

        {/* Brand */}
        <div className="space-y-1.5">
          <Label htmlFor="filter-brand">Brand</Label>
          <select
            id="filter-brand"
            className={selectClass}
            value={selectedBrand}
            disabled={isRefsLoading}
            onChange={(event) => {
              setSelectedBrand(event.target.value);
              setPrunedNotice(null);
            }}
          >
            <option value="">Semua brand</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.slug}>
                {brand.name}
              </option>
            ))}
          </select>
        </div>

        {/* Size */}
        <div className="space-y-1.5">
          <Label htmlFor="filter-size">Size</Label>
          <ProductSizeFilter
            id="filter-size"
            options={sizeOptions}
            selected={selectedSizes}
            onChange={(nextSizes) => {
              setSelectedSizes(nextSizes);
              setPrunedNotice(null);
            }}
            disabled={isSizesLoading || sizesError !== null}
            isLoading={isSizesLoading}
          />

          <div aria-live="polite" role="status" className="min-h-0">
            {prunedNotice ? (
              <p className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-foreground">
                {prunedNotice}
              </p>
            ) : null}
          </div>

          {sizesError ? (
            <div
              role="alert"
              className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <p>{sizesError}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setSizesRetryCount((count) => count + 1)}
                >
                  Coba lagi
                </Button>
                {selectedSizes.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      setSelectedSizes([]);
                      setPrunedNotice(null);
                    }}
                  >
                    Hapus semua size
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {/* Cabang */}
        <div className="space-y-1.5">
          <Label htmlFor="filter-branch">Cabang</Label>
          <select
            id="filter-branch"
            className={selectClass}
            value={selectedBranch}
            disabled={isRefsLoading}
            onChange={(event) => {
              setSelectedBranch(event.target.value);
              setPrunedNotice(null);
            }}
          >
            <option value="">Semua cabang</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.slug}>
                {branch.name}
              </option>
            ))}
          </select>
        </div>

        {/* Hanya Produk Diskon */}
        <div className="flex items-center gap-2.5 pt-1">
          <Checkbox
            id="filter-discount"
            checked={hasDiscount}
            onCheckedChange={(checked) => setHasDiscount(checked === true)}
          />
          <Label
            htmlFor="filter-discount"
            className="cursor-pointer font-normal"
          >
            Hanya Produk Diskon
          </Label>
        </div>

        {/* Filter Lanjutan */}
        <div className="border-t border-border pt-4">
          <button
            type="button"
            aria-expanded={advancedOpen}
            aria-controls="advanced-filters-panel"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="flex w-full items-center justify-between rounded-md py-1 text-sm font-semibold text-foreground hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Filter Lanjutan</span>
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform",
                advancedOpen ? "rotate-180" : ""
              )}
            />
          </button>

          {advancedOpen ? (
            <div id="advanced-filters-panel" className="mt-3 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="filter-min-price">Harga Minimum</Label>
                  <Input
                    id="filter-min-price"
                    ref={minPriceRef}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder="Min"
                    value={minPrice}
                    onChange={(event) => {
                      setMinPrice(event.target.value);
                      setPriceError(null);
                    }}
                    aria-invalid={priceError !== null}
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="filter-max-price">Harga Maksimum</Label>
                  <Input
                    id="filter-max-price"
                    ref={maxPriceRef}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder="Maks"
                    value={maxPrice}
                    onChange={(event) => {
                      setMaxPrice(event.target.value);
                      setPriceError(null);
                    }}
                    aria-invalid={priceError !== null}
                    className="h-9 text-sm"
                  />
                </div>
              </div>

              {priceError ? (
                <p role="alert" className="text-xs text-destructive">
                  {priceError}
                </p>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="filter-sort">Urutkan</Label>
                <select
                  id="filter-sort"
                  className={selectClass}
                  value={sortValue}
                  onChange={(event) => handleSortChange(event.target.value)}
                >
                  <option value="createdAt|desc">Terbaru</option>
                  <option value="price|asc">Harga Termurah</option>
                  <option value="price|desc">Harga Termahal</option>
                </select>
              </div>
            </div>
          ) : null}
        </div>

        {/* Navigasi utama */}
        <nav
          aria-label="Navigasi utama"
          className="border-t border-border pt-4 flex flex-col gap-1"
        >
          <Button
            asChild
            variant="ghost"
            className="w-full justify-start gap-3"
          >
            <Link href="/" onClick={handleNavClick}>
              <Home className="h-4 w-4" />
              Beranda
            </Link>
          </Button>
          <Button
            asChild
            variant="ghost"
            className="w-full justify-start gap-3"
          >
            <Link href="/products" onClick={handleNavClick}>
              <ShoppingBag className="h-4 w-4" />
              Semua Produk
            </Link>
          </Button>
          <Button
            asChild
            variant="ghost"
            className="w-full justify-start gap-3"
          >
            <Link href="/branches" onClick={handleNavClick}>
              <MapPin className="h-4 w-4" />
              Cabang
            </Link>
          </Button>
        </nav>
      </div>

      {/* Footer sticky di bawah panel */}
      <div className="shrink-0 border-t border-border bg-background px-4 py-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={handleResetDraft}
            disabled={isApplying}
          >
            Reset
          </Button>
          <Button
            type="submit"
            className="flex-1"
            disabled={isSubmitDisabled}
          >
            {isApplying ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Memuat produk...
              </>
            ) : (
              "Lihat Produk"
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
