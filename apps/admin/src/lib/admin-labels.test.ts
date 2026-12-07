import { describe, expect, it } from "vitest";
import {
  FULFILLMENT_METHOD_LABELS,
  GENDER_LABELS,
  ORDER_PICKUP_STEPS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  getFulfillmentMethodLabel,
  getGenderLabel,
  getOrderStatusLabel,
  getPaymentStatusLabel,
} from "@/lib/admin-labels";

describe("admin-labels", () => {
  it("memetakan seluruh status pesanan ke Bahasa Indonesia baku", () => {
    expect(ORDER_STATUS_LABELS).toEqual({
      pending_payment: "Menunggu Pembayaran",
      processing: "Diproses",
      ready_for_pickup: "Siap Diambil",
      completed: "Selesai",
      cancelled: "Dibatalkan",
      failed_payment: "Pembayaran Gagal",
    });
    expect(getOrderStatusLabel("pending_payment")).toBe("Menunggu Pembayaran");
    expect(getOrderStatusLabel("processing")).toBe("Diproses");
    expect(getOrderStatusLabel("ready_for_pickup")).toBe("Siap Diambil");
    expect(getOrderStatusLabel("completed")).toBe("Selesai");
    expect(getOrderStatusLabel("cancelled")).toBe("Dibatalkan");
    expect(getOrderStatusLabel("failed_payment")).toBe("Pembayaran Gagal");
    expect(getOrderStatusLabel("unknown_status")).toBe("unknown_status");
    expect(getOrderStatusLabel(null)).toBe("Status belum tersedia");
    expect(getOrderStatusLabel(undefined)).toBe("Status belum tersedia");
    expect(getOrderStatusLabel("   ")).toBe("Status belum tersedia");
  });

  it("memetakan status pembayaran ke Bahasa Indonesia baku", () => {
    expect(PAYMENT_STATUS_LABELS).toEqual({
      pending: "Menunggu Pembayaran",
      paid: "Lunas",
      failed: "Gagal",
    });
    expect(getPaymentStatusLabel("pending")).toBe("Menunggu Pembayaran");
    expect(getPaymentStatusLabel("paid")).toBe("Lunas");
    expect(getPaymentStatusLabel("failed")).toBe("Gagal");
    expect(getPaymentStatusLabel("refunded")).toBe("refunded");
    expect(getPaymentStatusLabel(null)).toBe("Status belum tersedia");
    expect(getPaymentStatusLabel("")).toBe("Status belum tersedia");
  });

  it("memetakan metode fulfillment ke Bahasa Indonesia baku", () => {
    expect(FULFILLMENT_METHOD_LABELS).toEqual({
      delivery: "Pengiriman",
      pickup: "Ambil di Toko",
    });
    expect(getFulfillmentMethodLabel("delivery")).toBe("Pengiriman");
    expect(getFulfillmentMethodLabel("pickup")).toBe("Ambil di Toko");
    expect(getFulfillmentMethodLabel("custom")).toBe("custom");
    expect(getFulfillmentMethodLabel(null)).toBe("—");
    expect(getFulfillmentMethodLabel("  ")).toBe("—");
  });

  it("memetakan gender ke Bahasa Indonesia baku", () => {
    expect(GENDER_LABELS).toEqual({
      male: "Laki-laki",
      female: "Perempuan",
      other: "Lainnya",
    });
    expect(getGenderLabel("male")).toBe("Laki-laki");
    expect(getGenderLabel("female")).toBe("Perempuan");
    expect(getGenderLabel("other")).toBe("Lainnya");
    expect(getGenderLabel("nonbinary")).toBe("nonbinary");
    expect(getGenderLabel(null)).toBe("—");
    expect(getGenderLabel("")).toBe("—");
  });

  it("menyediakan langkah stepper pickup Bahasa Indonesia berurutan", () => {
    expect(ORDER_PICKUP_STEPS).toEqual([
      { key: "pending_payment", label: "Pesanan Dibuat" },
      { key: "processing", label: "Dibayar" },
      { key: "ready_for_pickup", label: "Siap Diambil" },
      { key: "completed", label: "Selesai" },
    ]);
  });
});
