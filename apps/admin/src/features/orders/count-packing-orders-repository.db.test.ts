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
import { countPackingOrdersByBranch } from "./count-packing-orders-repository";
import {
  listDeliveryWork,
  PACKING_REMINDER_STAGE,
} from "@/lib/delivery-work-list";
import { getPackingWindow } from "@/features/packing-reminders/packing-window";

// =========================================================
// count-packing-orders-repository — paritas penghitung harian pengingat
// pengemasan vs daftar kerja (Fase 7 #6, scope A, AC1-AC3).
//
// Butuh PostgreSQL disposable (`marketplace_discounts_test_*`); tidak tersedia
// → skip (skip ≠ pass). Semua baris fixture dimiliki PREFIX unik per run:
// asersi tetap terisolasi meski DB yang sama dipakai test lain atau sudah
// berisi data demo hasil `db:seed` — hitungan diuji hanya pada cabang fixture
// PREFIX unik, daftar diikat `search: PREFIX`, dan total gabungan dihitung dari
// cabang fixture saja (bukan seluruh peta).
// =========================================================

const url = process.env.DATABASE_URL ?? "";
const enabled =
  !!url && /^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(new URL(url).pathname.slice(1));
if (url && !enabled) {
  throw new Error("count-packing-orders DB tests refuse non-disposable databases");
}

const pool = enabled ? new Pool({ connectionString: url, max: 4 }) : null;
const testDb = pool ? drizzle(pool, { schema }) : null;

const PREFIX = `pkgcnt-${crypto.randomUUID().slice(0, 8)}`;
const BRANCH_JKT = `${PREFIX}-b-jkt`;
const BRANCH_BDG = `${PREFIX}-b-bdg`;
const CLIENT_ID = `${PREFIX}-client`;
const PACKER_USER_ID = `${PREFIX}-packer-user`;
const GROUP_X = `${PREFIX}-grp-x`;

// Satu checkout dua cabang (AC3: HQ 2 / Jakarta 1 / Bandung 1).
const ORDER_G_JKT = `${PREFIX}-ord-g-jkt`;
const ORDER_G_BDG = `${PREFIX}-ord-g-bdg`;
// Batas hari (AC1): 23:59:59.999 WIB kemarin masuk, tepat 00.00 WIB hari ini tidak.
const ORDER_LASTMIN = `${PREFIX}-ord-lastmin`;
const ORDER_TODAY = `${PREFIX}-ord-today`;
// Pengecualian (AC2).
const ORDER_PICKUP = `${PREFIX}-ord-pickup`;
const ORDER_UNPAID = `${PREFIX}-ord-unpaid`;
const ORDER_BLOCKED = `${PREFIX}-ord-blocked`;
const ORDER_PACKED = `${PREFIX}-ord-packed`;
const ORDER_BOOKED = `${PREFIX}-ord-booked`;
// Fixture negatif tambahan: lifecycle terminal, settlement belum terverifikasi,
// dan booking ambigu — kandidat SQL tetap mengambilnya, predikat menolak.
const ORDER_CANCELLED = `${PREFIX}-ord-cancelled`;
const ORDER_FAILED = `${PREFIX}-ord-failed`;
const ORDER_COMPLETED = `${PREFIX}-ord-completed`;
const ORDER_UNVERIFIED = `${PREFIX}-ord-unverified`;
const ORDER_BOOKING_UNKNOWN = `${PREFIX}-ord-booking-unknown`;
// Masih actionable + bermasalah (stok manual review): dihitung, dan menjadi
// bukti `issuesOnly` menyempit tanpa pernah bypass actionable.
const ORDER_STOCK_ISSUE = `${PREFIX}-ord-stock-issue`;
// 18 pesanan actionable tambahan → Jakarta tepat 21 pekerjaan (AC3) dan
// daftar dua halaman (20 per halaman).
const BULK_COUNT = 18;
const BULK_TAG = `${PREFIX}-bulk`;

/** Pemeriksaan 15 Des 2026 pukul 08.00 WIB tepat = 2026-12-15T01:00:00Z. */
const CHECK_INSTANT = new Date("2026-12-15T01:00:00.000Z");
const BEFORE = getPackingWindow(CHECK_INSTANT).before; // 2026-12-14T17:00:00.000Z

function makePricingSnapshot(
  fulfillment: "delivery" | "pickup"
): PricingSnapshotPayloadProviderV2 {
  return buildPricingSnapshot({
    fulfillmentMethod: fulfillment,
    ppnRatePercent: "0",
    // Pickup tidak boleh membawa ongkir (PricingContractError); delivery 15000
    // dan totalnya 215000, pickup 0 dan totalnya 200000 — konsisten dengan kolom orders.
    shippingBeforeSubsidy: fulfillment === "delivery" ? "15000" : "0",
    lines: [
      {
        variantId: `${PREFIX}-var-1`,
        quantity: 1,
        sourceUnitPrice: "200000",
        effectiveUnitPrice: "200000",
      },
    ],
  }) as PricingSnapshotPayloadProviderV2;
}

function makeDeliverySnapshot(branchId: string): DeliverySnapshotPayload {
  return {
    address: {
      recipientName: "Penerima Fixture",
      phone: "081234567890",
      fullAddress: "Jl. Fixture No. 1",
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
      name: "Cabang Fixture",
      phone: "0215551234",
      address: "Jl. Cabang No. 2",
      zipcode: "12810",
      areaId: "3174011001",
    },
    parcel: {
      weight: 500,
      items: [
        {
          item_name: "Barang Fixture",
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

/** Setel settlement Jubelio terverifikasi (invoice + payment confirmed). */
async function insertVerifiedDeliverySettlement(orderId: string, seed: number): Promise<void> {
  const soId = 810000 + seed;
  const invId = 910000 + seed;
  const payId = 960000 + seed;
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

interface OrderFixtureInput {
  id: string;
  branchId: string;
  createdAt: string;
  groupId?: string | null;
  fulfillment?: "delivery" | "pickup";
  paymentStatus?: "paid" | "pending" | "failed";
  blockedReason?: string;
  status?: string;
}

async function insertOrder(input: OrderFixtureInput): Promise<void> {
  const fulfillment = input.fulfillment ?? "delivery";
  const paymentStatus = input.paymentStatus ?? "paid";
  const status = input.status ?? "processing";
  await pool!.query(
    `INSERT INTO orders (
       id, order_group_id, user_id, branch_id, status, payment_method, payment_status,
       contact_phone, contact_email,
       subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total,
       pricing_contract_version, pricing_engine_version, provider_contract_version, pricing_currency,
       source_goods_subtotal, markdown_total, net_goods, shipping_before_subsidy, shipping_subsidy,
       merchant_funding, taxable_base, expected_provider_payable, pricing_snapshot,
       fulfillment_method, delivery_snapshot, fulfillment_blocked_reason, created_at
     ) VALUES (
       $1, $2, $3, $4, $12, 'gopay', $5,
       '081111111111', $6,
       200000, $13, 0, 0, 0, 0, $14,
       1, 1, 2, 'IDR',
       200000, 0, 200000, $13, 0,
       0, 200000, $15, $7::jsonb,
       $8, $9::jsonb, $10, $11
     )`,
    [
      input.id,
      input.groupId ?? null,
      CLIENT_ID,
      input.branchId,
      paymentStatus,
      `${PREFIX}@example.test`,
      JSON.stringify(makePricingSnapshot(fulfillment)),
      fulfillment,
      fulfillment === "delivery" ? JSON.stringify(makeDeliverySnapshot(input.branchId)) : null,
      input.blockedReason ?? null,
      input.createdAt,
      status,
      // Pickup: ongkir 0, total 200000 (tanpa shipping); delivery: 15000/215000.
      fulfillment === "delivery" ? 15000 : 0,
      fulfillment === "delivery" ? 215000 : 200000,
      fulfillment === "delivery" ? 215000 : 200000,
    ]
  );
}

async function insertShipment(
  orderId: string,
  state: "packed" | "booked" | "booking_unknown",
  latestStatus?: string
): Promise<void> {
  await pool!.query(
    `INSERT INTO delivery_shipment
       (id, order_id, state, stored_request, attempt_count, packed_by,
        dispatched_by, booked_by, dispatched_at, booked_at, shipment_id,
        awb, tracking_url, quote_rates, booked_price, billed_price)
     VALUES ($1, $2, $3, '{"ref_no":"ref"}'::jsonb, 1, $4, $4, $4,
        now() - interval '5 days',
        CASE WHEN $3 = 'booked' THEN now() - interval '4 days' ELSE NULL END,
        CASE WHEN $3 = 'booked' THEN $6::integer ELSE NULL END,
        CASE WHEN $3 = 'booked' THEN $5 ELSE NULL END,
        'http://127.0.0.1:3112/tracking/x', '20000.00',
        CASE WHEN $3 = 'booked' THEN '25000.00'::numeric ELSE NULL END, NULL)`,
    [`${PREFIX}-ship-${orderId}`, orderId, state, PACKER_USER_ID, `PKGAWB${orderId.slice(-8)}`, 730001]
  );
  if (latestStatus) {
    await pool!.query(
      `UPDATE delivery_shipment SET latest_status = $2, latest_event_at = now() - interval '1 day' WHERE order_id = $1`,
      [orderId, latestStatus]
    );
  }
}

describe.skipIf(!enabled)("count-packing-orders-repository (PostgreSQL)", () => {
  beforeAll(async () => {
    if (!pool) return;

    const roleRes = await pool.query<{ id: string }>(
      `SELECT id FROM admin_role WHERE key = 'system_owner' LIMIT 1`
    );
    expect(roleRes.rowCount).toBe(1);
    await pool.query(
      `INSERT INTO "user" (id, name, username, display_username, email, email_verified, role_id, is_active, must_reset_password)
       VALUES ($1, 'Packer Fixture', $2, $2, $3, true, $4, true, false)`,
      [PACKER_USER_ID, `${PREFIX}-packer`, `${PREFIX}-packer@example.test`, roleRes.rows[0].id]
    );

    await pool.query(
      `INSERT INTO client (id, name, email) VALUES ($1, $2, $3)`,
      [CLIENT_ID, `Customer Packing ${PREFIX}`, `${PREFIX}-client@example.test`]
    );
    await pool.query(
      `INSERT INTO branch (id, name, code, city, address)
       VALUES ($1, 'Jakarta', $3, 'Jakarta', 'Jl. Jkt'),
              ($2, 'Bandung', $4, 'Bandung', 'Jl. Bdg')`,
      [BRANCH_JKT, BRANCH_BDG, `${PREFIX}-JKT`, `${PREFIX}-BDG`]
    );

    await pool.query(
      `INSERT INTO order_group (
         id, user_id, contact_phone, contact_email, payment_status, payment_method,
         subtotal, shipping_cost, discount, shipping_before_subsidy, shipping_subsidy,
         merchant_funding, service_fee, ppn_rate, ppn_amount, total, created_at, updated_at
       ) VALUES (
         $1, $2, '081111111111', $3, 'paid', 'qris',
         400000, 30000, 0, 30000, 0, 0, 0, 0, 0, 430000,
         '2026-12-13T10:00:00Z', '2026-12-13T10:00:00Z'
       )`,
      [GROUP_X, CLIENT_ID, `${PREFIX}@example.test`]
    );

    // Satu checkout dua cabang: HQ 2, Jakarta 1, Bandung 1 (AC3).
    await insertOrder({ id: ORDER_G_JKT, branchId: BRANCH_JKT, createdAt: "2026-12-13T10:00:00.000Z", groupId: GROUP_X });
    await insertOrder({ id: ORDER_G_BDG, branchId: BRANCH_BDG, createdAt: "2026-12-13T10:00:05.000Z", groupId: GROUP_X });

    // Batas eksklusif 00.00 WIB (AC1): 23:59:59.999 WIB kemarin masuk,
    // tepat 00.00 WIB hari pemeriksaan tidak masuk.
    await insertOrder({ id: ORDER_LASTMIN, branchId: BRANCH_JKT, createdAt: "2026-12-14T16:59:59.999Z" });
    await insertOrder({ id: ORDER_TODAY, branchId: BRANCH_JKT, createdAt: "2026-12-14T17:00:00.000Z" });

    // Pengecualian (AC2): semuanya dibuat sebelum batas dan tetap tidak dihitung.
    await insertOrder({ id: ORDER_PICKUP, branchId: BRANCH_JKT, createdAt: "2026-12-13T11:00:00.000Z", fulfillment: "pickup" });
    await insertOrder({ id: ORDER_UNPAID, branchId: BRANCH_JKT, createdAt: "2026-12-13T12:00:00.000Z", paymentStatus: "pending" });
    await insertOrder({ id: ORDER_BLOCKED, branchId: BRANCH_JKT, createdAt: "2026-12-13T13:00:00.000Z", blockedReason: "sales_settlement_ambiguous" });
    await insertOrder({ id: ORDER_PACKED, branchId: BRANCH_JKT, createdAt: "2026-12-13T14:00:00.000Z" });
    await insertShipment(ORDER_PACKED, "packed");
    await insertOrder({ id: ORDER_BOOKED, branchId: BRANCH_BDG, createdAt: "2026-12-13T15:00:00.000Z" });
    await insertShipment(ORDER_BOOKED, "booked", "WAITING");

    // Fixture negatif tambahan: lifecycle terminal (tetap kandidat daftar),
    // settlement belum terverifikasi, dan booking ambigu — predikat menolaknya.
    await insertOrder({ id: ORDER_CANCELLED, branchId: BRANCH_JKT, createdAt: "2026-12-13T17:00:00.000Z", status: "cancelled" });
    await insertOrder({ id: ORDER_FAILED, branchId: BRANCH_JKT, createdAt: "2026-12-13T18:00:00.000Z", status: "failed_payment", paymentStatus: "failed" });
    await insertOrder({ id: ORDER_COMPLETED, branchId: BRANCH_JKT, createdAt: "2026-12-13T19:00:00.000Z", status: "completed" });
    await insertOrder({ id: ORDER_UNVERIFIED, branchId: BRANCH_JKT, createdAt: "2026-12-13T20:00:00.000Z" });
    await insertOrder({ id: ORDER_BOOKING_UNKNOWN, branchId: BRANCH_BDG, createdAt: "2026-12-13T21:00:00.000Z" });
    await insertShipment(ORDER_BOOKING_UNKNOWN, "booking_unknown");

    // Masih actionable tahap Siapkan barang + bermasalah (stok manual review):
    // dihitung pengingat, dan `issuesOnly` menyempit tanpa bypass actionable.
    await insertOrder({ id: ORDER_STOCK_ISSUE, branchId: BRANCH_JKT, createdAt: "2026-12-13T16:00:00.000Z" });
    await pool.query(
      `INSERT INTO jubelio_stock_operation (id, order_id, type, status, note, payload)
       VALUES ($1, $2, 'reserve', 'manual_review', $3, '{}'::jsonb)`,
      [`${PREFIX}-stock-op-1`, ORDER_STOCK_ISSUE, `note-${PREFIX}-1`]
    );

    // 18 pekerjaan tambahan → Jakarta tepat 21 (AC3) dan daftar dua halaman.
    for (let i = 1; i <= BULK_COUNT; i++) {
      const id = `${BULK_TAG}-${String(i).padStart(2, "0")}`;
      const createdAt = new Date(Date.UTC(2026, 11, 13, 2, i, 0)).toISOString();
      await insertOrder({ id, branchId: BRANCH_JKT, createdAt });
    }

    // Settlement terverifikasi untuk semua delivery yang memang layak;
    // fixture negatif lifecycle (cancelled/completed/booking ambigu) tetap
    // diberi settlement agar penolakannya berasal dari predikat, bukan missing data.
    let seed = 1;
    for (const id of [
      ORDER_G_JKT,
      ORDER_G_BDG,
      ORDER_LASTMIN,
      ORDER_TODAY,
      ORDER_BLOCKED,
      ORDER_PACKED,
      ORDER_BOOKED,
      ORDER_STOCK_ISSUE,
      ORDER_CANCELLED,
      ORDER_COMPLETED,
      ORDER_BOOKING_UNKNOWN,
    ]) {
      await insertVerifiedDeliverySettlement(id, seed++);
    }
    for (let i = 1; i <= BULK_COUNT; i++) {
      await insertVerifiedDeliverySettlement(`${BULK_TAG}-${String(i).padStart(2, "0")}`, 100 + i);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DELETE FROM jubelio_stock_operation WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM jubelio_sales_operation WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM delivery_shipment WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM orders WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM order_group WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM "user" WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM branch WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM client WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.end();
  });

  it("menghitung Branch Order unik per cabang: 2/1/1 untuk satu checkout dua cabang, Jakarta 21, Bandung 1 (AC2/AC3)", async () => {
    const counts = await testDb!.transaction(
      (tx) => countPackingOrdersByBranch(tx, BEFORE),
      { isolationLevel: "repeatable read", accessMode: "read only" }
    );

    // Jakarta: grup 1 + lastmin 1 + stock issue 1 + 18 bulk = 21.
    expect(counts.get(BRANCH_JKT)).toBe(21);
    // Bandung: hanya anggota grup; booked tidak dihitung.
    expect(counts.get(BRANCH_BDG)).toBe(1);
    // Cabang lain (fixture test lain di DB disposable yang sama) tidak relevan
    // untuk asersi ini; cabang fixture unik per run.
    expect(counts.get(BRANCH_JKT)! + counts.get(BRANCH_BDG)!).toBe(22);
  });

  it("paritas penuh daftar kerja vs penghitung pada batas WIB yang sama; 21 pekerjaan = dua halaman (AC1/AC3)", async () => {
    // Daftar terkini sesuai URL spec pengingat, scope all (HQ).
    const allScopeList = await listDeliveryWork(testDb!, {
      scope: { mode: "all" },
      search: PREFIX,
      queue: "actionable",
      stage: PACKING_REMINDER_STAGE,
      reminderBefore: BEFORE,
      page: 1,
    });
    expect(allScopeList.pagination.total).toBe(22);
    expect(allScopeList.pagination.totalPages).toBe(2);
    expect(allScopeList.data).toHaveLength(20);

    const allScopePage2 = await listDeliveryWork(testDb!, {
      scope: { mode: "all" },
      search: PREFIX,
      queue: "actionable",
      stage: PACKING_REMINDER_STAGE,
      reminderBefore: BEFORE,
      page: 2,
    });
    expect(allScopePage2.data).toHaveLength(2);

    const listedIds = new Set([
      ...allScopeList.data.map((row) => row.id),
      ...allScopePage2.data.map((row) => row.id),
    ]);

    // Batas hari (AC1): 23:59:59.999 WIB kemarin masuk, 00.00 WIB hari ini tidak.
    expect(listedIds.has(ORDER_LASTMIN)).toBe(true);
    expect(listedIds.has(ORDER_TODAY)).toBe(false);

    // Pengecualian (AC2) — angka eksak sudah membuktikan, cek eksplisit juga.
    for (const excluded of [
      ORDER_PICKUP,
      ORDER_UNPAID,
      ORDER_BLOCKED,
      ORDER_PACKED,
      ORDER_BOOKED,
      ORDER_CANCELLED,
      ORDER_FAILED,
      ORDER_COMPLETED,
      ORDER_UNVERIFIED,
      ORDER_BOOKING_UNKNOWN,
    ]) {
      expect(listedIds.has(excluded)).toBe(false);
    }

    // Paritas penghitung: peta cabang fixture menjumlah tepat ke total daftar.
    const counts = await testDb!.transaction(
      (tx) => countPackingOrdersByBranch(tx, BEFORE),
      { isolationLevel: "repeatable read", accessMode: "read only" }
    );
    expect(counts.get(BRANCH_JKT)! + counts.get(BRANCH_BDG)!).toBe(
      allScopeList.pagination.total
    );

    // Scope cabang sendiri (admin cabang Jakarta): 21 pekerjaan, dua halaman.
    const jktList = await listDeliveryWork(testDb!, {
      scope: { mode: "own", branchId: BRANCH_JKT },
      search: PREFIX,
      queue: "actionable",
      stage: PACKING_REMINDER_STAGE,
      reminderBefore: BEFORE,
      page: 1,
    });
    expect(jktList.pagination.total).toBe(21);
    expect(jktList.pagination.totalPages).toBe(2);
    expect(jktList.data).toHaveLength(20);
    expect(counts.get(BRANCH_JKT)).toBe(jktList.pagination.total);
  });

  it("issuesOnly menyempit tanpa pernah menggantikan syarat actionable (AC2)", async () => {
    const issueList = await listDeliveryWork(testDb!, {
      scope: { mode: "all" },
      search: PREFIX,
      queue: "actionable",
      stage: PACKING_REMINDER_STAGE,
      issuesOnly: true,
      reminderBefore: BEFORE,
      page: 1,
    });
    // Hanya pekerjaan actionable yang bermasalah: ORDER_STOCK_ISSUE.
    expect(issueList.pagination.total).toBe(1);
    expect(issueList.data.map((row) => row.id)).toEqual([ORDER_STOCK_ISSUE]);
    // ORDER_BLOCKED bermasalah tetapi tidak actionable → tidak boleh masuk
    // walau filter issues aktif (inilah guard bypass actionable).
    expect(issueList.data.map((row) => row.id)).not.toContain(ORDER_BLOCKED);
  });
});
