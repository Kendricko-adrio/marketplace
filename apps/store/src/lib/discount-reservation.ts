/**
 * Atomic Redemption reservation (ticket 07, spec §9.1–§9.2).
 *
 * Dipanggil DI DALAM transaksi place-order yang sudah memegang client lock dan
 * checkout request. Urutan lock group 3 wajib:
 *
 *   Offer identity → Offer usage → client usage
 *
 * sehingga dua reservasi untuk Offer yang sama terserialisasi di baris Offer
 * dan evaluasi kapasitas kedua melihat commit pertama. Semua tulis (Redemption,
 * event, counter global/per-client, allocation) memakai `tx` milik caller agar
 * satu commit dengan order/stock/intent/receipt.
 *
 * Lock+evaluasi HARUS dipanggil sebelum lock variant/source (group 4) dan order
 * (group 5); insert Redemption baru bisa setelah order ada (FK). Karena itu
 * modul ini memisahkan `lockAndEvaluateOfferReservation` dari
 * `insertRedemptionReservation`.
 */
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  discountClientUsage,
  discountCodes,
  discountOfferUsage,
  discountOffers,
  discountRedemptionEvents,
  discountRedemptions,
  orderDiscountAllocations,
} from "@/db";
import type { PricingSnapshot } from "./versioned-pricing";
import {
  evaluateSelectedOffer,
  MissingCatalogTargetFactError,
  offerReasonMessage,
  type PublicOfferCandidate,
} from "./discount-selection";
import type { OfferEligibilityReason } from "@marketplace/db/src/discount-eligibility";
import {
  canonicalGoodsTargetKey,
  getGoodsTargetIds,
  type GoodsTarget,
} from "@marketplace/db/src/discount-target";
import type { RedemptionTx, RedemptionOwnerInput } from "./discount-lifecycle";

/** Review context changed between preview and the authoritative commit. */
export class RedemptionReviewChangedError extends Error {
  constructor() {
    super("Pilihan promo berubah. Periksa kembali pesanan.");
    this.name = "RedemptionReviewChangedError";
  }
}

export type ReservationDecision =
  | { ok: true; candidate: PublicOfferCandidate }
  | { ok: false; reason: OfferEligibilityReason; message: string };

export interface ReservationTargetLineSource {
  lineKey: string;
  variantId: string;
  /** Nilai baris setelah Markdown, sebelum potongan kupon (effectiveUnitPrice × quantity). */
  effectiveLineAmount: string;
}

/**
 * Lock group 3 lalu evaluasi ulang authoritative. Lock Offer identity lebih
 * dulu membuat publish/pause/policy edit dan reservasi lain terserialisasi.
 */
export async function lockAndEvaluateOfferReservation(
  tx: RedemptionTx,
  input: {
    clientId: string;
    verifiedEmail: boolean;
    /** Kandidat yang direview di preview (identity + nominal + policy). */
    candidate: PublicOfferCandidate;
    subtotalAfterMarkdown: string;
    /** Konteks authoritative reservasi (shipping hanya delivery berongkir). */
    fulfillmentMethod?: "pickup" | "delivery";
    shippingBeforeSubsidy?: string;
    /**
     * Daftar baris checkout untuk re-evaluasi fakta katalog (product/brand terkini)
     * di dalam transaksi sebelum commit (Fase 6, AC9).
     */
    targetLineSources?: readonly ReservationTargetLineSource[];
  }
): Promise<ReservationDecision> {
  const candidate = input.candidate;
  await tx
    .select({ id: discountOffers.id })
    .from(discountOffers)
    .where(eq(discountOffers.id, candidate.offerId))
    .for("update");
  await tx
    .select({ offerId: discountOfferUsage.offerId })
    .from(discountOfferUsage)
    .where(eq(discountOfferUsage.offerId, candidate.offerId))
    .for("update");
  await tx
    .select({ offerId: discountClientUsage.offerId })
    .from(discountClientUsage)
    .where(
      and(
        eq(discountClientUsage.offerId, candidate.offerId),
        eq(discountClientUsage.clientId, input.clientId)
      )
    )
    .for("update");
  // Kode manual ikut dikunci di group 3 yang sama: state active/nonaktif dan
  // ownership-nya tidak dapat berubah di tengah transaksi reservasi.
  if (candidate.activationKind === "manual_only" && candidate.codeId) {
    await tx
      .select({ id: discountCodes.id })
      .from(discountCodes)
      .where(
        and(
          eq(discountCodes.id, candidate.codeId),
          eq(discountCodes.offerId, candidate.offerId)
        )
      )
      .for("update");
  }

  // Untuk Offer bertarget terbatas (`brands`/`products`), `evaluateSelectedOffer`
  // mengunci baris `product` dengan `FOR SHARE` (`ORDER BY id ASC`) di dalam
  // transaksi ini setelah lock Group 3 dan sebelum Group 4 (`product_variant
  // FOR UPDATE`), sehingga perubahan `product.brand_id` tidak bisa menyelinap
  // antara pembacaan dan commit. Offer `mode: "all"` / `shipping` tidak
  // menjalankan query katalog maupun lock `product`.
  let fresh;
  try {
    fresh = await evaluateSelectedOffer(
      {
        offerId: candidate.offerId,
        clientId: input.clientId,
        verifiedEmail: input.verifiedEmail,
        subtotalAfterMarkdown: input.subtotalAfterMarkdown,
        fulfillmentMethod: input.fulfillmentMethod ?? "pickup",
        shippingBeforeSubsidy: input.shippingBeforeSubsidy ?? "0",
        targetLineSources: input.targetLineSources,
        lockTargetProducts: true,
        channel: candidate.activationKind === "manual_only" ? "manual" : "public",
        codeId: candidate.codeId,
      },
      tx as unknown as Parameters<typeof evaluateSelectedOffer>[1]
    );
  } catch (error) {
    if (error instanceof MissingCatalogTargetFactError) {
      throw new RedemptionReviewChangedError();
    }
    throw error;
  }
  if (!fresh.ok) {
    return { ok: false, reason: fresh.reason, message: offerReasonMessage(fresh.reason) };
  }
  const matchedKeysChanged =
    JSON.stringify(fresh.candidate.matchedLineKeys ?? null) !==
    JSON.stringify(candidate.matchedLineKeys ?? null);
  const targetSubtotalChanged =
    (fresh.candidate.targetSubtotal ?? null) !== (candidate.targetSubtotal ?? null);
  if (
    fresh.candidate.revisionId !== candidate.revisionId ||
    fresh.candidate.benefitId !== candidate.benefitId ||
    JSON.stringify(fresh.candidate.benefit) !== JSON.stringify(candidate.benefit) ||
    fresh.candidate.activationKind !== candidate.activationKind ||
    fresh.candidate.codeId !== candidate.codeId ||
    fresh.candidate.benefitAmount !== candidate.benefitAmount ||
    fresh.candidate.policyVersion !== candidate.policyVersion ||
    matchedKeysChanged ||
    targetSubtotalChanged
  ) {
    throw new RedemptionReviewChangedError();
  }
  return { ok: true, candidate: fresh.candidate };
}

function boundedTargetSnapshot(target: GoodsTarget | undefined) {
  if (!target || target.mode === "all") {
    return { mode: "all" as const, count: 0 };
  }
  return {
    mode: target.mode,
    count: getGoodsTargetIds(target).length,
    hash: createHash("sha256").update(canonicalGoodsTargetKey(target), "utf8").digest("hex"),
  };
}

/**
 * Menulis Redemption + event reserved + counter global/per-client. Prasyarat:
 * order sudah ada dan lock group 3 sudah dipegang oleh
 * `lockAndEvaluateOfferReservation` di transaksi yang sama.
 */
export async function insertRedemptionReservation(
  tx: RedemptionTx,
  input: RedemptionOwnerInput & {
    clientId: string;
    candidate: PublicOfferCandidate;
    deadline: Date;
    pricing: PricingSnapshot;
  }
): Promise<{ redemptionId: string }> {
  const candidate = input.candidate;
  const owner = input.owner ?? { kind: "order" as const, orderId: input.orderId };
  const benefitAmount = candidate.benefitAmount;
  const redemptionId = crypto.randomUUID();
  const now = new Date();
  await tx.insert(discountRedemptions).values({
    id: redemptionId,
    orderId: owner.kind === "order" ? owner.orderId : null,
    checkoutAttemptId: owner.kind === "attempt" ? owner.attemptId : null,
    clientId: input.clientId,
    offerId: candidate.offerId,
    revisionId: candidate.revisionId,
    benefitId: candidate.benefitId,
    activationKind: candidate.activationKind,
    codeId: candidate.codeId,
    status: "reserved",
    benefitAmount,
    deadline: input.deadline,
    policyVersion: candidate.policyVersion,
    termsSnapshot: {
      name: candidate.offerName,
      minSubtotal: candidate.minSubtotal,
      startAt: candidate.startAt ? candidate.startAt.toISOString() : null,
      endAt: candidate.endAt ? candidate.endAt.toISOString() : null,
      // Bentuk benefit tersimpan (fixed nominal atau percentage rate+cap):
      // nominal yang sudah dibulatkan saja tidak cukup untuk audit.
      benefit: candidate.benefit,
      // Ringkasan target berbatas (selalu << 4096 byte); daftar lengkap berada
      // pada kolom immutable `discount_offer_revision.goods_target`.
      goodsTarget: boundedTargetSnapshot(candidate.goodsTarget),
    },
    resultSnapshot: {
      version: 1,
      offerId: candidate.offerId,
      revisionId: candidate.revisionId,
      benefitId: candidate.benefitId,
      activationKind: candidate.activationKind,
      codeId: candidate.codeId,
      benefit: candidate.benefit,
      benefitAmount,
      pricing: {
        subtotal: input.pricing.subtotal,
        goodsDiscount: input.pricing.goodsDiscount,
        netGoods: input.pricing.netGoods,
        ppnAmount: input.pricing.ppnAmount,
        total: input.pricing.total,
        expectedProviderPayable: input.pricing.expectedProviderPayable,
      },
    },
  });
  await tx.insert(discountRedemptionEvents).values({
    id: crypto.randomUUID(),
    redemptionId,
    eventKey: `${redemptionId}:reserved`,
    kind: "reserved",
    previousStatus: null,
    nextStatus: "reserved",
    amount: benefitAmount,
    source: "checkout",
  });

  const [offerUsage] = await tx
    .update(discountOfferUsage)
    .set({
      reservedCount: sql`${discountOfferUsage.reservedCount} + 1`,
      reservedAmount: sql`${discountOfferUsage.reservedAmount} + ${benefitAmount}::numeric`,
      version: sql`${discountOfferUsage.version} + 1`,
      updatedAt: now,
    })
    .where(eq(discountOfferUsage.offerId, candidate.offerId))
    .returning({ offerId: discountOfferUsage.offerId });
  if (!offerUsage) throw new Error("Offer usage projection missing during reservation");

  // Conflict-safe per-client projection, created after the Offer lock.
  await tx
    .insert(discountClientUsage)
    .values({
      offerId: candidate.offerId,
      clientId: input.clientId,
      reservedCount: 1,
      reservedAmount: benefitAmount,
    })
    .onConflictDoUpdate({
      target: [discountClientUsage.offerId, discountClientUsage.clientId],
      set: {
        reservedCount: sql`${discountClientUsage.reservedCount} + 1`,
        reservedAmount: sql`${discountClientUsage.reservedAmount} + ${benefitAmount}::numeric`,
        version: sql`${discountClientUsage.version} + 1`,
        updatedAt: now,
      },
    });

  return { redemptionId };
}

/** Convenience composition for callers (and race tests) that own the tx. */
export async function reserveRedemptionForOrder(
  tx: RedemptionTx,
  input: Parameters<typeof lockAndEvaluateOfferReservation>[1] & RedemptionOwnerInput & {
    deadline: Date;
    pricing: PricingSnapshot;
  }
): Promise<
  | { ok: true; redemptionId: string; candidate: PublicOfferCandidate }
  | { ok: false; reason: OfferEligibilityReason; message: string }
> {
  const decision = await lockAndEvaluateOfferReservation(tx, input);
  if (!decision.ok) return decision;
  const inserted = await insertRedemptionReservation(tx, {
    ...(input.owner ? { owner: input.owner } : { orderId: input.orderId }),
    clientId: input.clientId,
    candidate: decision.candidate,
    deadline: input.deadline,
    pricing: input.pricing,
  });
  return { ok: true, ...inserted, candidate: decision.candidate };
}

/**
 * Per-line allocation evidence in the same commit: Markdown is a SEPARATE
 * component from the Offer slot; a zero allocation is never stored. A goods
 * allocation needs the Redemption/benefit pair so the composite FKs prove the
 * item and Redemption belong to this order.
 */
export async function writeOrderDiscountAllocations(
  tx: RedemptionTx,
  input: {
    orderId: string;
    orderItemIdByVariant: ReadonlyMap<string, string>;
    pricing: PricingSnapshot;
    redemption: { id: string; benefitId: string } | null;
  }
): Promise<void> {
  // Subsidi ongkir adalah komponen TANPA item: tepat satu allocation
  // offer_shipping per Redemption, nominal aktual subsidi. Tidak pernah masuk
  // goods disc_amount maupun alokasi per baris.
  if (input.redemption && input.pricing.shippingSubsidy !== "0") {
    await tx.insert(orderDiscountAllocations).values({
      id: crypto.randomUUID(),
      orderId: input.orderId,
      orderItemId: null,
      component: "offer_shipping",
      redemptionId: input.redemption.id,
      benefitId: input.redemption.benefitId,
      amount: input.pricing.shippingSubsidy,
    });
  }
  for (const line of input.pricing.lines) {
    const orderItemId = input.orderItemIdByVariant.get(line.variantId);
    if (!orderItemId) throw new Error("Order line missing for discount allocation");
    if (line.markdownAmount !== "0") {
      if (!line.markdownRevisionId) {
        throw new Error("Markdown allocation requires its revision");
      }
      await tx.insert(orderDiscountAllocations).values({
        id: crypto.randomUUID(),
        orderId: input.orderId,
        orderItemId,
        component: "markdown",
        markdownRevisionId: line.markdownRevisionId,
        amount: line.markdownAmount,
      });
    }
    if (input.redemption && line.goodsDiscountAmount !== "0") {
      await tx.insert(orderDiscountAllocations).values({
        id: crypto.randomUUID(),
        orderId: input.orderId,
        orderItemId,
        component: "offer_goods",
        redemptionId: input.redemption.id,
        benefitId: input.redemption.benefitId,
        amount: line.goodsDiscountAmount,
      });
    }
  }
}
