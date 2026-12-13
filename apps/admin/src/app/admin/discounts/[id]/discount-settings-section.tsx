"use client";

import { useRef, useState } from "react";
import { getGoodsTargetIds, type GoodsTarget } from "@marketplace/db/src/discount-target";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DiscountNumberInput } from "./discount-number-input";
import { DiscountTargetPicker } from "./discount-target-picker";
import type { DiscountEditorForm } from "./discount-editor-state";

type PendingTargetSwitch =
  | { kind: "mode"; nextMode: GoodsTarget["mode"] }
  | { kind: "shipping" };

/**
 * Tab **Pengaturan**: identitas, potongan, target produk, minimum, jadwal,
 * batas penggunaan, dan batas per customer. Semua field menulis ke SATU state
 * draft; tidak ada tombol simpan per kelompok di sini.
 */
export function DiscountSettingsSection(props: {
  form: DiscountEditorForm;
  targetLabels: Record<string, string>;
  disabled: boolean;
  fieldErrors: Record<string, string>;
  onChange: (patch: Partial<DiscountEditorForm>) => void;
  onApplyTarget: (goodsTarget: GoodsTarget, labels?: Record<string, string>) => void;
}) {
  const { form, targetLabels, fieldErrors, onChange, onApplyTarget, disabled } = props;
  const error = (path: string) => fieldErrors[path] ?? null;

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<PendingTargetSwitch | null>(null);
  const pickerTriggerRef = useRef<HTMLButtonElement>(null);

  const selectedTargetIds = getGoodsTargetIds(form.goodsTarget);
  const hasSelectedTargets = selectedTargetIds.length > 0;
  const isShipping = form.benefitKind === "shipping";
  const isRestrictedGoods = !isShipping && form.goodsTarget.mode !== "all";
  const targetError =
    error("goodsTarget") ??
    error("goodsTarget.mode") ??
    error("goodsTarget.brandIds") ??
    error("goodsTarget.productIds");

  function applyBenefitKind(nextKind: DiscountEditorForm["benefitKind"]) {
    onChange({
      benefitKind: nextKind,
      fixedAmount: nextKind === "fixed_goods" ? form.fixedAmount : "",
      rate: nextKind === "percentage_goods" ? form.rate : "",
      capAmount:
        nextKind === "percentage_goods" || nextKind === "shipping" ? form.capAmount : "",
      ...(nextKind === "shipping" ? { goodsTarget: { mode: "all" } } : {}),
    });
  }

  function handleBenefitKindChange(nextKind: DiscountEditorForm["benefitKind"]) {
    if (nextKind === "shipping" && hasSelectedTargets) {
      setPendingSwitch({ kind: "shipping" });
      return;
    }
    applyBenefitKind(nextKind);
  }

  function applyTargetMode(nextMode: GoodsTarget["mode"]) {
    if (nextMode === "all") {
      onApplyTarget({ mode: "all" });
    } else if (nextMode === "brands") {
      onApplyTarget({ mode: "brands", brandIds: [] });
    } else {
      onApplyTarget({ mode: "products", productIds: [] });
    }
  }

  function handleTargetModeChange(nextMode: GoodsTarget["mode"]) {
    if (nextMode === form.goodsTarget.mode) return;
    if (hasSelectedTargets) {
      setPendingSwitch({ kind: "mode", nextMode });
      return;
    }
    applyTargetMode(nextMode);
  }

  return (
    <div className="space-y-8">
      <p className="text-xs text-muted-foreground">* Wajib diisi untuk publish.</p>

      <fieldset className="min-w-0 space-y-4">
        <legend className="text-sm font-semibold">Identitas</legend>
        <div className="space-y-2">
          <Label htmlFor="discount-name" required>Nama diskon</Label>
          <Input
            id="discount-name"
            required
            value={form.name}
            disabled={disabled}
            maxLength={120}
            aria-invalid={error("name") ? true : undefined}
            aria-describedby={error("name") ? "discount-name-error" : undefined}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="Diskon Rp17.000 Sepatu Pilihan"
          />
          {error("name") ? (
            <p id="discount-name-error" className="text-xs text-destructive">
              {error("name")}
            </p>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="min-w-0 space-y-4 border-t pt-6">
        <legend className="text-sm font-semibold">Potongan</legend>
        <div className="space-y-2">
          <Label htmlFor="discount-benefit-kind" required>Jenis potongan</Label>
          <Select
            value={form.benefitKind || undefined}
            disabled={disabled}
            onValueChange={(value) =>
              // Parameter kind sebelumnya dikosongkan, bukan dikirim tersembunyi.
              handleBenefitKindChange(value as DiscountEditorForm["benefitKind"])
            }
          >
            <SelectTrigger
              id="discount-benefit-kind"
              aria-required="true"
              aria-invalid={error("benefit") || error("benefit.kind") ? true : undefined}
            >
              <SelectValue placeholder="Pilih jenis potongan" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fixed_goods">Nominal tetap</SelectItem>
              <SelectItem value="percentage_goods">Persentase</SelectItem>
              <SelectItem value="shipping">Subsidi ongkir</SelectItem>
            </SelectContent>
          </Select>
          {error("benefit") ?? error("benefit.kind") ? (
            <p className="text-xs text-destructive">
              {error("benefit") ?? error("benefit.kind")}
            </p>
          ) : null}
        </div>

        {form.benefitKind === "fixed_goods" ? (
          <DiscountNumberInput
            id="discount-fixed-amount"
            label="Nominal potongan barang*"
            kind="money"
            value={form.fixedAmount}
            disabled={disabled}
            error={error("benefit.fixedAmount")}
            hint="Berlaku sekali per pesanan, maksimal sebesar subtotal setelah harga coret."
            onValueChange={(next) => onChange({ fixedAmount: next })}
          />
        ) : form.benefitKind === "shipping" ? (
          <DiscountNumberInput
            id="discount-shipping-cap"
            label="Maksimum subsidi ongkir*"
            kind="money"
            value={form.capAmount}
            disabled={disabled}
            error={error("benefit.capAmount")}
            hint="Berlaku untuk pengiriman, maksimal sebesar ongkir. Sisa subsidi tidak dapat dipakai lagi."
            onValueChange={(next) => onChange({ capAmount: next })}
          />
        ) : form.benefitKind === "percentage_goods" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <DiscountNumberInput
              id="discount-rate"
              label="Persentase diskon*"
              kind="percent"
              value={form.rate}
              disabled={disabled}
              error={error("benefit.rate")}
              hint="Lebih dari 0 sampai 100%; ketikan yang melewati 100% ditolak. Maksimal 6 angka desimal."
              onValueChange={(next) => onChange({ rate: next })}
            />
            <DiscountNumberInput
              id="discount-cap"
              label="Maksimum potongan per pesanan"
              kind="money"
              optional
              value={form.capAmount}
              disabled={disabled}
              error={error("benefit.capAmount")}
              hint="Kosongkan jika tanpa batas."
              onValueChange={(next) => onChange({ capAmount: next })}
            />
          </div>
        ) : null}
      </fieldset>

      {!isShipping ? (
        <fieldset className="min-w-0 space-y-4 border-t pt-6">
          <legend className="text-sm font-semibold">Target produk</legend>
          <div
            role="radiogroup"
            aria-label="Target produk"
            className="grid gap-2 sm:grid-cols-3"
          >
            {(
              [
                { value: "all", label: "Semua produk" },
                { value: "brands", label: "Brand tertentu" },
                { value: "products", label: "Produk tertentu" },
              ] as const
            ).map((option) => {
              const checked = form.goodsTarget.mode === option.value;
              const radioId = `discount-target-mode-${option.value}`;
              return (
                <label
                  key={option.value}
                  htmlFor={radioId}
                  className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2.5 text-sm ${
                    checked
                      ? "border-primary bg-primary/5 font-medium"
                      : "border-input hover:bg-muted/40"
                  } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
                >
                  <input
                    id={radioId}
                    type="radio"
                    name="goods-target-mode"
                    value={option.value}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => handleTargetModeChange(option.value)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>

          {form.goodsTarget.mode !== "all" ? (
            <div className="space-y-3 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 text-sm">
                  <p className="font-medium">
                    {selectedTargetIds.length > 0
                      ? `${selectedTargetIds.length} ${
                          form.goodsTarget.mode === "brands" ? "brand" : "produk"
                        } dipilih`
                      : form.goodsTarget.mode === "brands"
                        ? "Belum ada brand dipilih"
                        : "Belum ada produk dipilih"}
                  </p>
                  {form.goodsTarget.mode === "products" ? (
                    <p className="text-xs text-muted-foreground">
                      Semua ukuran dan warna produk ini termasuk.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Produk baru dari brand terpilih otomatis ikut dalam promo.
                    </p>
                  )}
                </div>
                {!disabled ? (
                  <Button
                    id="discount-goods-target"
                    ref={pickerTriggerRef}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPickerOpen(true)}
                  >
                    {form.goodsTarget.mode === "brands"
                      ? selectedTargetIds.length > 0
                        ? "Ubah pilihan brand"
                        : "Pilih brand"
                      : selectedTargetIds.length > 0
                        ? "Ubah pilihan produk"
                        : "Pilih produk"}
                  </Button>
                ) : null}
              </div>

              {selectedTargetIds.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {selectedTargetIds.slice(0, 12).map((id) => (
                    <Badge key={id} variant="secondary" className="font-normal">
                      {targetLabels[id] ?? id}
                    </Badge>
                  ))}
                  {selectedTargetIds.length > 12 ? (
                    <Badge variant="outline" className="font-normal">
                      +{selectedTargetIds.length - 12} lainnya
                    </Badge>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {targetError ? (
            <p role="alert" className="text-xs text-destructive">
              {targetError}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <fieldset className="min-w-0 space-y-4 border-t pt-6">
        <legend className="text-sm font-semibold">Minimum</legend>
        <DiscountNumberInput
          id="discount-min-subtotal"
          label="Minimum belanja*"
          kind="money"
          value={form.minSubtotal}
          disabled={disabled}
          error={error("minSubtotal")}
          hint={
            isRestrictedGoods
              ? "Dihitung dari barang yang memenuhi syarat setelah harga coret, digabung dari semua cabang."
              : "Setelah harga coret; 0 = tanpa minimum."
          }
          onValueChange={(next) => onChange({ minSubtotal: next })}
        />
      </fieldset>

      <fieldset className="min-w-0 space-y-4 border-t pt-6">
        <legend className="text-sm font-semibold">Jadwal</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="discount-start">Mulai (WIB)</Label>
            <Input
              id="discount-start"
              type="datetime-local"
              value={form.startAt}
              disabled={disabled}
              aria-invalid={error("startAt") ? true : undefined}
              onChange={(event) => onChange({ startAt: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">Kosong = berlaku setelah publish.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="discount-end">Berakhir (WIB)</Label>
            <Input
              id="discount-end"
              type="datetime-local"
              value={form.endAt}
              disabled={disabled}
              aria-invalid={error("endAt") ? true : undefined}
              onChange={(event) => onChange({ endAt: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">Kosong = tanpa tanggal berakhir.</p>
          </div>
        </div>
        {error("startAt") ?? error("endAt") ? (
          <p className="text-xs text-destructive">{error("startAt") ?? error("endAt")}</p>
        ) : null}
      </fieldset>

      <fieldset className="min-w-0 space-y-4 border-t pt-6">
        <legend className="text-sm font-semibold">Batas penggunaan*</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="discount-quota">Kuota pemakaian</Label>
            <Input
              id="discount-quota"
              inputMode="numeric"
              autoComplete="off"
              value={form.quota}
              disabled={disabled}
              aria-invalid={error("capacity.quotaCount") ? true : undefined}
              onChange={(event) => onChange({ quota: event.target.value })}
              placeholder="Kosong = tanpa kuota"
            />
          </div>
          <DiscountNumberInput
            id="discount-budget"
            label="Budget diskon"
            optional
            kind="money"
            value={form.budget}
            disabled={disabled}
            error={error("capacity.budgetAmount")}
            hint="Nol bukan tanpa batas."
            onValueChange={(next) => onChange({ budget: next })}
          />
        </div>
        <p className="text-xs text-muted-foreground">Isi kuota atau budget.</p>
        {error("capacity") ? (
          <p className="text-xs text-destructive">{error("capacity")}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Kuota 1 dihitung per pemakaian kode, bukan per unit barang.
        </p>
      </fieldset>

      <fieldset className="min-w-0 space-y-4 border-t pt-6">
        <legend className="text-sm font-semibold">Batas akun</legend>
        <div className="max-w-xs space-y-2">
          <Label htmlFor="discount-per-client" required>Batas pemakaian per customer</Label>
          <Input
            id="discount-per-client"
            required
            inputMode="numeric"
            autoComplete="off"
            value={form.perClient}
            disabled={disabled}
            aria-invalid={error("capacity.perClientLimit") ? true : undefined}
            onChange={(event) => onChange({ perClient: event.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Untuk customer dengan email akun store terverifikasi.
          </p>
        </div>
      </fieldset>

      {form.goodsTarget.mode !== "all" ? (
        <DiscountTargetPicker
          mode={form.goodsTarget.mode}
          value={selectedTargetIds}
          labels={targetLabels}
          open={pickerOpen}
          triggerRef={pickerTriggerRef}
          onOpenChange={setPickerOpen}
          onApply={(nextIds, nextLabels) => {
            if (form.goodsTarget.mode === "brands") {
              onApplyTarget({ mode: "brands", brandIds: nextIds }, nextLabels);
            } else {
              onApplyTarget({ mode: "products", productIds: nextIds }, nextLabels);
            }
          }}
          onCancel={() => setPickerOpen(false)}
        />
      ) : null}

      <ConfirmDialog
        open={pendingSwitch !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSwitch(null);
        }}
        title="Ganti target?"
        description="Ganti target? Pilihan sebelumnya akan dihapus."
        confirmLabel="Ganti target"
        cancelLabel="Batal"
        onConfirm={() => {
          const action = pendingSwitch;
          setPendingSwitch(null);
          if (!action) return;
          if (action.kind === "shipping") {
            applyBenefitKind("shipping");
          } else {
            applyTargetMode(action.nextMode);
          }
        }}
      />
    </div>
  );
}
