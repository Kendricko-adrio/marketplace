"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ClientAddressView } from "@/lib/client-addresses";
import CheckoutAddressCard from "./CheckoutAddressCard";
import CheckoutAddressDialog from "./CheckoutAddressDialog";

export type DeliveryAddressPreview = ClientAddressView;

export interface SharedDeliveryAddressSectionProps {
  addressId: string | null;
  onAddressChange: (addressId: string | null) => void;
  onAddressSelected?: (address: DeliveryAddressPreview | null) => void;
  onAddressPendingChange?: (pending: boolean) => void;
}

interface AddressEditorState {
  open: boolean;
  mode: "create" | "edit";
  initial: ClientAddressView | null;
  trigger: HTMLButtonElement | null;
}

/** Alamat lama tanpa rantai wilayah tidak bisa di-quote dan tidak dipilih diam-diam. */
function regionReady(address: ClientAddressView): boolean {
  return Boolean(
    address.provinceId &&
      address.cityId &&
      address.districtId &&
      address.areaId &&
      address.postalCode
  );
}

/**
 * Blok Alamat Pengiriman Bersama di Step 1 `/checkout` (keputusan UX §4.6):
 * muncul sekali di atas daftar kartu cabang bila >= 1 cabang memilih Delivery.
 */
export default function SharedDeliveryAddressSection({
  addressId,
  onAddressChange,
  onAddressSelected,
  onAddressPendingChange,
}: SharedDeliveryAddressSectionProps) {
  const [addresses, setAddresses] = useState<ClientAddressView[] | null>(null);
  const [addressLoadError, setAddressLoadError] = useState(false);
  const [addressRetry, setAddressRetry] = useState(0);
  const userSelectedAddress = useRef(Boolean(addressId));
  const [sessionAddressIds, setSessionAddressIds] = useState<string[]>([]);
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressStatus, setAddressStatus] = useState<string | null>(null);
  const [editor, setEditor] = useState<AddressEditorState>({
    open: false,
    mode: "create",
    initial: null,
    trigger: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/addresses", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.success || !Array.isArray(data.data)) {
          throw new Error("Address list unavailable");
        }
        if (!cancelled) {
          const rows = data.data as ClientAddressView[];
          setAddresses(rows);
          setAddressLoadError(false);
          if (!userSelectedAddress.current && !addressId) {
            const defaultAddress = rows.find(
              (row) => row.isDefault === true && regionReady(row)
            );
            if (defaultAddress) {
              onAddressChange(defaultAddress.id);
            }
          }
        }
      } catch {
        if (!cancelled) setAddressLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [addressRetry, addressId, onAddressChange]);

  const selectedAddress =
    addresses?.find((address) => address.id === addressId) ?? null;

  useEffect(() => {
    onAddressSelected?.(selectedAddress);
  }, [selectedAddress, onAddressSelected]);

  useEffect(() => {
    onAddressPendingChange?.(addressBusy);
  }, [addressBusy, onAddressPendingChange]);

  function openCreateAddress(trigger: HTMLButtonElement | null) {
    setEditor({ open: true, mode: "create", initial: null, trigger });
  }

  function openEditAddress(
    address: ClientAddressView,
    trigger: HTMLButtonElement | null
  ) {
    setEditor({ open: true, mode: "edit", initial: address, trigger });
  }

  function currentTrigger(): HTMLButtonElement | null {
    const active = document.activeElement;
    return active instanceof HTMLButtonElement ? active : null;
  }

  function handleAddressSaved(
    address: ClientAddressView,
    kind: "created" | "updated"
  ) {
    userSelectedAddress.current = true;
    setSessionAddressIds((ids) =>
      ids.includes(address.id) ? ids : [...ids, address.id]
    );
    setAddresses((rows) => {
      const rest = (rows ?? []).filter((row) => row.id !== address.id);
      const next = [address, ...rest];
      return address.isDefault
        ? next.map((row) =>
            row.id === address.id || !row.isDefault
              ? row
              : { ...row, isDefault: false }
          )
        : next;
    });
    onAddressChange(address.id);
    setAddressLoadError(false);
    setAddressStatus(
      kind === "created" ? "Alamat disimpan." : "Alamat diperbarui."
    );
    setEditor((current) => ({ ...current, open: false }));
    setAddressRetry((n) => n + 1);
  }

  const canEditSelected = Boolean(
    selectedAddress && sessionAddressIds.includes(selectedAddress.id)
  );

  return (
    <section
      aria-label="Alamat Pengiriman Bersama"
      className="rounded-lg border bg-card p-6 space-y-3"
    >
      <div>
        <h3 className="text-base font-semibold">Alamat Pengiriman</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Berlaku untuk seluruh cabang yang memilih Kirim ke alamat.
        </p>
      </div>

      {addresses === null && !addressLoadError && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat alamat tersimpan…
        </p>
      )}
      {addressLoadError && (
        <p role="alert" className="text-sm text-destructive">
          Alamat belum dapat dimuat.{" "}
          <Button
            type="button"
            variant="link"
            className="h-auto p-0"
            onClick={() => setAddressRetry((n) => n + 1)}
          >
            Coba lagi
          </Button>
        </p>
      )}
      {addresses && addresses.length === 0 && !addressLoadError && (
        <div className="rounded-lg border bg-muted/30 p-4">
          <p className="text-sm font-medium">Belum ada alamat tersimpan.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Tambahkan alamat pengiriman untuk melanjutkan.
          </p>
        </div>
      )}
      {addresses && addresses.length > 0 && !addressLoadError && (
        <Select
          value={addressId ?? ""}
          onValueChange={(value) => {
            userSelectedAddress.current = true;
            onAddressChange(value);
          }}
        >
          <SelectTrigger
            id="deliveryAddress"
            aria-label="Alamat Pengiriman"
            className="checkout-prompt h-auto min-h-10 w-full items-start py-2 text-left"
          >
            <SelectValue placeholder="Pilih alamat pengiriman" />
          </SelectTrigger>
          <SelectContent className="max-h-[min(20rem,var(--radix-select-content-available-height))] w-[min(32rem,calc(100vw-2rem))] min-w-[var(--radix-select-trigger-width)]">
            {addresses.map((address) => (
              <SelectItem
                key={address.id}
                value={address.id}
                disabled={!regionReady(address)}
                className="items-start py-2 pr-2"
              >
                <span className="min-w-0 space-y-0.5 whitespace-normal break-words">
                  <span className="block font-medium">
                    {address.recipientName || "Nama penerima belum diisi"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {address.fullAddress}
                  </span>
                  {!regionReady(address) && (
                    <span className="block text-xs font-medium text-amber-700 dark:text-amber-300">
                      Wilayah belum lengkap — perbarui di Buku Alamat
                    </span>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {selectedAddress && (
        <CheckoutAddressCard
          address={selectedAddress}
          onEdit={
            canEditSelected
              ? () => openEditAddress(selectedAddress, currentTrigger())
              : undefined
          }
        />
      )}

      <div>
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
          aria-haspopup="dialog"
          aria-expanded={editor.open}
          onClick={(event) => openCreateAddress(event.currentTarget)}
        >
          <span aria-hidden="true" className="text-lg leading-none">
            +
          </span>
          Tambah alamat
        </Button>
      </div>

      {addressStatus && (
        <p role="status" className="text-sm text-muted-foreground">
          {addressStatus}
        </p>
      )}

      <CheckoutAddressDialog
        open={editor.open}
        mode={editor.mode}
        initialAddress={editor.initial}
        triggerElement={editor.trigger}
        onOpenChange={(next) =>
          setEditor((current) => ({ ...current, open: next }))
        }
        onBusyChange={setAddressBusy}
        onSaved={handleAddressSaved}
      />
    </section>
  );
}
