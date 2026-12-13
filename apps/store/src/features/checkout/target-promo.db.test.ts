import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@marketplace/db/src/schema";
import { readAvailablePromoPage } from "@/features/discounts/available-promos-service";
import { previewTargetPromo } from "./preview-target-promo-service";
import { calculateMultiBranchPricing } from "@/lib/multi-branch-pricing";
import {
  lockAndEvaluateOfferReservation,
  RedemptionReviewChangedError,
  reserveRedemptionForOrder,
} from "@/lib/discount-reservation";
import { readTargetLineFacts, buildTargetLines } from "@/features/discounts/discount-target-repository";
import { evaluateSelectedManualCode } from "@/lib/discount-selection";

const url = process.env.DATABASE_URL;
const enabled =
  !!url &&
  /^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(
    decodeURIComponent(new URL(url).pathname).slice(1)
  );
if (url && !enabled) {
  throw new Error(
    "target-promo.db.test: DATABASE_URL harus menunjuk DB disposable marketplace_discounts_test_*"
  );
}

const pool = enabled ? new Pool({ connectionString: url, max: 4 }) : null;
const testDb = pool ? drizzle(pool, { schema }) : null;

const suffix = randomUUID().slice(0, 8);
const clientId = `zz-tp-client-${suffix}`;
const client2Id = `zz-tp-client2-${suffix}`;
const cartId = `zz-tp-cart-${suffix}`;
const branchJkt = `zz-tp-jkt-${suffix}`;
const branchBdg = `zz-tp-bdg-${suffix}`;
const brandAdidas = `zz-tp-adidas-${suffix}`;
const brandNike = `zz-tp-nike-${suffix}`;
const brandPuma = `zz-tp-puma-${suffix}`;
const prodAd1 = `zz-tp-prod-ad1-${suffix}`;
const prodAd2 = `zz-tp-prod-ad2-${suffix}`;
const prodNk1 = `zz-tp-prod-nk1-${suffix}`;
const prodNoBrand = `zz-tp-prod-nobrand-${suffix}`;
const varAd1 = `zz-tp-var-ad1-${suffix}`;
const varAd1New = `zz-tp-var-ad1-new-${suffix}`;
const varAd2 = `zz-tp-var-ad2-${suffix}`;
const varNk1 = `zz-tp-var-nk1-${suffix}`;
const varNoBrand = `zz-tp-var-nb-${suffix}`;
const cartItemAd1 = `zz-tp-ci-ad1-${suffix}`;
const cartItemAd2 = `zz-tp-ci-ad2-${suffix}`;
const cartItemNk1 = `zz-tp-ci-nk1-${suffix}`;
const createdOfferIds: string[] = [];
const createdOrderIds: string[] = [];

async function seedOffer(input: {
  name: string;
  activationKind: "public" | "manual_only";
  minSubtotal: string;
  benefit:
    | { kind: "fixed_goods"; fixedAmount: string }
    | { kind: "percentage_goods"; rate: string; capAmount: string | null }
    | { kind: "shipping"; capAmount: string };
  schemaVersion: 1 | 2;
  goodsTarget: (typeof schema.discountOfferRevisions)["$inferInsert"]["goodsTarget"];
  quotaCount?: number;
  code?: string;
}) {
  const offerId = randomUUID();
  const revId = randomUUID();
  const benefitId = randomUUID();
  const now = new Date();
  createdOfferIds.push(offerId);

  await pool!.query(
    `INSERT INTO discount_offer (id, key, activation_kind, state, current_revision_id, version, draft_version, per_client_limit, policy_version, actor_identity)
     VALUES ($1, $2, $3, 'draft', NULL, 1, 1, 5, 1, 'zz-tp-test')`,
    [offerId, `key-${offerId}`, input.activationKind]
  );
  await pool!.query(
    `INSERT INTO discount_offer_revision (id, offer_id, revision_no, name, currency, min_subtotal, schema_version, engine_version, draft_version, published_at, goods_target, actor_identity)
     VALUES ($1, $2, 1, $3, 'IDR', $4, $5, 1, 1, $6, $7::jsonb, 'zz-tp-test')`,
    [
      revId,
      offerId,
      input.name,
      input.minSubtotal,
      input.schemaVersion,
      now,
      input.goodsTarget === null ? null : JSON.stringify(input.goodsTarget),
    ]
  );
  if (input.benefit.kind === "fixed_goods") {
    await pool!.query(
      `INSERT INTO discount_benefit (id, revision_id, kind, scope, fixed_amount, params_version)
       VALUES ($1, $2, 'fixed_goods', 'goods', $3, 1)`,
      [benefitId, revId, input.benefit.fixedAmount]
    );
  } else if (input.benefit.kind === "percentage_goods") {
    await pool!.query(
      `INSERT INTO discount_benefit (id, revision_id, kind, scope, rate, cap_amount, params_version)
       VALUES ($1, $2, 'percentage_goods', 'goods', $3, $4, 1)`,
      [benefitId, revId, input.benefit.rate, input.benefit.capAmount]
    );
  } else {
    await pool!.query(
      `INSERT INTO discount_benefit (id, revision_id, kind, scope, cap_amount, params_version)
       VALUES ($1, $2, 'shipping', 'shipping', $3, 1)`,
      [benefitId, revId, input.benefit.capAmount]
    );
  }
  await pool!.query(
    `UPDATE discount_offer SET state = 'enabled', current_revision_id = $1, quota_count = $2, budget_amount = '10000000' WHERE id = $3`,
    [revId, input.quotaCount ?? 50, offerId]
  );
  await pool!.query(`INSERT INTO discount_offer_usage (offer_id) VALUES ($1)`, [offerId]);
  if (input.code) {
    await pool!.query(
      `INSERT INTO discount_code (id, offer_id, activation_kind, canonical_code, state, version, actor_identity)
       VALUES ($1, $2, 'manual_only', $3, 'active', 1, 'zz-tp-test')`,
      [randomUUID(), offerId, input.code]
    );
  }
  return { offerId, revId, benefitId };
}

describe.skipIf(!enabled)("target voucher checkout & discovery (PostgreSQL disposable)", () => {
  beforeAll(async () => {
    await pool!.query(
      `INSERT INTO client (id, name, email, email_verified) VALUES
        ($1, 'TP Client 1', $2, true),
        ($3, 'TP Client 2', $4, true)`,
      [clientId, `tp1-${suffix}@example.test`, client2Id, `tp2-${suffix}@example.test`]
    );
    await pool!.query(
      `INSERT INTO branch (id, name, code, city, address, status) VALUES
        ($1, 'Jakarta', $2, 'Jakarta', 'Jl Jkt', 'aktif'),
        ($3, 'Bandung', $4, 'Bandung', 'Jl Bdg', 'aktif')`,
      [branchJkt, `TPJKT${suffix}`, branchBdg, `TPBDG${suffix}`]
    );
    await pool!.query(
      `INSERT INTO brand (id, name, slug) VALUES
        ($1, 'Adidas', $2),
        ($3, 'Nike', $4),
        ($5, 'Puma', $6)`,
      [brandAdidas, `tp-ad-${suffix}`, brandNike, `tp-nk-${suffix}`, brandPuma, `tp-pm-${suffix}`]
    );
    await pool!.query(
      `INSERT INTO product (id, name, slug, base_price, status, brand_id) VALUES
        ($1, 'Adidas JKT', $2, '150000', 'aktif', $3),
        ($4, 'Adidas BDG', $5, '250000', 'aktif', $3),
        ($6, 'Nike BDG', $7, '100000', 'aktif', $8),
        ($9, 'Tanpa Brand', $10, '120000', 'aktif', NULL)`,
      [
        prodAd1, `tp-ad1-${suffix}`, brandAdidas,
        prodAd2, `tp-ad2-${suffix}`,
        prodNk1, `tp-nk1-${suffix}`, brandNike,
        prodNoBrand, `tp-nb-${suffix}`,
      ]
    );
    await pool!.query(
      `INSERT INTO product_variant (id, product_id, sku, price, is_default) VALUES
        ($1, $2, $3, '150000', true),
        ($4, $2, $5, '150000', false),
        ($6, $7, $8, '250000', true),
        ($9, $10, $11, '100000', true),
        ($12, $13, $14, '120000', true)`,
      [
        varAd1, prodAd1, `TPAD1-41-${suffix}`,
        varAd1New, `TPAD1-44-${suffix}`,
        varAd2, prodAd2, `TPAD2-42-${suffix}`,
        varNk1, prodNk1, `TPNK1-42-${suffix}`,
        varNoBrand, prodNoBrand, `TPNB-42-${suffix}`,
      ]
    );
    await pool!.query(`INSERT INTO cart (id, user_id) VALUES ($1, $2)`, [cartId, clientId]);
    await pool!.query(
      `INSERT INTO cart_item (id, cart_id, variant_id, branch_id, quantity) VALUES
        ($1, $2, $3, $4, 1),
        ($5, $2, $6, $7, 1),
        ($8, $2, $9, $7, 1)`,
      [
        cartItemAd1, cartId, varAd1, branchJkt,
        cartItemAd2, varAd2, branchBdg,
        cartItemNk1, varNk1,
      ]
    );
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      await pool.query(
        `DELETE FROM order_discount_allocation WHERE order_id = ANY($1::text[])`,
        [createdOrderIds]
      );
      await pool.query(
        `DELETE FROM discount_redemption_event WHERE redemption_id IN (SELECT id FROM discount_redemption WHERE offer_id = ANY($1::text[]))`,
        [createdOfferIds]
      );
      await pool.query(
        `DELETE FROM discount_redemption WHERE offer_id = ANY($1::text[])`,
        [createdOfferIds]
      );
      await pool.query(`DELETE FROM order_item WHERE order_id = ANY($1::text[])`, [createdOrderIds]);
      await pool.query(`DELETE FROM orders WHERE id = ANY($1::text[])`, [createdOrderIds]);
      await pool.query(`DELETE FROM discount_client_usage WHERE offer_id = ANY($1::text[])`, [createdOfferIds]);
      await pool.query(`DELETE FROM discount_offer_usage WHERE offer_id = ANY($1::text[])`, [createdOfferIds]);
      await pool.query(`DELETE FROM discount_code WHERE offer_id = ANY($1::text[])`, [createdOfferIds]);
      await pool.query(
        `UPDATE discount_offer SET state = 'draft', current_revision_id = NULL WHERE id = ANY($1::text[])`,
        [createdOfferIds]
      );
      await pool.query(
        `DELETE FROM discount_benefit WHERE revision_id IN (SELECT id FROM discount_offer_revision WHERE offer_id = ANY($1::text[]))`,
        [createdOfferIds]
      );
      await pool.query(`DELETE FROM discount_offer_revision WHERE offer_id = ANY($1::text[])`, [createdOfferIds]);
      await pool.query(`DELETE FROM discount_offer WHERE id = ANY($1::text[])`, [createdOfferIds]);
      await pool.query(`DELETE FROM cart_item WHERE cart_id = $1`, [cartId]);
      await pool.query(`DELETE FROM cart WHERE id = $1`, [cartId]);
      await pool.query(`DELETE FROM product_variant WHERE id = ANY($1::text[])`, [
        [varAd1, varAd1New, varAd2, varNk1, varNoBrand],
      ]);
      await pool.query(`DELETE FROM product WHERE id = ANY($1::text[])`, [
        [prodAd1, prodAd2, prodNk1, prodNoBrand],
      ]);
      await pool.query(`DELETE FROM brand WHERE id = ANY($1::text[])`, [
        [brandAdidas, brandNike, brandPuma],
      ]);
      await pool.query(`DELETE FROM branch WHERE id = ANY($1::text[])`, [[branchJkt, branchBdg]]);
      await pool.query(`DELETE FROM client WHERE id = ANY($1::text[])`, [[clientId, client2Id]]);
    } finally {
      await pool.end();
    }
  });

  it("AC6: lintas cabang Adidas JKT 150k + Adidas BDG 250k + Nike BDG 100k (min 400k, 10%) → 15k / 25k / 0, net 460k, preview tanpa konsumsi kuota", async () => {
    const { offerId } = await seedOffer({
      name: `ZZ Adidas 10% ${suffix}`,
      activationKind: "public",
      minSubtotal: "400000",
      benefit: { kind: "percentage_goods", rate: "10", capAmount: null },
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: [brandAdidas],
        labels: [{ id: brandAdidas, name: "Adidas" }],
      },
    });

    const branchInputs = [
      {
        branchId: branchJkt,
        fulfillmentMethod: "pickup" as const,
        shippingBeforeSubsidy: "0",
        lines: [
          {
            variantId: varAd1,
            quantity: 1,
            sourceUnitPrice: "150000",
            effectiveUnitPrice: "150000",
            markdownRevisionId: null,
          },
        ],
      },
      {
        branchId: branchBdg,
        fulfillmentMethod: "pickup" as const,
        shippingBeforeSubsidy: "0",
        lines: [
          {
            variantId: varAd2,
            quantity: 1,
            sourceUnitPrice: "250000",
            effectiveUnitPrice: "250000",
            markdownRevisionId: null,
          },
          {
            variantId: varNk1,
            quantity: 1,
            sourceUnitPrice: "100000",
            effectiveUnitPrice: "100000",
            markdownRevisionId: null,
          },
        ],
      },
    ];
    const baselineResult = calculateMultiBranchPricing({
      branches: branchInputs,
      ppnRatePercent: "11",
      providerTax: { taxId: -2, ratePercent: "11" },
      offerBenefit: null,
    });

    const preview = await previewTargetPromo(
      {
        mode: "multi",
        clientId,
        verifiedEmail: true,
        selection: { kind: "public", offerId },
        branchPricingInputs: branchInputs,
        baselineResult,
        ppnRatePercent: "11",
        providerTax: { taxId: -2, ratePercent: "11" },
        hasDelivery: false,
      },
      testDb!
    );

    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.pricing.group.goodsDiscount).toBe("40000");
    expect(preview.pricing.group.netGoods).toBe("460000");
    expect(preview.pricing.branches[0].snapshot.goodsDiscount).toBe("15000");
    expect(preview.pricing.branches[1].snapshot.goodsDiscount).toBe("25000");
    expect(
      Object.fromEntries(
        preview.pricing.branches[1].snapshot.lines.map((l) => [l.variantId, l.goodsDiscountAmount])
      )
    ).toEqual({ [varAd2]: "25000", [varNk1]: "0" });

    // AC10: preview tidak memakan kuota
    const usage = await pool!.query(
      `SELECT reserved_count, consumed_count FROM discount_offer_usage WHERE offer_id = $1`,
      [offerId]
    );
    expect(usage.rows[0]).toEqual({ reserved_count: 0, consumed_count: 0 });
  });

  it("AC7: penyaringan promo publik tanpa kecocokan terjadi sebelum pagination (>10 promo)", async () => {
    // 11 promo khusus Puma (tidak ada di keranjang) + 1 promo khusus Adidas (cocok)
    for (let i = 0; i < 11; i += 1) {
      await seedOffer({
        name: `ZZ Puma Hidden ${String(i).padStart(2, "0")} ${suffix}`,
        activationKind: "public",
        minSubtotal: "0",
        benefit: { kind: "fixed_goods", fixedAmount: "50000" },
        schemaVersion: 2,
        goodsTarget: {
          version: 1,
          mode: "brands",
          brandIds: [brandPuma],
          labels: [{ id: brandPuma, name: "Puma" }],
        },
      });
    }
    const adidasShort = await seedOffer({
      name: `ZZ Adidas Min 500k ${suffix}`,
      activationKind: "public",
      minSubtotal: "500000",
      benefit: { kind: "fixed_goods", fixedAmount: "20000" },
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: [brandAdidas],
        labels: [{ id: brandAdidas, name: "Adidas" }],
      },
    });

    const page1 = await readAvailablePromoPage(
      {
        clientId,
        selectedItemIds: [cartItemAd1, cartItemAd2, cartItemNk1],
        fulfillment: { fulfillmentMethod: "pickup" },
        page: 1,
      },
      testDb!
    );

    // Promo Puma sama sekali tidak boleh muncul
    expect(page1.items.some((item) => item.name.includes(`ZZ Puma Hidden`))).toBe(false);
    // Promo Adidas min 500k muncul sebagai nonaktif dengan kekurangan tepat 100.000 (500k - 400k)
    const foundShort = page1.items.find((item) => item.offerId === adidasShort.offerId);
    expect(foundShort).toBeDefined();
    expect(foundShort?.eligible).toBe(false);
    expect(foundShort?.minimumShortfall).toBe("100000");
    expect(foundShort?.reasonMessage).toBe(
      "Tambah Rp100.000 lagi untuk produk yang memenuhi syarat."
    );
    expect(foundShort?.goodsTarget).toEqual({
      mode: "brands",
      summaryLabel: "Khusus Adidas",
      targetNames: ["Adidas"],
    });
  });

  it("AC8: kode manual valid ditolak dengan alasan target tanpa bocor ke discovery publik; kode tidak valid tetap generik", async () => {
    const manualCode = `PUMAONLY${suffix.toUpperCase()}`;
    const { offerId } = await seedOffer({
      name: `ZZ Manual Puma ${suffix}`,
      activationKind: "manual_only",
      minSubtotal: "0",
      benefit: { kind: "fixed_goods", fixedAmount: "30000" },
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: [brandPuma],
        labels: [{ id: brandPuma, name: "Puma" }],
      },
      code: manualCode,
    });

    const page = await readAvailablePromoPage(
      {
        clientId,
        selectedItemIds: [cartItemAd1],
        fulfillment: { fulfillmentMethod: "pickup" },
        page: 1,
      },
      testDb!
    );
    expect(page.items.some((item) => item.offerId === offerId)).toBe(false);

    const facts = await readTargetLineFacts(testDb!, [varAd1]);
    const lines = buildTargetLines(
      [{ lineKey: varAd1, variantId: varAd1, effectiveLineAmount: "150000" }],
      facts
    );
    const mismatch = await evaluateSelectedManualCode(
      {
        code: manualCode,
        clientId,
        verifiedEmail: true,
        subtotalAfterMarkdown: "150000",
        targetLines: lines,
      },
      testDb!
    );
    expect(mismatch.ok).toBe(false);
    if (mismatch.ok) return;
    expect(mismatch.reason).toBe("TARGET_NOT_MATCHED");
    expect(mismatch.message).toBe("Promo ini hanya berlaku untuk Puma.");
    expect(mismatch.targetDetail).toEqual({
      mode: "brands",
      summaryLabel: "Khusus Puma",
      targetNames: ["Puma"],
    });

    // Kode tidak dikenal tetap generik dan tanpa targetDetail
    const unknown = await evaluateSelectedManualCode(
      {
        code: "KODETIDAKADA999",
        clientId,
        verifiedEmail: true,
        subtotalAfterMarkdown: "150000",
        targetLines: lines,
      },
      testDb!
    );
    expect(unknown).toEqual({
      ok: false,
      reason: "OFFER_UNAVAILABLE",
      message: "Promo ini sedang tidak tersedia.",
    });
  });

  it("AC4 & AC9 & AC10: perpindahan penerima diskon walau total sama ditolak di transaksi reservasi; kuota 1 tahan konkurensi", async () => {
    const { offerId } = await seedOffer({
      name: `ZZ Same Total Shift ${suffix}`,
      activationKind: "public",
      minSubtotal: "0",
      benefit: { kind: "fixed_goods", fixedAmount: "20000" },
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: [brandAdidas],
        labels: [{ id: brandAdidas, name: "Adidas" }],
      },
      quotaCount: 1,
    });

    // Preview dengan 2 item harga sama 150k: prodAd1 (Adidas) + prodNoBrand (null)
    // Diskon 20k jatuh ke varAd1.
    const factsBefore = await readTargetLineFacts(testDb!, [varAd1, varNoBrand]);
    const targetLinesBefore = buildTargetLines(
      [
        { lineKey: `${branchJkt}\u0000${varAd1}`, variantId: varAd1, effectiveLineAmount: "150000" },
        { lineKey: `${branchJkt}\u0000${varNoBrand}`, variantId: varNoBrand, effectiveLineAmount: "150000" },
      ],
      factsBefore
    );

    // Evaluasi kandidat sebelum brand ditukar
    const initialEval = await testDb!.transaction(async (tx) =>
      lockAndEvaluateOfferReservation(tx, {
        clientId,
        verifiedEmail: true,
        candidate: {
          offerId,
          offerName: `ZZ Same Total Shift ${suffix}`,
          activationKind: "public",
          codeId: null,
          revisionId: (
            await pool!.query(`SELECT current_revision_id FROM discount_offer WHERE id = $1`, [offerId])
          ).rows[0].current_revision_id,
          benefitId: (
            await pool!.query(
              `SELECT id FROM discount_benefit WHERE revision_id = (SELECT current_revision_id FROM discount_offer WHERE id = $1)`,
              [offerId]
            )
          ).rows[0].id,
          policyVersion: 1,
          benefit: { kind: "fixed_goods", paramsVersion: 1, fixedAmount: "20000" },
          benefitAmount: "20000",
          minSubtotal: "0",
          startAt: null,
          endAt: null,
          goodsTarget: { mode: "brands", brandIds: [brandAdidas] },
          matchedLineKeys: [`${branchJkt}\u0000${varAd1}`],
          eligibleVariantIds: [varAd1],
          targetSubtotal: "150000",
        },
        subtotalAfterMarkdown: "300000",
        targetLineSources: targetLinesBefore.map((l) => ({
          lineKey: l.lineKey,
          variantId: l.variantId,
          effectiveLineAmount: String(l.effectiveLineAmount),
        })),
      })
    );
    expect(initialEval.ok).toBe(true);
    if (!initialEval.ok) return;

    // Tukar brand di katalog: prodAd1 → Nike, prodNoBrand → Adidas
    // Total & benefit tetap 20.000, tetapi penerima berpindah dari varAd1 ke varNoBrand!
    await pool!.query(`UPDATE product SET brand_id = $1 WHERE id = $2`, [brandNike, prodAd1]);
    await pool!.query(`UPDATE product SET brand_id = $1 WHERE id = $2`, [brandAdidas, prodNoBrand]);
    try {
      await expect(
        testDb!.transaction(async (tx) =>
          lockAndEvaluateOfferReservation(tx, {
            clientId,
            verifiedEmail: true,
            candidate: initialEval.candidate,
            subtotalAfterMarkdown: "300000",
            targetLineSources: targetLinesBefore.map((l) => ({
              lineKey: l.lineKey,
              variantId: l.variantId,
              effectiveLineAmount: String(l.effectiveLineAmount),
            })),
          })
        )
      ).rejects.toThrow(RedemptionReviewChangedError);
    } finally {
      await pool!.query(`UPDATE product SET brand_id = $1 WHERE id = $2`, [brandAdidas, prodAd1]);
      await pool!.query(`UPDATE product SET brand_id = NULL WHERE id = $1`, [prodNoBrand]);
    }

    // AC10: konkurensi dua client merebut kuota 1 → tepat 1 berhasil
    const order1 = randomUUID();
    const order2 = randomUUID();
    createdOrderIds.push(order1, order2);
    for (const [oid, cid] of [
      [order1, clientId],
      [order2, client2Id],
    ] as const) {
      await pool!.query(
        `INSERT INTO orders (id, user_id, branch_id, status, payment_status, contact_phone, contact_email, subtotal, shipping_cost, discount, service_fee, ppn_rate, ppn_amount, total)
         VALUES ($1, $2, $3, 'pending_payment', 'pending', '08123456789', 'a@b.test', '300000', '0', '20000', '0', '11', '30800', '310800')`,
        [oid, cid, branchJkt]
      );
    }

    const dummyPricing = {
      pricingContractVersion: 1 as const,
      pricingEngineVersion: 1 as const,
      providerContractVersion: 2 as const,
      currency: "IDR" as const,
      fulfillmentMethod: "pickup" as const,
      sourceGoodsSubtotal: "300000",
      markdownTotal: "0",
      subtotal: "300000",
      goodsDiscount: "20000",
      netGoods: "280000",
      shippingBeforeSubsidy: "0",
      shippingSubsidy: "0",
      shippingCost: "0",
      merchantFunding: "0",
      serviceFee: "0",
      taxableBase: "280000",
      ppnRatePercent: "11",
      ppnAmount: "30800",
      total: "310800",
      expectedProviderPayable: "280000",
      providerQuotedShippingCost: null,
      providerBilledShippingCost: null,
      lines: [],
    };

    const [r1, r2] = await Promise.all([
      testDb!.transaction((tx) =>
        reserveRedemptionForOrder(tx, {
          orderId: order1,
          clientId,
          verifiedEmail: true,
          candidate: initialEval.candidate,
          subtotalAfterMarkdown: "300000",
          targetLineSources: targetLinesBefore.map((l) => ({
            lineKey: l.lineKey,
            variantId: l.variantId,
            effectiveLineAmount: String(l.effectiveLineAmount),
          })),
          deadline: new Date(Date.now() + 900_000),
          pricing: dummyPricing,
        })
      ),
      testDb!.transaction((tx) =>
        reserveRedemptionForOrder(tx, {
          orderId: order2,
          clientId: client2Id,
          verifiedEmail: true,
          candidate: initialEval.candidate,
          subtotalAfterMarkdown: "300000",
          targetLineSources: targetLinesBefore.map((l) => ({
            lineKey: l.lineKey,
            variantId: l.variantId,
            effectiveLineAmount: String(l.effectiveLineAmount),
          })),
          deadline: new Date(Date.now() + 900_000),
          pricing: dummyPricing,
        })
      ),
    ]);

    const winners = [r1, r2].filter((r) => r.ok);
    const losers = [r1, r2].filter((r) => !r.ok);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    if (!losers[0].ok) {
      expect(losers[0].reason).toBe("CAPACITY_UNAVAILABLE");
    }

    const usageAfter = await pool!.query(
      `SELECT reserved_count, reserved_amount FROM discount_offer_usage WHERE offer_id = $1`,
      [offerId]
    );
    expect(usageAfter.rows[0].reserved_count).toBe(1);
    expect(Number(usageAfter.rows[0].reserved_amount)).toBe(20000);
  });

  it("AC9 race: lock products FOR SHARE dalam transaksi reservasi menserialisasi perubahan product.brand_id yang bersamaan", async () => {
    const { offerId, revId, benefitId } = await seedOffer({
      name: `ZZ Brand Lock Race ${suffix}`,
      activationKind: "public",
      minSubtotal: "0",
      benefit: { kind: "fixed_goods", fixedAmount: "20000" },
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: [brandAdidas],
        labels: [{ id: brandAdidas, name: "Adidas" }],
      },
      quotaCount: 5,
    });

    const candidate = {
      offerId,
      offerName: `ZZ Brand Lock Race ${suffix}`,
      activationKind: "public" as const,
      codeId: null,
      revisionId: revId,
      benefitId,
      policyVersion: 1,
      benefit: { kind: "fixed_goods" as const, paramsVersion: 1 as const, fixedAmount: "20000" },
      benefitAmount: "20000",
      minSubtotal: "0",
      startAt: null,
      endAt: null,
      goodsTarget: { mode: "brands" as const, brandIds: [brandAdidas] },
      matchedLineKeys: [`${branchJkt}\u0000${varAd1}`],
      eligibleVariantIds: [varAd1],
      targetSubtotal: "150000",
    };

    const updater = await pool!.connect();
    try {
      // Tx 1 mengunci row product dengan UPDATE brand_id (belum commit).
      await updater.query("BEGIN");
      await updater.query(`UPDATE product SET brand_id = $1 WHERE id = $2`, [brandNike, prodAd1]);

      let reservationSettled = false;
      const reservationPromise = testDb!
        .transaction(async (tx) =>
          lockAndEvaluateOfferReservation(tx, {
            clientId,
            verifiedEmail: true,
            candidate,
            subtotalAfterMarkdown: "150000",
            targetLineSources: [
              {
                lineKey: `${branchJkt}\u0000${varAd1}`,
                variantId: varAd1,
                effectiveLineAmount: "150000",
              },
            ],
          })
        )
        .finally(() => {
          reservationSettled = true;
        });

      // Tunggu sebentar: reservasi WAJIB masih menunggu lock `product FOR SHARE`
      // dan tidak boleh selesai lebih cepat membaca brand lama (Adidas).
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(reservationSettled).toBe(false);

      // Commit perubahan brand → reservasi terbuka, melihat Nike, dan menolak target.
      await updater.query("COMMIT");
      const decision = await reservationPromise;
      expect(decision.ok).toBe(false);
      if (!decision.ok) {
        expect(decision.reason).toBe("TARGET_NOT_MATCHED");
      }
    } catch (error) {
      await updater.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      updater.release();
      await pool!.query(`UPDATE product SET brand_id = $1 WHERE id = $2`, [brandAdidas, prodAd1]);
    }
  });
});
