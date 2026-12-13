import { db } from "@/db";
import type { OfferEligibilityReason } from "@marketplace/db/src/discount-eligibility";
import type { OfferBenefitInput } from "@marketplace/db/src/discount-pricing";
import type { ValidatedProviderTax } from "@marketplace/db/src/provider-tax";
import {
  evaluateSelectedManualCode,
  evaluateSelectedOffer,
  evaluateSelectedPublicOffer,
  type PublicOfferCandidate,
  type SelectedOfferEvaluation,
  type SelectedOfferTargetDetail,
} from "@/lib/discount-selection";
import { applyOfferBenefitToPricing } from "@/lib/offer-pricing";
import {
  calculateMultiBranchPricing,
  type BranchPricingInput,
  type MultiBranchOfferBenefitInput,
  type MultiBranchPricingResult,
} from "@/lib/multi-branch-pricing";
import type { PricingSnapshot } from "@/lib/versioned-pricing";
import type { CheckoutReviewPromo } from "@/lib/checkout-review";
import {
  readTargetLineFacts,
  type TargetLineFact,
  type TargetLineSource,
  type TargetReadDatabase,
} from "@/features/discounts/discount-target-repository";

export type PreviewPromoSelection =
  | { kind: "none" }
  | { kind: "public"; offerId: string }
  | { kind: "manual"; code: string }
  | { kind: "manual_previous"; offerId: string; codeId: string };

export type PromoReviewResult<TPricing> =
  | {
      ok: true;
      pricing: TPricing;
      promo: CheckoutReviewPromo;
      candidate: PublicOfferCandidate | null;
    }
  | {
      ok: false;
      reason: OfferEligibilityReason;
      message: string;
      minimumShortfall?: string | null;
      targetDetail?: SelectedOfferTargetDetail | null;
    };

export type PreviewTargetPromoInput =
  | {
      mode: "single";
      clientId: string;
      verifiedEmail: boolean;
      selection: PreviewPromoSelection;
      baseline: PricingSnapshot;
      fulfillmentMethod: "pickup" | "delivery";
      shippingBeforeSubsidy: string;
      targetFacts?: ReadonlyMap<string, TargetLineFact>;
      resolveTargetFacts?: () => Promise<ReadonlyMap<string, TargetLineFact>>;
      now?: Date;
    }
  | {
      mode: "multi";
      clientId: string;
      verifiedEmail: boolean;
      selection: PreviewPromoSelection;
      branchPricingInputs: readonly BranchPricingInput[];
      baselineResult: MultiBranchPricingResult;
      ppnRatePercent: string;
      providerTax: ValidatedProviderTax | null;
      hasDelivery: boolean;
      targetFacts?: ReadonlyMap<string, TargetLineFact>;
      resolveTargetFacts?: () => Promise<ReadonlyMap<string, TargetLineFact>>;
      now?: Date;
    };

/**
 * Mengembalikan pengikatan baris target (`goodsDiscountAmount` + `targetEligible`)
 * HANYA ketika promo adalah promo barang terbatas (`brands` / `products`).
 * Untuk `none`, promo umum (`mode: "all"`), dan subsidi ongkir mengembalikan `{}`
 * sehingga fingerprint lama tetap identik 100%.
 */
export function buildRestrictedSelectionLineTarget(input: {
  candidate: PublicOfferCandidate | null | undefined;
  lineKey: string;
  variantId: string;
  goodsDiscountAmount: string;
}): { goodsDiscountAmount?: string; targetEligible?: boolean } {
  const candidate = input.candidate;
  if (
    !candidate ||
    !candidate.goodsTarget ||
    candidate.goodsTarget.mode === "all" ||
    candidate.benefit.kind === "shipping"
  ) {
    return {};
  }
  const eligible =
    candidate.matchedLineKeys !== undefined
      ? candidate.matchedLineKeys.includes(input.lineKey) ||
        candidate.matchedLineKeys.includes(input.variantId)
      : candidate.eligibleVariantIds !== undefined
        ? candidate.eligibleVariantIds.includes(input.variantId)
        : false;
  return {
    goodsDiscountAmount: input.goodsDiscountAmount,
    targetEligible: eligible,
  };
}

function reviewPromoFromCandidate(
  candidate: PublicOfferCandidate,
  actualBenefitAmount: string
): CheckoutReviewPromo {
  return candidate.activationKind === "manual_only" && candidate.codeId
    ? {
        kind: "manual",
        offerId: candidate.offerId,
        codeId: candidate.codeId,
        revisionId: candidate.revisionId,
        benefitId: candidate.benefitId,
        benefitAmount: actualBenefitAmount,
      }
    : {
        kind: "public",
        offerId: candidate.offerId,
        revisionId: candidate.revisionId,
        benefitId: candidate.benefitId,
        benefitAmount: actualBenefitAmount,
      };
}

function toMultiBranchOfferBenefit(
  benefit: OfferBenefitInput
): MultiBranchOfferBenefitInput {
  if (benefit.kind === "fixed_goods") {
    return { kind: "fixed_goods", amount: String(benefit.fixedAmount) };
  }
  if (benefit.kind === "percentage_goods") {
    return {
      kind: "percentage_goods",
      rate: String(benefit.rate),
      capAmount: benefit.capAmount === null ? null : String(benefit.capAmount),
    };
  }
  return { kind: "shipping", capAmount: String(benefit.capAmount) };
}

async function evaluateWithTarget(
  input: {
    selection: Exclude<PreviewPromoSelection, { kind: "none" }>;
    clientId: string;
    verifiedEmail: boolean;
    subtotalAfterMarkdown: string;
    fulfillmentMethod: "pickup" | "delivery";
    shippingBeforeSubsidy: string;
    targetLineSources: readonly TargetLineSource[];
    resolveTargetFacts: () => Promise<ReadonlyMap<string, TargetLineFact>>;
    now?: Date;
  },
  database: TargetReadDatabase
): Promise<SelectedOfferEvaluation> {
  const shared = {
    clientId: input.clientId,
    verifiedEmail: input.verifiedEmail,
    subtotalAfterMarkdown: input.subtotalAfterMarkdown,
    fulfillmentMethod: input.fulfillmentMethod,
    shippingBeforeSubsidy: input.shippingBeforeSubsidy,
    targetLineSources: input.targetLineSources,
    resolveTargetFacts: input.resolveTargetFacts,
    now: input.now,
  };
  if (input.selection.kind === "manual") {
    return evaluateSelectedManualCode(
      { ...shared, code: input.selection.code },
      database as typeof db
    );
  }
  if (input.selection.kind === "manual_previous") {
    return evaluateSelectedOffer(
      {
        ...shared,
        offerId: input.selection.offerId,
        channel: "manual",
        codeId: input.selection.codeId,
      },
      database as typeof db
    );
  }
  return evaluateSelectedPublicOffer(
    { ...shared, offerId: input.selection.offerId },
    database as typeof db
  );
}

/**
 * Evaluasi promo bertarget untuk preview satu cabang (pickup/delivery) maupun
 * multi-cabang. Query katalog hanya berjalan lazy bila Offer benar-benar
 * bertarget terbatas (`brands`/`products`).
 */
export async function previewTargetPromo(
  input: Extract<PreviewTargetPromoInput, { mode: "single" }>,
  database?: TargetReadDatabase
): Promise<PromoReviewResult<PricingSnapshot>>;
export async function previewTargetPromo(
  input: Extract<PreviewTargetPromoInput, { mode: "multi" }>,
  database?: TargetReadDatabase
): Promise<PromoReviewResult<MultiBranchPricingResult>>;
export async function previewTargetPromo(
  input: PreviewTargetPromoInput,
  database: TargetReadDatabase = db
): Promise<PromoReviewResult<PricingSnapshot> | PromoReviewResult<MultiBranchPricingResult>> {
  if (input.selection.kind === "none") {
    if (input.mode === "single") {
      return {
        ok: true,
        pricing: input.baseline,
        promo: { kind: "none" },
        candidate: null,
      };
    }
    return {
      ok: true,
      pricing: input.baselineResult,
      promo: { kind: "none" },
      candidate: null,
    };
  }

  if (input.mode === "single") {
    const variantIds = input.baseline.lines.map((line) => line.variantId);
    const resolveTargetFacts =
      input.resolveTargetFacts ??
      (input.targetFacts
        ? async () => input.targetFacts!
        : () => readTargetLineFacts(database, variantIds));
    const targetLineSources: TargetLineSource[] = input.baseline.lines.map((line) => ({
      lineKey: line.variantId,
      variantId: line.variantId,
      effectiveLineAmount: line.netLineAmount,
    }));
    const evaluation = await evaluateWithTarget(
      {
        selection: input.selection,
        clientId: input.clientId,
        verifiedEmail: input.verifiedEmail,
        subtotalAfterMarkdown: input.baseline.subtotal,
        fulfillmentMethod: input.fulfillmentMethod,
        shippingBeforeSubsidy: input.shippingBeforeSubsidy,
        targetLineSources,
        resolveTargetFacts,
        now: input.now,
      },
      database
    );
    if (!evaluation.ok) {
      return {
        ok: false,
        reason: evaluation.reason,
        message: evaluation.message,
        minimumShortfall: evaluation.minimumShortfall,
        targetDetail: evaluation.targetDetail,
      };
    }
    const candidate = evaluation.candidate;
    const snapshot = applyOfferBenefitToPricing(input.baseline, candidate);
    const actualBenefit =
      candidate.benefit.kind === "shipping"
        ? snapshot.shippingSubsidy
        : snapshot.goodsDiscount;
    return {
      ok: true,
      pricing: snapshot,
      promo: reviewPromoFromCandidate(candidate, actualBenefit),
      candidate,
    };
  }

  const allVariantIds = input.baselineResult.branches.flatMap((b) =>
    b.snapshot.lines.map((l) => l.variantId)
  );
  const resolveTargetFacts =
    input.resolveTargetFacts ??
    (input.targetFacts
      ? async () => input.targetFacts!
      : () => readTargetLineFacts(database, allVariantIds));
  const targetLineSources: TargetLineSource[] = input.baselineResult.branches.flatMap((b) =>
    b.snapshot.lines.map((line) => ({
      lineKey: `${b.branchId}\u0000${line.variantId}`,
      variantId: line.variantId,
      effectiveLineAmount: line.netLineAmount,
    }))
  );
  const evaluation = await evaluateWithTarget(
    {
      selection: input.selection,
      clientId: input.clientId,
      verifiedEmail: input.verifiedEmail,
      subtotalAfterMarkdown: input.baselineResult.group.subtotal,
      fulfillmentMethod: input.hasDelivery ? "delivery" : "pickup",
      shippingBeforeSubsidy: input.hasDelivery
        ? input.baselineResult.group.shippingBeforeSubsidy
        : "0",
      targetLineSources,
      resolveTargetFacts,
      now: input.now,
    },
    database
  );
  if (!evaluation.ok) {
    return {
      ok: false,
      reason: evaluation.reason,
      message: evaluation.message,
      minimumShortfall: evaluation.minimumShortfall,
      targetDetail: evaluation.targetDetail,
    };
  }
  const candidate = evaluation.candidate;
  const result = calculateMultiBranchPricing({
    branches: input.branchPricingInputs,
    ppnRatePercent: input.ppnRatePercent,
    providerTax: input.providerTax,
    offerBenefit: toMultiBranchOfferBenefit(candidate.benefit),
    ...(candidate.benefit.kind !== "shipping" && candidate.matchedLineKeys !== undefined
      ? { eligibleLineKeys: candidate.matchedLineKeys }
      : {}),
  });
  const actualBenefit =
    candidate.benefit.kind === "shipping"
      ? result.group.shippingSubsidy
      : result.group.goodsDiscount;
  if (actualBenefit !== candidate.benefitAmount) {
    throw new Error(
      "promo benefit amount disagrees with the authoritative multi-branch pricing snapshot"
    );
  }
  return {
    ok: true,
    pricing: result,
    promo: reviewPromoFromCandidate(candidate, actualBenefit),
    candidate,
  };
}
