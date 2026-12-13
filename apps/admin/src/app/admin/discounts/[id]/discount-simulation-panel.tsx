"use client";

import { Loader2, PlayCircle, Plus, Trash2 } from "lucide-react";
import type { GoodsTarget } from "@marketplace/db/src/discount-target";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export interface SimulationResult {
  simulation: true;
  offerId: string;
  draftRevisionId: string;
  draftVersion: number;
  goodsTarget?: GoodsTarget;
  targetSubtotal?: string;
  minimumShortfall?: string | null;
  targetMatched?: boolean;
  applied: boolean;
  eligible: boolean;
  minSubtotal: string;
  breakdown: {
    subtotal: string;
    goodsDiscount: string;
    netGoods: string;
    shippingBeforeSubsidy: string;
    shippingSubsidy: string;
    shippingNet: string;
    ppnRatePercent: string;
    ppnAmount: string;
    total: string;
    lines: {
      variantId: string;
      quantity: number;
      sourceUnitPrice: string;
      goodsDiscountAmount: string;
      netLineAmount: string;
    }[];
  };
  notice: string;
}

export interface SimulationLineForm {
  variantId: string;
  unitPrice: string;
  quantity: string;
}

export interface SimulationForm {
  lines: SimulationLineForm[];
  fulfillment: "pickup" | "delivery";
  shipping: string;
}

function rupiah(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return `Rp ${BigInt(value).toLocaleString("id-ID")}`;
}

/**
 * Tab **Simulasi**. Memakai versi draft tersimpan yang eksplisit; bila
 * konfigurasi masih dirty, aksi yang tersedia adalah **Simpan draft dan
 * simulasikan** (bukan save khusus tab). Input keranjang bukan konfigurasi
 * promo dan tidak ikut tersimpan.
 */
export function DiscountSimulationPanel(props: {
  form: SimulationForm;
  goodsTarget?: GoodsTarget;
  onFormChange: (patch: Partial<SimulationForm>) => void;
  result: SimulationResult | null;
  stale: boolean;
  dirty: boolean;
  busy: boolean;
  disabled: boolean;
  error: string | null;
  onRun: () => void;
}) {
  const { form, goodsTarget, onFormChange, result, stale, dirty, busy, disabled, error } = props;
  const isTargeted = goodsTarget !== undefined && goodsTarget.mode !== "all";
  const resultIsTargeted =
    result?.goodsTarget !== undefined && result.goodsTarget.mode !== "all";

  function updateLine(index: number, patch: Partial<SimulationLineForm>) {
    const next = form.lines.map((line, i) => (i === index ? { ...line, ...patch } : line));
    onFormChange({ lines: next });
  }

  function addLine() {
    onFormChange({
      lines: [
        ...form.lines,
        { variantId: "", unitPrice: "100000", quantity: "1" },
      ],
    });
  }

  function removeLine(index: number) {
    if (form.lines.length <= 1) return;
    onFormChange({ lines: form.lines.filter((_, i) => i !== index) });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Simulasi</h2>
        </CardTitle>
        <CardDescription>
          Menghitung contoh dari draft tersimpan. Bukan quote, bukan pesanan, dan
          tidak menahan stok atau kuota.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {isTargeted ? (
          <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
            Promo ini memakai target produk/brand. Masukkan ID varian katalog yang valid
            dan harga satuan setelah harga coret untuk menguji perhitungan target.
          </p>
        ) : null}

        <div className="space-y-3">
          {form.lines.map((line, index) => (
            <div
              key={index}
              className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="space-y-2 lg:col-span-2">
                <Label htmlFor={index === 0 ? "sim-variant" : `sim-variant-${index}`}>
                  Variant ID {index > 0 ? `#${index + 1}` : ""}
                </Label>
                <Input
                  id={index === 0 ? "sim-variant" : `sim-variant-${index}`}
                  value={line.variantId}
                  disabled={disabled}
                  placeholder={isTargeted ? "ID varian katalog" : "sim-1"}
                  onChange={(event) => updateLine(index, { variantId: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={index === 0 ? "sim-price" : `sim-price-${index}`}>
                  Harga satuan (Rp)
                </Label>
                <Input
                  id={index === 0 ? "sim-price" : `sim-price-${index}`}
                  inputMode="numeric"
                  value={line.unitPrice}
                  disabled={disabled}
                  onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1 space-y-2">
                  <Label htmlFor={index === 0 ? "sim-qty" : `sim-qty-${index}`}>Jumlah</Label>
                  <Input
                    id={index === 0 ? "sim-qty" : `sim-qty-${index}`}
                    inputMode="numeric"
                    value={line.quantity}
                    disabled={disabled}
                    onChange={(event) => updateLine(index, { quantity: event.target.value })}
                  />
                </div>
                {form.lines.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    aria-label={`Hapus baris simulasi ${index + 1}`}
                    onClick={() => removeLine(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || form.lines.length >= 20}
              onClick={addLine}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Tambah baris barang
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="sim-fulfillment">Pengiriman</Label>
            <Select
              value={form.fulfillment}
              disabled={disabled}
              onValueChange={(value) =>
                onFormChange({ fulfillment: value as "pickup" | "delivery" })
              }
            >
              <SelectTrigger id="sim-fulfillment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pickup">Ambil di toko</SelectItem>
                <SelectItem value="delivery">Kirim</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sim-shipping">Ongkir (Rp)</Label>
            <Input
              id="sim-shipping"
              inputMode="numeric"
              value={form.shipping}
              disabled={disabled || form.fulfillment === "pickup"}
              onChange={(event) => onFormChange({ shipping: event.target.value })}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Button onClick={props.onRun} disabled={disabled || busy} variant="outline">
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <PlayCircle className="mr-2 h-4 w-4" />
            )}
            {dirty ? "Simpan draft dan simulasikan" : "Jalankan simulasi"}
          </Button>
          {dirty ? (
            <p className="text-xs text-muted-foreground">
              Konfigurasi disimpan sebagai draft lebih dulu supaya simulasi memakai
              versi yang tersimpan.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        {!result ? (
          <p className="text-sm text-muted-foreground">
            Jalankan simulasi untuk melihat potongan dan total bayar.
          </p>
        ) : (
          <div className="space-y-4">
            {stale ? (
              <p className="rounded-md border border-[color:var(--status-progress-border)] bg-[color:var(--status-progress-background)] p-3 text-sm text-[color:var(--status-progress-foreground)]">
                Konfigurasi berubah setelah simulasi ini dijalankan. Jalankan lagi
                untuk hasil terkini.
              </p>
            ) : null}
            <div className="rounded-md border p-4 text-sm">
              <p className="font-medium">
                {result.applied
                  ? "Potongan diterapkan"
                  : resultIsTargeted && result.targetMatched === false
                    ? "Potongan tidak diterapkan (tidak ada barang yang cocok dengan target)"
                    : result.minimumShortfall
                      ? `Potongan tidak diterapkan (kurang ${rupiah(result.minimumShortfall)} untuk produk yang memenuhi syarat)`
                      : "Potongan tidak diterapkan (minimum belum terpenuhi atau nilai potongan 0)"}
              </p>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                {[
                  [
                    resultIsTargeted ? "Subtotal semua barang" : "Subtotal",
                    rupiah(result.breakdown.subtotal),
                  ],
                  ...(resultIsTargeted
                    ? [["Subtotal target", rupiah(result.targetSubtotal ?? "0")]]
                    : []),
                  ...(result.minimumShortfall
                    ? [["Kekurangan minimum", rupiah(result.minimumShortfall)]]
                    : []),
                  ["Diskon barang", rupiah(result.breakdown.goodsDiscount)],
                  ["Subtotal setelah diskon", rupiah(result.breakdown.netGoods)],
                  ["Ongkir sebelum subsidi", rupiah(result.breakdown.shippingBeforeSubsidy)],
                  ["Subsidi ongkir", rupiah(result.breakdown.shippingSubsidy)],
                  ["PPN " + result.breakdown.ppnRatePercent + "%", rupiah(result.breakdown.ppnAmount)],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3 sm:col-span-2">
                  <dt className="font-medium">Total bayar</dt>
                  <dd className="font-semibold">{rupiah(result.breakdown.total)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">{result.notice}</p>
            </div>
            <div className="max-w-full overflow-x-auto rounded-md border">
              <Table aria-label="Rincian simulasi">
                <TableHeader>
                  <TableRow>
                    <TableHead>Varian</TableHead>
                    <TableHead>Jumlah</TableHead>
                    <TableHead>Harga satuan</TableHead>
                    <TableHead>Potongan</TableHead>
                    <TableHead>Total baris</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.breakdown.lines.map((line) => (
                    <TableRow key={line.variantId}>
                      <TableCell className="font-mono text-xs">{line.variantId}</TableCell>
                      <TableCell>{line.quantity}</TableCell>
                      <TableCell>{rupiah(line.sourceUnitPrice)}</TableCell>
                      <TableCell>{rupiah(line.goodsDiscountAmount)}</TableCell>
                      <TableCell>{rupiah(line.netLineAmount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
