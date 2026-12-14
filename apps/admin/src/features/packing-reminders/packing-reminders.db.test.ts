import dotenv from "dotenv";
import path from "node:path";
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../../../.env"), quiet: true });
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Logger } from "drizzle-orm/logger";
import * as schema from "@marketplace/db/src/schema";
import { buildPricingSnapshot } from "@marketplace/db/src/versioned-pricing";
import type {
  DeliverySnapshotPayload,
  PricingSnapshotPayloadProviderV2,
} from "@marketplace/db/src/schema/orders";
import { getPackingWindow } from "./packing-window";
import { runPackingReminders } from "./run-packing-reminders-service";
import {
  claimDailyRun,
  saveRecipientResults,
} from "./packing-reminders-repository";

// =========================================================
// Job pengingat pengemasan (Fase 7 #6, scope B) — integrasi PostgreSQL
// disposable `marketplace_discounts_test_*` (AC1–AC6 + pengukuran volume).
// =========================================================
// DB disposable tidak tersedia → skip (skip ≠ pass); non-disposable → tolak.
// Cabang/role/user fixture memakai PREFIX unik per run sehingga asersi
// angka per cabang eksak meski DB disposable dipakai bersama file tes lain.
// Jam dikontrol penuh lewat parameter `now`/`clock` service — tanpa
// vi.useFakeTimers, tanpa bergantung waktu riil.
//
// Hari kalender WIB fixture adalah tanggal literal (2026-12-01 … 2026-12-22)
// yang tidak bertabrakan dengan tanggal riil; baris run/recipient hari-hari
// itu dibersihkan sebelum dan sesudah suite agar rerun idempoten.

const url = process.env.DATABASE_URL ?? "";
const enabled =
  !!url && /^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(new URL(url).pathname.slice(1));
if (url && !enabled) {
  throw new Error("packing-reminders DB tests refuse non-disposable databases");
}

const pool = enabled ? new Pool({ connectionString: url, max: 4 }) : null;
// Perekam statement SQL via logger drizzle. JANGAN menimpa pool.connect:
// pg Pool.query memanggil connect(callback) secara internal, sehingga
// monkeypatch membuat hook vitest menggantung. Satu jalur instrumentasi,
// tanpa double instrumentation; aktif hanya pada jendela pengukuran agar
// memori tes tetap kecil.
let recordingQueries = false;
const recordedSql: string[] = [];
const sqlRecorder: Logger = {
  logQuery(query: string): void {
    if (recordingQueries) recordedSql.push(query);
  },
};

function startQueryRecording(): void {
  recordedSql.length = 0;
  recordingQueries = true;
}

function stopQueryRecording(): { count: number; texts: string[] } {
  recordingQueries = false;
  return { count: recordedSql.length, texts: recordedSql.slice() };
}

const testDb = pool ? drizzle(pool, { schema, logger: sqlRecorder }) : null;

const PREFIX = `pkgrmd-${crypto.randomUUID().slice(0, 8)}`;
const BRANCH_JKT = `${PREFIX}-b-jkt`;
const BRANCH_BDG = `${PREFIX}-b-bdg`;
const CLIENT_ID = `${PREFIX}-client`;
const GROUP_X = `${PREFIX}-grp-x`;

/**
 * shipment_id booked unik per run file ini. File tes DB lain memakai
 * konstanta kecil (mis. 730001) dan kolom ini globally unique, jadi nilai
 * di sini diturunkan dari PREFIX run agar tidak pernah bertabrakan saat
 * suite paralel berbagi DB disposable.
 */
const BOOKED_SHIPMENT_ID =
  (Number.parseInt(PREFIX.slice(-8), 16) % 1_000_000_000) + 1;

// Role fixture (self-contained; hanya role system_owner pinjam dari seed,
// sama seperti konvensi count-packing-orders-repository.db.test.ts).
const ROLE_ALL = `${PREFIX}-role-all`;
const ROLE_OWN = `${PREFIX}-role-own`;
const ROLE_ORDERS_ONLY = `${PREFIX}-role-orders-only`;
const ROLE_NOTIF_ONLY = `${PREFIX}-role-notif-only`;
const ROLE_MIXED = `${PREFIX}-role-mixed`;

// Admin fixture.
const OWNER_USER = `${PREFIX}-u-owner`;
const HQ_USER = `${PREFIX}-u-hq`;
const JKT_ADMIN = `${PREFIX}-u-jkt`;
const BDG_ADMIN = `${PREFIX}-u-bdg`;
const ORDERS_ONLY_USER = `${PREFIX}-u-orders-only`;
const NOTIF_ONLY_USER = `${PREFIX}-u-notif-only`;
const MIXED_USER = `${PREFIX}-u-mixed`;
const NEW_ADMIN = `${PREFIX}-u-new`;

// Order fixture: satu checkout dua cabang (AC3), batas hari (AC1),
// pengecualian (AC2), dan 40 pekerjaan tambahan untuk volume.
const ORDER_G_JKT = `${PREFIX}-ord-g-jkt`;
const ORDER_G_BDG = `${PREFIX}-ord-g-bdg`;
const ORDER_LASTMIN = `${PREFIX}-ord-lastmin`;
const ORDER_TODAY = `${PREFIX}-ord-today`;
const ORDER_PICKUP = `${PREFIX}-ord-pickup`;
const ORDER_UNPAID = `${PREFIX}-ord-unpaid`;
const ORDER_BLOCKED = `${PREFIX}-ord-blocked`;
const ORDER_PACKED = `${PREFIX}-ord-packed`;
const ORDER_BOOKED = `${PREFIX}-ord-booked`;
const BULK_COUNT = 40;
const BULK_TAG = `${PREFIX}-bulk`;

/** 08.00 WIB tepat untuk hari fixture. */
const DUE_01 = new Date("2026-12-01T01:00:00.000Z");
const DUE_15 = new Date("2026-12-15T01:00:00.000Z");
const NOT_DUE_15 = new Date("2026-12-15T00:59:59.999Z");
const DUE_16 = new Date("2026-12-16T01:00:00.000Z");
const DUE_17 = new Date("2026-12-17T01:00:00.000Z");
const DUE_18 = new Date("2026-12-18T01:00:00.000Z");
const DUE_19 = new Date("2026-12-19T01:00:00.000Z");
const DUE_20 = new Date("2026-12-20T01:00:00.000Z");
const DUE_21 = new Date("2026-12-21T01:00:00.000Z");
/** Hari 22: 08.00 WIB untuk klaim, pulih pukul 10.12 WIB (03:12Z). */
const DUE_22 = new Date("2026-12-22T01:00:00.000Z");
const RECOVERY_22 = new Date("2026-12-22T03:12:00.000Z");
const DAY_01 = getPackingWindow(DUE_01).dayKey;
const DAY_15 = getPackingWindow(DUE_15).dayKey;
const DAY_16 = getPackingWindow(DUE_16).dayKey;
const DAY_17 = getPackingWindow(DUE_17).dayKey;
const DAY_18 = getPackingWindow(DUE_18).dayKey;
const DAY_19 = getPackingWindow(DUE_19).dayKey;
const DAY_20 = getPackingWindow(DUE_20).dayKey;
const DAY_21 = getPackingWindow(DUE_21).dayKey;
const DAY_22 = getPackingWindow(DUE_22).dayKey;
const DAYS = [DAY_01, DAY_15, DAY_16, DAY_17, DAY_18, DAY_19, DAY_20, DAY_21, DAY_22];

/** Pergantian hari: pemulihan hari 16 terjadi setelah tengah malam WIB. */
const ROLLOVER_CLOCK = new Date("2026-12-17T01:00:00.000Z");
/** Jam berganti DI TENGAH transaksi hari 21: sudah masuk hari 22 WIB. */
const MID_ROLLOVER_CLOCK = new Date("2026-12-22T01:00:00.000Z");

function makePricingSnapshot(
  fulfillment: "delivery" | "pickup"
): PricingSnapshotPayloadProviderV2 {
  return buildPricingSnapshot({
    fulfillmentMethod: fulfillment,
    ppnRatePercent: "0",
    shippingBeforeSubsidy: fulfillment === "pickup" ? "0" : "15000",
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
  paymentStatus?: "paid" | "pending";
  blockedReason?: string;
}

async function insertOrder(input: OrderFixtureInput): Promise<void> {
  const fulfillment = input.fulfillment ?? "delivery";
  const paymentStatus = input.paymentStatus ?? "paid";
  // Pickup tidak punya ongkir: shipping fixture nol untuk pickup.
  const shipping = fulfillment === "pickup" ? 0 : 15000;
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
       $1, $2, $3, $4, 'processing', 'gopay', $5,
       '081111111111', $6,
       200000, $12, 0, 0, 0, 0, $13,
       1, 1, 2, 'IDR',
       200000, 0, 200000, $12, 0,
       0, 200000, $13, $7::jsonb,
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
      shipping,
      200000 + shipping,
    ]
  );
}

async function insertShipment(
  orderId: string,
  state: "packed" | "booked",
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
    // AWB memuat orderId penuh (mengandung PREFIX run unik): ekor orderId
    // (slice) identik antar file tes sehingga memicu duplicate key pada
    // delivery_shipment_awb_global_unique saat suite paralel.
    [`${PREFIX}-ship-${orderId}`, orderId, state, OWNER_USER, `PKGAWB-${orderId}`, BOOKED_SHIPMENT_ID]
  );
  if (latestStatus) {
    await pool!.query(
      `UPDATE delivery_shipment SET latest_status = $2, latest_event_at = now() - interval '1 day' WHERE order_id = $1`,
      [orderId, latestStatus]
    );
  }
}

async function insertUser(
  userId: string,
  roleId: string,
  branchId: string | null
): Promise<void> {
  await pool!.query(
    `INSERT INTO "user" (id, name, username, display_username, email, email_verified, role_id, branch_id, is_active, must_reset_password)
     VALUES ($1, $2, $3, $3, $4, true, $5, $6, true, false)`,
    [userId, `Admin ${userId}`, `${userId}-name`, `${userId}@example.test`, roleId, branchId]
  );
}

async function insertRole(
  roleId: string,
  name: string,
  grants: Array<{ module: string; action: string; scope: string }>
): Promise<void> {
  await pool!.query(
    `INSERT INTO admin_role (id, name, is_system, version) VALUES ($1, $2, false, 1)`,
    [roleId, name]
  );
  for (const grant of grants) {
    await pool!.query(
      `INSERT INTO admin_role_grant (id, role_id, module, action, scope) VALUES ($1, $2, $3, $4, $5)`,
      [`${roleId}-g-${grant.module}-${grant.action}`, roleId, grant.module, grant.action, grant.scope]
    );
  }
}


// Type alias (bukan interface): pg QueryResultRow butuh implicit index
// signature yang hanya dimiliki object literal type.
type RecipientRow = {
  admin_id: string;
  day_key: string;
  status: string;
  count: number | null;
  scope_mode: string;
  scope_branch_id: string | null;
  checked_at: string | null;
  is_read: boolean;
  deleted_at: string | null;
}

async function readRecipient(dayKey: string, adminId: string): Promise<RecipientRow | null> {
  const result = await pool!.query<RecipientRow>(
    `SELECT admin_id, day_key, status, count, scope_mode, scope_branch_id, checked_at, is_read, deleted_at
     FROM packing_reminder_recipient WHERE day_key = $1 AND admin_id = $2`,
    [dayKey, adminId]
  );
  const row = result.rows[0];
  if (!row) return null;
  // node-postgres mengembalikan timestamptz sebagai Date - normalisasi ke ISO
  // agar perbandingan dengan jam terkontrol deterministik.
  const toIso = (value: Date | string | null): string | null =>
    value === null ? null : new Date(value).toISOString();
  return {
    ...row,
    checked_at: toIso(row.checked_at),
    deleted_at: toIso(row.deleted_at),
  };

}

describe.skipIf(!enabled)("run-packing-reminders (PostgreSQL)", () => {
  beforeAll(async () => {
    if (!pool) return;

    // Rerun-safe: baris hari fixture dibersihkan sebelum suite.
    await pool.query(`DELETE FROM packing_reminder_recipient WHERE day_key = ANY($1)`, [DAYS]);
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = ANY($1)`, [DAYS]);


    const roleRes = await pool.query<{ id: string }>(
      `SELECT id FROM admin_role WHERE key = 'system_owner' LIMIT 1`
    );
    expect(roleRes.rowCount).toBe(1);
    const systemOwnerRoleId = roleRes.rows[0].id;

    await insertRole(ROLE_ALL, `Packing All ${PREFIX}`, [
      { module: "orders", action: "view", scope: "all_branches" },
      { module: "notifications", action: "view", scope: "all_branches" },
    ]);
    await insertRole(ROLE_OWN, `Packing Own ${PREFIX}`, [
      { module: "orders", action: "view", scope: "own_branch" },
      { module: "notifications", action: "view", scope: "own_branch" },
    ]);
    await insertRole(ROLE_ORDERS_ONLY, `Packing OrdersOnly ${PREFIX}`, [
      { module: "orders", action: "view", scope: "own_branch" },
    ]);
    await insertRole(ROLE_NOTIF_ONLY, `Packing NotifOnly ${PREFIX}`, [
      { module: "notifications", action: "view", scope: "own_branch" },
    ]);
    await insertRole(ROLE_MIXED, `Packing Mixed ${PREFIX}`, [
      { module: "orders", action: "view", scope: "all_branches" },
      { module: "notifications", action: "view", scope: "own_branch" },
    ]);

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

    await insertUser(OWNER_USER, systemOwnerRoleId, null);
    await insertUser(HQ_USER, ROLE_ALL, null);
    await insertUser(JKT_ADMIN, ROLE_OWN, BRANCH_JKT);
    await insertUser(BDG_ADMIN, ROLE_OWN, BRANCH_BDG);
    await insertUser(ORDERS_ONLY_USER, ROLE_ORDERS_ONLY, BRANCH_JKT);
    await insertUser(NOTIF_ONLY_USER, ROLE_NOTIF_ONLY, BRANCH_JKT);
    await insertUser(MIXED_USER, ROLE_MIXED, BRANCH_JKT);

    // Satu checkout dua cabang: HQ 2, Jakarta 1, Bandung 1 (AC3).
    await insertOrder({ id: ORDER_G_JKT, branchId: BRANCH_JKT, createdAt: "2026-12-13T10:00:00.000Z", groupId: GROUP_X });
    await insertOrder({ id: ORDER_G_BDG, branchId: BRANCH_BDG, createdAt: "2026-12-13T10:00:05.000Z", groupId: GROUP_X });

    // Batas eksklusif 00.00 WIB (AC1).
    await insertOrder({ id: ORDER_LASTMIN, branchId: BRANCH_JKT, createdAt: "2026-12-14T16:59:59.999Z" });
    await insertOrder({ id: ORDER_TODAY, branchId: BRANCH_JKT, createdAt: "2026-12-14T17:00:00.000Z" });

    // Pengecualian (AC2) — semuanya dibuat sebelum batas, tetap tidak dihitung.
    await insertOrder({ id: ORDER_PICKUP, branchId: BRANCH_JKT, createdAt: "2026-12-13T11:00:00.000Z", fulfillment: "pickup" });
    await insertOrder({ id: ORDER_UNPAID, branchId: BRANCH_JKT, createdAt: "2026-12-13T12:00:00.000Z", paymentStatus: "pending" });
    await insertOrder({ id: ORDER_BLOCKED, branchId: BRANCH_JKT, createdAt: "2026-12-13T13:00:00.000Z", blockedReason: "sales_settlement_ambiguous" });
    await insertOrder({ id: ORDER_PACKED, branchId: BRANCH_JKT, createdAt: "2026-12-13T14:00:00.000Z" });
    await insertShipment(ORDER_PACKED, "packed");
    await insertOrder({ id: ORDER_BOOKED, branchId: BRANCH_BDG, createdAt: "2026-12-13T15:00:00.000Z" });
    await insertShipment(ORDER_BOOKED, "booked", "WAITING");

    // 40 pekerjaan tambahan → Jakarta 42 (AC3/volume).
    for (let i = 1; i <= BULK_COUNT; i++) {
      const id = `${BULK_TAG}-${String(i).padStart(2, "0")}`;
      const createdAt = new Date(Date.UTC(2026, 11, 13, 2, i, 0)).toISOString();
      await insertOrder({ id, branchId: BRANCH_JKT, createdAt });
    }

    // Settlement terverifikasi untuk semua delivery layak (dan yang
    // dikecualikan tetap disettle agar bukti pengecualian bukan ketiadaan
    // settlement).
    let seed = 1;
    for (const id of [
      ORDER_G_JKT,
      ORDER_G_BDG,
      ORDER_LASTMIN,
      ORDER_TODAY,
      ORDER_BLOCKED,
      ORDER_PACKED,
      ORDER_BOOKED,
    ]) {
      await insertVerifiedDeliverySettlement(id, seed++);
    }
    for (let i = 1; i <= BULK_COUNT; i++) {
      await insertVerifiedDeliverySettlement(`${BULK_TAG}-${String(i).padStart(2, "0")}`, 100 + i);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DELETE FROM packing_reminder_recipient WHERE day_key = ANY($1)`, [DAYS]);
    await pool.query(`DELETE FROM packing_reminder_run WHERE day_key = ANY($1)`, [DAYS]);
    await pool.query(`DELETE FROM packing_reminder_recipient WHERE admin_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM jubelio_stock_operation WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM jubelio_sales_operation WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM delivery_shipment WHERE order_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM orders WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM order_group WHERE id LIKE $1`, [`${PREFIX}%`]);
    // users.role_id mem-referensi admin_role dengan ON DELETE RESTRICT:
    // hapus user DULU, baru grants, baru role.
    await pool.query(`DELETE FROM "user" WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM admin_role_grant WHERE role_id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM admin_role WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM branch WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM client WHERE id LIKE $1`, [`${PREFIX}%`]);
    await pool.end();
  });

  it("AC1: tidak berjalan sebelum 08.00 WIB; tepat 08.00 klaim harian + hasil per cabang sesuai akses (AC2/AC3/AC6)", async () => {
    const beforeDue = await runPackingReminders(NOT_DUE_15, {
      database: testDb!,
      clock: () => NOT_DUE_15,
    });
    expect(beforeDue.kind).toBe("not_due");
    expect(beforeDue.processed).toBe(0);
    const noRun = await pool!.query(
      `SELECT id FROM packing_reminder_run WHERE day_key = $1`,
      [DAY_15]
    );
    expect(noRun.rowCount).toBe(0);

    const run = await runPackingReminders(DUE_15, {
      database: testDb!,
      clock: () => DUE_15,
    });
    expect(run.kind).toBe("processed");
    expect(run.completed).toBe(true);
    expect(run.remaining).toBe(0);
    // Batas hari (AC1): LASTMIN (23:59:59.999 WIB kemarin) dihitung,
    // TODAY (tepat 00.00 WIB) tidak — Jakarta = grup 1 + lastmin 1 + 40 bulk.
    const jkt = await readRecipient(DAY_15, JKT_ADMIN);
    expect(jkt?.status).toBe("done");
    expect(jkt?.count).toBe(42);
    expect(jkt?.scope_mode).toBe("own");
    expect(jkt?.scope_branch_id).toBe(BRANCH_JKT);
    expect(jkt?.checked_at).toBe(DUE_15.toISOString());

    const bdg = await readRecipient(DAY_15, BDG_ADMIN);
    expect(bdg?.count).toBe(1);
    expect(bdg?.scope_mode).toBe("own");

    // Irisan menyempit (AC6): mixed orders-all × notif-own → cabang sendiri.
    const mixed = await readRecipient(DAY_15, MIXED_USER);
    expect(mixed?.count).toBe(42);
    expect(mixed?.scope_mode).toBe("own");
    expect(mixed?.scope_branch_id).toBe(BRANCH_JKT);

    // Cakupan semua cabang: minimal grup dua cabang + lastmin + 40 bulk = 43
    // (DB disposable dibagi → hanya batas bawah yang deterministik).
    const owner = await readRecipient(DAY_15, OWNER_USER);
    expect(owner?.scope_mode).toBe("all");
    expect(owner?.count ?? 0).toBeGreaterThanOrEqual(43);
    const hq = await readRecipient(DAY_15, HQ_USER);
    expect(hq?.scope_mode).toBe("all");
    expect(hq?.count ?? 0).toBeGreaterThanOrEqual(43);

    // Grant tunggal tidak cukup: tanpa baris pengingat (AC6).
    expect(await readRecipient(DAY_15, ORDERS_ONLY_USER)).toBeNull();
    expect(await readRecipient(DAY_15, NOTIF_ONLY_USER)).toBeNull();
  });

  it("AC4: hari tanpa pekerjaan cabang → hasil nol tersimpan tuntas tanpa pesan; pass kedua no-op tanpa perubahan", async () => {
    const run = await runPackingReminders(DUE_01, {
      database: testDb!,
      clock: () => DUE_01,
    });
    expect(run.kind).toBe("processed");
    expect(run.completed).toBe(true);
    // Semua fixture dibuat setelah batas hari 01 → cabang fixture nol.
    const jkt = await readRecipient(DAY_01, JKT_ADMIN);
    expect(jkt?.status).toBe("done");
    expect(jkt?.count).toBe(0);
    const zeroTally = await pool!.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM packing_reminder_recipient
       WHERE day_key = $1 AND status = 'done' AND count = 0`,
      [DAY_01]
    );
    expect(Number(zeroTally.rows[0].count)).toBeGreaterThanOrEqual(1);

    const second = await runPackingReminders(DUE_01, {
      database: testDb!,
      clock: () => DUE_01,
    });
    expect(second.kind).toBe("no_op");
    expect(second.processed).toBe(0);
    const jktAfter = await readRecipient(DAY_01, JKT_ADMIN);
    expect(jktAfter?.checked_at).toBe(jkt?.checked_at);
    expect(jktAfter?.count).toBe(0);
  });

  it("AC5: daftar penerima beku — admin baru setelah klaim tidak mendapat baris hari itu", async () => {
    // Simulasi crash setelah klaim sebelum pemrosesan.
    const claim = await claimDailyRun(testDb!, {
      dayKey: DAY_18,
      windowBefore: getPackingWindow(DUE_18).before,
      now: DUE_18,
    });
    expect(claim.claimed).toBe(true);
    const frozenTotal = claim.recipientsTotal;

    // Admin baru memenuhi syarat HANYA setelah daftar dibekukan.
    await insertUser(NEW_ADMIN, ROLE_OWN, BRANCH_JKT);

    const run = await runPackingReminders(DUE_18, {
      database: testDb!,
      clock: () => DUE_18,
    });
    expect(run.kind).toBe("processed");
    expect(run.recipientsTotal).toBe(frozenTotal);
    expect(await readRecipient(DAY_18, NEW_ADMIN)).toBeNull();
    // Hari >= DAY_16: ORDER_TODAY sudah menjadi "kemarin" sehingga ikut
    // dihitung -> Jakarta 43 (42 + ORDER_TODAY), Bandung tetap 1.
    expect((await readRecipient(DAY_18, JKT_ADMIN))?.count).toBe(43);
  });

  it("AC5: dua worker paralel → maksimal satu hasil per admin per hari, tanpa duplikat", async () => {
    const settled = await Promise.allSettled([
      runPackingReminders(DUE_19, { database: testDb!, clock: () => DUE_19 }),
      runPackingReminders(DUE_19, { database: testDb!, clock: () => DUE_19 }),
    ]);
    const fulfilled = settled.filter(
      (outcome): outcome is PromiseFulfilledResult<Awaited<ReturnType<typeof runPackingReminders>>> =>
        outcome.status === "fulfilled"
    );
    // Konflik serialisasi repeatable-read boleh menggagalkan salah satu pass;
    // pemenang tetap menyimpan seluruh hasil tepat sekali.
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    const processedSum = fulfilled.reduce((sum, outcome) => sum + outcome.value.processed, 0);
    const total = fulfilled[0].value.recipientsTotal;
    expect(processedSum).toBe(total);

    const rows = await pool!.query<{ admin_id: string; c: string }>(
      `SELECT admin_id, count(*)::text AS c FROM packing_reminder_recipient
       WHERE day_key = $1 GROUP BY admin_id HAVING count(*) > 1`,
      [DAY_19]
    );
    expect(rows.rowCount).toBe(0);
    expect((await readRecipient(DAY_19, JKT_ADMIN))?.count).toBe(43);
    expect((await readRecipient(DAY_19, BDG_ADMIN))?.count).toBe(1);
  });

  it("AC5: retry setelah respons hilang tidak me-reset baca/hapus atau angka lama", async () => {
    // Interaksi pengguna simulatif pada hasil hari 15 yang sudah tuntas.
    await pool!.query(
      `UPDATE packing_reminder_recipient
       SET is_read = true, read_at = $2, deleted_at = $2, updated_at = $2
       WHERE day_key = $1 AND admin_id = $3`,
      [DAY_15, DUE_16.toISOString(), JKT_ADMIN]
    );

    const retry = await runPackingReminders(DUE_15, {
      database: testDb!,
      clock: () => DUE_16,
    });
    expect(retry.kind).toBe("no_op");
    expect(retry.processed).toBe(0);

    const preserved = await readRecipient(DAY_15, JKT_ADMIN);
    expect(preserved?.count).toBe(42);
    expect(preserved?.is_read).toBe(true);
    expect(preserved?.deleted_at).toBe(DUE_16.toISOString());
    expect(preserved?.checked_at).toBe(DUE_15.toISOString());

    // Guard bersyarat level repository: hasil basi untuk baris yang sudah
    // tuntas tidak pernah dimenangkan (tidak menimpa angka/baca/hapus).
    const stale = await testDb!.transaction(async (tx) =>
      saveRecipientResults(tx, {
        dayKey: DAY_15,
        checkedAt: DUE_16,
        results: [
          {
            recipientId: `packing-reminder:${DAY_15}:${JKT_ADMIN}`,
            adminId: JKT_ADMIN,
            outcome: { kind: "done", scope: { mode: "own", branchId: BRANCH_JKT }, count: 999 },
          },
        ],
      })
    );
    expect(stale).toEqual([]);
    const afterStale = await readRecipient(DAY_15, JKT_ADMIN);
    expect(afterStale?.count).toBe(42);
  });

  it("AC6: recheck hak sebelum simpan — admin yang dinonaktifkan jadi skipped tanpa pesan", async () => {
    await claimDailyRun(testDb!, {
      dayKey: DAY_17,
      windowBefore: getPackingWindow(DUE_17).before,
      now: DUE_17,
    });
    await pool!.query(`UPDATE "user" SET is_active = false WHERE id = $1`, [JKT_ADMIN]);
    try {
      const run = await runPackingReminders(DUE_17, {
        database: testDb!,
        clock: () => DUE_17,
      });
      expect(run.kind).toBe("processed");
      expect(run.skipped).toBeGreaterThanOrEqual(1);

      const revoked = await readRecipient(DAY_17, JKT_ADMIN);
      expect(revoked?.status).toBe("skipped");
      expect(revoked?.count).toBeNull();
      // Rekan se-cabang dan HQ tetap memproses normally.
      expect((await readRecipient(DAY_17, MIXED_USER))?.count).toBe(43);
      expect((await readRecipient(DAY_17, HQ_USER))?.count ?? 0).toBeGreaterThanOrEqual(43);
    } finally {
      // Pulihkan lewat finally agar kegagalan asersi tidak men-cascade ke
      // tes berikutnya (JKT_ADMIN harus tetap aktif untuk klaim hari lain).
      await pool!.query(`UPDATE "user" SET is_active = true WHERE id = $1`, [JKT_ADMIN]);
    }
  });

  it("AC5: pergantian tanggal WIB sebelum commit menghentikan hari lama tanpa susulan lintas hari", async () => {
    await claimDailyRun(testDb!, {
      dayKey: DAY_16,
      windowBefore: getPackingWindow(DUE_16).before,
      now: DUE_16,
    });

    // Pemulihan terjadi setelah tengah malam WIB berikutnya.
    const rollover = await runPackingReminders(new Date("2026-12-16T02:00:00.000Z"), {
      database: testDb!,
      clock: () => ROLLOVER_CLOCK,
    });
    expect(rollover.kind).toBe("day_changed");
    expect(rollover.processed).toBe(0);

    const untouched = await readRecipient(DAY_16, JKT_ADMIN);
    expect(untouched?.status).toBe("pending");
    expect(untouched?.count).toBeNull();
    const runRow = await pool!.query<{ completed_at: string | null }>(
      `SELECT completed_at FROM packing_reminder_run WHERE day_key = $1`,
      [DAY_16]
    );
    expect(runRow.rows[0].completed_at).toBeNull();

    // Pass berikutnya pada hari yang sama tetap memproses penerima tersisa.
    const resumed = await runPackingReminders(DUE_16, {
      database: testDb!,
      clock: () => DUE_16,
    });
    expect(resumed.kind).toBe("processed");
    expect((await readRecipient(DAY_16, JKT_ADMIN))?.count).toBe(43);
  });

  it("Volume + no-rescan: pass pertama menghitung agregat sekali; pass berikutnya no-op tanpa menyentuh orders", async () => {
    startQueryRecording();
    const startedAt = Date.now();
    const heapBeforeBytes = process.memoryUsage().heapUsed;
    const run = await runPackingReminders(DUE_20, {
      database: testDb!,
      clock: () => DUE_20,
    });
    const durationMs = Date.now() - startedAt;
    const heapDeltaBytes = process.memoryUsage().heapUsed - heapBeforeBytes;
    expect(run.kind).toBe("processed");
    expect((await readRecipient(DAY_20, JKT_ADMIN))?.count).toBe(43);

    const processStats = stopQueryRecording();
    expect(processStats.texts.some((text) => /"orders"/i.test(text))).toBe(true);
    // Pengukuran volume (evidence operasional): 44 pekerjaan fixture +
    // seluruh admin aktif DB disposable. Memori hanya dilaporkan, bukan
    // gate deterministik (heap GC tidak deterministik).
    console.log(
      `[volume] packing-reminders ${DAY_20}: ${run.recipientsTotal} penerima, ` +
        `44 pekerjaan fixture (43 Jakarta + 1 Bandung), ${processStats.count} statement SQL (drizzle logger), ` +
        `${durationMs}ms, heap delta ${(
          (heapDeltaBytes / 1024 / 1024).toFixed(2)
        )} MB`
    );
    expect(durationMs).toBeLessThan(120_000);

    startQueryRecording();
    const noOp = await runPackingReminders(DUE_20, {
      database: testDb!,
      clock: () => DUE_20,
    });
    const noOpStats = stopQueryRecording();
    expect(noOp.kind).toBe("no_op");
    expect(noOp.processed).toBe(0);
    // Pemicu berulang sesudah sukses tidak memindai ulang order.
    expect(noOpStats.texts.some((text) => /"orders"/i.test(text))).toBe(false);
    expect(noOpStats.texts.length).toBeLessThan(processStats.count);
    expect(noOpStats.texts.length).toBeLessThanOrEqual(12);
    console.log(
      `[volume] packing-reminders ${DAY_20} no-op: ${noOpStats.count} statement SQL`
    );
  });

  it("AC5: jam berganti DI TENGAH transaksi setelah writes - rollback penuh tanpa hasil bocor", async () => {
    // Klaim hari 21 tersedia (pending), lalu jam berganti antara re-check
    // awal dan re-check akhir transaksi.
    await claimDailyRun(testDb!, {
      dayKey: DAY_21,
      windowBefore: getPackingWindow(DUE_21).before,
      now: DUE_21,
    });

    let clockCalls = 0;
    const midRolloverClock = (): Date => {
      clockCalls += 1;
      // Panggilan ke-1: re-check awal + checkedAt masih hari 21.
      // Panggilan ke-2: re-check akhir transaksi sudah lewat tengah malam WIB.
      return clockCalls === 1 ? DUE_21 : MID_ROLLOVER_CLOCK;
    };

    const mid = await runPackingReminders(DUE_21, {
      database: testDb!,
      clock: midRolloverClock,
    });
    expect(mid.kind).toBe("day_changed");
    expect(mid.processed).toBe(0);
    expect(clockCalls).toBe(2);

    // Rollback penuh: tidak ada hasil yang ter-commit untuk hari yang lewat.
    const jkt = await readRecipient(DAY_21, JKT_ADMIN);
    expect(jkt?.status).toBe("pending");
    expect(jkt?.count).toBeNull();
    const runRow = await pool!.query<{ completed_at: string | null }>(
      `SELECT completed_at FROM packing_reminder_run WHERE day_key = $1`,
      [DAY_21]
    );
    expect(runRow.rows[0].completed_at).toBeNull();

    // Pemulihan pada hari yang sama tetap memproses penerima tersisa.
    const resumed = await runPackingReminders(DUE_21, {
      database: testDb!,
      clock: () => DUE_21,
    });
    expect(resumed.kind).toBe("processed");
    expect((await readRecipient(DAY_21, JKT_ADMIN))?.count).toBe(43);
  });

  it("AC5: pemulihan parsial pukul 10.12 WIB - batch kedua gagal sebelum commit di-rollback, retry hanya pending, hasil awal tak tersentuh", async () => {
    // Pukul 08.00 WIB dengan batch limit 1: hanya penerima pertama yang
    // tuntas pada pass ini (kind partial, sisa untuk pemicu berikutnya).
    const firstPass = await runPackingReminders(DUE_22, {
      database: testDb!,
      clock: () => DUE_22,
      limit: 1,
    });
    expect(firstPass.kind).toBe("partial");
    expect(firstPass.processed).toBe(1);
    expect(firstPass.remaining).toBeGreaterThan(0);

    const firstDone = await pool!.query<{ admin_id: string; count: number; checked_at: Date }>(
      `SELECT admin_id, count, checked_at FROM packing_reminder_recipient
       WHERE day_key = $1 AND status = 'done'`,
      [DAY_22]
    );
    expect(firstDone.rowCount).toBe(1);
    const firstAdminId = firstDone.rows[0].admin_id;
    const firstCount = firstDone.rows[0].count;
    // Penerima pertama tuntas dengan jam pemeriksaan aktual 08.00 WIB.
    expect(new Date(firstDone.rows[0].checked_at).toISOString()).toBe(
      DUE_22.toISOString()
    );

    // Batch kedua (limit 1): error SEBELUM commit transaksi - clock melempar
    // pada re-check akhir setelah writes, sehingga seluruh hasil batch kedua
    // di-rollback (jalur 5xx route; retry aman, tidak ada hasil setengah).
    let clockCalls = 0;
    const failingClock = (): Date => {
      clockCalls += 1;
      if (clockCalls === 2) {
        throw new Error("simulasi kegagalan sebelum commit batch kedua");
      }
      return DUE_22;
    };
    await expect(
      runPackingReminders(DUE_22, {
        database: testDb!,
        clock: failingClock,
        limit: 1,
      })
    ).rejects.toThrow("simulasi kegagalan sebelum commit batch kedua");

    // Rollback terbukti: masih satu hasil saja, identik dengan sebelumnya,
    // dan run hari itu belum tuntas.
    const afterFailure = await pool!.query<{ admin_id: string; count: number }>(
      `SELECT admin_id, count FROM packing_reminder_recipient
       WHERE day_key = $1 AND status = 'done'`,
      [DAY_22]
    );
    expect(afterFailure.rowCount).toBe(1);
    expect(afterFailure.rows[0].admin_id).toBe(firstAdminId);
    expect(afterFailure.rows[0].count).toBe(firstCount);
    const runPendingRow = await pool!.query<{ completed_at: Date | null }>(
      `SELECT completed_at FROM packing_reminder_run WHERE day_key = $1`,
      [DAY_22]
    );
    expect(runPendingRow.rows[0].completed_at).toBeNull();

    // Pulih pukul 10.12 WIB: hanya penerima PENDING yang diproses ulang,
    // dengan kondisi dan jam aktual pemulihan (bukan jam 08.00).
    const recoveryPass = await runPackingReminders(RECOVERY_22, {
      database: testDb!,
      clock: () => RECOVERY_22,
    });
    expect(recoveryPass.kind).toBe("processed");
    expect(recoveryPass.completed).toBe(true);
    expect(recoveryPass.processed).toBe(firstPass.remaining);

    // Hasil awal TIDAK tersentuh oleh retry: jam dan angka tetap 08.00 WIB.
    const firstRow = await readRecipient(DAY_22, firstAdminId);
    expect(firstRow?.checked_at).toBe(DUE_22.toISOString());
    expect(firstRow?.count).toBe(firstCount);
    // Penerima yang dipulihkan membawa jam aktual 10.12 WIB.
    const recovered = await pool!.query<{ checked_at: Date }>(
      `SELECT checked_at FROM packing_reminder_recipient
       WHERE day_key = $1 AND status = 'done' AND admin_id <> $2`,
      [DAY_22, firstAdminId]
    );
    expect(recovered.rowCount).toBeGreaterThan(0);
    for (const row of recovered.rows) {
      expect(new Date(row.checked_at).toISOString()).toBe(RECOVERY_22.toISOString());
    }
    // Run hari itu tuntas pada jam pemulihan.
    const completedRow = await pool!.query<{ completed_at: Date }>(
      `SELECT completed_at FROM packing_reminder_run WHERE day_key = $1`,
      [DAY_22]
    );
    expect(new Date(completedRow.rows[0].completed_at).toISOString()).toBe(
      RECOVERY_22.toISOString()
    );

    // Pemicu berikutnya no-op: hasil awal maupun hasil pemulihan tidak
    // berubah, tanpa scan ulang order.
    const noopPass = await runPackingReminders(RECOVERY_22, {
      database: testDb!,
      clock: () => RECOVERY_22,
    });
    expect(noopPass.kind).toBe("no_op");
    expect(noopPass.processed).toBe(0);
    const firstRowAfter = await readRecipient(DAY_22, firstAdminId);
    expect(firstRowAfter?.checked_at).toBe(DUE_22.toISOString());
    expect(firstRowAfter?.count).toBe(firstCount);
  });
});
