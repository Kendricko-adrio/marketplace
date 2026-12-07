"use client";

import type { MutableRefObject } from "react";
import { MapPin, Package, Phone, TriangleAlert, Truck } from "lucide-react";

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
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { PACKING_FAILURE_REASONS } from "@/lib/delivery-follow-up-contract";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import {
  PACKING_FAILURE_REASON_LABELS,
  type OrderDetail,
} from "./order-summary-cards";

export interface OrderDeliveryDialogsProps {
  order: OrderDetail;
  normalConfirmation: "packing" | "book" | "handoff" | null;
  shippingFormKind:
    | "packing-failure"
    | "release-booking"
    | "finish-manually"
    | null;
  shippingActionPending: boolean;
  shippingStale: boolean;
  shippingReasonInput: string;
  shippingReferenceInput: string;
  proofAttempt: number | null;
  absenceConfirmed: boolean;
  operationClosed: boolean;
  normalOpener: MutableRefObject<HTMLButtonElement | null>;
  specialOpener: MutableRefObject<HTMLButtonElement | null>;
  onCloseNormalConfirmation: () => void;
  onCloseShippingForm: () => void;
  onReasonChange: (value: string) => void;
  onReferenceChange: (value: string) => void;
  onAbsenceConfirmedChange: (checked: boolean) => void;
  onOperationClosedChange: (checked: boolean) => void;
  onRunShipmentAction: (
    action:
      | "packing"
      | "book"
      | "handoff"
      | "packing-failure"
      | "release-booking"
      | "finish-manually"
  ) => void;
  onRestoreFocus: (opener: HTMLButtonElement | null) => void;
}

/**
 * Dialog konfirmasi aksi pemenuhan delivery normal (packing, book, handoff)
 * dan penanganan khusus (packing-failure, release-booking, finish-manually).
 */
export function OrderDeliveryDialogs({
  order,
  normalConfirmation,
  shippingFormKind,
  shippingActionPending,
  shippingStale,
  shippingReasonInput,
  shippingReferenceInput,
  proofAttempt,
  absenceConfirmed,
  operationClosed,
  normalOpener,
  specialOpener,
  onCloseNormalConfirmation,
  onCloseShippingForm,
  onReasonChange,
  onReferenceChange,
  onAbsenceConfirmedChange,
  onOperationClosedChange,
  onRunShipmentAction,
  onRestoreFocus,
}: OrderDeliveryDialogsProps) {
  const deliverySnapshot = order.deliverySnapshot;

  return (
    <>
      <Dialog
        open={normalConfirmation !== null}
        onOpenChange={(open) => {
          if (!open && !shippingActionPending) onCloseNormalConfirmation();
        }}
      >
        <DialogContent
          className={
            normalConfirmation === "book"
              ? "max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl sm:max-w-xl"
              : "max-h-[90vh] overflow-y-auto sm:max-w-lg"
          }
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus(normalOpener.current);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {normalConfirmation === "packing"
                ? "Tandai barang siap?"
                : normalConfirmation === "handoff"
                  ? "Catat serah terima?"
                  : "Pesan pengiriman?"}
            </DialogTitle>
            <DialogDescription>
              {normalConfirmation === "packing"
                ? "Pastikan barang, jumlah, kondisi, dan kemasan sudah diperiksa sesuai layanan yang dipilih."
                : normalConfirmation === "handoff"
                  ? "Konfirmasi serah terima fisik kepada kurir."
                  : "Data mengikuti order saat checkout."}
            </DialogDescription>
          </DialogHeader>

          {normalConfirmation === "packing" ? (
            <p className="text-sm">
              Tindakan ini mencatat barang siap. Pengiriman belum dipesan.
            </p>
          ) : normalConfirmation === "handoff" ? (
            <div className="space-y-3 text-sm">
              <p>
                Kurir / service:{" "}
                {deliverySnapshot?.service.name ?? "Belum tersedia"}
              </p>
              <p>Resi: {order.shipment?.awb ?? "Belum tersedia"}</p>
              <p>
                Lakukan hanya setelah barang benar-benar Anda serahkan kepada
                kurir.
              </p>
              <p>Ini bukan bukti barang diterima pelanggan.</p>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <section
                aria-labelledby="booking-goods-title"
                className="overflow-hidden rounded-lg border"
              >
                <h3
                  id="booking-goods-title"
                  className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2.5 font-semibold"
                >
                  <Package
                    className="h-4 w-4 text-muted-foreground"
                    aria-hidden="true"
                  />{" "}
                  Barang
                </h3>
                <ul className="divide-y px-4">
                  {order.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 break-words">
                        <p className="font-medium leading-5">
                          {item.productName}
                        </p>
                        {item.variantInfo && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {item.variantInfo}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-medium tabular-nums">
                        Jumlah {item.quantity}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section
                aria-labelledby="booking-destination-title"
                className="overflow-hidden rounded-lg border"
              >
                <h3
                  id="booking-destination-title"
                  className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2.5 font-semibold"
                >
                  <MapPin
                    className="h-4 w-4 text-muted-foreground"
                    aria-hidden="true"
                  />{" "}
                  Tujuan pengiriman
                </h3>
                <div className="space-y-2 break-words px-4 py-3">
                  <p className="font-medium">
                    {deliverySnapshot?.address.recipientName}
                  </p>
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{" "}
                    {deliverySnapshot?.address.phone}
                  </p>
                  <div className="border-t pt-2 leading-relaxed">
                    <p>{deliverySnapshot?.address.fullAddress}</p>
                    <p className="text-muted-foreground">
                      {deliverySnapshot?.address.province} ·{" "}
                      {deliverySnapshot?.address.city} ·{" "}
                      {deliverySnapshot?.address.district} ·{" "}
                      {deliverySnapshot?.address.area}
                    </p>
                    <p className="text-muted-foreground">
                      Kode pos {deliverySnapshot?.address.postalCode}
                    </p>
                  </div>
                </div>
              </section>

              <section
                aria-label="Layanan pengiriman"
                className="rounded-lg border bg-muted/30 px-4 py-3"
              >
                <dl className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Truck className="h-4 w-4" aria-hidden="true" /> Kurir /
                      service
                    </dt>
                    <dd className="mt-1.5 break-words font-medium">
                      {deliverySnapshot?.service.name ?? "Belum tersedia"}
                    </dd>
                  </div>
                  <div className="border-t pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0 sm:text-right">
                    <dt className="text-xs text-muted-foreground">
                      Ongkir checkout
                    </dt>
                    <dd className="mt-1 text-lg font-semibold tabular-nums">
                      Rp {Number(order.shippingCost).toLocaleString("id-ID")}
                    </dd>
                  </div>
                </dl>
              </section>

              <div
                role="note"
                aria-labelledby="booking-caution-title"
                className={`flex gap-3 rounded-lg border px-4 py-3 ${getStatusToneClassName("progress")}`}
              >
                <TriangleAlert
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h3 id="booking-caution-title" className="font-semibold">
                    Sebelum memesan
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed">
                    Konfirmasi mengirim permintaan booking ke provider.
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed">
                    <li>Booking belum berarti barang diserahkan ke kurir.</li>
                    <li>Jika hasil belum pasti, jangan pesan ulang.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          <DialogFooter
            className={
              normalConfirmation === "book"
                ? "gap-2 border-t pt-4 sm:gap-0"
                : undefined
            }
          >
            <Button
              variant="outline"
              disabled={shippingActionPending}
              onClick={onCloseNormalConfirmation}
            >
              Batal
            </Button>
            <Button
              disabled={shippingActionPending || shippingStale}
              onClick={() =>
                normalConfirmation && onRunShipmentAction(normalConfirmation)
              }
            >
              {shippingActionPending
                ? "Memproses…"
                : normalConfirmation === "packing"
                  ? "Tandai siap"
                  : normalConfirmation === "handoff"
                    ? "Barang sudah diserahkan"
                    : "Pesan pengiriman"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={shippingFormKind === "packing-failure"}
        onOpenChange={(open) => {
          if (!open && !shippingActionPending) onCloseShippingForm();
        }}
      >
        <DialogContent
          className="max-h-[90vh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus(specialOpener.current);
          }}
        >
          <DialogHeader>
            <DialogTitle>Laporkan kendala barang?</DialogTitle>
            <DialogDescription>
              Pilih alasan baku (wajib) dan tinjau konsekuensi pemenuhan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Kendala ini memblokir pemenuhan berikutnya; order tetap dalam
              proses dan pembayaran tetap lunas. Tindakan ini tidak melakukan
              refund, membatalkan SO, mengembalikan stok, atau mengirim
              komunikasi otomatis.
            </p>
            <RadioGroup
              aria-label="Alasan pemenuhan"
              value={shippingReasonInput}
              onValueChange={onReasonChange}
              className="gap-2"
            >
              {PACKING_FAILURE_REASONS.map((reasonCode) => {
                const itemId = `packing-failure-${reasonCode}`;
                return (
                  <div
                    key={reasonCode}
                    className="flex items-center space-x-2 rounded-md border px-3 py-2"
                  >
                    <RadioGroupItem value={reasonCode} id={itemId} />
                    <Label
                      htmlFor={itemId}
                      className="flex-1 cursor-pointer font-normal"
                    >
                      {PACKING_FAILURE_REASON_LABELS[reasonCode]}
                    </Label>
                  </div>
                );
              })}
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={shippingActionPending}
              onClick={onCloseShippingForm}
            >
              Batalkan
            </Button>
            <Button
              size="sm"
              disabled={shippingActionPending || !shippingReasonInput}
              onClick={() => onRunShipmentAction("packing-failure")}
            >
              {shippingActionPending ? "Memproses…" : "Laporkan kendala"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={shippingFormKind === "release-booking"}
        onOpenChange={(open) => {
          if (!open && !shippingActionPending) onCloseShippingForm();
        }}
      >
        <DialogContent
          className="max-h-[90vh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus(specialOpener.current);
          }}
        >
          <DialogHeader>
            <DialogTitle>Lepas tahanan booking?</DialogTitle>
            <DialogDescription>
              Bukti untuk percobaan saat ini, bukan izin booking otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="space-y-1.5">
              <Label htmlFor="releaseReference">Referensi konfirmasi</Label>
              <Input
                id="releaseReference"
                value={shippingReferenceInput}
                onChange={(e) => onReferenceChange(e.target.value)}
                placeholder="cth. JUBELIO-CONF-2026-0001"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="releaseReason">Alasan / ringkasan konfirmasi</Label>
              <Input
                id="releaseReason"
                value={shippingReasonInput}
                onChange={(e) => onReasonChange(e.target.value)}
                placeholder="Alasan singkat rilis"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Order: {order.id} · Percobaan bukti:{" "}
              {proofAttempt ?? "Belum tersedia"} · Sumber bukti: Konfirmasi
              Jubelio
            </p>
            <div className="flex items-start gap-2">
              <Checkbox
                id="releaseAbsenceConfirmed"
                checked={absenceConfirmed}
                onCheckedChange={(checked) =>
                  onAbsenceConfirmedChange(checked === true)
                }
              />
              <Label
                htmlFor="releaseAbsenceConfirmed"
                className="cursor-pointer font-normal leading-snug"
              >
                Jubelio mengonfirmasi booking tidak terbentuk untuk percobaan
                ini.
              </Label>
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="releaseOperationClosed"
                checked={operationClosed}
                onCheckedChange={(checked) =>
                  onOperationClosedChange(checked === true)
                }
              />
              <Label
                htmlFor="releaseOperationClosed"
                className="cursor-pointer font-normal leading-snug"
              >
                Jubelio mengonfirmasi operasi permintaan awal untuk percobaan
                ini sudah ditutup.
              </Label>
            </div>
            <p className="text-xs text-muted-foreground">
              Timeout, 404, hasil pencarian kosong, dan waktu tunggu bukan bukti
              bahwa booking tidak terbentuk. Tindakan ini mengembalikan
              pengiriman ke tahap Barang siap tanpa memesan pengiriman baru.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={shippingActionPending}
              onClick={onCloseShippingForm}
            >
              Batalkan
            </Button>
            <Button
              size="sm"
              disabled={
                shippingActionPending ||
                !shippingReferenceInput.trim() ||
                !shippingReasonInput.trim() ||
                !absenceConfirmed ||
                !operationClosed ||
                proofAttempt !== order.shipment?.attemptCount
              }
              onClick={() => onRunShipmentAction("release-booking")}
            >
              {shippingActionPending ? "Memproses…" : "Konfirmasi rilis"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={shippingFormKind === "finish-manually"}
        onOpenChange={(open) => {
          if (!open && !shippingActionPending) onCloseShippingForm();
        }}
      >
        <DialogContent
          className="max-h-[90vh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus(specialOpener.current);
          }}
        >
          <DialogHeader>
            <DialogTitle>Selesaikan order secara manual?</DialogTitle>
            <DialogDescription>
              Penutupan khusus, bukan bukti penerimaan pelanggan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p>
              Order: {order.id} · Resi: {order.shipment?.awb ?? "Belum tersedia"}
            </p>
            <p>
              Bukti saat ini: {order.shipment?.latestStatus ?? "Belum tersedia"}{" "}
              · Serah terima:{" "}
              {order.shipment?.handedOverAt
                ? new Date(order.shipment.handedOverAt).toLocaleString("id-ID")
                : "Belum tercatat"}
            </p>
            <p>
              Order akan ditutup dengan hasil Selesai manual. Pembayaran tetap
              lunas.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>
                Tidak mengonfirmasi barang diterima pelanggan dan tidak membuat
                status DELIVERED atau bukti penerimaan.
              </li>
              <li>Tidak melakukan refund.</li>
              <li>Tidak menyesuaikan stok.</li>
              <li>Tidak membatalkan Sales Order (SO).</li>
              <li>Tidak mengirim komunikasi otomatis.</li>
            </ul>
            <div className="space-y-1.5">
              <Label htmlFor="manualReason">Alasan penutupan</Label>
              <Input
                id="manualReason"
                value={shippingReasonInput}
                onChange={(e) => onReasonChange(e.target.value)}
                placeholder="Alasan selesai manual"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={shippingActionPending}
              onClick={onCloseShippingForm}
            >
              Batalkan
            </Button>
            <Button
              size="sm"
              disabled={shippingActionPending || !shippingReasonInput.trim()}
              onClick={() => onRunShipmentAction("finish-manually")}
            >
              {shippingActionPending ? "Memproses…" : "Konfirmasi selesai manual"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
