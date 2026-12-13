"use client";

import { useEffect, useState, type RefObject } from "react";
import { Loader2, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface TargetPickerBrandItem {
  id: string;
  name: string;
}

export interface TargetPickerProductItem {
  id: string;
  name: string;
  brandId: string | null;
  brandName: string | null;
  matchedSkus: string[];
}

interface TargetOptionsResponse {
  success?: boolean;
  data?: {
    kind: "brands" | "products";
    items: (TargetPickerBrandItem | TargetPickerProductItem)[];
    pagination: {
      page: number;
      limit: number;
      totalItems: number;
      totalPages: number;
    };
  };
  error?: string;
}

export interface DiscountTargetPickerProps {
  mode: "brands" | "products";
  value: string[];
  labels: Record<string, string>;
  open: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onOpenChange: (open: boolean) => void;
  onApply: (nextIds: string[], nextLabels: Record<string, string>) => void;
  onCancel: () => void;
}

const PAGE_LIMIT = 20;

export function DiscountTargetPicker(props: DiscountTargetPickerProps) {
  const { mode, value, labels, open, triggerRef, onOpenChange, onApply, onCancel } = props;

  const [draftIds, setDraftIds] = useState<string[]>(value);
  const [draftLabels, setDraftLabels] = useState<Record<string, string>>(labels);
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState<string>("__all__");
  const [page, setPage] = useState(1);
  const [retryCount, setRetryCount] = useState(0);
  const [reviewing, setReviewing] = useState(false);

  const [items, setItems] = useState<(TargetPickerBrandItem | TargetPickerProductItem)[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    totalItems: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brandOptions, setBrandOptions] = useState<TargetPickerBrandItem[]>([]);
  const [brandOptionsLoading, setBrandOptionsLoading] = useState(false);
  const [brandOptionsError, setBrandOptionsError] = useState<string | null>(null);
  const [brandRetryCount, setBrandRetryCount] = useState(0);

  // Reset local picker session whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    setDraftIds(value);
    setDraftLabels(labels);
    setSearch("");
    setBrandFilter("__all__");
    setPage(1);
    setReviewing(false);
    setError(null);
    setBrandOptionsError(null);
  }, [open, value, labels, mode]);

  // Load ALL pages of brand filter options when opening product picker (no 100 hardcap).
  useEffect(() => {
    if (!open || mode !== "products") return;
    let ignore = false;
    const controller = new AbortController();
    setBrandOptionsLoading(true);
    setBrandOptionsError(null);

    async function loadBrands() {
      try {
        const collected = new Map<string, TargetPickerBrandItem>();
        let nextPage = 1;
        let totalPages = 1;
        const maxSafePages = 100;

        while (nextPage <= totalPages && nextPage <= maxSafePages) {
          const res = await fetch(
            `/api/admin/discounts/target-options?kind=brands&page=${nextPage}&limit=100`,
            { signal: controller.signal }
          );
          const body = (await res.json().catch(() => ({}))) as TargetOptionsResponse;
          if (ignore) return;
          if (!res.ok || !body.success || !body.data) {
            setBrandOptionsError("Filter brand gagal dimuat.");
            setBrandOptionsLoading(false);
            return;
          }
          for (const item of body.data.items as TargetPickerBrandItem[]) {
            collected.set(item.id, item);
          }
          totalPages = Math.max(1, body.data.pagination.totalPages);
          nextPage += 1;
        }

        if (ignore) return;
        setBrandOptions(Array.from(collected.values()));
        setBrandOptionsLoading(false);
      } catch {
        if (ignore) return;
        setBrandOptionsError("Filter brand gagal dimuat.");
        setBrandOptionsLoading(false);
      }
    }
    void loadBrands();

    return () => {
      ignore = true;
      controller.abort();
    };
  }, [open, mode, brandRetryCount]);

  // Fetch server-paginated target options; ignore stale responses via cleanup flag.
  useEffect(() => {
    if (!open) return;
    let ignore = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      kind: mode,
      page: String(page),
      limit: String(PAGE_LIMIT),
    });
    const trimmed = search.trim();
    if (trimmed) params.set("search", trimmed);
    if (mode === "products" && brandFilter !== "__all__") {
      params.set("brandId", brandFilter);
    }

    async function loadPage() {
      try {
        const res = await fetch(
          `/api/admin/discounts/target-options?${params.toString()}`,
          { signal: controller.signal }
        );
        const body = (await res.json().catch(() => ({}))) as TargetOptionsResponse;
        if (ignore) return;
        if (!res.ok || !body.success || !body.data) {
          setError("Pilihan gagal dimuat.");
          setLoading(false);
          return;
        }
        setItems(body.data.items);
        setPagination(body.data.pagination);
        setDraftLabels((current) => {
          let changed = false;
          const next = { ...current };
          for (const item of body.data!.items) {
            if (next[item.id] !== item.name) {
              next[item.id] = item.name;
              changed = true;
            }
          }
          return changed ? next : current;
        });
        setLoading(false);
      } catch {
        if (ignore) return;
        setError("Pilihan gagal dimuat.");
        setLoading(false);
      }
    }

    void loadPage();

    return () => {
      ignore = true;
      controller.abort();
    };
  }, [open, mode, search, brandFilter, page, retryCount]);

  function toggleItem(id: string, name: string, checked: boolean) {
    setDraftIds((current) => {
      if (checked) {
        if (current.includes(id)) return current;
        return [...current, id];
      }
      return current.filter((itemId) => itemId !== id);
    });
    setDraftLabels((current) => (current[id] === name ? current : { ...current, [id]: name }));
  }

  function removeSelected(id: string) {
    setDraftIds((current) => current.filter((itemId) => itemId !== id));
  }

  function handleCancel() {
    onCancel();
    onOpenChange(false);
  }

  function handleApply() {
    const sorted = Array.from(new Set(draftIds)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    onApply(sorted, draftLabels);
    onOpenChange(false);
  }

  const unitLabel = mode === "brands" ? "brand" : "produk";
  const selectedSet = new Set(draftIds);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          handleCancel();
        } else {
          onOpenChange(true);
        }
      }}
    >
      <DialogContent
        className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl flex-col overflow-hidden"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef?.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {mode === "brands" ? "Pilih brand target" : "Pilih produk target"}
          </DialogTitle>
          <DialogDescription>
            {mode === "brands"
              ? "Produk baru dari brand terpilih otomatis termasuk dalam promo."
              : "Semua ukuran dan warna produk ini termasuk."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span role="status" aria-live="polite" className="font-medium">
            {draftIds.length} {unitLabel} dipilih
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setReviewing((current) => !current)}
          >
            {reviewing ? "Kembali ke daftar" : "Tinjau pilihan"}
          </Button>
        </div>

        {reviewing ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-md border p-3">
            {draftIds.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Belum ada {unitLabel} dipilih.
              </p>
            ) : (
              <ul className="divide-y">
                {draftIds.map((id) => (
                  <li
                    key={id}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      {draftLabels[id] ?? id}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus ${draftLabels[id] ?? id}`}
                      onClick={() => removeSelected(id)}
                    >
                      <X className="mr-1 h-3.5 w-3.5" />
                      Hapus
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder={
                    mode === "brands" ? "Cari brand" : "Cari nama produk atau SKU"
                  }
                  aria-label={
                    mode === "brands" ? "Cari brand" : "Cari nama produk atau SKU"
                  }
                  className="pl-9"
                />
              </div>
              {mode === "products" ? (
                <div className="w-full space-y-1 sm:w-52">
                  <Select
                    value={brandFilter}
                    disabled={brandOptionsLoading}
                    onValueChange={(nextValue) => {
                      setBrandFilter(nextValue);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger aria-label="Filter brand">
                      <SelectValue
                        placeholder={brandOptionsLoading ? "Memuat brand..." : "Semua brand"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Semua brand</SelectItem>
                      {brandOptions.map((brand) => (
                        <SelectItem key={brand.id} value={brand.id}>
                          {brand.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {brandOptionsError ? (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 text-xs text-destructive"
                    >
                      <span>{brandOptionsError}</span>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs"
                        onClick={() => setBrandRetryCount((count) => count + 1)}
                      >
                        Coba lagi
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
              {loading ? (
                <p
                  role="status"
                  className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"
                >
                  <Loader2 className="h-4 w-4 animate-spin" /> Memuat pilihan...
                </p>
              ) : error ? (
                <div role="alert" className="space-y-3 p-6 text-center text-sm">
                  <p className="text-destructive">{error}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRetryCount((count) => count + 1)}
                  >
                    Coba lagi
                  </Button>
                </div>
              ) : items.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  Tidak ada hasil. Coba kata kunci atau filter lain.
                </p>
              ) : (
                <ul className="divide-y">
                  {items.map((item) => {
                    const checked = selectedSet.has(item.id);
                    const checkboxId = `target-option-${mode}-${item.id}`;
                    const productItem =
                      mode === "products" ? (item as TargetPickerProductItem) : null;
                    const accessibleLabel = productItem
                      ? `${productItem.name}${productItem.brandName ? ` (${productItem.brandName})` : ""}`
                      : item.name;
                    return (
                      <li key={item.id} className="min-w-0">
                        <label
                          htmlFor={checkboxId}
                          className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-muted/40"
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={checked}
                            aria-label={accessibleLabel}
                            onCheckedChange={(state) =>
                              toggleItem(item.id, item.name, state === true)
                            }
                            className="mt-0.5"
                          />
                          <span className="min-w-0 flex-1 space-y-0.5">
                            <span className="block break-words font-medium text-foreground">
                              {item.name}
                            </span>
                            {productItem ? (
                              <span className="block text-xs text-muted-foreground">
                                {productItem.brandName ?? "Tanpa brand"}
                                {productItem.matchedSkus.length > 0
                                  ? ` · SKU cocok: ${productItem.matchedSkus.join(", ")}`
                                  : ""}
                              </span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {!loading && !error && pagination.totalItems > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Halaman {pagination.page} dari {pagination.totalPages} ({pagination.totalItems}{" "}
                  {unitLabel})
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                  >
                    Sebelumnya
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() =>
                      setPage((current) => Math.min(pagination.totalPages, current + 1))
                    }
                  >
                    Berikutnya
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={handleCancel}>
            Batal
          </Button>
          <Button type="button" onClick={handleApply}>
            Terapkan pilihan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
