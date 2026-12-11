"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Loader2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { AdminPageHeader } from "@/components/admin/patterns/AdminPageHeader";
import { AdminLoadingState } from "@/components/admin/patterns/AdminStateFeedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ORDER_PICKUP_STEPS,
  getOrderStatusLabel,
  getPaymentStatusLabel,
} from "@/lib/admin-labels";
import { useAuth } from "@/providers/auth-provider";
import { getStatusTone } from "@marketplace/ui/src/lib/status-presentation";
import { OrderActionPanel } from "./order-action-panel";
import { OrderDeliveryDialogs } from "./order-delivery-dialogs";
import { OrderDiagnosticsPanel } from "./order-diagnostics-panel";
import {
  OrderSummaryCards,
  type OrderDetail,
} from "./order-summary-cards";

export interface OrderGroupSibling {
  id: string;
  branchId: string | null;
  branchName: string | null;
  status: string;
  total: string;
}

export interface OrderGroupSummary {
  id: string;
  total: string;
  paymentStatus: string;
  midtransTransactionId: string | null;
  siblingOrders: OrderGroupSibling[];
}

type AdminOrderDetail = OrderDetail & {
  orderGroup?: OrderGroupSummary | null;
};

export default function AdminOrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const orderId = params.id as string;
  const { hasPermission, policyStatus, refreshPolicy } = useAuth();

  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState<string>("admin");
  const [userBranchId, setUserBranchId] = useState<string | null>(null);
  const [backHref, setBackHref] = useState<string>("/admin/orders");
  const [activeTab, setActiveTab] = useState<"fulfillment" | "diagnostics">(
    "fulfillment"
  );

  // Pickup verification state
  const [codeInput, setCodeInput] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const [pickupModalOpen, setPickupModalOpen] = useState(false);
  const [recheckingOperationId, setRecheckingOperationId] = useState<
    string | null
  >(null);

  // Delivery fulfillment & manual-resolution state
  const [shippingActionPending, setShippingActionPending] = useState(false);
  const shippingSubmission = useRef(false);
  const normalOpener = useRef<HTMLButtonElement | null>(null);
  const specialOpener = useRef<HTMLButtonElement | null>(null);
  const [shippingStale, setShippingStale] = useState(false);
  const [normalConfirmation, setNormalConfirmation] = useState<
    "packing" | "book" | "handoff" | null
  >(null);
  const [shippingError, setShippingError] = useState<string>("");
  const [shippingFormKind, setShippingFormOpenKind] = useState<
    "packing-failure" | "release-booking" | "finish-manually" | null
  >(null);
  const [shippingReasonInput, setShippingReasonInput] = useState("");
  const [shippingReferenceInput, setShippingReferenceInput] = useState("");
  const [proofAttempt, setProofAttempt] = useState<number | null>(null);
  const [absenceConfirmed, setAbsenceConfirmed] = useState(false);
  const [operationClosed, setOperationClosed] = useState(false);

  const isDeliveryOrder = order?.fulfillmentMethod === "delivery";
  const deliveryFailed = !!order?.deliveryFailureCode;
  const canFulfillDelivery =
    !!order &&
    !shippingStale &&
    !shippingActionPending &&
    isDeliveryOrder &&
    order.workflow?.access.allowed === true &&
    order.workflow?.eligibility.known === true &&
    order.workflow?.eligibility.eligible === true &&
    hasPermission("orders", "edit") &&
    order.paymentStatus === "paid" &&
    order.status === "processing" &&
    !order.fulfillmentBlockedReason &&
    !deliveryFailed;
  const shipmentState = order?.shipment?.state ?? null;
  const canPackDelivery = canFulfillDelivery && shipmentState === null;
  const packLocked = shipmentState === "packed";
  const canBookDelivery =
    canFulfillDelivery && shipmentState === "packed" && !shippingActionPending;
  const canUseSpecial =
    !shippingStale &&
    !shippingActionPending &&
    order?.workflow?.eligibility.known === true &&
    order?.workflow?.access.allowed === true &&
    hasPermission("orders", "edit");
  const canMarkPackingFailure =
    canUseSpecial && order?.workflow?.special?.failure === true;
  const bookingAmbiguous =
    shipmentState === "booking_unknown" ||
    shipmentState === "booking_dispatched";
  const canFinishManually =
    canUseSpecial && order?.workflow?.special?.finish === true;
  const deliverySnapshot = order?.deliverySnapshot ?? null;

  function openNormalConfirmation(action: "packing" | "book" | "handoff") {
    normalOpener.current =
      document.activeElement instanceof HTMLButtonElement
        ? document.activeElement
        : null;
    setNormalConfirmation(action);
  }

  function restoreDeliveryFocus(opener: HTMLButtonElement | null) {
    if (opener?.isConnected) opener.focus();
    else
      document.querySelector<HTMLButtonElement>("[data-detail-reload]")?.focus();
  }

  function openShippingForm(
    kind: "packing-failure" | "release-booking" | "finish-manually"
  ) {
    specialOpener.current =
      document.activeElement instanceof HTMLButtonElement
        ? document.activeElement
        : null;
    setShippingFormOpenKind(kind);
    setShippingReasonInput("");
    setShippingReferenceInput("");
    setProofAttempt(order?.shipment?.attemptCount ?? null);
    setAbsenceConfirmed(false);
    setOperationClosed(false);
    setShippingError("");
  }

  async function runShipmentAction(
    action:
      | "packing"
      | "book"
      | "handoff"
      | "reconcile"
      | "packing-failure"
      | "release-booking"
      | "finish-manually"
  ) {
    if (!order || shippingSubmission.current || shippingStale) return;
    shippingSubmission.current = true;
    setShippingStale(true);
    setShippingActionPending(true);
    setShippingError("");
    try {
      const bodies: Record<string, unknown> = {
        packing: {},
        book: {},
        handoff: {},
        reconcile: {},
        "packing-failure": {
          reasonCode:
            shippingFormKind === "packing-failure" ? shippingReasonInput : "",
        },
        "release-booking": {
          proof: {
            source: "jubelio_confirmation",
            reference: shippingReferenceInput.trim(),
            reason: shippingReasonInput.trim(),
            attemptNumber: proofAttempt,
            absenceConfirmed,
            operationClosed,
          },
        },
        "finish-manually": { reason: shippingReasonInput.trim() },
      };
      const res = await fetch(
        `/api/admin/orders/${orderId}/delivery/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodies[action] ?? {}),
        }
      );
      if (res.status === 401 || res.status === 403) await refreshPolicy();
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        code?: string;
        data?: { status?: string };
      };
      if (!res.ok || !data.success) {
        setShippingError(
          data.code === "BOOKING_AMBIGUOUS"
            ? "Hasil booking belum pasti. Jangan pesan ulang."
            : res.status === 409
              ? "Kondisi order telah berubah. Muat ulang detail sebelum melanjutkan."
              : "Hasil tindakan belum dapat dipastikan. Muat ulang detail sebelum melanjutkan."
        );
      } else {
        setShippingFormOpenKind(null);
        setNormalConfirmation(null);
        const results: Record<string, string> = {
          packing: "Barang ditandai siap.",
          book: "Pengiriman berhasil dipesan.",
          handoff: "Serah terima dicatat.",
          "packing-failure": "Kendala barang dicatat.",
          "release-booking": "Tahanan booking dilepas.",
          "finish-manually": "Order ditutup manual.",
        };
        if (
          results[action] &&
          (action !== "book" || data.data?.status === "booked")
        ) {
          toast.success(results[action]);
        }
      }
    } catch {
      setShippingError(
        action === "book"
          ? "Hasil booking belum pasti. Jangan pesan ulang."
          : "Hasil tindakan belum dapat dipastikan. Muat ulang detail sebelum melanjutkan."
      );
    } finally {
      setNormalConfirmation(null);
      setShippingFormOpenKind(null);
      try {
        const fresh = await fetch(`/api/admin/orders/${orderId}`);
        const freshData = await fresh.json();
        if (!fresh.ok || !freshData.success) throw new Error("reload");
        setOrder(freshData.data);
        setShippingStale(false);
      } catch {
        setShippingError(
          "Detail belum berhasil diperbarui. Muat ulang detail untuk memastikan hasil."
        );
      }
      shippingSubmission.current = false;
      setShippingActionPending(false);
    }
  }

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const previous = searchParams.get("returnTo");
    if (
      previous &&
      /^\/admin\/orders(?:\/follow-up)?(?:\?|$)/.test(previous)
    ) {
      setBackHref(previous);
    }
    if (searchParams.get("tab") === "diagnostics") {
      setActiveTab("diagnostics");
    }
  }, []);

  useEffect(() => {
    async function fetchMe() {
      try {
        const res = await fetch("/api/admin/me");
        const data = await res.json();
        if (data?.success && data?.user) {
          setUserRole(data.user.role || "admin");
          setUserBranchId(data.user.branchId || null);
        }
      } catch {
        // ignore
      }
    }
    fetchMe();
  }, []);

  useEffect(() => {
    async function fetchOrder() {
      try {
        const res = await fetch(`/api/admin/orders/${orderId}`);
        const data = await res.json();
        if (data.success) {
          setOrder(data.data);
        }
      } catch (error) {
        console.error("Error fetching order:", error);
      } finally {
        setLoading(false);
      }
    }
    fetchOrder();
  }, [orderId]);

  useEffect(() => {
    if (
      policyStatus === "ready" &&
      order &&
      window.location.hash === "#special-handling"
    ) {
      setActiveTab("fulfillment");
      const section = document.getElementById("special-handling");
      if (section instanceof HTMLDetailsElement) section.open = true;
    }
  }, [order, policyStatus]);

  const isBranchAdmin = userRole === "admin" && !!userBranchId;
  const canVerifyPickup =
    order?.status === "ready_for_pickup" &&
    isBranchAdmin &&
    hasPermission("orders", "edit");

  const handleStockRecheck = async (operationId: string) => {
    setRecheckingOperationId(operationId);
    try {
      const response = await fetch(
        `/api/admin/orders/${orderId}/stock-review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operationId }),
        }
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Pemeriksaan ulang gagal");
      const refreshed = await fetch(`/api/admin/orders/${orderId}`);
      const refreshedData = await refreshed.json();
      if (refreshedData.success) setOrder(refreshedData.data);
      toast.success("Rekonsiliasi aman Jubelio dimasukkan ke antrean");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Pemeriksaan ulang gagal"
      );
    } finally {
      setRecheckingOperationId(null);
    }
  };

  const handleVerify = async () => {
    if (!codeInput.trim()) return;
    setVerifying(true);
    setVerifyError("");
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/verify-pickup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pickupCodeInput: codeInput }),
      });
      const data = await res.json();
      if (data.success) {
        const refetch = await fetch(`/api/admin/orders/${orderId}`);
        const refetchData = await refetch.json();
        if (refetchData.success) {
          setOrder(refetchData.data);
        }
        setCodeInput("");
        setPickupModalOpen(false);
        toast.success("Pesanan berhasil diselesaikan");
      } else {
        setVerifyError(data.error || "Verifikasi gagal");
        toast.error(data.error || "Verifikasi gagal");
      }
    } catch {
      setVerifyError("Terjadi kesalahan. Silakan coba lagi.");
      toast.error("Terjadi kesalahan. Silakan coba lagi.");
    } finally {
      setVerifying(false);
    }
  };

  const handleReloadDetail = async () => {
    try {
      const response = await fetch(`/api/admin/orders/${orderId}`);
      if (response.status === 401 || response.status === 403) {
        await refreshPolicy();
      }
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error("reload");
      setOrder(body.data);
      setShippingStale(false);
      setShippingError("");
    } catch {
      setShippingStale(true);
      setOrder((current) =>
        current
          ? {
              ...current,
              workflow: current.workflow
                ? {
                    ...current.workflow,
                    eligibility: {
                      known: false,
                      eligible: false,
                    },
                  }
                : undefined,
            }
          : null
      );
      setShippingError(
        "Detail belum berhasil diperbarui. Muat ulang detail untuk memastikan hasil."
      );
    }
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("id-ID", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  if (policyStatus !== "ready" || !hasPermission("orders", "view")) return null;

  if (loading) {
    return <AdminLoadingState label="Memuat detail pesanan..." />;
  }

  if (!order) {
    return (
      <div className="py-20 text-center">
        <h1 className="mb-2 text-2xl font-bold tracking-tight">
          Pesanan tidak ditemukan
        </h1>
        <Button onClick={() => router.push("/admin/orders")}>
          Kembali ke Pesanan
        </Button>
      </div>
    );
  }

  const statusSteps =
    order.fulfillmentMethod === "delivery"
      ? ORDER_PICKUP_STEPS.filter((step) => step.key !== "ready_for_pickup")
      : ORDER_PICKUP_STEPS;
  const currentStepIndex = statusSteps.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === "cancelled";
  const isFailedPayment = order.status === "failed_payment";
  const deliveryStageTone = order.workflow
    ? getStatusTone("delivery-stage", order.workflow.stage.label)
    : "progress";
  const hasDeliveryBlocker =
    shippingStale ||
    !order.workflow ||
    !order.workflow.eligibility.known ||
    Boolean(order.deliveryFailureCode) ||
    Boolean(order.workflow.eligibility.blocker && !order.workflow.stage.terminal);
  const nextStepTone =
    shippingStale || !order.workflow || !order.workflow.eligibility.known
      ? "progress"
      : hasDeliveryBlocker && deliveryStageTone === "ready"
        ? "progress"
        : deliveryStageTone;

  const manualStockReviewCount = order.stockOperations.filter(
    (op) => op.status === "manual_review"
  ).length;
  const manualSalesReviewCount = (order.salesOperations ?? []).filter(
    (op) => op.status === "manual_review"
  ).length;
  const diagnosticsAttentionCount =
    manualStockReviewCount +
    manualSalesReviewCount +
    (order.fulfillmentBlockedReason ? 1 : 0) +
    (order.paymentStatus === "failed" || order.paymentFailureReason ? 1 : 0) +
    (order.deliveryFailureCode ? 1 : 0);

  return (
    <div className="min-w-0 max-w-6xl space-y-5 break-words">
      <AdminPageHeader
        backHref={backHref}
        backLabel="Kembali ke Pesanan"
        title={`Pesanan #${order.id.slice(0, 8).toUpperCase()}`}
        description={formatDate(order.createdAt)}
        actions={
          <>
            {isDeliveryOrder && order.workflow && (
              <StatusBadge
                tone={getStatusTone("delivery-stage", order.workflow.stage.label)}
              >
                {order.workflow.stage.label}
              </StatusBadge>
            )}
            <StatusBadge
              tone={getStatusTone("order", order.status)}
              aria-label="Status pesanan"
            >
              {getOrderStatusLabel(order.status)}
            </StatusBadge>
            <StatusBadge tone={getStatusTone("payment", order.paymentStatus)}>
              {getPaymentStatusLabel(order.paymentStatus)}
            </StatusBadge>
          </>
        }
      />

      {order.orderGroup && order.orderGroup.siblingOrders.length > 0 && (
        <section aria-label="Transaksi Gabungan">
          <Card>
            <CardContent className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">Transaksi Gabungan</Badge>
                  <span className="text-xs font-mono text-muted-foreground">
                    #{order.orderGroup.id.slice(0, 8).toUpperCase()}
                  </span>
                </div>
                <div className="text-sm">
                  <span className="text-muted-foreground">Total Bayar Midtrans: </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    Rp {Number(order.orderGroup.total).toLocaleString("id-ID")}
                  </span>
                </div>
              </div>
              <div className="divide-y rounded-md border">
                {order.orderGroup.siblingOrders.map((sibling) => (
                  <div
                    key={sibling.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-medium text-foreground truncate">
                        {sibling.branchName ?? "Cabang"}
                      </span>
                      <span className="text-xs font-mono text-muted-foreground">
                        #{sibling.id.slice(0, 8).toUpperCase()}
                      </span>
                      <StatusBadge tone={getStatusTone("order", sibling.status)}>
                        {getOrderStatusLabel(sibling.status)}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-medium tabular-nums">
                        Rp {Number(sibling.total).toLocaleString("id-ID")}
                      </span>
                      <Link
                        href={`/admin/orders/${sibling.id}`}
                        className="text-xs font-medium text-primary underline underline-offset-4 hover:opacity-80"
                      >
                        Lihat detail
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value as "fulfillment" | "diagnostics")
        }
        className="space-y-5"
      >
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="fulfillment">Pemenuhan &amp; Ringkasan</TabsTrigger>
          <TabsTrigger value="diagnostics" className="gap-2">
            <span>Diagnostik &amp; Riwayat</span>
            {diagnosticsAttentionCount > 0 && (
              <Badge
                variant="secondary"
                className="h-5 px-1.5 text-[11px] tabular-nums"
                aria-label={`${diagnosticsAttentionCount} item perlu perhatian`}
              >
                {diagnosticsAttentionCount}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="fulfillment" className="space-y-5">
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <aside
              aria-label="Tindakan admin"
              className="order-1 lg:sticky lg:top-6 lg:order-2"
            >
              <OrderActionPanel
                order={order}
                isDeliveryOrder={isDeliveryOrder}
                nextStepTone={nextStepTone}
                shippingStale={shippingStale}
                shippingActionPending={shippingActionPending}
                shippingError={shippingError}
                canPackDelivery={canPackDelivery}
                packLocked={packLocked}
                canBookDelivery={canBookDelivery}
                canUseSpecial={canUseSpecial}
                canMarkPackingFailure={canMarkPackingFailure}
                bookingAmbiguous={bookingAmbiguous}
                canFinishManually={canFinishManually}
                deliveryFailed={deliveryFailed}
                canVerifyPickup={canVerifyPickup}
                isBranchAdmin={isBranchAdmin}
                canEditOrders={hasPermission("orders", "edit")}
                onOpenNormalConfirmation={openNormalConfirmation}
                onOpenShippingForm={openShippingForm}
                onRunReconcile={() => runShipmentAction("reconcile")}
                onReloadDetail={handleReloadDetail}
                onOpenPickupModal={() => {
                  setVerifyError("");
                  setPickupModalOpen(true);
                }}
              />
            </aside>

            <div className="order-2 min-w-0 space-y-5 lg:order-1">
              {isDeliveryOrder ? (
                <>
                  <section
                    aria-label="Pemenuhan delivery"
                    className="overflow-hidden rounded-lg border bg-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-6 py-4">
                      <div className="flex items-center gap-2 font-semibold">
                        <Truck
                          className="h-5 w-5 text-primary"
                          aria-hidden="true"
                        />
                        <span>Detail Pengiriman</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">Kirim ke alamat</Badge>
                        {shipmentState && (
                          <span className="text-xs font-medium text-muted-foreground">
                            {shipmentState === "booked"
                              ? "Sudah di-book"
                              : shipmentState === "packed"
                                ? "Sudah di-pack"
                                : order.workflow?.stage.label ??
                                  "Kelayakan belum tersedia"}
                          </span>
                        )}
                      </div>
                    </div>

                    {deliverySnapshot && (
                      <div className="grid gap-5 px-6 py-5 text-sm sm:grid-cols-2">
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-medium text-muted-foreground">
                            Tujuan pengiriman
                          </div>
                          <div className="font-medium text-foreground">
                            {deliverySnapshot.address.recipientName} ·{" "}
                            {deliverySnapshot.address.phone}
                          </div>
                          <div className="leading-relaxed text-muted-foreground">
                            {deliverySnapshot.address.fullAddress} —{" "}
                            {deliverySnapshot.address.province} ·{" "}
                            {deliverySnapshot.address.city} ·{" "}
                            {deliverySnapshot.address.district} ·{" "}
                            {deliverySnapshot.address.area} · Kode Pos{" "}
                            {deliverySnapshot.address.postalCode}
                          </div>
                        </div>
                        <div className="min-w-0 space-y-1 border-t pt-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                          <div className="text-xs font-medium text-muted-foreground">
                            Asal kirim &amp; kurir
                          </div>
                          <div className="font-medium text-foreground">
                            {order.branch?.name ?? "Belum ditetapkan"}
                          </div>
                          {order.branch && (
                            <div className="text-xs text-muted-foreground">
                              {order.branch.address}, {order.branch.city}
                            </div>
                          )}
                          <div className="pt-1 font-medium text-foreground">
                            {deliverySnapshot.service.name}
                          </div>
                        </div>
                      </div>
                    )}

                    <section
                      aria-label="Resi dan tracking"
                      className="space-y-3 border-t px-6 py-5 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold">Resi dan tracking</h3>
                        {order.shipment?.latestStatus && (
                          <StatusBadge
                            tone={getStatusTone(
                              "tracking",
                              order.shipment.latestStatus
                            )}
                          >
                            {order.shipment.latestStatus}
                          </StatusBadge>
                        )}
                      </div>
                      <dl className="grid gap-3 sm:grid-cols-3">
                        <div className="min-w-0 space-y-0.5">
                          <dt className="text-xs text-muted-foreground">
                            No. AWB
                          </dt>
                          <dd className="break-all font-mono font-medium">
                            {order.shipment?.awb ?? "Belum tersedia"}
                          </dd>
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <dt className="text-xs text-muted-foreground">
                            Tracking
                          </dt>
                          <dd>
                            {order.shipment?.trackingUrl &&
                            /^https?:\/\//i.test(order.shipment.trackingUrl) ? (
                              <a
                                className="font-medium text-primary underline underline-offset-4"
                                href={order.shipment.trackingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Lihat tracking kurir
                              </a>
                            ) : (
                              <span className="text-muted-foreground">
                                Belum tersedia
                              </span>
                            )}
                          </dd>
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <dt className="text-xs text-muted-foreground">
                            Bukti penerimaan
                          </dt>
                          <dd>
                            {order.shipment?.podUrl &&
                            /^https?:\/\//i.test(order.shipment.podUrl) ? (
                              <a
                                className="font-medium text-primary underline underline-offset-4"
                                href={order.shipment.podUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Lihat bukti penerimaan
                              </a>
                            ) : (
                              <span className="text-muted-foreground">
                                Belum tersedia
                              </span>
                            )}
                          </dd>
                        </div>
                      </dl>
                    </section>

                    <section
                      aria-label="Keuangan pengiriman"
                      className="space-y-2 border-t bg-muted/20 px-6 py-5 text-sm"
                    >
                      <h3 className="font-semibold">Keuangan pengiriman</h3>
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="text-muted-foreground">
                          Ongkir checkout
                        </span>
                        <span className="tabular-nums">
                          Rp {Number(order.shippingCost).toLocaleString("id-ID")}
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="text-muted-foreground">
                          Biaya booking
                        </span>
                        <span className="tabular-nums">
                          {order.shipment?.bookedPrice == null
                            ? "Belum tersedia"
                            : `Rp ${Number(order.shipment.bookedPrice).toLocaleString("id-ID")}`}
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="text-muted-foreground">
                          Tagihan kurir
                        </span>
                        <span className="tabular-nums">
                          {order.shipment?.billedPrice == null
                            ? "Belum ada tagihan"
                            : `Rp ${Number(order.shipment.billedPrice).toLocaleString("id-ID")}`}
                        </span>
                      </div>
                      <details className="group pt-1">
                        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium [&::-webkit-details-marker]:hidden">
                          <ChevronDown
                            className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180"
                            aria-hidden="true"
                          />
                          <span>Rincian selisih</span>
                        </summary>
                        <div className="mt-2 space-y-1 pl-5 text-xs text-muted-foreground">
                          <p>
                            Selisih biaya tidak menambah pembayaran pelanggan
                            dan tidak memblokir pemenuhan.
                          </p>
                          {order.shipment?.bookedPrice != null && (
                            <p>
                              Selisih booking terhadap checkout: Rp{" "}
                              {(
                                Number(order.shipment.bookedPrice) -
                                Number(order.shippingCost)
                              ).toLocaleString("id-ID")}
                            </p>
                          )}
                          {order.shipment?.billedPrice != null && (
                            <p>
                              Selisih tagihan terhadap checkout: Rp{" "}
                              {(
                                Number(order.shipment.billedPrice) -
                                Number(order.shippingCost)
                              ).toLocaleString("id-ID")}
                            </p>
                          )}
                        </div>
                      </details>
                    </section>
                  </section>

                  <OrderSummaryCards
                    order={order}
                    isDeliveryOrder={true}
                    formatDate={formatDate}
                  />
                </>
              ) : (
                <>
                  {!isCancelled && !isFailedPayment && (
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center justify-between">
                          {statusSteps.map((step, i) => {
                            const isComplete = currentStepIndex > i;
                            const isCurrent = currentStepIndex === i;
                            return (
                              <div
                                key={step.key}
                                className="flex flex-1 items-center last:flex-none"
                              >
                                <div className="flex flex-col items-center gap-1">
                                  <div
                                    className={`flex h-10 w-10 items-center justify-center rounded-full border-2 ${
                                      isComplete
                                        ? "border-[var(--status-success-border)] bg-[var(--status-success-background)] text-[var(--status-success-foreground)]"
                                        : isCurrent
                                          ? "border-primary bg-primary text-primary-foreground"
                                          : "border-muted bg-background text-muted-foreground"
                                    }`}
                                  >
                                    {isComplete ? (
                                      <Check
                                        className="h-5 w-5"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <span className="text-sm font-medium">
                                        {i + 1}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`text-center text-xs ${
                                      isCurrent
                                        ? "font-semibold"
                                        : "text-muted-foreground"
                                    }`}
                                  >
                                    {step.label}
                                  </span>
                                </div>
                                {i < statusSteps.length - 1 && (
                                  <div
                                    className={`mx-2 h-0.5 flex-1 ${
                                      isComplete
                                        ? "bg-[var(--status-success-border)]"
                                        : "bg-muted"
                                    }`}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  <OrderSummaryCards
                    order={order}
                    isDeliveryOrder={false}
                    formatDate={formatDate}
                  />
                </>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="diagnostics">
          <OrderDiagnosticsPanel
            order={order}
            isDeliveryOrder={isDeliveryOrder}
            canEditOrders={hasPermission("orders", "edit")}
            canFulfillDelivery={canFulfillDelivery}
            recheckingOperationId={recheckingOperationId}
            onStockRecheck={handleStockRecheck}
          />
        </TabsContent>
      </Tabs>

      <OrderDeliveryDialogs
        order={order}
        normalConfirmation={normalConfirmation}
        shippingFormKind={shippingFormKind}
        shippingActionPending={shippingActionPending}
        shippingStale={shippingStale}
        shippingReasonInput={shippingReasonInput}
        shippingReferenceInput={shippingReferenceInput}
        proofAttempt={proofAttempt}
        absenceConfirmed={absenceConfirmed}
        operationClosed={operationClosed}
        normalOpener={normalOpener}
        specialOpener={specialOpener}
        onCloseNormalConfirmation={() => setNormalConfirmation(null)}
        onCloseShippingForm={() => setShippingFormOpenKind(null)}
        onReasonChange={setShippingReasonInput}
        onReferenceChange={setShippingReferenceInput}
        onAbsenceConfirmedChange={setAbsenceConfirmed}
        onOperationClosedChange={setOperationClosed}
        onRunShipmentAction={runShipmentAction}
        onRestoreFocus={restoreDeliveryFocus}
      />

      <Dialog
        open={pickupModalOpen}
        onOpenChange={(v) => {
          setPickupModalOpen(v);
          if (!v) {
            setVerifyError("");
            setCodeInput("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Verifikasi Pickup</DialogTitle>
            <DialogDescription>
              Minta kode pickup 6 digit dari customer dan masukkan di bawah untuk
              menyelesaikan pesanan.
            </DialogDescription>
          </DialogHeader>

          {verifyError && (
            <div className="flex items-center gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 flex-shrink-0" /> {verifyError}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="pickupCodeInput">Kode Pickup</Label>
            <Input
              id="pickupCodeInput"
              placeholder="cth. A8X3K9"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              maxLength={6}
              className="text-center font-mono text-lg tracking-widest"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && codeInput.trim() && !verifying) {
                  handleVerify();
                }
              }}
            />
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPickupModalOpen(false);
                setVerifyError("");
                setCodeInput("");
              }}
              disabled={verifying}
            >
              Batal
            </Button>
            <Button
              onClick={handleVerify}
              disabled={verifying || !codeInput.trim()}
              className="gap-2"
            >
              {verifying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              Verifikasi &amp; Selesaikan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
