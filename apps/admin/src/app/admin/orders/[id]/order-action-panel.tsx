"use client";

import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Loader2,
  PackageCheck,
  RefreshCw,
  RotateCw,
  TriangleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type StatusTone,
} from "@marketplace/ui/src/lib/status-presentation";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import {
  PACKING_FAILURE_REASON_LABELS,
  type OrderDetail,
} from "./order-summary-cards";

const HANDOFF_BLOCKED_TRACKING_STATUSES = [
  "PICKED_UP",
  "ON_DELIVERY",
  "DELIVERED",
  "ON_HOLD",
  "RETURNED",
  "CANCELED",
  "SHIPMENT_ISSUE",
];

export interface OrderActionPanelProps {
  order: OrderDetail;
  isDeliveryOrder: boolean;
  nextStepTone: StatusTone;
  shippingStale: boolean;
  shippingActionPending: boolean;
  shippingError: string;
  canPackDelivery: boolean;
  packLocked: boolean;
  canBookDelivery: boolean;
  canUseSpecial: boolean;
  canMarkPackingFailure: boolean;
  bookingAmbiguous: boolean;
  canFinishManually: boolean;
  deliveryFailed: boolean;
  canVerifyPickup: boolean;
  isBranchAdmin: boolean;
  canEditOrders: boolean;
  onOpenNormalConfirmation: (action: "packing" | "book" | "handoff") => void;
  onOpenShippingForm: (
    kind: "packing-failure" | "release-booking" | "finish-manually"
  ) => void;
  onRunReconcile: () => void;
  onReloadDetail: () => void;
  onOpenPickupModal: () => void;
}

function getPickupGuidance(
  order: OrderDetail,
  canVerifyPickup: boolean,
  isBranchAdmin: boolean,
  canEditOrders: boolean
): { tone: StatusTone; headline: string; details: string[] } {
  switch (order.status) {
    case "ready_for_pickup": {
      const details: string[] = [];
      if (!canVerifyPickup) {
        if (!canEditOrders) {
          details.push(
            "Hanya dapat dilihat. Anda tidak memiliki izin mengubah order."
          );
        } else if (!isBranchAdmin) {
          details.push(
            "Verifikasi pickup hanya dapat dilakukan oleh admin cabang terkait."
          );
        }
      }
      return {
        tone: "ready",
        headline:
          "Pesanan siap diambil. Minta kode pickup 6 digit dari customer untuk menyelesaikan pesanan.",
        details,
      };
    }
    case "pending_payment":
      return {
        tone: "waiting",
        headline: "Menunggu pembayaran customer.",
        details: [
          "Tindakan pemenuhan belum tersedia sampai pembayaran berhasil diverifikasi.",
        ],
      };
    case "processing":
      return {
        tone: "progress",
        headline: "Pesanan sedang disiapkan.",
        details: [
          "Kode pickup akan dibuat otomatis saat pesanan siap diambil.",
        ],
      };
    case "completed":
      return {
        tone: "success",
        headline: "Pesanan selesai.",
        details: ["Tidak ada tindakan pemenuhan lanjutan."],
      };
    case "cancelled":
      return {
        tone: "cancelled",
        headline: "Pesanan ini dibatalkan.",
        details: ["Tidak ada tindakan pemenuhan lanjutan."],
      };
    case "failed_payment": {
      const details: string[] = [];
      if (order.paymentFailureReason) {
        details.push(order.paymentFailureReason);
      }
      if (order.midtransFailureStatus) {
        details.push(`Status Midtrans: ${order.midtransFailureStatus}`);
      }
      return {
        tone: "error",
        headline: "Pembayaran gagal.",
        details,
      };
    }
    default:
      return {
        tone: "neutral",
        headline: "Tinjau status pesanan sebelum mengambil tindakan.",
        details: [],
      };
  }
}

/**
 * Panel Tindakan Admin terdedikasi untuk order detail (delivery & pickup).
 * Menggabungkan panduan langkah berikutnya, aksi utama, aksi sekunder, dan penanganan khusus
 * agar terpisah tegas dari detail informasi read-only pesanan.
 */
export function OrderActionPanel({
  order,
  isDeliveryOrder,
  nextStepTone,
  shippingStale,
  shippingActionPending,
  shippingError,
  canPackDelivery,
  packLocked,
  canBookDelivery,
  canUseSpecial,
  canMarkPackingFailure,
  bookingAmbiguous,
  canFinishManually,
  deliveryFailed,
  canVerifyPickup,
  isBranchAdmin,
  canEditOrders,
  onOpenNormalConfirmation,
  onOpenShippingForm,
  onRunReconcile,
  onReloadDetail,
  onOpenPickupModal,
}: OrderActionPanelProps) {
  const shipmentState = order.shipment?.state ?? null;
  const canHandoffDelivery =
    isDeliveryOrder &&
    shipmentState === "booked" &&
    !order.shipment?.handedOverAt &&
    canUseSpecial &&
    order.workflow?.tracking?.handoff === true &&
    !HANDOFF_BLOCKED_TRACKING_STATUSES.includes(
      order.shipment?.latestStatus ?? ""
    );

  const canReconcileTracking =
    isDeliveryOrder &&
    shipmentState === "booked" &&
    canUseSpecial &&
    order.workflow?.tracking?.reconcile === true;

  const canReleaseBooking =
    canUseSpecial &&
    order.workflow?.special?.release === true &&
    shipmentState === "booking_unknown";

  const hasSpecialContent =
    deliveryFailed ||
    canMarkPackingFailure ||
    canReleaseBooking ||
    canFinishManually ||
    Boolean(order.deliveryManualReason) ||
    (order.bookingReviews ?? []).length > 0;

  const pickupGuidance = !isDeliveryOrder
    ? getPickupGuidance(order, canVerifyPickup, isBranchAdmin, canEditOrders)
    : null;

  const guidanceTone: StatusTone = isDeliveryOrder
    ? nextStepTone
    : (pickupGuidance?.tone ?? "neutral");

  const hasPrimaryDeliveryAction =
    canPackDelivery ||
    canBookDelivery ||
    canHandoffDelivery ||
    Boolean(shipmentState === "booked" && order.shipment?.handedOverAt) ||
    bookingAmbiguous;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b bg-muted/20 px-5 py-4">
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <ClipboardCheck
            className="h-4 w-4 text-primary"
            aria-hidden="true"
          />
          Tindakan Admin
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4 p-5">
        <section
          aria-label="Langkah berikutnya"
          className={`rounded-lg border p-3.5 text-sm ${getStatusToneClassName(guidanceTone)}`}
        >
          <div className="min-w-0 space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider">
              Langkah berikutnya
            </h3>
            {isDeliveryOrder ? (
              <>
                <p className="font-semibold leading-snug">
                  {order.workflow?.stage.guidance}
                </p>
                {order.workflow?.stage.label === "Siapkan barang" && (
                  <p className="text-xs leading-relaxed">
                    Periksa barang, jumlah, kondisi, dan kemasan sesuai layanan
                    yang dipilih.
                  </p>
                )}
                {order.workflow?.stage.label === "Verifikasi tertunda" && (
                  <p className="text-xs leading-relaxed">
                    Verifikasi transaksi Jubelio belum selesai. Koordinasikan
                    dengan Jubelio support tanpa meminta pembayaran ulang;
                    pemulihan dilakukan sistem.
                  </p>
                )}
                {order.deliveryFailureCode && (
                  <p className="text-xs leading-relaxed">
                    Kendala ini memblokir pemenuhan berikutnya. Koordinasikan
                    penyelesaian dan komunikasi pelanggan di luar aplikasi.
                  </p>
                )}
                {shipmentState === "booking_unknown" && (
                  <p className="text-xs leading-relaxed">
                    Booking mungkin sudah terbentuk. Konfirmasi ke Jubelio
                    apakah booking terbentuk dan operasi awal sudah ditutup
                    sebelum mengambil tindakan lanjutan.
                  </p>
                )}
                {shipmentState === "booking_dispatched" && (
                  <p className="text-xs leading-relaxed">
                    Permintaan sudah dikirim; hasilnya belum tercatat.
                    Koordinasikan dengan Jubelio support.
                  </p>
                )}
                {!order.workflow?.stage.terminal &&
                  order.shipment?.latestStatus === "CANCELED" && (
                    <p className="text-xs leading-relaxed">
                      Pembatalan pengiriman bukan pembatalan order.
                      Koordinasikan penyelesaian bisnis di luar aplikasi.
                    </p>
                  )}
                {order.workflow?.stage.label === "Selesai manual" && (
                  <p className="text-xs leading-relaxed">
                    Penutupan manual bukan konfirmasi barang diterima pelanggan.
                  </p>
                )}
                {order.workflow?.access.reasons.map((reason) => (
                  <p key={reason} className="text-xs leading-relaxed">
                    {reason}
                  </p>
                ))}
                {order.workflow?.eligibility.blocker &&
                  !order.workflow.stage.terminal && (
                    <p className="text-xs leading-relaxed">
                      {order.workflow.eligibility.blocker}
                    </p>
                  )}
                {(shippingStale ||
                  !order.workflow ||
                  !order.workflow.eligibility.known) && (
                  <p className="text-xs leading-relaxed">
                    Kelayakan tindakan belum dapat dipastikan. Muat ulang detail
                    sebelum melanjutkan.
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="font-semibold leading-snug">
                  {pickupGuidance?.headline}
                </p>
                {pickupGuidance?.details.map((detail) => (
                  <p key={detail} className="text-xs leading-relaxed">
                    {detail}
                  </p>
                ))}
              </>
            )}
          </div>
        </section>

        {shippingError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{shippingError}</span>
          </div>
        )}

        {/* Primary Action Area */}
        {isDeliveryOrder ? (
          hasPrimaryDeliveryAction && (
            <div className="space-y-2.5">
              {canPackDelivery && (
                <Button
                  className="w-full gap-2"
                  disabled={shippingActionPending || packLocked}
                  onClick={() => onOpenNormalConfirmation("packing")}
                >
                  {shippingActionPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  )}
                  Tandai siap
                </Button>
              )}

              {canBookDelivery && (
                <Button
                  className="w-full gap-2"
                  disabled={shippingActionPending}
                  onClick={() => onOpenNormalConfirmation("book")}
                >
                  {shippingActionPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  )}
                  Pesan pengiriman
                </Button>
              )}

              {canHandoffDelivery && (
                <Button
                  className="w-full gap-2"
                  disabled={shippingActionPending}
                  onClick={() => onOpenNormalConfirmation("handoff")}
                >
                  {shippingActionPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  )}
                  Catat serah terima
                </Button>
              )}

              {shipmentState === "booked" && order.shipment?.handedOverAt && (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-background)] p-3 text-xs text-[var(--status-success-foreground)]">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-medium leading-relaxed">
                    Serah terima dicatat:{" "}
                    {new Date(order.shipment.handedOverAt).toLocaleString(
                      "id-ID"
                    )}
                  </span>
                </div>
              )}

              {bookingAmbiguous && (
                <div
                  className={`rounded-lg border p-3 text-xs leading-relaxed ${getStatusToneClassName("progress")}`}
                >
                  {order.workflow?.stage.guidance} Tidak ada POST ulang.
                </div>
              )}
            </div>
          )
        ) : (
          canVerifyPickup && (
            <Button className="w-full gap-2" onClick={onOpenPickupModal}>
              <PackageCheck className="h-4 w-4" aria-hidden="true" />
              Verifikasi Pickup
            </Button>
          )
        )}

        {/* Secondary / Utility Actions */}
        <div className="space-y-2 border-t pt-4">
          {canReconcileTracking && (
            <Button
              variant="outline"
              size="sm"
              className="w-full gap-2"
              disabled={shippingActionPending}
              onClick={onRunReconcile}
            >
              {shippingActionPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              Perbarui tracking
            </Button>
          )}

          <Button
            data-detail-reload
            variant="outline"
            size="sm"
            className="w-full gap-2"
            disabled={shippingActionPending}
            onClick={onReloadDetail}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            Muat ulang detail
          </Button>
        </div>

        {/* Exception / Special Handling Actions (Delivery) */}
        {isDeliveryOrder && (
          <details id="special-handling" className="group border-t pt-4">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
              <span>Penanganan khusus</span>
              <ChevronDown
                className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>

            <div className="mt-3 space-y-3">
              {deliveryFailed && (
                <p
                  role="status"
                  className={`rounded-lg border p-3 text-xs leading-relaxed ${getStatusToneClassName("progress")}`}
                >
                  Tidak dapat dipenuhi:{" "}
                  {PACKING_FAILURE_REASON_LABELS[
                    order.deliveryFailureCode ?? ""
                  ] ?? "Kendala packing"}
                  . Pesanan tetap paid; tindak lanjut dan komunikasi dilakukan
                  staf di luar aplikasi.
                </p>
              )}

              {canMarkPackingFailure && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full gap-2"
                  disabled={shippingActionPending}
                  onClick={() => onOpenShippingForm("packing-failure")}
                >
                  <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                  Laporkan kendala barang
                </Button>
              )}

              {canReleaseBooking && (
                <div
                  className={`space-y-2 rounded-lg border p-3 text-xs ${getStatusToneClassName("progress")}`}
                >
                  <p className="font-medium leading-snug">
                    Booking belum pasti — lepaskan hanya dengan konfirmasi
                    Jubelio.
                  </p>
                  <p>
                    Percobaan:{" "}
                    {order.shipment?.attemptCount ?? "Belum tersedia"} ·
                    Dikirim:{" "}
                    {order.shipment?.dispatchedAt
                      ? new Date(order.shipment.dispatchedAt).toLocaleString(
                          "id-ID"
                        )
                      : "Belum tercatat"}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-2"
                    disabled={shippingActionPending}
                    onClick={() => onOpenShippingForm("release-booking")}
                  >
                    Lepas tahanan booking
                  </Button>
                </div>
              )}

              {canFinishManually && (
                <div className="space-y-2 rounded-lg border p-3 text-xs">
                  <p className="leading-relaxed text-muted-foreground">
                    Selesaikan manual dengan alasan wajib jika pengiriman
                    terkendala atau sudah diserahterimakan tanpa bukti kurir.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-2"
                    disabled={shippingActionPending}
                    onClick={() => onOpenShippingForm("finish-manually")}
                  >
                    Selesaikan manual
                  </Button>
                </div>
              )}

              {order.deliveryManualReason && (
                <p className="rounded-md bg-muted/40 p-2.5 text-xs leading-relaxed text-muted-foreground">
                  Alasan penutupan manual: {order.deliveryManualReason} · Actor:{" "}
                  {order.deliveryManualBy ?? "Belum tersedia"} · Waktu:{" "}
                  {order.deliveryManualAt
                    ? new Date(order.deliveryManualAt).toLocaleString("id-ID")
                    : "Belum tercatat"}
                </p>
              )}

              {(order.bookingReviews ?? []).map((review) => (
                <p
                  key={`${review.attemptNumber}-${review.reference}`}
                  className="rounded-md bg-muted/40 p-2.5 text-xs leading-relaxed text-muted-foreground"
                >
                  Bukti Jubelio disimpan · Percobaan {review.attemptNumber} ·
                  Referensi {review.reference} · {review.reason} · Waktu
                  disimpan: {new Date(review.createdAt).toLocaleString("id-ID")}
                </p>
              ))}

              {!hasSpecialContent && (
                <p className="text-xs text-muted-foreground">
                  Tidak ada tindakan atau riwayat penanganan khusus untuk
                  pesanan ini.
                </p>
              )}
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
