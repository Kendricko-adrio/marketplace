import { describe, expect, it } from "vitest";
import {
  formatOrderReference,
  getFulfillmentMethodLabel,
  getOrderTotalItemCount,
  getOrderVerificationNote,
  resolveOrderStatusPresentation,
  shouldShowBranchStatuses,
  sliceBranchPreviewItems,
  UNKNOWN_ORDER_STATUS_LABEL,
} from "./order-history-presentation";

describe("order-history-presentation", () => {
  describe("resolveOrderStatusPresentation", () => {
    it("memetakan seluruh status pesanan customer ke label Bahasa Indonesia dan tone semantik yang konsisten", () => {
      expect(resolveOrderStatusPresentation("pending_payment")).toEqual({
        label: "Menunggu pembayaran",
        tone: "waiting",
        known: true,
      });
      expect(resolveOrderStatusPresentation("processing")).toEqual({
        label: "Pesanan diproses",
        tone: "progress",
        known: true,
      });
      expect(resolveOrderStatusPresentation("ready_for_pickup")).toEqual({
        label: "Siap diambil",
        tone: "ready",
        known: true,
      });
      expect(resolveOrderStatusPresentation("partially_completed")).toEqual({
        label: "Sebagian selesai",
        tone: "info",
        known: true,
      });
      expect(resolveOrderStatusPresentation("paid_blocked")).toEqual({
        label: "Menunggu verifikasi",
        tone: "progress",
        known: true,
      });
      expect(resolveOrderStatusPresentation("completed")).toEqual({
        label: "Pesanan selesai",
        tone: "success",
        known: true,
      });
      expect(resolveOrderStatusPresentation("cancelled")).toEqual({
        label: "Pesanan dibatalkan",
        tone: "cancelled",
        known: true,
      });
      expect(resolveOrderStatusPresentation("failed_payment")).toEqual({
        label: "Pembayaran gagal",
        tone: "error",
        known: true,
      });
    });

    it("mengutamakan status verifikasi bila blocked=true dan memberi fallback netral untuk status asing", () => {
      expect(
        resolveOrderStatusPresentation("processing", { blocked: true })
      ).toEqual({
        label: "Menunggu verifikasi",
        tone: "progress",
        known: true,
      });

      expect(resolveOrderStatusPresentation("awaiting_review")).toEqual({
        label: UNKNOWN_ORDER_STATUS_LABEL,
        tone: "neutral",
        known: false,
      });
    });
  });

  describe("shouldShowBranchStatuses", () => {
    it("menyembunyikan badge per cabang untuk transaksi 1 cabang", () => {
      expect(
        shouldShowBranchStatuses("pending_payment", [
          { status: "pending_payment", fulfillmentBlockedReason: null },
        ])
      ).toBe(false);
    });

    it("menyembunyikan badge per cabang bila semua cabang memiliki status yang sama dengan header", () => {
      expect(
        shouldShowBranchStatuses("pending_payment", [
          { status: "pending_payment", fulfillmentBlockedReason: null },
          { status: "pending_payment", fulfillmentBlockedReason: null },
        ])
      ).toBe(false);

      expect(
        shouldShowBranchStatuses("paid_blocked", [
          { status: "processing", fulfillmentBlockedReason: "Sedang diverifikasi toko" },
          { status: "processing", fulfillmentBlockedReason: "Sedang diverifikasi toko" },
        ])
      ).toBe(false);

      expect(
        shouldShowBranchStatuses("completed", [
          { status: "completed", fulfillmentBlockedReason: null },
          { status: "completed", fulfillmentBlockedReason: null },
        ])
      ).toBe(false);
    });

    it("menampilkan badge per cabang bila status antar-cabang berbeda atau berbeda dari status header", () => {
      expect(
        shouldShowBranchStatuses("partially_completed", [
          { status: "completed", fulfillmentBlockedReason: null },
          { status: "processing", fulfillmentBlockedReason: null },
        ])
      ).toBe(true);

      expect(
        shouldShowBranchStatuses("paid_blocked", [
          { status: "ready_for_pickup", fulfillmentBlockedReason: null },
          { status: "processing", fulfillmentBlockedReason: "Sedang diverifikasi toko" },
        ])
      ).toBe(true);

      expect(
        shouldShowBranchStatuses("processing", [
          { status: "ready_for_pickup", fulfillmentBlockedReason: null },
          { status: "ready_for_pickup", fulfillmentBlockedReason: null },
        ])
      ).toBe(true);
    });
  });

  describe("sliceBranchPreviewItems", () => {
    it("membatasi preview maksimal 2 produk per cabang dan menghitung sisa produk tersembunyi", () => {
      const one = sliceBranchPreviewItems(["A"], 2);
      expect(one).toEqual({ visibleItems: ["A"], hiddenItemCount: 0 });

      const two = sliceBranchPreviewItems(["A", "B"], 2);
      expect(two).toEqual({ visibleItems: ["A", "B"], hiddenItemCount: 0 });

      const four = sliceBranchPreviewItems(["A", "B", "C", "D"], 2);
      expect(four).toEqual({ visibleItems: ["A", "B"], hiddenItemCount: 2 });
    });
  });

  describe("formatOrderReference & helper metadata lainnya", () => {
    it("memformat ID transaksi menjadi referensi ringkas uppercase", () => {
      expect(
        formatOrderReference("c3d557c6-45a2-4c09-b811-1234567890ab")
      ).toBe("#C3D557C6");
      expect(formatOrderReference("  ")).toBe("");
    });

    it("memetakan metode pemenuhan ke label Bahasa Indonesia", () => {
      expect(getFulfillmentMethodLabel("delivery")).toBe("Pengiriman");
      expect(getFulfillmentMethodLabel("pickup")).toBe("Ambil di cabang");
    });

    it("menghitung total jumlah barang dari items atau fallback branches", () => {
      expect(
        getOrderTotalItemCount({
          items: [{ quantity: 2 }, { quantity: 1 }],
          branches: [{ itemCount: 3 }],
        })
      ).toBe(3);

      expect(
        getOrderTotalItemCount({
          items: [],
          branches: [{ itemCount: 1 }, { itemCount: 2 }],
        })
      ).toBe(3);
    });

    it("menampilkan catatan verifikasi hanya untuk pesanan paid_blocked", () => {
      expect(
        getOrderVerificationNote({ status: "paid_blocked", paymentStatus: "paid" })
      ).toBe(
        "Pembayaran sudah diterima. Pesanan sedang diverifikasi tim kami, tidak perlu membayar ulang."
      );
      expect(
        getOrderVerificationNote({ status: "pending_payment", paymentStatus: "pending" })
      ).toBeNull();
    });
  });
});
