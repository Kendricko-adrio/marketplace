"use client";

import Image from "next/image";
import { Info, MapPin, Package, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatOrderReference,
  getFulfillmentMethodLabel,
  getOrderTotalItemCount,
  getOrderVerificationNote,
  resolveOrderStatusPresentation,
  shouldShowBranchStatuses,
  sliceBranchPreviewItems,
} from "@/components/orders/order-history-presentation";

export interface OrderHistoryItem {
  id: string;
  orderId: string;
  variantId: string;
  productName: string;
  variantInfo: string | null;
  price: string;
  quantity: number;
  createdAt: string;
  productId: string;
  imageUrl: string | null;
}

export interface OrderHistoryBranchSummary {
  orderId: string;
  branchId: string | null;
  branchName: string;
  city: string | null;
  status: string;
  fulfillmentMethod: string;
  fulfillmentBlockedReason: string | null;
  itemCount: number;
  total: string;
  items?: OrderHistoryItem[];
}

export interface OrderHistoryEntry {
  id: string;
  userId: string;
  status: string;
  paymentMethod: string | null;
  paymentStatus: string;
  fulfillmentBlockedReason?: string | null;
  subtotal: string;
  shippingCost: string;
  discount: string;
  serviceFee: string;
  total: string;
  snapRedirectUrl?: string | null;
  createdAt: string;
  branches?: OrderHistoryBranchSummary[];
  items: OrderHistoryItem[];
}

interface OrderHistoryCardProps {
  order: OrderHistoryEntry;
  onViewDetail: (orderId: string) => void;
  onPayNow: (redirectUrl: string) => void;
}

function formatShortDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatRupiah(value: string): string {
  return `Rp ${parseFloat(value).toLocaleString("id-ID")}`;
}

export function OrderHistoryCard({
  order,
  onViewDetail,
  onPayNow,
}: OrderHistoryCardProps) {
  const branches = Array.isArray(order.branches) ? order.branches : [];
  const isMultiBranch = branches.length >= 2;
  const isOrderBlocked =
    order.status === "paid_blocked" ||
    (order.paymentStatus === "paid" && Boolean(order.fulfillmentBlockedReason));
  const effectiveHeaderStatus = isOrderBlocked ? "paid_blocked" : order.status;
  const headerStatus = resolveOrderStatusPresentation(order.status, {
    blocked: isOrderBlocked,
  });
  const showBranchBadges = shouldShowBranchStatuses(
    effectiveHeaderStatus,
    branches
  );
  const orderRef = formatOrderReference(order.id);
  const totalItemCount = getOrderTotalItemCount(order);
  const verificationNote = getOrderVerificationNote(order);
  const canPayNow =
    order.status === "pending_payment" && Boolean(order.snapRedirectUrl);

  const sections: OrderHistoryBranchSummary[] =
    branches.length > 0
      ? branches
      : [
          {
            orderId: order.id,
            branchId: null,
            branchName: "Cabang",
            city: null,
            status: order.status,
            fulfillmentMethod: "pickup",
            fulfillmentBlockedReason: order.fulfillmentBlockedReason ?? null,
            itemCount: totalItemCount,
            total: order.total,
            items: order.items,
          },
        ];

  return (
    <Card
      className="overflow-hidden"
      aria-label={orderRef ? `Pesanan ${orderRef}` : "Pesanan"}
    >
      {/* Zona 1: Header transaksi */}
      <CardHeader className="border-b bg-muted/30 px-5 py-3 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm min-w-0">
          <time dateTime={order.createdAt} className="font-semibold text-foreground">
            {formatShortDate(order.createdAt)}
          </time>
          {isMultiBranch && (
            <>
              <span className="text-muted-foreground" aria-hidden>
                ·
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                {branches.length} cabang
              </span>
            </>
          )}
          {orderRef && (
            <>
              <span className="text-muted-foreground" aria-hidden>
                ·
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {orderRef}
              </span>
            </>
          )}
        </div>
        <StatusBadge tone={headerStatus.tone} aria-label="Status pesanan">
          {headerStatus.label}
        </StatusBadge>
      </CardHeader>

      {/* Zona 2: Daftar cabang & preview produk (maksimal 2 produk per cabang) */}
      <CardContent className="p-0">
        {verificationNote && (
          <div className="border-b bg-muted/20 px-5 py-2.5 text-xs text-muted-foreground flex items-start gap-2">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden />
            <span>{verificationNote}</span>
          </div>
        )}

        <div className="divide-y px-5">
          {sections.map((branch) => {
            const branchItems =
              branch.items && branch.items.length > 0
                ? branch.items
                : order.items.filter((item) => item.orderId === branch.orderId);
            const fallbackItems =
              branchItems.length > 0
                ? branchItems
                : sections.length === 1
                  ? order.items
                  : [];
            const { visibleItems, hiddenItemCount } = sliceBranchPreviewItems(
              fallbackItems,
              2
            );
            const isDelivery = branch.fulfillmentMethod === "delivery";
            const branchStatus = resolveOrderStatusPresentation(branch.status, {
              blocked: Boolean(branch.fulfillmentBlockedReason),
            });

            return (
              <section
                key={branch.orderId}
                aria-label={`Cabang ${branch.branchName}`}
                className="py-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    {isDelivery ? (
                      <Truck
                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    ) : (
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    )}
                    <span className="text-sm font-semibold text-foreground break-words">
                      {branch.branchName}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      · {getFulfillmentMethodLabel(branch.fulfillmentMethod)}
                    </span>
                  </div>

                  {showBranchBadges && (
                    <StatusBadge
                      tone={branchStatus.tone}
                      className="text-xs"
                      aria-label={`Status ${branch.branchName}`}
                    >
                      {branchStatus.label}
                    </StatusBadge>
                  )}
                </div>

                {visibleItems.length > 0 ? (
                  <div className="space-y-2.5">
                    <ul className="space-y-2.5">
                      {visibleItems.map((item) => (
                        <li key={item.id} className="flex items-start gap-3">
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border bg-muted flex items-center justify-center text-muted-foreground">
                            {item.imageUrl ? (
                              <Image
                                src={item.imageUrl}
                                alt={item.productName}
                                width={56}
                                height={56}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Package className="h-5 w-5" aria-hidden />
                            )}
                          </div>
                          <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-sm font-medium leading-snug text-foreground break-words">
                                {item.productName}
                              </p>
                              <p className="text-xs text-muted-foreground break-words">
                                {item.variantInfo
                                  ? `${item.variantInfo} · ${item.quantity} barang`
                                  : `${item.quantity} barang`}
                              </p>
                            </div>
                            <p className="text-sm font-medium text-foreground whitespace-nowrap shrink-0">
                              {formatRupiah(
                                (parseFloat(item.price) * item.quantity).toString()
                              )}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {hiddenItemCount > 0 && (
                      <p className="pl-[68px] text-xs font-medium text-muted-foreground">
                        + {hiddenItemCount} produk lainnya
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {branch.itemCount} barang
                  </p>
                )}
              </section>
            );
          })}
        </div>

        {/* Zona 3: Footer total belanja & tindakan */}
        <div className="border-t bg-muted/15 px-5 py-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-xs text-muted-foreground">
              {totalItemCount > 0
                ? `Total Belanja (${totalItemCount} barang)`
                : "Total Belanja"}
            </p>
            <p className="text-base font-bold text-foreground">
              {formatRupiah(order.total)}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onViewDetail(order.id)}
            >
              Lihat Detail
            </Button>
            {canPayNow && (
              <Button
                size="sm"
                onClick={() => onPayNow(order.snapRedirectUrl!)}
              >
                Bayar Sekarang
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
