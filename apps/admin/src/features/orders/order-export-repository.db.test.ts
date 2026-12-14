import dotenv from "dotenv";
import path from "node:path";
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../../../.env"), quiet: true });
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@marketplace/db/src/schema";
import { buildPricingSnapshot } from "@marketplace/db/src/versioned-pricing";
import type {
  DeliverySnapshotPayload,
  PricingSnapshotPayloadProviderV2,
} from "@marketplace/db/src/schema/orders";
import { listOrders } from "./list-orders-repository";
import { listDeliveryWork } from "@/lib/delivery-work-list";
import type { OrderListFilters } from "./order-list-filters";
import { OrderExportCapacityError } from "./order-export-contract";
import { readOrderExportRows } from "./order-export-repository";

const url = process.env.DATABASE_URL ?? "";
const enabled =
  !!url && /^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(new URL(url).pathname.slice(1));
if (url && !enabled) {
  throw new Error("Order export repository DB tests refuse non-disposable databases");
}

const pool = enabled ? new Pool({ connectionString: url, max: 4 }) : null;
const testDb = pool ? drizzle(pool, { schema }) : null;

const PREFIX = `ordexp-${crypto.randomUUID().slice(0, 8)}`;
const BRANCH_JKT = `${PREFIX}-b-jkt`;
const BRANCH_BDG = `${PREFIX}-b-bdg`;
const CLIENT_ID = `${PREFIX}-client`;
const PRODUCT_ID = `${PREFIX}-prod`;
const VAR_KAUS = `${PREFIX}-var-kaus`;
const VAR_CELANA = `${PREFIX}-var-celana`;
const VAR_SEPATU = `${PREFIX}-var-sepatu`;
const GROUP_G1 = `${PREFIX}-grp-1`;
const ORDER_JKT = `${PREFIX}-ord-jkt`;
const ORDER_BDG = `${PREFIX}-ord-bdg`;
const ORDER_CANCELLED_PAID = `${PREFIX}-ord-cancel-paid`;
const ORDER_UNPAID = `${PREFIX}-ord-unpaid`;
const ORDER_RETRY_UNPAID = `${PREFIX}-ord-retry-unpaid`;
const ORDER_DELIVERY = `${PREFIX}-ord-delivery`;
const ORDER_MIDSTREAM = `${PREFIX}-ord-midstream`;

// Delivery filtered-group ordering fixture (AC4)
const DLVGRP_TAG = `${PREFIX}-dlvgrp`;
const GROUP_DLV_FILTERED = `${DLVGRP_TAG}-grp`;
const ORDER_DLV_GRP_NEW_BLOCKED = `${DLVGRP_TAG}-new-blocked`;
const ORDER_DLV_GRP_OLD_ACTIONABLE = `${DLVGRP_TAG}-old-act`;
const ORDER_DLV_MID_ACTIONABLE = `${DLVGRP_TAG}-mid-act`;
// Fase 7 #6: delivery belum pernah lunas — kandidat SQL reminder, ditolak
// tahap (pending) dan ever-paid; pengaman ganda jalur export pengingat.
const ORDER_DLV_NEVER_PAID = `${DLVGRP_TAG}-neverpaid`;

// >20 orders parity fixture across 3 tabs (AC2)
const BULK_TAG = `${PREFIX}-bulk`;
const BULK_PICKUP_COUNT = 12;
const BULK_DELIVERY_COUNT = 11;

const OFFER_ID = `${PREFIX}-offer`;
const REVISION_ID = `${PREFIX}-rev`;
const BENEFIT_ID = `${PREFIX}-benefit`;
const CODE_ID = `${PREFIX}-code`;
const REDEMPTION_ID = `${PREFIX}-redemption`;

function defaultFilters(overrides: Partial<OrderListFilters> = {}): OrderListFilters {
  return {
    fulfillment: null,
    queue: "actionable",
    issuesOnly: false,
    stage: null,
    status: null,
    branchId: null,
    from: null,
    to: null,
    pickupFrom: null,
    pickupTo: null,
    search: PREFIX,
    reminder: null,
    ...overrides,
  };
}

function makeDeliverySnapshot(branchId: string): DeliverySnapshotPayload {
  return {
    address: {
      recipientName: "Penerima Uji",
      phone: "081234567890",
      fullAddress: "Jl. Uji Coba No. 1",
      provinceId: "31",
      province: "DKI Jakarta",
      cityId: "3174",
      city: "Jakarta Selatan",
      districtId: "317401",
      district: "Tebet",
      areaId: "3174011001",
      area: "Tebet Barat",
      postalCode: "12810",
    },
    origin: {
      branchId,
      name: "Cabang Uji",
      phone: "0215551234",
      address: "Jl. Cabang No. 2",
      zipcode: "12810",
      areaId: "3174011001",
    },
    parcel: {
      weight: 500,
      items: [
        {
          item_name: "Sepatu Kirim",
          quantity: 1,
          value: 200000,
          weight: 500,
          length: 25,
          width: 15,
          height: 10,
        },
      ],
    },
    service: {
      courierId: 1,
      serviceId: 10,
      name: "JNE REG",
      shippingCost: "15000",
    },
    pricing: {
      subtotal: "200000",
      discount: "0",
      taxableBase: "200000",
      shippingCost: "15000",
      serviceFee: "0",
      ppnRatePercent: "0",
      ppnAmount: "0",
      total: "215000",
    },
  };
}

function makeSnapshot(input: {
  fulfillmentMethod: "pickup" | "delivery";
  lines: Array<{
    variantId: string;
    quantity: number;
    sourceUnitPrice: string;
    effectiveUnitPrice: string;
    goodsDiscountAmount?: string;
  }>;
  shippingBeforeSubsidy?: string;
}): PricingSnapshotPayloadProviderV2 {
  const base = buildPricingSnapshot({
    fulfillmentMethod: input.fulfillmentMethod,
    ppnRatePercent: "0",
    shippingBeforeSubsidy: input.shippingBeforeSubsidy ?? "0",
    lines: input.lines.map((l) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      sourceUnitPrice: l.sourceUnitPrice,
      effectiveUnitPrice: l.effectiveUnitPrice,
    })),
  }) as PricingSnapshotPayloadProviderV2;

  let goodsDiscount = BigInt(0);
  let netGoods = BigInt(0);
  const lines = base.lines.map((line, i) => {
    const disc = BigInt(input.lines[i].goodsDiscountAmount ?? "0");
    const eff = BigInt(line.sourceLineAmount) - BigInt(line.markdownAmount);
    const net = eff - disc;
    goodsDiscount += disc;
    netGoods += net;
    return {
      ...line,
      goodsDiscountAmount: disc.toString(),
      netLineAmount: net.toString(),
    };
  });
  const shippingCost = BigInt(base.shippingCost);
  const total = netGoods + shippingCost;
  return {
    ...base,
    goodsDiscount: goodsDiscount.toString(),
    netGoods: netGoods.toString(),
    taxableBase: netGoods.toString(),
    total: total.toString(),
    expectedProviderPayable: total.toString(),
    lines,
  };
}

async function insertVerifiedDeliverySettlement(
  orderId: string,
  seed: number
): Promise<void> {
  const soId = 800000 + seed;
  const invId = 900000 + seed;
  const payId = 950000 + seed;
  await pool!.query(
    `UPDATE orders
     SET jubelio_sales_order_id = $2, jubelio_invoice_id = $3, jubelio_payment_id = $4
     WHERE id = $1`,
    [orderId, soId, invId, payId]
  );
  await pool!.query(
    `INSERT INTO jubelio_sales_operation (id, order_id, type, status, reference, payload, sales_order_id, invoice_id, payment_id, confirmed_at)
     VALUES ($1, $2, 'invoice', 'confirmed', $3, '{}'::jsonb, $4, $5, NULL, now()),
            ($6, $2, 'payment', 'confirmed', $7, '{}'::jsonb, $4, $5, $8, now())`,
    [
      `${orderId}-op-inv`,
      orderId,
      `${orderId}-ref-inv`,
      soId,
      invId,
      `${orderId}-op-pay`,
      `${orderId}-ref-pay`,
      payId,
    ]
  );
}

async function collectRows(
  filters: OrderListFilters,
  batchSize?: number,
  now?: () => Date
) {
  const ac = new AbortController();
  const rows = [];
  for await (const row of readOrderExportRows(
    filters,
    ac.signal,
    batchSize,
    testDb!,
    undefined,
    now ?? (() => new Date())
  )) {
    rows.push(row);
  }
  return rows;
}

describe.skipIf(!enabled)("order-export-repository (PostgreSQL)", () => {
  beforeAll(async () => {
    if (!pool) return;

    await pool.query(
      `INSERT INTO client (id, name, email) VALUES ($1, $2, $3)`,
      [CLIENT_ID, `Customer Rahasia ${PREFIX}`, `${PREFIX}@example.test`]
    );
    await pool.query(
      `INSERT INTO branch (id, name, code, city, address)
       VALUES ($1, 'Jakarta', $3, 'Jakarta', 'Jl. Jkt'),
              ($2, 'Bandung', $4, 'Bandung', 'Jl. Bdg')`,
      [BRANCH_JKT, BRANCH_BDG, `${PREFIX}-JKT`, `${PREFIX}-BDG`]
    );
    await pool.query(
      `INSERT INTO product (id, name, slug, base_price) VALUES ($1, 'Produk Fixture', $2, 100000)`,
      [PRODUCT_ID, `${PREFIX}-prod`]
    );
    await pool.query(
      `INSERT INTO product_variant (id, product_id, sku, color, size, price)
       VALUES ($1, $4, $5, 'Hitam', 'L', 100000),
              ($2, $4, $6, 'Navy', 'M', 100000),
              ($3, $4, $7, 'Putih', '42', 200000)`,
      [VAR_KAUS, VAR_CELANA, VAR_SEPATU, PRODUCT_ID, `${PREFIX}-SKU1`, `${PREFIX}-SKU2`, `${PREFIX}-SKU3`]
    );

    // Group G1: Jakarta (Rp300.000 - Rp10.000 voucher = Rp290.000) + Bandung (Rp200.000) = Rp490.000
    await pool.query(
      `INSERT INTO order_group (
        id, user_id, contact_phone, contact_email, payment_status, payment_method,
        subtotal, discount, total, created_at
      ) VALUES
      ($1, $2, '081111111111', $3, 'paid', 'qris', 500000, 10000, 490000, '2026-12-13T16:50:00Z'),
      ($4, $2, '081111111111', $3, 'paid', 'gopay', 400000, 0, 430000, '2026-12-12T10:00:00Z')`,
      [GROUP_G1, CLIENT_ID, `${PREFIX}@example.test`, GROUP_DLV_FILTERED]
    );

    const snapJkt = makeSnapshot({
      fulfillmentMethod: "pickup",
      lines: [
        { variantId: VAR_KAUS, quantity: 2, sourceUnitPrice: "100000", effectiveUnitPrice: "100000", goodsDiscountAmount: "10000" },
        { variantId: VAR_CELANA, quantity: 1, sourceUnitPrice: "100000", effectiveUnitPrice: "100000", goodsDiscountAmount: "0" },
      ],
    });
    const snapBdg = makeSnapshot({
      fulfillmentMethod: "pickup",
      lines: [
        { variantId: VAR_SEPATU, quantity: 1, sourceUnitPrice: "200000", effectiveUnitPrice: "200000", goodsDiscountAmount: "0" },
      ],
    });
    const snapSinglePickup = makeSnapshot({
      fulfillmentMethod: "pickup",
      lines: [
        { variantId: VAR_KAUS, quantity: 1, sourceUnitPrice: "100000", effectiveUnitPrice: "100000", goodsDiscountAmount: "0" },
      ],
    });
    const snapDelivery = makeSnapshot({
      fulfillmentMethod: "delivery",
      shippingBeforeSubsidy: "15000",
      lines: [
        { variantId: VAR_SEPATU, quantity: 1, sourceUnitPrice: "200000", effectiveUnitPrice: "200000", goodsDiscountAmount: "0" },
      ],
    });
    const dlvSnapBdg = makeDeliverySnapshot(BRANCH_BDG);
    const dlvSnapJkt = makeDeliverySnapshot(BRANCH_JKT);

    // Core orders (midnight 13-14 Dec, group G1, cancelled-after-paid, unpaid failed, retry pending)
    await pool.query(
      `INSERT INTO orders (
        id, order_group_id, user_id, branch_id, status, payment_method, payment_status,
        contact_phone, contact_email, subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
        pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
        source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
        merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
        fulfillment_method, delivery_snapshot, fulfillment_blocked_reason, created_at
      ) VALUES
      ($1, $2, $3, $4, 'processing', 'qris', 'paid', '081111111111', $5,
        300000, 0, 10000, 0, 0, 0, 290000,
        1, 1, 2, 'IDR', 300000, 0, 290000, 0, 0, 0, 290000, 290000, $6::jsonb,
        'pickup', NULL, NULL, '2026-12-13T23:50:00Z'),
      ($7, $2, $3, $8, 'completed', 'qris', 'paid', '081111111111', $5,
        200000, 0, 0, 0, 0, 0, 200000,
        1, 1, 2, 'IDR', 200000, 0, 200000, 0, 0, 0, 200000, 200000, $9::jsonb,
        'pickup', NULL, NULL, '2026-12-13T23:40:00Z'),
      ($10, NULL, $3, $4, 'cancelled', 'bca_va', 'paid', '081111111111', $5,
        100000, 0, 0, 0, 0, 0, 100000,
        1, 1, 2, 'IDR', 100000, 0, 100000, 0, 0, 0, 100000, 100000, $11::jsonb,
        'pickup', NULL, NULL, '2026-12-13T22:00:00Z'),
      ($12, NULL, $3, $4, 'failed_payment', NULL, 'failed', '081111111111', $5,
        100000, 0, 0, 0, 0, 0, 100000,
        1, 1, 2, 'IDR', 100000, 0, 100000, 0, 0, 0, 100000, 100000, $11::jsonb,
        'pickup', NULL, NULL, '2026-12-13T21:00:00Z'),
      ($13, NULL, $3, $4, 'pending_payment', NULL, 'pending', '081111111111', $5,
        100000, 0, 0, 0, 0, 0, 100000,
        1, 1, 2, 'IDR', 100000, 0, 100000, 0, 0, 0, 100000, 100000, $11::jsonb,
        'pickup', NULL, NULL, '2026-12-13T20:30:00Z'),
      ($14, NULL, $3, $8, 'processing', 'gopay', 'paid', '081111111111', $5,
        200000, 15000, 0, 0, 0, 0, 215000,
        1, 1, 2, 'IDR', 200000, 0, 200000, 15000, 0, 0, 200000, 215000, $15::jsonb,
        'delivery', $16::jsonb, NULL, '2026-12-14T00:10:00Z'),
      ($17, $18, $3, $4, 'processing', 'gopay', 'paid', '081111111111', $5,
        200000, 15000, 0, 0, 0, 0, 215000,
        1, 1, 2, 'IDR', 200000, 0, 200000, 15000, 0, 0, 200000, 215000, $15::jsonb,
        'delivery', $19::jsonb, 'sales_settlement_ambiguous', '2026-12-14T10:00:00Z'),
      ($20, $18, $3, $8, 'processing', 'gopay', 'paid', '081111111111', $5,
        200000, 15000, 0, 0, 0, 0, 215000,
        1, 1, 2, 'IDR', 200000, 0, 200000, 15000, 0, 0, 200000, 215000, $15::jsonb,
        'delivery', $16::jsonb, NULL, '2026-12-12T10:00:00Z'),
      ($21, NULL, $3, $8, 'processing', 'gopay', 'paid', '081111111111', $5,
        200000, 15000, 0, 0, 0, 0, 215000,
        1, 1, 2, 'IDR', 200000, 0, 200000, 15000, 0, 0, 200000, 215000, $15::jsonb,
        'delivery', $16::jsonb, NULL, '2026-12-13T10:00:00Z')`,
      [
        ORDER_JKT, GROUP_G1, CLIENT_ID, BRANCH_JKT, `${PREFIX}@example.test`, JSON.stringify(snapJkt),
        ORDER_BDG, BRANCH_BDG, JSON.stringify(snapBdg),
        ORDER_CANCELLED_PAID, JSON.stringify(snapSinglePickup),
        ORDER_UNPAID,
        ORDER_RETRY_UNPAID,
        ORDER_DELIVERY, JSON.stringify(snapDelivery), JSON.stringify(dlvSnapBdg),
        ORDER_DLV_GRP_NEW_BLOCKED, GROUP_DLV_FILTERED, JSON.stringify(dlvSnapJkt),
        ORDER_DLV_GRP_OLD_ACTIONABLE,
        ORDER_DLV_MID_ACTIONABLE,
      ]
    );

    // Give ORDER_UNPAID a midtransTransactionId and ORDER_RETRY_UNPAID a ready payment session (never paid)
    await pool.query(
      `UPDATE orders SET midtrans_transaction_id = 'tx-failed-not-paid' WHERE id = $1`,
      [ORDER_UNPAID]
    );
    await pool.query(
      `INSERT INTO order_payment_session (
        id, order_id, provider_reference, provenance, state, expected_amount, redirect_url
      ) VALUES ($1, $2, $3, 'runtime', 'ready', 100000, 'https://snap.example.test/retry')`,
      [`${PREFIX}-sess-retry`, ORDER_RETRY_UNPAID, ORDER_RETRY_UNPAID]
    );

    // Core order items
    await pool.query(
      `INSERT INTO order_item (
        id, order_id, variant_id, product_name, variant_info, price, quantity,
        pricing_contract_version, source_unit_price, markdown_amount, goods_discount_amount, net_line_amount, created_at
      ) VALUES
      ($1, $2, $3, 'Kaus', 'Hitam / L', 100000, 2, 1, 100000, 0, 10000, 190000, '2026-12-13T23:50:01Z'),
      ($4, $2, $5, 'Celana', 'Navy / M', 100000, 1, 1, 100000, 0, 0, 100000, '2026-12-13T23:50:02Z'),
      ($6, $7, $8, 'Sepatu', 'Putih / 42', 200000, 1, 1, 200000, 0, 0, 200000, '2026-12-13T23:40:01Z'),
      ($9, $10, $3, 'Kaus Batal', 'Hitam / L', 100000, 1, 1, 100000, 0, 0, 100000, '2026-12-13T22:00:01Z'),
      ($11, $12, $3, 'Kaus Gagal', 'Hitam / L', 100000, 1, 1, 100000, 0, 0, 100000, '2026-12-13T21:00:01Z'),
      ($13, $14, $3, 'Kaus Retry', 'Hitam / L', 100000, 1, 1, 100000, 0, 0, 100000, '2026-12-13T20:30:01Z'),
      ($15, $16, $8, 'Sepatu Kirim', 'Putih / 42', 200000, 1, 1, 200000, 0, 0, 200000, '2026-12-14T00:10:01Z'),
      ($17, $18, $8, 'Sepatu Blokir', 'Putih / 42', 200000, 1, 1, 200000, 0, 0, 200000, '2026-12-14T10:00:01Z'),
      ($19, $20, $8, 'Sepatu Grup Lama', 'Putih / 42', 200000, 1, 1, 200000, 0, 0, 200000, '2026-12-12T10:00:01Z'),
      ($21, $22, $8, 'Sepatu Tengah', 'Putih / 42', 200000, 1, 1, 200000, 0, 0, 200000, '2026-12-13T10:00:01Z')`,
      [
        `${PREFIX}-item-1`, ORDER_JKT, VAR_KAUS,
        `${PREFIX}-item-2`, VAR_CELANA,
        `${PREFIX}-item-3`, ORDER_BDG, VAR_SEPATU,
        `${PREFIX}-item-4`, ORDER_CANCELLED_PAID,
        `${PREFIX}-item-5`, ORDER_UNPAID,
        `${PREFIX}-item-6`, ORDER_RETRY_UNPAID,
        `${PREFIX}-item-7`, ORDER_DELIVERY,
        `${PREFIX}-item-8`, ORDER_DLV_GRP_NEW_BLOCKED,
        `${PREFIX}-item-9`, ORDER_DLV_GRP_OLD_ACTIONABLE,
        `${PREFIX}-item-10`, ORDER_DLV_MID_ACTIONABLE,
      ]
    );

    await insertVerifiedDeliverySettlement(ORDER_DELIVERY, 1);
    await insertVerifiedDeliverySettlement(ORDER_DLV_GRP_NEW_BLOCKED, 2);
    await insertVerifiedDeliverySettlement(ORDER_DLV_GRP_OLD_ACTIONABLE, 3);
    await insertVerifiedDeliverySettlement(ORDER_DLV_MID_ACTIONABLE, 4);

    // Bulk >20 orders (12 pickup + 11 delivery = 23 paid orders) for 3-tab list parity (AC2)
    for (let i = 1; i <= BULK_PICKUP_COUNT; i++) {
      const id = `${BULK_TAG}-p-${String(i).padStart(2, "0")}`;
      const ts = new Date(Date.UTC(2026, 11, 1, 10, i, 0)).toISOString();
      await pool.query(
        `INSERT INTO orders (
          id, user_id, branch_id, status, payment_method, payment_status,
          contact_phone, contact_email, subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
          pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
          source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
          merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
          fulfillment_method, created_at
        ) VALUES (
          $1, $2, $3, 'processing', 'qris', 'paid', '081111111111', $4,
          100000, 0, 0, 0, 0, 0, 100000,
          1, 1, 2, 'IDR', 100000, 0, 100000, 0, 0, 0, 100000, 100000, $5::jsonb,
          'pickup', $6
        )`,
        [id, CLIENT_ID, BRANCH_JKT, `${PREFIX}@example.test`, JSON.stringify(snapSinglePickup), ts]
      );
      await pool.query(
        `INSERT INTO order_item (
          id, order_id, variant_id, product_name, variant_info, price, quantity,
          pricing_contract_version, source_unit_price, markdown_amount, goods_discount_amount, net_line_amount, created_at
        ) VALUES ($1, $2, $3, 'Kaus Bulk', NULL, 100000, 1, 1, 100000, 0, 0, 100000, $4)`,
        [`${id}-item`, id, VAR_KAUS, ts]
      );
    }

    for (let i = 1; i <= BULK_DELIVERY_COUNT; i++) {
      const id = `${BULK_TAG}-d-${String(i).padStart(2, "0")}`;
      const ts = new Date(Date.UTC(2026, 11, 2, 10, i, 0)).toISOString();
      await pool.query(
        `INSERT INTO orders (
          id, user_id, branch_id, status, payment_method, payment_status,
          contact_phone, contact_email, subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
          pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
          source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
          merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
          fulfillment_method, delivery_snapshot, created_at
        ) VALUES (
          $1, $2, $3, 'processing', 'gopay', 'paid', '081111111111', $4,
          200000, 15000, 0, 0, 0, 0, 215000,
          1, 1, 2, 'IDR', 200000, 0, 200000, 15000, 0, 0, 200000, 215000, $5::jsonb,
          'delivery', $6::jsonb, $7
        )`,
        [
          id,
          CLIENT_ID,
          BRANCH_BDG,
          `${PREFIX}@example.test`,
          JSON.stringify(snapDelivery),
          JSON.stringify(dlvSnapBdg),
          ts,
        ]
      );
      await pool.query(
        `INSERT INTO order_item (
          id, order_id, variant_id, product_name, variant_info, price, quantity,
          pricing_contract_version, source_unit_price, markdown_amount, goods_discount_amount, net_line_amount, created_at
        ) VALUES ($1, $2, $3, 'Sepatu Bulk', NULL, 200000, 1, 1, 200000, 0, 0, 200000, $4)`,
        [`${id}-item`, id, VAR_SEPATU, ts]
      );
      await insertVerifiedDeliverySettlement(id, 100 + i);
    }

    // Fase 7 #6: delivery belum pernah lunas, dibuat sebelum batas pengingat
    // manapun — harus ditolak ever-paid (dan tahap: pending tidak pernah
    // actionable) sehingga tidak pernah bocor ke export pengingat.
    await pool.query(
      `INSERT INTO orders (
        id, user_id, branch_id, status, payment_method, payment_status,
        contact_phone, contact_email,
        subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
        pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
        source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
        merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
        fulfillment_method, delivery_snapshot, created_at
      ) VALUES (
        $1, $2, $3, 'pending_payment', NULL, 'pending', '081111111111', $4,
        200000, 15000, 0, 0, 0, 0, 215000,
        1, 1, 2, 'IDR',
        200000, 0, 200000, 15000, 0,
        0, 200000, 215000, $5::jsonb,
        'delivery', $6::jsonb, '2026-12-13T12:00:00Z'
      )`,
      [
        ORDER_DLV_NEVER_PAID,
        CLIENT_ID,
        BRANCH_JKT,
        `${PREFIX}@example.test`,
        JSON.stringify(snapDelivery),
        JSON.stringify(dlvSnapJkt),
      ]
    );
    await pool.query(
      `INSERT INTO order_item (
        id, order_id, variant_id, product_name, variant_info, price, quantity,
        pricing_contract_version, source_unit_price, markdown_amount, goods_discount_amount, net_line_amount, created_at
      ) VALUES ($1, $2, $3, 'Sepatu Belum Lunas', NULL, 200000, 1, 1, 200000, 0, 0, 200000, '2026-12-13T12:00:01Z')`,
      [`${ORDER_DLV_NEVER_PAID}-item`, ORDER_DLV_NEVER_PAID, VAR_SEPATU]
    );

    // Group manual promo that ONLY allocates to Jakarta (not Bandung!)
    await pool.query(
      `INSERT INTO discount_offer (id, key, activation_kind, state, quota_count, actor_identity)
       VALUES ($1, $2, 'manual_only', 'draft', 10, 'test-actor')`,
      [OFFER_ID, `${PREFIX}-key`]
    );
    await pool.query(
      `INSERT INTO discount_offer_revision (id, offer_id, revision_no, name, currency, min_subtotal, published_at, actor_identity)
       VALUES ($1, $2, 1, 'Promo Grup Rahasia', 'IDR', 0, now(), 'test-actor')`,
      [REVISION_ID, OFFER_ID]
    );
    await pool.query(
      `UPDATE discount_offer SET current_revision_id = $1, state = 'enabled' WHERE id = $2`,
      [REVISION_ID, OFFER_ID]
    );
    await pool.query(
      `INSERT INTO discount_benefit (id, revision_id, kind, scope, fixed_amount)
       VALUES ($1, $2, 'fixed_goods', 'goods', 10000)`,
      [BENEFIT_ID, REVISION_ID]
    );
    await pool.query(
      `INSERT INTO discount_code (id, offer_id, activation_kind, canonical_code, state, actor_identity)
       VALUES ($1, $2, 'manual_only', $3, 'active', 'test-actor')`,
      [CODE_ID, OFFER_ID, `PROMO${PREFIX.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}99`]
    );
    await pool.query(
      `INSERT INTO discount_redemption (
        id, order_group_id, client_id, offer_id, revision_id, benefit_id,
        activation_kind, code_id, status, benefit_amount, deadline, policy_version,
        terms_snapshot, result_snapshot, consumed_at
      ) VALUES ($1, $2, $3, $4, $5, $6, 'manual_only', $7, 'consumed', 10000, now() + interval '1 day', 1, '{}'::jsonb, '{}'::jsonb, now())`,
      [REDEMPTION_ID, GROUP_G1, CLIENT_ID, OFFER_ID, REVISION_ID, BENEFIT_ID, CODE_ID]
    );
    await pool.query(
      `INSERT INTO order_discount_allocation (id, order_id, order_item_id, component, redemption_id, benefit_id, amount)
       VALUES ($1, $2, $3, 'offer_goods', $4, $5, 10000)`,
      [`${PREFIX}-alloc-1`, ORDER_JKT, `${PREFIX}-item-1`, REDEMPTION_ID, BENEFIT_ID]
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DELETE FROM order_discount_allocation WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM discount_redemption WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM discount_code WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM discount_benefit WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`UPDATE discount_offer SET current_revision_id = NULL, state = 'draft' WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM discount_offer_revision WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM discount_offer WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM order_payment_session WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM jubelio_sales_operation WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM order_item WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM orders WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM order_group WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM product_variant WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM product WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM branch WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM client WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.end();
  });

  it("matches all pages (>20 orders) across all three tabs (all, pickup, delivery) vs listOrders & listDeliveryWork (AC2)", async () => {
    // 1. All tab (>20 orders spans page 1 & page 2 of limit 20)
    const allListPage1 = await listOrders({
      scope: { mode: "all" },
      fulfillment: null,
      search: BULK_TAG,
      page: 1,
      limit: 20,
    });
    const allListPage2 = await listOrders({
      scope: { mode: "all" },
      fulfillment: null,
      search: BULK_TAG,
      page: 2,
      limit: 20,
    });
    expect(allListPage1.pagination.total).toBe(BULK_PICKUP_COUNT + BULK_DELIVERY_COUNT);
    expect(allListPage1.pagination.totalPages).toBeGreaterThanOrEqual(2);
    const expectedAllIds = new Set([
      ...allListPage1.data.map((r) => r.id),
      ...allListPage2.data.map((r) => r.id),
    ]);
    const exportedAll = await collectRows(defaultFilters({ search: BULK_TAG }), 5);
    expect(new Set(exportedAll.map((r) => r[0]))).toEqual(expectedAllIds);

    // 2. Pickup tab
    const pickupList = await listOrders({
      scope: { mode: "all" },
      fulfillment: "pickup",
      search: BULK_TAG,
      page: 1,
      limit: 20,
    });
    const exportedPickup = await collectRows(
      defaultFilters({ fulfillment: "pickup", search: BULK_TAG }),
      5
    );
    expect(new Set(exportedPickup.map((r) => r[0]))).toEqual(
      new Set(pickupList.data.map((r) => r.id))
    );

    // 3. Delivery tab (actionable queue)
    const deliveryList = await listDeliveryWork(testDb!, {
      scope: { mode: "all" },
      queue: "actionable",
      search: BULK_TAG,
      page: 1,
    });
    const exportedDelivery = await collectRows(
      defaultFilters({ fulfillment: "delivery", queue: "actionable", search: BULK_TAG }),
      5
    );
    expect(new Set(exportedDelivery.map((r) => r[0]))).toEqual(
      new Set(deliveryList.data.map((r) => r.id))
    );
  });

  it("orders filtered delivery groups by newest PASSING order, not filtered-out candidate (AC4)", async () => {
    const rows = await collectRows(
      defaultFilters({
        fulfillment: "delivery",
        queue: "actionable",
        search: DLVGRP_TAG,
      }),
      2
    );
    // ORDER_DLV_GRP_NEW_BLOCKED (Dec 14) fails actionable; ORDER_DLV_MID_ACTIONABLE (Dec 13)
    // MUST come before GROUP_DLV_FILTERED's passing member ORDER_DLV_GRP_OLD_ACTIONABLE (Dec 12).
    expect(rows.map((r) => r[0])).toEqual([
      ORDER_DLV_MID_ACTIONABLE,
      ORDER_DLV_GRP_OLD_ACTIONABLE,
    ]);
    expect(rows[1][5]).toBe(GROUP_DLV_FILTERED);
    expect(rows[1][6]).toBe("430000");
    expect(rows[1][7]).toBe("Sebagian order grup masuk filter");
  });

  it("enforces midnight 13-14 Dec boundary, excludes unpaid/retry, includes cancelled-after-paid, and records null payment date with note (AC3/AC5/AC7/AC8)", async () => {
    // Midnight boundary 2026-12-13 only
    const dec13All = await collectRows(
      defaultFilters({ from: "2026-12-13", to: "2026-12-13", search: `${PREFIX}-ord` }),
      2
    );
    const dec13Ids = dec13All.map((r) => r[0]);
    expect(dec13Ids).toContain(ORDER_JKT); // 2026-12-13T23:50:00Z
    expect(dec13Ids).toContain(ORDER_BDG);
    expect(dec13Ids).toContain(ORDER_CANCELLED_PAID);
    expect(dec13Ids).not.toContain(ORDER_DELIVERY); // 2026-12-14T00:10:00Z
    expect(dec13Ids).not.toContain(ORDER_UNPAID); // failed + midtransTransactionId
    expect(dec13Ids).not.toContain(ORDER_RETRY_UNPAID); // pending + ready payment session

    // Delivery exclusive midnight boundary 2026-12-13 excludes 2026-12-14T00:10:00Z
    const dec13Delivery = await collectRows(
      defaultFilters({
        fulfillment: "delivery",
        queue: "all",
        from: "2026-12-13",
        to: "2026-12-13",
        search: `${PREFIX}-ord`,
      }),
      2
    );
    expect(dec13Delivery.map((r) => r[0])).not.toContain(ORDER_DELIVERY);

    // Verify ordering, cross-batch continuity, voucher scoping, and null payment date + note
    const rows = await collectRows(defaultFilters({ search: `${PREFIX}-ord` }), 2);
    expect(rows.map((r) => r[0])).toEqual([
      ORDER_DELIVERY,
      ORDER_JKT,
      ORDER_JKT,
      ORDER_BDG,
      ORDER_CANCELLED_PAID,
    ]);

    const jktRow1 = rows[1];
    const jktRow2 = rows[2];
    const bdgRow = rows[3];
    const cancelledRow = rows[4];

    expect(jktRow1[3]).toBe("290000");
    expect(jktRow1[6]).toBe("490000");
    expect(jktRow1[7]).toBe("Lengkap");
    expect(jktRow2[3]).toBeNull();
    expect(jktRow2[6]).toBeNull();
    expect(bdgRow[3]).toBe("200000");
    expect(bdgRow[6]).toBeNull();

    // Cancelled-after-paid keeps actual status
    expect(cancelledRow[4]).toBe("Lunas");
    expect(cancelledRow[8]).toBe("Dibatalkan");

    // No speculative payment timestamp: column AK is null + explicit note in AM (AC8)
    expect(jktRow1[36]).toBeNull();
    expect(jktRow1[38]).toContain("Tanggal pembayaran tidak terekam");

    // Group voucher masked on Jakarta, NULL on Bandung, zero PII/literal code
    expect(jktRow1[18]).toMatch(/^PR•+99$/);
    expect(jktRow1[19]).toBe(CODE_ID);
    expect(bdgRow[18]).toBeNull();
    expect(bdgRow[19]).toBeNull();
    const joined = rows.map((r) => r.join("|")).join("\n");
    expect(joined).not.toContain("Customer Rahasia");
    expect(joined).not.toContain(`PROMO${PREFIX.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}99`);
  });

  it("marks partial group coverage when filtering to a single branch of a multi-branch group (AC5)", async () => {
    const rows = await collectRows(
      defaultFilters({ branchId: BRANCH_BDG, fulfillment: "pickup", search: `${PREFIX}-ord` }),
      2
    );
    expect(rows).toHaveLength(1);
    expect(rows[0][0]).toBe(ORDER_BDG);
    expect(rows[0][3]).toBe("200000");
    expect(rows[0][6]).toBe("490000");
    expect(rows[0][7]).toBe("Sebagian order grup masuk filter");
  });

  it("preserves repeatable-read snapshot isolation across batches and releases connection on iterator.return() (AC11/AC12)", async () => {
    const ac = new AbortController();
    const iter = readOrderExportRows(defaultFilters({ search: `${PREFIX}-ord` }), ac.signal, 1, testDb!);

    const first = await iter.next();
    expect(first.done).toBe(false);
    expect(first.value![0]).toBe(ORDER_DELIVERY);

    const snapMid = makeSnapshot({
      fulfillmentMethod: "pickup",
      lines: [
        { variantId: VAR_KAUS, quantity: 1, sourceUnitPrice: "100000", effectiveUnitPrice: "100000" },
      ],
    });
    await pool!.query(
      `INSERT INTO orders (
        id, user_id, branch_id, status, payment_method, payment_status,
        contact_phone, contact_email, subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
        pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
        source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
        merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
        fulfillment_method, created_at
      ) VALUES (
        $1, $2, $3, 'processing', 'qris', 'paid', '081111111111', $4,
        100000, 0, 0, 0, 0, 0, 100000,
        1, 1, 2, 'IDR', 100000, 0, 100000, 0, 0, 0, 100000, 100000, $5::jsonb,
        'pickup', '2026-12-14T12:00:00Z'
      )`,
      [ORDER_MIDSTREAM, CLIENT_ID, BRANCH_JKT, `${PREFIX}@example.test`, JSON.stringify(snapMid)]
    );
    await pool!.query(
      `INSERT INTO order_item (
        id, order_id, variant_id, product_name, variant_info, price, quantity,
        pricing_contract_version, source_unit_price, markdown_amount, goods_discount_amount, net_line_amount, created_at
      ) VALUES ($1, $2, $3, 'Kaus Midstream', NULL, 100000, 1, 1, 100000, 0, 0, 100000, '2026-12-14T12:00:01Z')`,
      [`${PREFIX}-item-mid`, ORDER_MIDSTREAM, VAR_KAUS]
    );

    const second = await iter.next();
    expect(second.done).toBe(false);
    expect(second.value![0]).not.toBe(ORDER_MIDSTREAM);

    const closed = await iter.return(undefined);
    expect(closed.done).toBe(true);

    const afterRows = await collectRows(defaultFilters({ search: `${PREFIX}-ord` }), 2);
    expect(afterRows.map((r) => r[0])).toContain(ORDER_MIDSTREAM);
  });

  it("throws OrderExportCapacityError during preflight in the same snapshot before yielding the first row", async () => {
    const ac = new AbortController();
    const iter = readOrderExportRows(
      defaultFilters({ search: `${PREFIX}-ord` }),
      ac.signal,
      2,
      testDb!,
      2
    );
    await expect(iter.next()).rejects.toThrow(OrderExportCapacityError);
  });

  it("reminder=packing (Fase 7 #6): batas WIB dari now server, tahap Siapkan barang, dan ever-paid tetap berlaku (AC10)", async () => {
    const reminderFilters = defaultFilters({
      fulfillment: "delivery",
      queue: "actionable",
      stage: "Siapkan barang",
      reminder: "packing",
      search: DLVGRP_TAG,
    });

    // Pemeriksaan lebar 15 Des 08.00 WIB → batas eksklusif 15 Des 00.00 WIB
    // (2026-12-14T17:00Z). NEW_BLOCKED dibuat 14 Des 17.00 WIB
    // (2026-12-14T10:00Z), SEBELUM batas, namun terblokir → ditolak tahap,
    // bukan oleh batas. NEVER_PAID (dibuat 13 Des 19.00 WIB) delivery belum
    // lunas → ditolak ever-paid/tahap. Urutan emit: pesanan lolos terbaru
    // dahulu → MID (13 Des 17.00 WIB) sebelum OLD (12 Des 17.00 WIB).
    const wide = await collectRows(
      reminderFilters,
      2,
      () => new Date("2026-12-15T01:00:00.000Z")
    );
    expect(wide.map((r) => r[0])).toEqual([
      ORDER_DLV_MID_ACTIONABLE,
      ORDER_DLV_GRP_OLD_ACTIONABLE,
    ]);
    expect(wide.map((r) => r[0])).not.toContain(ORDER_DLV_GRP_NEW_BLOCKED);
    expect(wide.map((r) => r[0])).not.toContain(ORDER_DLV_NEVER_PAID);
    // Anggota grup yang lolos menandai cakupan parsial (1 dari 2 order grup).
    expect(wide[1][5]).toBe(GROUP_DLV_FILTERED);
    expect(wide[1][7]).toBe("Sebagian order grup masuk filter");

    // Pemeriksaan sempit 13 Des 17.30 WIB (2026-12-13T10:30Z) → batas 13 Des
    // 00.00 WIB (2026-12-12T17:00Z): MID dibuat 13 Des 17.00 WIB, SETELAH
    // 00.00 WIB hari pemeriksaan → hanya OLD_ACTIONABLE tersisa.
    const tight = await collectRows(
      reminderFilters,
      2,
      () => new Date("2026-12-13T10:30:00.000Z")
    );
    expect(tight.map((r) => r[0])).toEqual([ORDER_DLV_GRP_OLD_ACTIONABLE]);
  });
});
