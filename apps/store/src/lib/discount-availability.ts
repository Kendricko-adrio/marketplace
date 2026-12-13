/**
 * Store read seam — daftar Coupon publik yang relevan untuk checkout pickup
 * (ticket 07, spec §5.1/§5.2). READ ONLY: tidak membuat Redemption/hold/usage
 * dan tidak memanggil provider. Kapasitas di sini bersifat advisory; commit
 * place-order tetap mengevaluasi ulang di bawah lock Offer.
 *
 * Discovery: hanya Offer publik `enabled` dengan revision published dan waktu
 * aktif (start inklusif, end eksklusif). Draft/paused/archived/manual-only dan
 * Offer di luar window tidak pernah muncul. Offer yang relevan tetapi belum
 * memenuhi minimum/verified email/kapasitas tampil `eligible:false` dengan
 * reason aman.
 */
import { and, asc, eq, inArray, isNull, lte, or, gt } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  carts,
  clients,
  discountBenefits,
  discountClientUsage,
  discountOfferRevisions,
  discountOffers,
  discountOfferUsage,
  productVariants,
} from "@/db";
import {
  computeMinimumShortfall,
  describeOfferEligibilityReason,
  evaluateOfferEligibility,
  parseMoney,
  type OfferEligibilityReason,
} from "@marketplace/db/src/discount-eligibility";
import {
  formatGoodsTargetSummary,
  getGoodsTargetIds,
  parseRevisionGoodsTarget,
  resolveGoodsTarget,
  type GoodsTargetLabelEntry,
} from "@marketplace/db/src/discount-target";
import { readVariantProjections } from "@/lib/variant-price-projection";
import {
  buildTargetLines,
  readTargetLabelsBatch,
  readTargetLineFacts,
} from "@/features/discounts/discount-target-repository";
import { buildPricingSnapshot, type PricingLineInput, type PricingSnapshot } from "./versioned-pricing";
import { getPpnRatePercent } from "./config";
import type { OfferBenefitInput } from "@marketplace/db/src/discount-pricing";
import type { AvailablePromoCandidate } from "@/features/discounts/promo-picker-contract";

export const AVAILABLE_OFFERS_DEFAULT_LIMIT = 25;
export const AVAILABLE_OFFERS_MAX_LIMIT = 100;

export type DiscountAvailabilityErrorCode =
  | "INPUT_INVALID"
  | "NOT_FOUND";

export class DiscountAvailabilityError extends Error {
  constructor(readonly code: DiscountAvailabilityErrorCode, message: string) {
    super(message);
    this.name = "DiscountAvailabilityError";
  }
}

export interface AvailableOfferGoodsTargetDto {
  mode: "all" | "brands" | "products";
  summaryLabel: string;
  targetNames: string[];
}

export interface AvailableOfferDto {
  offerId: string;
  name: string;
  /**
   * Nominal benefit AKTUAL untuk context ini (sudah floor/clip/cap); "0" ketika
   * tidak eligible. Bukan nominal fixed yang dikonfigurasi — percentage bergantung
   * pada subtotal setelah Markdown.
   */
  benefitAmount: string;
  benefitKind: "fixed_goods" | "percentage_goods" | "shipping" | null;
  /** NULL untuk fixed goods. */
  rate: string | null;
  /** NULL = percentage tanpa cap (atau fixed goods). */
  capAmount: string | null;
  minSubtotal: string;
  endsAt: string | null;
  eligible: boolean;
  reason: OfferEligibilityReason | null;
  reasonMessage: string | null;
  /** Kekurangan nominal minimum belanja (basis target untuk promo terbatas). */
  minimumShortfall?: string | null;
  /** Informasi target barang aman untuk tampilan checkout. */
  goodsTarget?: AvailableOfferGoodsTargetDto;
}

export interface AvailableOffersResult {
  items: AvailableOfferDto[];
  nextCursor: string | null;
}

/** Konteks fulfillment untuk eligibility tampilan picker (ticket 11). */
export interface AvailableOfferFulfillmentContext {
  fulfillmentMethod: "pickup" | "delivery";
  /**
   * Ongkir customer dari layanan yang sedang dipilih di browser. Nilai ini
   * HANYA dipakai untuk menampilkan eligibility subsidi ongkir; preview/place
   * order selalu menghitung ulang dengan quote baru. Tidak pernah menjadi
   * sumber uang order.
   */
  shippingBeforeSubsidy?: string;
}

type Database = typeof db;

/**
 * Context checkout: selection milik client, per branch, harga efektif
 * (Markdown) saat ini. `subtotalAfterMarkdown` adalah basis minimum/benefit.
 */
export async function loadPickupSelectionContext(
  input: { clientId: string; selectedItemIds: readonly string[] },
  database: Database = db
): Promise<{ subtotalAfterMarkdown: bigint; branchId: string; branchIds: string[]; verifiedEmail: boolean; lines: PricingLineInput[]; linesByBranch: Map<string, PricingLineInput[]> }> {
  const selectedIds = [...input.selectedItemIds];
  if (selectedIds.length === 0 || selectedIds.length > 50 || new Set(selectedIds).size !== selectedIds.length) {
    throw new DiscountAvailabilityError("INPUT_INVALID", "Pilih barang yang valid.");
  }
  const [cart] = await database
    .select({ id: carts.id })
    .from(carts)
    .where(eq(carts.userId, input.clientId))
    .limit(1);
  if (!cart) throw new DiscountAvailabilityError("INPUT_INVALID", "Keranjang masih kosong.");

  const selected = await database
    .select({
      cartItemId: cartItems.id,
      quantity: cartItems.quantity,
      variantId: productVariants.id,
      variantPrice: productVariants.price,
      branchId: cartItems.branchId,
    })
    .from(cartItems)
    .innerJoin(productVariants, eq(cartItems.variantId, productVariants.id))
    .where(and(eq(cartItems.cartId, cart.id), inArray(cartItems.id, selectedIds)));

  if (selected.length !== selectedIds.length) {
    throw new DiscountAvailabilityError("NOT_FOUND", "Barang keranjang tidak ditemukan.");
  }
  if (selected.some((row) => !row.branchId)) {
    throw new DiscountAvailabilityError(
      "INPUT_INVALID",
      "Checkout hanya untuk satu cabang. Pilih barang dari satu cabang saja."
    );
  }
  const projections = await readVariantProjections(selected.map((row) => row.variantId));
  let subtotal = BigInt(0);
  const lines: PricingLineInput[] = [];
  const linesByBranch = new Map<string, PricingLineInput[]>();
  for (const row of selected) {
    const effective = projections.get(row.variantId)?.effectiveUnitPrice ?? row.variantPrice;
    const unit = parseMoney(effective);
    if (unit === null) {
      throw new DiscountAvailabilityError("INPUT_INVALID", "Data harga barang tidak valid.");
    }
    subtotal += unit * BigInt(row.quantity);
    const line: PricingLineInput = { variantId: row.variantId, quantity: row.quantity,
      sourceUnitPrice: normalizeMoney(row.variantPrice), effectiveUnitPrice: effective,
      markdownRevisionId: unit < BigInt(normalizeMoney(row.variantPrice))
        ? projections.get(row.variantId)?.markdownRevisionId ?? null : null };
    lines.push(line);
    const branchId = row.branchId as string;
    const group = linesByBranch.get(branchId) ?? [];
    group.push(line);
    linesByBranch.set(branchId, group);
  }

  const [client] = await database
    .select({ emailVerified: clients.emailVerified })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!client) throw new DiscountAvailabilityError("NOT_FOUND", "Akun tidak ditemukan.");

  return {
    subtotalAfterMarkdown: subtotal,
    lines,
    branchId: [...linesByBranch.keys()][0],
    branchIds: [...linesByBranch.keys()],
    linesByBranch,
    verifiedEmail: client.emailVerified,
  };
}

/**
 * List Offer publik relevan untuk context pickup. Pagination berbasis cursor
 * offset opak; kandidat dibatasi (limit+1) sehingga tidak pernah membaca
 * seluruh histori Offer.
 */
interface AvailabilityInput {
  clientId: string;
  selectedItemIds: readonly string[];
  limit?: number;
  cursor?: string | null;
  now?: Date;
  fulfillment?: AvailableOfferFulfillmentContext;
}

export async function readAvailableOffers(input: AvailabilityInput, database: Database = db): Promise<AvailableOffersResult> {
  const result = await readOfferCandidates(input, database);
  return {
    items: result.items.map(({ benefit, eligibleLineKeys, ...dto }) => {
      void benefit;
      void eligibleLineKeys;
      return dto;
    }),
    nextCursor: result.nextCursor,
  };
}

/** Semua kandidat aktif, bukan semua histori; satu context dan satu batched usage read. */
export async function readAvailablePromoCandidates(
  input: AvailabilityInput & { fulfillment: AvailableOfferFulfillmentContext },
  database: Database = db
): Promise<{ baseline: PricingSnapshot; candidates: AvailablePromoCandidate[] }> {
  const result = await readOfferCandidates(input, database, true);
  const ppnRatePercent = await getPpnRatePercent();
  // Validate each real branch using the one-order/one-branch invariant. The
  // ranking engine rebuilds its snapshot, so its synthetic line IDs must also
  // remain unique when the same variant appears in different branches.
  for (const lines of result.linesByBranch.values()) {
    buildPricingSnapshot({ fulfillmentMethod: "pickup", ppnRatePercent, lines });
  }
  const rankingLines = result.linesByBranch.size === 1
    ? result.lines
    : result.lines.map((line, index) => ({ ...line, variantId: `promo-line-${index}` }));
  const baseline = buildPricingSnapshot({
    fulfillmentMethod: input.fulfillment.fulfillmentMethod,
    ppnRatePercent, lines: rankingLines,
    shippingBeforeSubsidy: input.fulfillment.fulfillmentMethod === "delivery"
      ? input.fulfillment.shippingBeforeSubsidy ?? "0" : "0",
  });
  return { baseline, candidates: result.items };
}

async function readOfferCandidates(
  input: {
    clientId: string;
    selectedItemIds: readonly string[];
    limit?: number;
    cursor?: string | null;
    now?: Date;
    fulfillment?: AvailableOfferFulfillmentContext;
  },
  database: Database,
  all = false
): Promise<{ items: AvailablePromoCandidate[]; nextCursor: string | null; lines: PricingLineInput[]; linesByBranch: Map<string, PricingLineInput[]> }> {
  const now = input.now ?? new Date();
  if (!Number.isFinite(now.getTime())) {
    throw new DiscountAvailabilityError("INPUT_INVALID", "Waktu server tidak valid.");
  }
  const limit = input.limit ?? AVAILABLE_OFFERS_DEFAULT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > AVAILABLE_OFFERS_MAX_LIMIT) {
    throw new DiscountAvailabilityError("INPUT_INVALID", "Batas daftar promo tidak valid.");
  }
  const offset = decodeCursor(input.cursor ?? null);

  const context = await loadPickupSelectionContext(
    { clientId: input.clientId, selectedItemIds: input.selectedItemIds },
    database
  );

  const query = database
    .select({
      offerId: discountOffers.id,
      quotaCount: discountOffers.quotaCount,
      budgetAmount: discountOffers.budgetAmount,
      perClientLimit: discountOffers.perClientLimit,
      revisionId: discountOfferRevisions.id,
      schemaVersion: discountOfferRevisions.schemaVersion,
      goodsTarget: discountOfferRevisions.goodsTarget,
      name: discountOfferRevisions.name,
      minSubtotal: discountOfferRevisions.minSubtotal,
      startAt: discountOfferRevisions.startAt,
      endAt: discountOfferRevisions.endAt,
      publishedAt: discountOfferRevisions.publishedAt,
      benefitKind: discountBenefits.kind,
      paramsVersion: discountBenefits.paramsVersion,
      fixedAmount: discountBenefits.fixedAmount,
      rate: discountBenefits.rate,
      capAmount: discountBenefits.capAmount,
      reservedCount: discountOfferUsage.reservedCount,
      consumedCount: discountOfferUsage.consumedCount,
      reservedAmount: discountOfferUsage.reservedAmount,
      consumedAmount: discountOfferUsage.consumedAmount,
    })
    .from(discountOffers)
    .innerJoin(
      discountOfferRevisions,
      and(
        eq(discountOfferRevisions.id, discountOffers.currentRevisionId),
        eq(discountOfferRevisions.offerId, discountOffers.id)
      )
    )
    .innerJoin(
      discountBenefits,
      eq(discountBenefits.revisionId, discountOfferRevisions.id)
    )
    .innerJoin(discountOfferUsage, eq(discountOfferUsage.offerId, discountOffers.id))
    .where(
      and(
        eq(discountOffers.state, "enabled"),
        eq(discountOffers.activationKind, "public"),
        or(
          isNull(discountOfferRevisions.startAt),
          lte(discountOfferRevisions.startAt, now)
        ),
        or(
          isNull(discountOfferRevisions.endAt),
          gt(discountOfferRevisions.endAt, now)
        )
      )
    )
    .orderBy(asc(discountOfferRevisions.name), asc(discountOffers.id));
  const rows = all ? await query : await query.limit(limit + 1).offset(offset);
  const hasMore = !all && rows.length > limit;
  const page = all ? rows : rows.slice(0, limit);
  const clientUsageRows = page.length === 0
    ? []
    : await database
        .select({
          offerId: discountClientUsage.offerId,
          reservedCount: discountClientUsage.reservedCount,
          consumedCount: discountClientUsage.consumedCount,
          reservedAmount: discountClientUsage.reservedAmount,
          consumedAmount: discountClientUsage.consumedAmount,
        })
        .from(discountClientUsage)
        .where(
          and(
            eq(discountClientUsage.clientId, input.clientId),
            inArray(
              discountClientUsage.offerId,
              page.map((row) => row.offerId)
            )
          )
        );
  const clientUsage = new Map(clientUsageRows.map((row) => [row.offerId, row]));

  const targetFacts = await readTargetLineFacts(
    database,
    context.lines.map((line) => line.variantId)
  );
  const singleBranch = context.linesByBranch.size === 1;
  const targetLines = buildTargetLines(
    context.lines.map((line, index) => ({
      lineKey: singleBranch ? line.variantId : `promo-line-${index}`,
      variantId: line.variantId,
      effectiveLineAmount: (
        BigInt(normalizeMoney(line.effectiveUnitPrice)) * BigInt(line.quantity)
      ).toString(),
    })),
    targetFacts
  );

  // Evaluasi target lebih dahulu untuk menyaring promo publik yang tidak cocok
  // atau memiliki data target rusak SEBELUM ranking dan pagination (AC7/AC11).
  const evaluatedRows = page.flatMap((row) => {
    const parsedTarget = parseRevisionGoodsTarget({
      schemaVersion: row.schemaVersion,
      goodsTarget: row.goodsTarget,
    });
    if (!parsedTarget.valid) {
      return [];
    }
    const targetResult = resolveGoodsTarget(parsedTarget.target, targetLines);
    if (parsedTarget.target.mode !== "all" && !targetResult.hasMatch) {
      return [];
    }
    return [{ row, parsedTarget, targetResult }];
  });

  const brandIdsToLoad: string[] = [];
  const productIdsToLoad: string[] = [];
  for (const { parsedTarget } of evaluatedRows) {
    if (parsedTarget.target.mode === "brands") {
      brandIdsToLoad.push(...parsedTarget.target.brandIds);
    } else if (parsedTarget.target.mode === "products") {
      productIdsToLoad.push(...parsedTarget.target.productIds);
    }
  }
  const freshTargetLabels =
    brandIdsToLoad.length > 0 || productIdsToLoad.length > 0
      ? await readTargetLabelsBatch(database, {
          brandIds: brandIdsToLoad,
          productIds: productIdsToLoad,
        })
      : new Map<string, string>();

  const items: AvailablePromoCandidate[] = evaluatedRows.map(({ row, parsedTarget, targetResult }) => {
    const minSubtotal = normalizeMoney(row.minSubtotal);
    const restricted = parsedTarget.target.mode !== "all";
    const eligibility = evaluateOfferEligibility({
      now,
      verifiedEmail: context.verifiedEmail,
      subtotalAfterMarkdown: context.subtotalAfterMarkdown.toString(),
      fulfillmentMethod: input.fulfillment?.fulfillmentMethod ?? "pickup",
      shippingBeforeSubsidy: input.fulfillment?.shippingBeforeSubsidy ?? "0",
      targetEvaluation: {
        hasMatch: targetResult.hasMatch,
        targetSubtotal: targetResult.targetSubtotal,
      },
      offer: {
        activationKind: "public",
        state: "enabled",
        revisionPublished: row.publishedAt != null,
        startAt: row.startAt,
        endAt: row.endAt,
        minSubtotal,
        quotaCount: row.quotaCount,
        // NULL berarti tanpa batas nominal; bukan budget Rp0.
        budgetAmount: row.budgetAmount === null ? null : normalizeMoney(row.budgetAmount),
        perClientLimit: row.perClientLimit,
        benefit: benefitPayloadOf(row),
        goodsTargetRestricted: restricted,
        usage: {
          reservedCount: row.reservedCount,
          consumedCount: row.consumedCount,
          reservedAmount: row.reservedAmount,
          consumedAmount: row.consumedAmount,
        },
        clientUsage: clientUsage.get(row.offerId) ?? null,
      },
    });
    const benefitKind =
      row.benefitKind === "fixed_goods" ||
      row.benefitKind === "percentage_goods" ||
      row.benefitKind === "shipping"
        ? row.benefitKind
        : null;

    const storedLabelMap = new Map(
      parsedTarget.labels.map((entry) => [entry.id, entry.name] as const)
    );
    const labelEntries: GoodsTargetLabelEntry[] = getGoodsTargetIds(parsedTarget.target).map(
      (id) => ({
        id,
        name: freshTargetLabels.get(id) ?? storedLabelMap.get(id) ?? id,
      })
    );
    const goodsTargetDto: AvailableOfferGoodsTargetDto = {
      mode: parsedTarget.target.mode,
      summaryLabel: formatGoodsTargetSummary(parsedTarget.target, labelEntries),
      targetNames: labelEntries.map((entry) => entry.name),
    };

    const relevantMinBasis =
      benefitKind === "shipping"
        ? context.subtotalAfterMarkdown.toString()
        : restricted
          ? targetResult.targetSubtotal
          : context.subtotalAfterMarkdown.toString();
    const minimumShortfall =
      !eligibility.eligible && eligibility.reason === "MINIMUM_NOT_MET"
        ? computeMinimumShortfall(minSubtotal, relevantMinBasis)
        : null;
    const reasonMessage = eligibility.eligible
      ? null
      : eligibility.reason === "MINIMUM_NOT_MET" && restricted && minimumShortfall
        ? `Tambah Rp${BigInt(minimumShortfall).toLocaleString("id-ID")} lagi untuk produk yang memenuhi syarat.`
        : describeOfferEligibilityReason(eligibility.reason);

    return {
      offerId: row.offerId,
      benefit: eligibility.eligible ? (benefitPayloadOf(row) as OfferBenefitInput) : null,
      eligibleLineKeys: restricted ? targetResult.matchedLineKeys : undefined,
      name: row.name ?? "",
      benefitAmount: eligibility.benefitAmount ?? "0",
      benefitKind,
      rate: row.rate === null ? null : normalizeRateText(row.rate),
      capAmount: row.capAmount === null ? null : normalizeMoney(row.capAmount),
      minSubtotal,
      endsAt: row.endAt ? row.endAt.toISOString() : null,
      eligible: eligibility.eligible,
      reason: eligibility.reason,
      reasonMessage,
      minimumShortfall,
      goodsTarget: goodsTargetDto,
    };
  });

  return {
    items,
    nextCursor: hasMore ? encodeCursor(offset + limit) : null,
    lines: context.lines,
    linesByBranch: context.linesByBranch,
  };
}

/**
 * Payload benefit untuk evaluator bersama. Percentage tanpa cap mengirim NULL;
 * bentuk yang tidak didukung tetap dikirim apa adanya supaya evaluator menolak
 * (bukan dikonversi menjadi fixed goods).
 */
function benefitPayloadOf(row: {
  benefitKind: string;
  paramsVersion: number;
  fixedAmount: string | null;
  rate: string | null;
  capAmount: string | null;
}): {
  kind: string;
  paramsVersion: number;
  fixedAmount?: string | null;
  rate?: string | null;
  capAmount?: string | null;
} {
  if (row.benefitKind === "fixed_goods") {
    return {
      kind: row.benefitKind,
      paramsVersion: row.paramsVersion,
      fixedAmount: row.fixedAmount === null ? null : normalizeMoney(row.fixedAmount),
    };
  }
  if (row.benefitKind === "shipping") {
    return {
      kind: row.benefitKind,
      paramsVersion: row.paramsVersion,
      capAmount: row.capAmount === null ? null : normalizeMoney(row.capAmount),
    };
  }
  return {
    kind: row.benefitKind,
    paramsVersion: row.paramsVersion,
    rate: row.rate === null ? null : normalizeRateText(row.rate),
    capAmount: row.capAmount === null ? null : normalizeMoney(row.capAmount),
  };
}

/** `numeric(9,6)` → teks rate kanonik tanpa nol ekor. */
function normalizeRateText(value: string): string {
  const trimmed = value.trim();
  const dot = trimmed.indexOf(".");
  if (dot <= 0) return trimmed;
  const whole = trimmed.slice(0, dot);
  const fraction = trimmed.slice(dot + 1);
  if (!/^[0-9]+$/.test(whole) || !/^[0-9]+$/.test(fraction)) return trimmed;
  const normalizedFraction = fraction.replace(/0+$/, "");
  return normalizedFraction ? whole + "." + normalizedFraction : whole;
}

/** DB numeric scale2 → whole-Rupiah string; null/absent → "0". */
function normalizeMoney(value: string | number | null | undefined): string {
  if (value == null) return "0";
  const parsed = parseMoney(value);
  if (parsed === null) return "0";
  return parsed.toString();
}

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ v: 1, o: offset }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | null): number {
  if (!cursor) return 0;
  if (cursor.length > 128) {
    throw new DiscountAvailabilityError("INPUT_INVALID", "Cursor tidak valid.");
  }
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      v?: unknown;
      o?: unknown;
    };
    if (parsed?.v !== 1 || !Number.isSafeInteger(parsed.o) || (parsed.o as number) < 0) {
      throw new Error("bad cursor");
    }
    return parsed.o as number;
  } catch {
    throw new DiscountAvailabilityError("INPUT_INVALID", "Cursor tidak valid.");
  }
}
