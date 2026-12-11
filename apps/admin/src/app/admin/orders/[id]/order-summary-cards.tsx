"use client";

import Image from "next/image";
import { Calendar, Clock, Mail, MapPin, Phone } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import type { DeliveryAccess, DeliveryStage } from "@/lib/delivery-workflow";
import { toStoreUrl } from "@/lib/store-url";

export const PACKING_FAILURE_REASON_LABELS: Record<string, string> = {
  physical_stock_unavailable: "Stok tidak tersedia",
  damaged_goods: "Barang rusak",
  paid_service_limits_exceeded: "Batas layanan terlampaui",
};

export interface OrderItem {
  id: string;
  productName: string;
  variantInfo: string | null;
  price: string;
  quantity: number;
  imageUrl: string | null;
  productId: string;
}

export interface StockOperation {
  id: string;
  type: "reserve" | "release" | "reacquire";
  status: string;
  remoteAdjustmentId: number | null;
  attemptCount: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOperation {
  id: string;
  type: string;
  status: string;
  reference: string;
  salesOrderId: number | null;
  invoiceId: number | null;
  paymentId: number | null;
  attemptCount: number;
  dispatchedAt: string | null;
  confirmedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface ShipmentLedgerRow {
  state: string;
  awb: string | null;
  trackingUrl: string | null;
  quoteRates: string | null;
  bookedPrice: string | null;
  billedPrice: string | null;
  attemptCount: number;
  dispatchedAt: string | null;
  bookedAt: string | null;
  packedAt?: string | null;
  packedBy?: string | null;
  bookedBy?: string | null;
  handedOverAt: string | null;
  handedOverBy: string | null;
  latestStatus: string | null;
  latestEventAt: string | null;
  deliveredAt: string | null;
  podUrl: string | null;
}

export interface TrackingTimelineRow {
  id: string;
  latestStatus: string | null;
  statusDetail: string | null;
  receivedAt: string;
  providerEventAt: string | null;
  applied: boolean;
  ignoredReason: string | null;
  source: string;
}

export interface OrderDetail {
  id: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  paymentFailureReason: string | null;
  midtransFailureStatus: string | null;
  pickupCode: string | null;
  jubelioSalesOrderId: number | null;
  jubelioInvoiceId: number | null;
  jubelioPaymentId: number | null;
  fulfillmentBlockedReason: string | null;
  deliveryFailureCode: string | null;
  deliveryFailureAt: string | null;
  deliveryFailureBy: string | null;
  deliveryManualReason: string | null;
  deliveryManualAt: string | null;
  deliveryManualBy: string | null;
  fulfillmentMethod: string;
  deliverySnapshot: {
    address: {
      recipientName: string;
      phone: string;
      fullAddress: string;
      province: string;
      city: string;
      district: string;
      area: string;
      postalCode: string;
    };
    service: {
      courierId: number;
      serviceId: number;
      name: string;
      shippingCost: number | string;
    };
  } | null;
  shipment: ShipmentLedgerRow | null;
  actor?: { allowed: boolean };
  workflow?: {
    stage: DeliveryStage;
    access: DeliveryAccess;
    eligibility: { eligible: boolean; known: boolean; blocker?: string };
    tracking?: { reconcile: boolean; handoff: boolean };
    special?: { failure: boolean; release: boolean; finish: boolean };
  };
  trackingTimeline?: TrackingTimelineRow[];
  bookingReviews?: Array<{
    attemptNumber: number;
    reference: string;
    reason: string;
    createdAt: string;
  }>;
  pickupDate: string | null;
  pickupTime: string | null;
  contactPhone: string;
  contactEmail: string;
  subtotal: string;
  shippingCost: string;
  discount: string;
  serviceFee: string;
  ppnRate: string;
  ppnAmount: string;
  total: string;
  createdAt: string;
  updatedAt: string;
  customer: { id: string; name: string; email: string };
  branch: {
    id: string;
    name: string;
    address: string;
    city: string;
    operatingHours: Record<string, unknown>;
  } | null;
  items: OrderItem[];
  stockOperations: StockOperation[];
  salesOperations?: SalesOperation[];
  actorNames?: Record<string, string>;
  promo: {
    offerName: string | null;
    benefitAmount: string;
    status: string;
    policyVersion: number;
    consumedAt: string | null;
    releasedAt: string | null;
  } | null;
}

export interface OrderSummaryCardsProps {
  order: OrderDetail;
  isDeliveryOrder: boolean;
  formatDate: (dateStr: string) => string;
}

/**
 * Menampilkan ringkasan item pesanan, rincian pembayaran, info customer,
 * dan lokasi pengambilan (khusus pickup; asal kirim delivery tampil di Detail Pengiriman).
 */
export function OrderSummaryCards({
  order,
  isDeliveryOrder,
  formatDate,
}: OrderSummaryCardsProps) {
  const customerCard = (
    <Card>
      <CardContent className="p-6">
        <h3 className="mb-4 font-semibold">Customer</h3>
        <div className="space-y-2 text-sm">
          <div className="font-medium">{order.customer.name}</div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{" "}
            <span className="min-w-0 break-all">{order.customer.email}</span>
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />{" "}
            <span>{order.contactPhone}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  const itemsCard = (
    <Card>
      <CardContent className="p-6">
        <h3 className="mb-4 font-semibold">Item Pesanan</h3>
        <div className="space-y-3">
          {order.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-4 rounded-lg border p-3"
            >
              <div className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-md bg-secondary/50">
                {item.imageUrl && (
                  <Image
                    src={toStoreUrl(item.imageUrl)}
                    alt={item.productName}
                    fill
                    className="object-cover"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="line-clamp-1 font-medium">
                  {item.productName}
                </div>
                {item.variantInfo && (
                  <div className="text-sm text-muted-foreground">
                    {item.variantInfo}
                  </div>
                )}
                <div className="text-sm text-muted-foreground">
                  Jumlah: {item.quantity}
                </div>
              </div>
              <div className="shrink-0 font-medium tabular-nums">
                Rp{" "}
                {(parseFloat(item.price) * item.quantity).toLocaleString(
                  "id-ID"
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 space-y-2 border-t pt-4">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="tabular-nums">
              Rp {parseFloat(order.subtotal).toLocaleString("id-ID")}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Diskon</span>
            <span className="tabular-nums">
              -Rp {parseFloat(order.discount).toLocaleString("id-ID")}
            </span>
          </div>
          {order.promo && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">
                Promo {order.promo.offerName ?? "(tanpa nama)"}
              </span>
              <span className="tabular-nums">
                {order.promo.status} · Rp{" "}
                {parseFloat(order.promo.benefitAmount).toLocaleString("id-ID")}
              </span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">
              PPN ({parseFloat(order.ppnRate)}%)
            </span>
            <span className="tabular-nums">
              Rp {parseFloat(order.ppnAmount).toLocaleString("id-ID")}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Ongkos Kirim</span>
            <span className="tabular-nums">
              Rp {parseFloat(order.shippingCost).toLocaleString("id-ID")}
            </span>
          </div>
          {parseFloat(order.serviceFee) > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Biaya Layanan</span>
              <span className="tabular-nums">
                Rp {parseFloat(order.serviceFee).toLocaleString("id-ID")}
              </span>
            </div>
          )}
          <div className="flex justify-between border-t pt-2 font-bold">
            <span>Total Pembayaran</span>
            <span className="text-primary tabular-nums">
              Rp {parseFloat(order.total).toLocaleString("id-ID")}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  if (isDeliveryOrder) {
    return (
      <div className="space-y-5">
        {itemsCard}
        {customerCard}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {customerCard}

        <Card>
          <CardContent className="p-6">
            <h3 className="mb-4 font-semibold">Lokasi Pengambilan</h3>
            {order.branch ? (
              <div className="space-y-2 text-sm">
                <div className="flex items-start gap-2">
                  <MapPin
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <div>
                    <div className="font-medium">{order.branch.name}</div>
                    <div className="text-muted-foreground">
                      {order.branch.address}, {order.branch.city}
                    </div>
                  </div>
                </div>
                {order.pickupDate && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {formatDate(order.pickupDate)}
                  </div>
                )}
                {order.pickupTime && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />{" "}
                    {order.pickupTime}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Belum ada cabang yang ditetapkan
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {itemsCard}
    </div>
  );
}
