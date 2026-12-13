import {
  readOrderPricing,
  PricingContractError,
  type PersistedOrderPricingRow,
} from "@marketplace/db/src/versioned-pricing";
import { maskPromoCode } from "@marketplace/db/src/discount-code";
import {
  getFulfillmentMethodLabel,
  getOrderStatusLabel,
  getPaymentStatusLabel,
} from "@/lib/admin-labels";
import type { OrderExportRow } from "./order-export-contract";

export const ORDER_EXPORT_COLUMN_COUNT = 39;

const CENTS_SCALE = BigInt(100);

export interface OrderExportPromoInfo {
  activationKind: "public" | "manual_only";
  canonicalCode: string | null;
  codeId: string | null;
  offerId: string;
  offerName: string | null;
}

export interface OrderExportGroupInfo {
  id: string;
  total: string;
  paymentMethod: string | null;
  includedOrderCount: number;
  totalOrderCount: number;
}

export interface OrderExportOrderInfo extends PersistedOrderPricingRow {
  id: string;
  orderGroupId: string | null;
  createdAt: Date;
  branchName: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  paidAt: Date | null;
  fulfillmentMethod: string;
  shippingCarrier: string | null;
  deliveryServiceName: string | null;
  sourceGoodsSubtotal: string | null;
  markdownTotal: string | null;
  netGoods: string | null;
  shippingBeforeSubsidy: string | null;
  shippingSubsidy: string | null;
  hasLegacyVoucherId: boolean;
}

export interface OrderExportLineInfo {
  id: string;
  variantId: string;
  productName: string;
  variantInfo: string | null;
  quantity: number;
  price: string;
  pricingContractVersion: number;
  sourceUnitPrice: string | null;
  markdownAmount: string | null;
  goodsDiscountAmount: string | null;
  netLineAmount: string | null;
  allocatedGoodsDiscount: string | null;
}

export interface OrderExportItemInput {
  order: OrderExportOrderInfo;
  group: OrderExportGroupInfo | null;
  item: OrderExportLineInfo;
  goodsPromo: OrderExportPromoInfo | null;
  shippingPromo: OrderExportPromoInfo | null;
}

export interface OrderExportMapperState {
  lastOrderId: string | null;
  lastGroupId: string | null;
}

export function createOrderExportMapperState(): OrderExportMapperState {
  return { lastOrderId: null, lastGroupId: null };
}

function parseCents(raw: string, field: string): bigint {
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    throw new PricingContractError(
      "PRICING_SNAPSHOT_CORRUPT",
      `${field} is not a valid decimal money string`
    );
  }
  const whole = BigInt(match[1]);
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return whole * CENTS_SCALE + BigInt(fraction);
}

function formatCents(cents: bigint): string {
  const whole = cents / CENTS_SCALE;
  const fraction = (cents % CENTS_SCALE)
    .toString()
    .padStart(2, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function normalizeDecimalMoney(raw: string, field = "amount"): string {
  return formatCents(parseCents(raw, field));
}

function multiplyDecimalMoney(unitRaw: string, quantity: number, field: string): string {
  return formatCents(parseCents(unitRaw, field) * BigInt(quantity));
}

function subtractDecimalMoney(aRaw: string, bRaw: string, field: string): string {
  const a = parseCents(aRaw, `${field}.a`);
  const b = parseCents(bRaw, `${field}.b`);
  if (b > a) {
    throw new PricingContractError(
      "PRICING_SNAPSHOT_CORRUPT",
      `${field} resulted in a negative amount`
    );
  }
  return formatCents(a - b);
}

function nonEmptyTrimmed(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolvePromoColumns(
  promo: OrderExportPromoInfo | null,
  labelPrefix: "Promo barang" | "Promo ongkir",
  notes: string[]
): { label: string | null; codeId: string | null } {
  if (!promo) return { label: null, codeId: null };
  if (promo.activationKind === "manual_only") {
    return {
      label: maskPromoCode(promo.canonicalCode),
      codeId: promo.codeId,
    };
  }
  const offerName = nonEmptyTrimmed(promo.offerName);
  const ref = offerName ? `${offerName} (${promo.offerId})` : promo.offerId;
  notes.push(`${labelPrefix}: ${ref}`);
  return { label: "Promo publik", codeId: null };
}

/**
 * Memetakan satu item order menjadi tepat 39 kolom (A–AM) sesuai kontrak
 * Fase 5A. State `lastOrderId`/`lastGroupId` dipertahankan lintas batch agar
 * nominal level order dan grup hanya ditulis sekali pada baris pertama terkait.
 */
export function mapOrderExportRow(
  input: OrderExportItemInput,
  state: OrderExportMapperState
): OrderExportRow {
  const { order, group, item, goodsPromo, shippingPromo } = input;
  const pricing = readOrderPricing(order);

  const isFirstRowOfOrder = state.lastOrderId !== order.id;
  const groupId = order.orderGroupId ?? null;
  const isFirstRowOfGroup = groupId !== null && state.lastGroupId !== groupId;

  const notes: string[] = [];

  // Item-level pricing (M..R)
  let quantity: number;
  let sourceUnitPrice: string | null;
  let markdownItem: string | null;
  let effectiveUnitPrice: string;
  let subtotalItem: string;
  let goodsDiscountItem: string | null;
  let netLineItem: string | null;

  if (pricing.pricingContractVersion === 1) {
    const line = pricing.lines.find((candidate) => candidate.variantId === item.variantId);
    if (!line || item.pricingContractVersion !== 1 || line.quantity !== item.quantity) {
      throw new PricingContractError(
        "PRICING_SNAPSHOT_CORRUPT",
        `Order ${order.id} item ${item.id} pricing snapshot mismatch`
      );
    }
    if (item.allocatedGoodsDiscount !== null) {
      const normalizedAlloc = normalizeDecimalMoney(
        item.allocatedGoodsDiscount,
        "allocatedGoodsDiscount"
      );
      if (normalizedAlloc !== line.goodsDiscountAmount) {
        throw new PricingContractError(
          "PRICING_SNAPSHOT_CORRUPT",
          `Order ${order.id} item ${item.id} discount allocation disagrees with pricing snapshot`
        );
      }
    }
    quantity = line.quantity;
    sourceUnitPrice = line.sourceUnitPrice;
    markdownItem = line.markdownAmount;
    effectiveUnitPrice = line.effectiveUnitPrice;
    subtotalItem = (BigInt(line.effectiveUnitPrice) * BigInt(line.quantity)).toString();
    goodsDiscountItem = line.goodsDiscountAmount;
    netLineItem = line.netLineAmount;
  } else {
    quantity = item.quantity;
    if (item.sourceUnitPrice !== null) {
      sourceUnitPrice = normalizeDecimalMoney(item.sourceUnitPrice, "item.sourceUnitPrice");
    } else {
      sourceUnitPrice = null;
      notes.push("Harga normal tidak terekam");
    }

    if (item.markdownAmount !== null) {
      markdownItem = normalizeDecimalMoney(item.markdownAmount, "item.markdownAmount");
    } else {
      markdownItem = null;
      notes.push("Markdown tidak terekam");
    }

    effectiveUnitPrice = normalizeDecimalMoney(item.price, "item.price");
    subtotalItem = multiplyDecimalMoney(effectiveUnitPrice, quantity, "item.subtotal");

    if (item.goodsDiscountAmount !== null) {
      goodsDiscountItem = normalizeDecimalMoney(
        item.goodsDiscountAmount,
        "item.goodsDiscountAmount"
      );
    } else if (item.allocatedGoodsDiscount !== null) {
      goodsDiscountItem = normalizeDecimalMoney(
        item.allocatedGoodsDiscount,
        "item.allocatedGoodsDiscount"
      );
    } else if (pricing.discount === "0") {
      goodsDiscountItem = "0";
    } else {
      goodsDiscountItem = null;
      notes.push("Alokasi voucher barang item tidak terekam");
    }

    if (item.netLineAmount !== null) {
      netLineItem = normalizeDecimalMoney(item.netLineAmount, "item.netLineAmount");
    } else if (goodsDiscountItem !== null) {
      netLineItem = subtractDecimalMoney(subtotalItem, goodsDiscountItem, "item.netLine");
    } else {
      netLineItem = null;
      notes.push("Nilai bersih item tidak terekam");
    }
  }

  // Order-level pricing (once on first row of order)
  let totalOrder: string | null = null;
  let sourceGoodsSubtotalOrder: string | null = null;
  let markdownOrder: string | null = null;
  let subtotalOrder: string | null = null;
  let goodsDiscountOrder: string | null = null;
  let netGoodsOrder: string | null = null;
  let shippingBeforeSubsidyOrder: string | null = null;
  let shippingSubsidyOrder: string | null = null;
  let shippingCostOrder: string | null = null;
  let ppnOrder: string | null = null;
  let serviceFeeOrder: string | null = null;

  if (isFirstRowOfOrder) {
    totalOrder = pricing.total;
    subtotalOrder = pricing.subtotal;
    shippingCostOrder = pricing.shippingCost;
    ppnOrder = pricing.ppnAmount;
    serviceFeeOrder = pricing.serviceFee;

    if (pricing.pricingContractVersion === 1) {
      sourceGoodsSubtotalOrder = pricing.sourceGoodsSubtotal;
      markdownOrder = pricing.markdownTotal;
      goodsDiscountOrder = pricing.goodsDiscount;
      netGoodsOrder = pricing.netGoods;
      shippingBeforeSubsidyOrder = pricing.shippingBeforeSubsidy;
      shippingSubsidyOrder = pricing.shippingSubsidy;
    } else {
      if (order.sourceGoodsSubtotal !== null) {
        sourceGoodsSubtotalOrder = normalizeDecimalMoney(
          order.sourceGoodsSubtotal,
          "order.sourceGoodsSubtotal"
        );
      } else {
        sourceGoodsSubtotalOrder = null;
        notes.push("Harga normal barang order tidak terekam");
      }

      if (order.markdownTotal !== null) {
        markdownOrder = normalizeDecimalMoney(order.markdownTotal, "order.markdownTotal");
      } else {
        markdownOrder = null;
        notes.push("Markdown order tidak terekam");
      }

      goodsDiscountOrder = pricing.discount;
      netGoodsOrder =
        order.netGoods !== null
          ? normalizeDecimalMoney(order.netGoods, "order.netGoods")
          : subtractDecimalMoney(pricing.subtotal, pricing.discount, "order.netGoods");

      if (order.shippingBeforeSubsidy !== null) {
        shippingBeforeSubsidyOrder = normalizeDecimalMoney(
          order.shippingBeforeSubsidy,
          "order.shippingBeforeSubsidy"
        );
      } else if (order.fulfillmentMethod === "pickup") {
        shippingBeforeSubsidyOrder = "0";
      } else {
        shippingBeforeSubsidyOrder = null;
        notes.push("Ongkir asli tidak terekam");
      }

      if (order.shippingSubsidy !== null) {
        shippingSubsidyOrder = normalizeDecimalMoney(
          order.shippingSubsidy,
          "order.shippingSubsidy"
        );
      } else if (order.fulfillmentMethod === "pickup") {
        shippingSubsidyOrder = "0";
      } else {
        shippingSubsidyOrder = null;
        notes.push("Subsidi ongkir tidak terekam");
      }
    }
  }

  // Group-level columns (F..H)
  let totalGroup: string | null = null;
  let groupCoverage: string | null = null;
  if (groupId !== null && group !== null) {
    if (isFirstRowOfGroup) {
      totalGroup = normalizeDecimalMoney(group.total, "orderGroup.total");
    }
    groupCoverage =
      group.includedOrderCount >= group.totalOrderCount
        ? "Lengkap"
        : "Sebagian order grup masuk filter";
  }

  // Voucher columns (S..V)
  const goodsVoucherCols = resolvePromoColumns(goodsPromo, "Promo barang", notes);
  const shippingVoucherCols = resolvePromoColumns(shippingPromo, "Promo ongkir", notes);
  if (!goodsPromo && !shippingPromo && order.hasLegacyVoucherId) {
    notes.push("Voucher legacy tidak memiliki kode tersamar");
  }

  // Fulfillment & courier/service (AB..AD)
  const isDelivery = order.fulfillmentMethod === "delivery";
  const courier = isDelivery ? nonEmptyTrimmed(order.shippingCarrier) : null;
  const service = isDelivery ? nonEmptyTrimmed(order.deliveryServiceName) : null;
  if (isDelivery && courier === null && service === null) {
    notes.push("Info kurir/layanan tidak terekam");
  }

  const branchName = nonEmptyTrimmed(order.branchName);
  if (branchName === null) {
    notes.push("Cabang tidak terekam");
  }

  const paymentMethod =
    nonEmptyTrimmed(order.paymentMethod) ??
    nonEmptyTrimmed(group?.paymentMethod) ??
    null;

  if (order.paidAt === null) {
    notes.push("Tanggal pembayaran tidak terekam");
  }

  const row: OrderExportRow = [
    order.id,                                        // A  (0)  Nomor Order
    order.createdAt.toISOString(),                   // B  (1)  Tanggal Order
    branchName,                                      // C  (2)  Cabang
    totalOrder,                                      // D  (3)  Total Bayar Order
    getPaymentStatusLabel(order.paymentStatus),      // E  (4)  Status Pembayaran
    groupId,                                         // F  (5)  ID Grup
    totalGroup,                                      // G  (6)  Total Bayar Grup
    groupCoverage,                                   // H  (7)  Cakupan Grup
    getOrderStatusLabel(order.status),               // I  (8)  Status Pesanan
    item.productName,                                // J  (9)  Produk
    item.variantInfo ?? null,                        // K  (10) Varian
    String(quantity),                                // L  (11) Qty
    sourceUnitPrice,                                 // M  (12) Harga Normal Satuan
    markdownItem,                                    // N  (13) Markdown Item
    effectiveUnitPrice,                              // O  (14) Harga Satuan Setelah Markdown
    subtotalItem,                                    // P  (15) Subtotal Item
    goodsDiscountItem,                               // Q  (16) Alokasi Voucher Barang Item
    netLineItem,                                     // R  (17) Nilai Bersih Item
    goodsVoucherCols.label,                          // S  (18) Voucher Barang
    goodsVoucherCols.codeId,                         // T  (19) ID Kode Barang
    shippingVoucherCols.label,                       // U  (20) Voucher Ongkir
    shippingVoucherCols.codeId,                      // V  (21) ID Kode Ongkir
    sourceGoodsSubtotalOrder,                        // W  (22) Harga Normal Barang Order
    markdownOrder,                                   // X  (23) Markdown Order
    subtotalOrder,                                   // Y  (24) Subtotal Order
    goodsDiscountOrder,                              // Z  (25) Diskon Voucher Barang Order
    netGoodsOrder,                                   // AA (26) Barang Bersih Order
    getFulfillmentMethodLabel(order.fulfillmentMethod), // AB (27) Pemenuhan
    courier,                                         // AC (28) Kurir
    service,                                         // AD (29) Layanan
    shippingBeforeSubsidyOrder,                      // AE (30) Ongkir Asli
    shippingSubsidyOrder,                            // AF (31) Subsidi Ongkir
    shippingCostOrder,                               // AG (32) Ongkir Dibayar
    ppnOrder,                                        // AH (33) PPN
    serviceFeeOrder,                                 // AI (34) Biaya Layanan
    paymentMethod,                                   // AJ (35) Metode Pembayaran
    order.paidAt ? order.paidAt.toISOString() : null,// AK (36) Tanggal Pembayaran
    item.id,                                         // AL (37) ID Item
    notes.length > 0 ? notes.join("; ") : null,      // AM (38) Catatan
  ];

  state.lastOrderId = order.id;
  state.lastGroupId = groupId;

  return row;
}
