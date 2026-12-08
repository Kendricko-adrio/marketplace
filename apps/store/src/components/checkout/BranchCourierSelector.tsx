"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, RefreshCw, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DeliveryQuoteService } from "@/lib/delivery-quote";
import {
  DELIVERY_CATEGORY_FILTERS,
  formatDeliveryEta,
  getDeliveryOptionsPage,
  type DeliveryCategoryFilter,
} from "@/lib/delivery-options";

const QUOTE_ENDPOINT = "/api/checkout/delivery-quote";

export interface BranchCourierSelectorProps {
  branchId: string;
  branchName: string;
  itemIds: string[];
  itemsKey: string;
  addressId: string | null;
  destinationKey?: string | null;
  onServiceChange: (service: DeliveryQuoteService | null) => void;
  onPendingChange: (pending: boolean) => void;
  repriceSync?: {
    services: DeliveryQuoteService[];
    selected: DeliveryQuoteService | null;
  } | null;
}

type QuotePhase = "idle" | "loading" | "ready" | "error";

export default function BranchCourierSelector({
  branchId,
  branchName,
  itemIds,
  itemsKey,
  addressId,
  destinationKey,
  onServiceChange,
  onPendingChange,
  repriceSync,
}: BranchCourierSelectorProps) {
  const [services, setServices] = useState<DeliveryQuoteService[] | null>(null);
  const [selected, setSelected] = useState<DeliveryQuoteService | null>(null);
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState<DeliveryCategoryFilter>("all");
  const serviceGroupName = useId();
  const serviceOptionsId = useId();
  const [phase, setPhase] = useState<QuotePhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [destinationNotice, setDestinationNotice] = useState(false);

  const effectiveDestKey = destinationKey ?? addressId ?? null;
  const previousDestKey = useRef<string | null>(null);
  const hadSelection = useRef(false);
  const generationRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const runQuote = useCallback(
    async (generation: number, targetAddressId: string | null) => {
      if (!targetAddressId || itemIds.length === 0) return;
      onServiceChange(null);
      onPendingChange(true);
      setPhase("loading");
      setPage(1);
      setCategory("all");
      setError(null);
      setSelected(null);
      const abort = new AbortController();
      abortRef.current?.abort();
      abortRef.current = abort;
      try {
        const res = await fetch(QUOTE_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemIds,
            addressId: targetAddressId,
            branchId,
          }),
          signal: abort.signal,
        });
        const data = (await res.json()) as {
          success: boolean;
          data?: { services?: DeliveryQuoteService[] };
          error?: string;
        };
        if (abortRef.current !== abort || generation !== generationRef.current) {
          return;
        }
        if (!data.success || !data.data?.services?.length) {
          setServices(null);
          setSelected(null);
          setPhase("error");
          setError(data.error || "Ongkir belum dapat dimuat.");
        } else {
          setServices(data.data.services);
          setSelected(null);
          setPhase("ready");
          setError(null);
        }
      } catch {
        if (abort.signal.aborted || abortRef.current !== abort) return;
        setServices(null);
        setSelected(null);
        setPhase("error");
        setError("Ongkir belum dapat dimuat.");
      } finally {
        if (abortRef.current === abort && generation === generationRef.current) {
          abortRef.current = null;
          onPendingChange(false);
        }
      }
    },
    [branchId, itemIds, onPendingChange, onServiceChange]
  );

  useEffect(() => {
    setPage(1);
    setCategory("all");
    const destinationChanged = previousDestKey.current !== effectiveDestKey;
    previousDestKey.current = effectiveDestKey;
    if (destinationChanged && hadSelection.current) {
      setDestinationNotice(true);
    }
    hadSelection.current = false;

    if (!addressId || itemIds.length === 0) {
      generationRef.current += 1;
      setServices(null);
      setSelected(null);
      setPhase("idle");
      setError(null);
      onServiceChange(null);
      onPendingChange(false);
      return;
    }

    generationRef.current += 1;
    setServices(null);
    setSelected(null);
    onServiceChange(null);
    void runQuote(generationRef.current, addressId);
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- itemsKey and effectiveDestKey drive re-quoting
  }, [effectiveDestKey, itemsKey, itemIds.length, addressId]);

  useEffect(() => {
    if (!repriceSync) return;
    const freshList = repriceSync.services;
    setPage(1);
    setCategory("all");
    setServices(freshList.length > 0 ? freshList : null);
    setSelected(repriceSync.selected);
    if (repriceSync.selected) onServiceChange(repriceSync.selected);
    if (freshList.length === 0) {
      setPhase("error");
      setError("Layanan yang disetujui tidak tersedia. Pilih layanan lain atau coba lagi.");
    } else {
      setPhase("ready");
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync only on reprice push
  }, [repriceSync]);

  function pickService(service: DeliveryQuoteService) {
    hadSelection.current = true;
    setDestinationNotice(false);
    setSelected(service);
    setPhase("ready");
    onServiceChange(service);
  }

  if (!addressId) {
    return (
      <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
        Pilih alamat pengiriman di atas untuk melihat pilihan kurir dan ongkir.
      </p>
    );
  }

  const optionsPage = getDeliveryOptionsPage(services ?? [], page, category);
  const selectedOnPage = optionsPage.options.some(
    (service) =>
      selected?.courierId === service.courierId &&
      selected?.serviceId === service.serviceId
  );

  return (
    <div className="space-y-3" aria-label={`Kurir ${branchName}`}>
      {destinationNotice && (
        <p
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
        >
          Tujuan berubah. Pilih layanan pengiriman kembali.
        </p>
      )}

      {phase === "loading" && (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Memeriksa ongkir dari{" "}
          {branchName}...
        </div>
      )}

      {phase === "error" && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="text-destructive">{error || "Ongkir belum dapat dimuat."}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Anda tetap dapat beralih ke pengambilan di cabang.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void runQuote((generationRef.current += 1), addressId)}
          >
            Coba lagi
          </Button>
        </div>
      )}

      {phase === "ready" && services !== null && (
        <div className="space-y-3">
          <fieldset className="min-w-0" aria-label={`Pilih pengiriman ${branchName}`}>
            <legend className="mb-1 flex w-full items-center justify-between gap-3 text-sm font-semibold">
              <span className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-primary" aria-hidden="true" />
                Pilih kurir ({branchName})
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label={`Perbarui ongkir ${branchName}`}
                title="Perbarui ongkir"
                disabled={!addressId || itemIds.length === 0}
                onClick={() => {
                  if (!addressId) return;
                  void runQuote((generationRef.current += 1), addressId);
                }}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </Button>
            </legend>
            <p className="mb-2 text-xs text-muted-foreground">
              Diurutkan dari ongkir termurah
              {category !== "all" ? " di kategori ini" : ""}
            </p>
            <div
              role="group"
              aria-label={`Kategori pengiriman ${branchName}`}
              className="mb-3 flex max-w-full gap-1.5 overflow-x-auto p-1"
            >
              {DELIVERY_CATEGORY_FILTERS.map((filter) => {
                const count = optionsPage.categoryCounts[filter.id];
                const active = category === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-label={filter.label}
                    aria-pressed={active}
                    aria-controls={serviceOptionsId}
                    disabled={count === 0}
                    title={
                      count === 0 ? "Tidak tersedia untuk alamat ini" : undefined
                    }
                    onClick={() => {
                      setCategory(filter.id);
                      setPage(1);
                    }}
                    className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    {filter.label}
                    <span
                      aria-hidden="true"
                      className={`tabular-nums ${active ? "opacity-80" : "opacity-60"}`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div
              id={serviceOptionsId}
              className="overflow-hidden rounded-xl border bg-background"
            >
              {optionsPage.options.map((service) => {
                const isSelected =
                  selected?.courierId === service.courierId &&
                  selected?.serviceId === service.serviceId;
                return (
                  <label
                    key={`${service.courierId}-${service.serviceId}`}
                    className={`relative flex cursor-pointer items-start gap-3 border-b p-3.5 text-sm transition-colors last:border-b-0 focus-within:z-10 focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary ${
                      isSelected
                        ? "bg-primary/5 shadow-[inset_3px_0_0_var(--primary)]"
                        : "hover:bg-muted/40"
                    }`}
                  >
                    <input
                      type="radio"
                      name={serviceGroupName}
                      value={`${service.courierId}-${service.serviceId}`}
                      checked={isSelected}
                      onChange={() => pickService(service)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0 break-words font-semibold">
                          {service.name}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          Rp {service.shippingCost.toLocaleString("id-ID")}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-xs leading-relaxed text-muted-foreground">
                          {formatDeliveryEta(service.validEta)}
                        </span>
                        {service.shippingCost === optionsPage.cheapestCost && (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            Termurah
                          </span>
                        )}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground" role="status">
              {optionsPage.start}–{optionsPage.end} dari {optionsPage.total} layanan
            </p>
            {optionsPage.pageCount > 1 && (
              <nav
                aria-label={`Pagination kurir ${branchName}`}
                className="flex items-center gap-1"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Halaman kurir sebelumnya"
                  disabled={optionsPage.page === 1}
                  onClick={() => setPage(optionsPage.page - 1)}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <span
                  className="px-2 text-xs tabular-nums"
                  aria-label={`Halaman ${optionsPage.page} dari ${optionsPage.pageCount}`}
                >
                  {optionsPage.page} / {optionsPage.pageCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Halaman kurir berikutnya"
                  disabled={optionsPage.page === optionsPage.pageCount}
                  onClick={() => setPage(optionsPage.page + 1)}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </nav>
            )}
          </div>
          {selected && !selectedOnPage && (
            <p
              className="rounded-lg bg-primary/5 px-3 py-2 text-xs font-medium text-primary"
              role="status"
            >
              Terpilih: {selected.name}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
