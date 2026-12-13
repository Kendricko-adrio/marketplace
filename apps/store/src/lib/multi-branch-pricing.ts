import {
  allocateProviderTax,
  type ValidatedProviderTax,
} from "@marketplace/db/src/provider-tax";
import type {
  PricingSnapshotLinePayloadV2,
  PricingSnapshotLinePayloadV3,
} from "@marketplace/db/src/schema/orders";
import {
  buildPricingSnapshot,
  decodePricingSnapshot,
  MAX_MONEY_RUPIAH,
  PROVIDER_CONTRACT_VERSION,
  PROVIDER_TAX_CONTRACT_VERSION,
  PricingContractError,
  type PricingSnapshot,
  type PricingSnapshotLine,
} from "./versioned-pricing";

const ZERO = BigInt(0);
const ONE = BigInt(1);
const HUNDRED = BigInt(100);
const RATE_SCALE_DIGITS = 6;
const RATE_SCALE = BigInt(10) ** BigInt(RATE_SCALE_DIGITS);

export interface BranchPricingInput {
  branchId: string;
  fulfillmentMethod: "pickup" | "delivery";
  shippingBeforeSubsidy: string; // "0" untuk pickup
  providerQuotedShippingCost?: string | null;
  lines: ReadonlyArray<{
    variantId: string;
    quantity: number;
    sourceUnitPrice: string;
    effectiveUnitPrice: string;
    markdownRevisionId: string | null;
  }>;
}

export interface MultiBranchOfferBenefitInput {
  kind: "fixed_goods" | "percentage_goods" | "shipping";
  amount?: string;
  rate?: string;
  capAmount?: string | null;
}

export interface MultiBranchPricingResult {
  group: {
    subtotal: string;
    goodsDiscount: string;
    netGoods: string;
    shippingBeforeSubsidy: string;
    shippingSubsidy: string;
    shippingCost: string;
    ppnRatePercent: string;
    ppnAmount: string;
    total: string;
  };
  branches: Array<{
    branchId: string;
    snapshot: PricingSnapshot;
  }>;
}

function inputInvalid(message: string): PricingContractError {
  return new PricingContractError("PRICING_INPUT_INVALID", message);
}

function boundMoney(amount: bigint, field: string): bigint {
  if (amount < ZERO || amount > MAX_MONEY_RUPIAH) {
    throw inputInvalid(`${field} is outside the supported Rupiah range`);
  }
  return amount;
}

function parseWholeMoney(value: string | undefined, field: string): bigint {
  if (typeof value !== "string") {
    throw inputInvalid(`${field} must be a decimal string`);
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || !/^0*$/.test(match[2] ?? "")) {
    throw inputInvalid(`${field} must be an exact non-negative whole Rupiah amount`);
  }
  return boundMoney(BigInt(match[1]), field);
}

function parseRateScaled(value: string | undefined, field: string): bigint {
  if (typeof value !== "string") {
    throw inputInvalid(`${field} must be a decimal string`);
  }
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) {
    throw inputInvalid(`${field} must be a decimal rate with at most 6 fractional digits`);
  }
  const fraction = (match[2] ?? "").padEnd(RATE_SCALE_DIGITS, "0");
  const scaled = BigInt(match[1]) * RATE_SCALE + BigInt(fraction);
  if (scaled > HUNDRED * RATE_SCALE) {
    throw inputInvalid(`${field} must be between 0 and 100`);
  }
  return scaled;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator === ZERO) return ZERO;
  return (numerator + denominator - ONE) / denominator;
}

function compareOrdinal(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Alokasi proporsional deterministik (floor + largest remainder, tie-break ordinal).
 * Menjamin total alokasi === totalAmount dan setiap porsi <= basis masing-masing.
 */
function allocateProportionally<T extends { basis: bigint; tieKey: string }>(
  totalAmount: bigint,
  items: readonly T[]
): bigint[] {
  const allocations = items.map(() => ZERO);
  const basisTotal = items.reduce((sum, item) => sum + item.basis, ZERO);
  if (totalAmount === ZERO || basisTotal === ZERO) {
    return allocations;
  }

  const remainders: Array<{ index: number; remainder: bigint; tieKey: string }> = [];
  let assigned = ZERO;
  items.forEach((item, index) => {
    if (item.basis === ZERO) return;
    const weighted = totalAmount * item.basis;
    const share = weighted / basisTotal;
    allocations[index] = share;
    assigned += share;
    remainders.push({
      index,
      remainder: weighted % basisTotal,
      tieKey: item.tieKey,
    });
  });

  remainders.sort((left, right) => {
    if (left.remainder !== right.remainder) {
      return left.remainder > right.remainder ? -1 : 1;
    }
    return compareOrdinal(left.tieKey, right.tieKey);
  });

  let residual = totalAmount - assigned;
  for (let cursor = 0; residual > ZERO; cursor += 1) {
    allocations[remainders[cursor % remainders.length].index] += ONE;
    residual -= ONE;
  }
  return allocations;
}

function computeOfferTotals(
  benefit: MultiBranchOfferBenefitInput | null,
  groupSubtotal: bigint,
  groupShippingBeforeSubsidy: bigint
): { totalGoodsDiscount: bigint; totalShippingSubsidy: bigint } {
  if (!benefit) {
    return { totalGoodsDiscount: ZERO, totalShippingSubsidy: ZERO };
  }
  if (benefit.kind === "fixed_goods") {
    const amount = parseWholeMoney(benefit.amount, "offerBenefit.amount");
    if (amount <= ZERO) throw inputInvalid("offerBenefit.amount must be positive");
    return {
      totalGoodsDiscount: amount < groupSubtotal ? amount : groupSubtotal,
      totalShippingSubsidy: ZERO,
    };
  }
  if (benefit.kind === "percentage_goods") {
    const rateScaled = parseRateScaled(benefit.rate, "offerBenefit.rate");
    if (rateScaled <= ZERO) throw inputInvalid("offerBenefit.rate must be positive");
    const raw = (groupSubtotal * rateScaled) / (HUNDRED * RATE_SCALE);
    let discount = raw < groupSubtotal ? raw : groupSubtotal;
    if (benefit.capAmount !== undefined && benefit.capAmount !== null) {
      const cap = parseWholeMoney(benefit.capAmount, "offerBenefit.capAmount");
      if (cap <= ZERO) throw inputInvalid("offerBenefit.capAmount must be positive");
      if (cap < discount) discount = cap;
    }
    return { totalGoodsDiscount: discount, totalShippingSubsidy: ZERO };
  }
  if (benefit.kind === "shipping") {
    const cap = parseWholeMoney(benefit.capAmount ?? undefined, "offerBenefit.capAmount");
    if (cap <= ZERO) throw inputInvalid("offerBenefit.capAmount must be positive");
    return {
      totalGoodsDiscount: ZERO,
      totalShippingSubsidy:
        cap < groupShippingBeforeSubsidy ? cap : groupShippingBeforeSubsidy,
    };
  }
  throw inputInvalid("offerBenefit.kind is unsupported");
}

function rebuildBranchSnapshot(
  baseline: PricingSnapshot,
  lineGoodsDiscounts: readonly bigint[],
  branchShippingSubsidy: bigint
): PricingSnapshot {
  const lines: PricingSnapshotLine[] = baseline.lines.map((line, index) => {
    const effectiveLineAmount = BigInt(line.netLineAmount);
    const goodsDiscountAmount = lineGoodsDiscounts[index];
    return {
      ...line,
      goodsDiscountAmount: goodsDiscountAmount.toString(),
      netLineAmount: boundMoney(
        effectiveLineAmount - goodsDiscountAmount,
        `lines[${index}].netLineAmount`
      ).toString(),
    };
  });

  const subtotal = BigInt(baseline.subtotal);
  const goodsDiscount = lineGoodsDiscounts.reduce((sum, d) => sum + d, ZERO);
  const netGoods = boundMoney(subtotal - goodsDiscount, "netGoods");
  const rateScaled = parseRateScaled(baseline.ppnRatePercent, "ppnRatePercent");
  const ppnAmount = boundMoney(
    ceilDiv(netGoods * rateScaled, HUNDRED * RATE_SCALE),
    "ppnAmount"
  );
  const shippingBeforeSubsidy = BigInt(baseline.shippingBeforeSubsidy);
  const shippingCost = boundMoney(
    shippingBeforeSubsidy - branchShippingSubsidy,
    "shippingCost"
  );
  const total = boundMoney(netGoods + ppnAmount + shippingCost, "total");
  const isTaxContract =
    baseline.providerContractVersion === PROVIDER_TAX_CONTRACT_VERSION;

  const basePayload = {
    pricingContractVersion: baseline.pricingContractVersion,
    pricingEngineVersion: baseline.pricingEngineVersion,
    currency: baseline.currency,
    fulfillmentMethod: baseline.fulfillmentMethod,
    sourceGoodsSubtotal: baseline.sourceGoodsSubtotal,
    markdownTotal: baseline.markdownTotal,
    subtotal: baseline.subtotal,
    goodsDiscount: goodsDiscount.toString(),
    netGoods: netGoods.toString(),
    shippingBeforeSubsidy: baseline.shippingBeforeSubsidy,
    shippingSubsidy: branchShippingSubsidy.toString(),
    shippingCost: shippingCost.toString(),
    merchantFunding: branchShippingSubsidy.toString(),
    serviceFee: "0",
    taxableBase: netGoods.toString(),
    ppnRatePercent: baseline.ppnRatePercent,
    ppnAmount: ppnAmount.toString(),
    total: total.toString(),
    expectedProviderPayable: boundMoney(
      netGoods + (isTaxContract ? ppnAmount : ZERO) + shippingCost,
      "expectedProviderPayable"
    ).toString(),
    providerQuotedShippingCost: baseline.providerQuotedShippingCost,
    providerBilledShippingCost: baseline.providerBilledShippingCost,
  };

  if (!isTaxContract) {
    return decodePricingSnapshot({
      ...basePayload,
      providerContractVersion: PROVIDER_CONTRACT_VERSION,
      lines: lines as PricingSnapshotLinePayloadV2[],
    });
  }

  const taxAllocation = allocateProviderTax({
    lines: lines.map((l) => ({
      variantId: l.variantId,
      netLineAmount: l.netLineAmount,
    })),
    ppnRatePercent: baseline.ppnRatePercent,
    ppnAmount: ppnAmount.toString(),
  });
  const taxByVariant = new Map(
    taxAllocation.map((entry) => [entry.variantId, entry.providerTaxAmount] as const)
  );
  const pricedLines: PricingSnapshotLinePayloadV3[] = lines.map((line) => ({
    ...line,
    providerTaxAmount: taxByVariant.get(line.variantId) ?? "0",
  }));

  return decodePricingSnapshot({
    ...basePayload,
    providerContractVersion: PROVIDER_TAX_CONTRACT_VERSION,
    providerTax: baseline.providerTax,
    lines: pricedLines,
  });
}

/**
 * Menghitung pricing gabungan lintas cabang dengan alokasi diskon barang dan
 * subsidi ongkir proporsional (Rupiah utuh integer, zero drift).
 */
export function calculateMultiBranchPricing(input: {
  branches: readonly BranchPricingInput[];
  ppnRatePercent: string;
  providerTax: ValidatedProviderTax | null;
  offerBenefit: MultiBranchOfferBenefitInput | null;
  /**
   * Opsional daftar `${branchId}\u0000${variantId}` yang memenuhi syarat target
   * promo barang (Fase 6). Bila disediakan, diskon dihitung dari subtotal target
   * dan hanya dialokasikan ke baris tersebut; tidak diizinkan pada shipping.
   */
  eligibleLineKeys?: ReadonlySet<string> | readonly string[];
}): MultiBranchPricingResult {
  if (!Array.isArray(input.branches) || input.branches.length === 0) {
    throw inputInvalid("branches must contain at least one branch");
  }
  if (input.offerBenefit?.kind === "shipping" && input.eligibleLineKeys !== undefined) {
    throw inputInvalid("eligibleLineKeys is not supported for shipping subsidy");
  }

  const seenBranches = new Set<string>();
  const baselines = input.branches.map((branch, index) => {
    if (typeof branch.branchId !== "string" || branch.branchId.trim().length === 0) {
      throw inputInvalid(`branches[${index}].branchId must be a non-empty string`);
    }
    if (seenBranches.has(branch.branchId)) {
      throw inputInvalid(`branches[${index}].branchId duplicates another branch`);
    }
    seenBranches.add(branch.branchId);
    const snapshot = buildPricingSnapshot({
      fulfillmentMethod: branch.fulfillmentMethod,
      ppnRatePercent: input.ppnRatePercent,
      lines: branch.lines,
      shippingBeforeSubsidy: branch.shippingBeforeSubsidy,
      providerQuotedShippingCost: branch.providerQuotedShippingCost ?? null,
      providerTax: input.providerTax,
    });
    return { branchId: branch.branchId, snapshot };
  });

  const groupSubtotal = baselines.reduce(
    (sum, b) => boundMoney(sum + BigInt(b.snapshot.subtotal), "group.subtotal"),
    ZERO
  );
  const groupShippingBeforeSubsidy = baselines.reduce(
    (sum, b) =>
      boundMoney(
        sum + BigInt(b.snapshot.shippingBeforeSubsidy),
        "group.shippingBeforeSubsidy"
      ),
    ZERO
  );

  const eligibleKeySet =
    input.eligibleLineKeys === undefined
      ? null
      : input.eligibleLineKeys instanceof Set
        ? input.eligibleLineKeys
        : new Set(input.eligibleLineKeys);

  let eligibleGoodsSubtotal = ZERO;
  // Alokasi diskon barang ke baris eligible di seluruh cabang secara proporsional.
  const flatLines: Array<{
    branchIndex: number;
    lineIndex: number;
    basis: bigint;
    tieKey: string;
  }> = [];
  baselines.forEach((b, branchIndex) => {
    b.snapshot.lines.forEach((line, lineIndex) => {
      const tieKey = `${b.branchId}\u0000${line.variantId}`;
      const isEligible = eligibleKeySet === null || eligibleKeySet.has(tieKey);
      const basis = isEligible ? BigInt(line.netLineAmount) : ZERO;
      if (isEligible) {
        eligibleGoodsSubtotal = boundMoney(
          eligibleGoodsSubtotal + basis,
          "group.eligibleGoodsSubtotal"
        );
      }
      flatLines.push({
        branchIndex,
        lineIndex,
        basis,
        tieKey,
      });
    });
  });

  const { totalGoodsDiscount, totalShippingSubsidy } = computeOfferTotals(
    input.offerBenefit,
    eligibleKeySet === null ? groupSubtotal : eligibleGoodsSubtotal,
    groupShippingBeforeSubsidy
  );

  const flatGoodsDiscounts = allocateProportionally(totalGoodsDiscount, flatLines);
  const branchLineDiscounts: bigint[][] = baselines.map((b) =>
    b.snapshot.lines.map(() => ZERO)
  );
  flatLines.forEach((entry, idx) => {
    branchLineDiscounts[entry.branchIndex][entry.lineIndex] = flatGoodsDiscounts[idx];
  });

  // Alokasi subsidi ongkir ke cabang Delivery (Pickup otomatis 0 karena basis 0).
  const branchShippingSubsidies = allocateProportionally(
    totalShippingSubsidy,
    baselines.map((b) => ({
      basis: BigInt(b.snapshot.shippingBeforeSubsidy),
      tieKey: b.branchId,
    }))
  );

  const pricedBranches = baselines.map((b, index) => ({
    branchId: b.branchId,
    snapshot: rebuildBranchSnapshot(
      b.snapshot,
      branchLineDiscounts[index],
      branchShippingSubsidies[index]
    ),
  }));

  const groupNetGoods = boundMoney(
    groupSubtotal - totalGoodsDiscount,
    "group.netGoods"
  );
  const groupShippingCost = boundMoney(
    groupShippingBeforeSubsidy - totalShippingSubsidy,
    "group.shippingCost"
  );
  const groupPpnAmount = pricedBranches.reduce(
    (sum, b) => boundMoney(sum + BigInt(b.snapshot.ppnAmount), "group.ppnAmount"),
    ZERO
  );
  const groupTotal = boundMoney(
    groupNetGoods + groupPpnAmount + groupShippingCost,
    "group.total"
  );

  return {
    group: {
      subtotal: groupSubtotal.toString(),
      goodsDiscount: totalGoodsDiscount.toString(),
      netGoods: groupNetGoods.toString(),
      shippingBeforeSubsidy: groupShippingBeforeSubsidy.toString(),
      shippingSubsidy: totalShippingSubsidy.toString(),
      shippingCost: groupShippingCost.toString(),
      ppnRatePercent: baselines[0].snapshot.ppnRatePercent,
      ppnAmount: groupPpnAmount.toString(),
      total: groupTotal.toString(),
    },
    branches: pricedBranches,
  };
}
