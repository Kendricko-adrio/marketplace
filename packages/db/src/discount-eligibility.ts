/**
 * Seam L — eligibility Offer publik goods (ticket 07/10, spec §5.1).
 *
 * Pure: tanpa DB/HTTP/config, tanpa mutasi usage. Fungsi ini menjawab "boleh
 * dipakai sekarang?" beserta reason aman dan nominal benefit yang AKAN
 * direservasi (sudah di-clip ke subtotal setelah Markdown). Keputusan kapasitas
 * final tetap diulang di transaksi place-order di bawah lock Offer; hasil di
 * sini hanya untuk picker/preview dan tidak pernah menjadi reservation.
 *
 * Urutan pemeriksaan mengikuti spec §5.1: state/activation, versi/kelengkapan
 * revision, waktu (start inklusif, end eksklusif), minimum belanja, verified
 * email, benefit positif, lalu kapasitas global/per-akun. Reason tidak
 * membocorkan kode/Offer lain.
 *
 * Dua bentuk benefit version1 memakai matriks yang SAMA (fixed_goods nominal,
 * percentage_goods rate + cap opsional). Perhitungan nominal memakai helper
 * exact dari `discount-pricing` supaya eligibility dan snapshot tidak pernah
 * berbeda rumus.
 */
import {
  goodsBenefitAmount,
  shippingSubsidyAmount,
  tryParseOfferBenefit,
} from "./discount-pricing";

export const OFFER_ELIGIBILITY_REASONS = [
  "INPUT_INVALID",
  "OFFER_UNAVAILABLE",
  "WINDOW_CLOSED",
  "TARGET_NOT_MATCHED",
  "MINIMUM_NOT_MET",
  "EMAIL_VERIFICATION_REQUIRED",
  "BENEFIT_UNAVAILABLE",
  "FULFILLMENT_NOT_ELIGIBLE",
  "CAPACITY_UNAVAILABLE",
] as const;

export type OfferEligibilityReason = (typeof OFFER_ELIGIBILITY_REASONS)[number];

export interface OfferEligibilityUsage {
  reservedCount: number;
  consumedCount: number;
  reservedAmount: string | number;
  consumedAmount: string | number;
}

export interface OfferEligibilityBenefit {
  kind: string;
  paramsVersion: number;
  /** `fixed_goods` — nominal positif Rupiah utuh. */
  fixedAmount?: string | number | null;
  /** `percentage_goods` — rate >0..100 maksimal6 digit pecahan. */
  rate?: string | number | null;
  /** `percentage_goods` — cap Rupiah utuh positif, NULL/absen = tanpa cap. */
  capAmount?: string | number | null;
}

export interface OfferEligibilityInput {
  /** Server clock; never from the browser payload. */
  now: Date;
  verifiedEmail: boolean;
  /** Subtotal setelah Markdown (sebelum kupon), decimal string/number exact. */
  subtotalAfterMarkdown: string | number;
  /**
   * Metode fulfillment context ini. Default pickup supaya pemanggil lama tidak
   * berubah perilaku; benefit shipping hanya eligible untuk delivery.
   */
  fulfillmentMethod?: "pickup" | "delivery";
  /** Ongkir customer SEBELUM subsidi; wajib positif untuk benefit shipping. */
  shippingBeforeSubsidy?: string | number;
  /**
   * Jalur aktivasi request ini. Default `public` supaya pemanggil lama tidak
   * berubah perilaku; `manual` hanya membuka Offer `manual_only` ketika kode
   * yang dikirim sudah resolve ke Offer tersebut DAN masih aktif
   * (`manualCodeAccepted`). Tidak ada engine/counter kedua: seluruh pemeriksaan
   * waktu/minimum/identitas/kapasitas di bawah tetap satu implementasi.
   */
  channel?: "public" | "manual";
  /** Khusus channel manual: literal canonical resolve ke Offer ini & aktif. */
  manualCodeAccepted?: boolean;
  /**
   * Hasil evaluasi target barang server (Fase 6). Wajib diisi bila
   * `offer.goodsTargetRestricted === true`; bila absen, evaluator fail-closed.
   */
  targetEvaluation?: {
    hasMatch: boolean;
    targetSubtotal: string | number;
  } | null;
  offer: {
    activationKind: string;
    state: string;
    /** Revision pointer ada dan sudah published (bukan draft). */
    revisionPublished: boolean;
    startAt: Date | null;
    endAt: Date | null;
    minSubtotal: string | number;
    quotaCount: number | null;
    budgetAmount: string | number | null;
    perClientLimit: number;
    benefit: OfferEligibilityBenefit | null;
    /** True bila revisi memiliki target brand/produk terbatas. */
    goodsTargetRestricted?: boolean;
    /** True bila data target revisi korup/versi tidak dikenal (fail-closed). */
    goodsTargetInvalid?: boolean;
    usage: OfferEligibilityUsage;
    /** Null = belum pernah memakai Offer ini (nol). */
    clientUsage: OfferEligibilityUsage | null;
  };
}

export interface OfferEligibilityResult {
  eligible: boolean;
  reason: OfferEligibilityReason | null;
  /**
   * Nominal benefit aktual yang akan direservasi (min(fixed, subtotal)),
   * decimal string Rupiah utuh; null ketika tidak eligible.
   */
  benefitAmount: string | null;
}

const ZERO = BigInt(0);
const MAX_COUNT = 2147483647;
const MAX_MONEY = BigInt("9999999999999");

/** Pesan aman untuk customer; tidak mendiscovery kode/Offer lain. */
export function describeOfferEligibilityReason(
  reason: OfferEligibilityReason | null
): string {
  switch (reason) {
    case "OFFER_UNAVAILABLE":
      return "Promo ini sedang tidak tersedia.";
    case "WINDOW_CLOSED":
      return "Promo ini di luar periode berlaku.";
    case "TARGET_NOT_MATCHED":
      return "Promo ini tidak berlaku untuk produk yang dipilih.";
    case "MINIMUM_NOT_MET":
      return "Minimum belanja untuk promo ini belum terpenuhi.";
    case "EMAIL_VERIFICATION_REQUIRED":
      return "Verifikasi email akun Anda untuk memakai promo ini.";
    case "BENEFIT_UNAVAILABLE":
      return "Promo ini tidak dapat dipakai saat ini.";
    case "FULFILLMENT_NOT_ELIGIBLE":
      return "Promo ongkir hanya berlaku untuk pengiriman dengan ongkir.";
    case "CAPACITY_UNAVAILABLE":
      return "Kuota promo ini sudah habis.";
    case "INPUT_INVALID":
    default:
      return "Promo ini tidak dapat diverifikasi.";
  }
}

export function evaluateOfferEligibility(
  input: OfferEligibilityInput
): OfferEligibilityResult {
  const ineligible = (reason: OfferEligibilityReason): OfferEligibilityResult => ({
    eligible: false,
    reason,
    benefitAmount: null,
  });

  if (!input || typeof input !== "object" || !(input.now instanceof Date) ||
      !Number.isFinite(input.now.getTime())) {
    return ineligible("INPUT_INVALID");
  }
  const subtotal = parseMoney(input.subtotalAfterMarkdown);
  const minSubtotal = parseMoney(input.offer?.minSubtotal);
  if (subtotal === null || minSubtotal === null) return ineligible("INPUT_INVALID");

  const channel = input.channel ?? "public";
  if (channel !== "public" && channel !== "manual") {
    return ineligible("INPUT_INVALID");
  }

  // 1. Discovery/activation: jalur publik hanya untuk Offer publik; jalur manual
  // hanya untuk Offer manual_only yang kodenya sudah resolve & aktif. Unknown,
  // nonaktif, arsip, dan kode milik Offer lain menghasilkan reason aman yang
  // SAMA — tidak ada code discovery lewat pesan berbeda.
  const activationOk =
    channel === "manual"
      ? input.offer.activationKind === "manual_only" &&
        input.manualCodeAccepted === true
      : input.offer.activationKind === "public";
  if (!activationOk || input.offer.state !== "enabled" ||
      input.offer.revisionPublished !== true) {
    return ineligible("OFFER_UNAVAILABLE");
  }

  // 2. Waktu server: start inklusif, end eksklusif. Batas null = tanpa batas.
  if (input.offer.startAt != null && input.now.getTime() < input.offer.startAt.getTime()) {
    return ineligible("WINDOW_CLOSED");
  }
  if (input.offer.endAt != null && input.now.getTime() >= input.offer.endAt.getTime()) {
    return ineligible("WINDOW_CLOSED");
  }

  // 2b. Target barang terbatas (Fase 6): target korup, restricted tanpa fakta
  // target server, atau kombinasi shipping + target terbatas selalu fail-closed.
  if (input.offer.goodsTargetInvalid === true) {
    return ineligible("BENEFIT_UNAVAILABLE");
  }
  const restrictedTarget = input.offer.goodsTargetRestricted === true;
  if (restrictedTarget && input.offer.benefit?.kind === "shipping") {
    return ineligible("BENEFIT_UNAVAILABLE");
  }
  let goodsBasisSubtotal = subtotal;
  if (restrictedTarget) {
    if (!input.targetEvaluation) {
      return ineligible("BENEFIT_UNAVAILABLE");
    }
    if (input.targetEvaluation.hasMatch !== true) {
      return ineligible("TARGET_NOT_MATCHED");
    }
    const targetSubtotal = parseMoney(input.targetEvaluation.targetSubtotal);
    if (targetSubtotal === null) return ineligible("INPUT_INVALID");
    goodsBasisSubtotal = targetSubtotal;
  }

  // 3. Minimum belanja memakai subtotal target (untuk promo barang terbatas)
  // atau subtotal seluruh keranjang setelah Markdown (untuk semua produk/ongkir).
  const minCheckSubtotal =
    input.offer.benefit?.kind === "shipping" ? subtotal : goodsBasisSubtotal;
  if (minCheckSubtotal < minSubtotal) return ineligible("MINIMUM_NOT_MET");

  // 4. Verified email akun wajib untuk Offer; contactEmail order bukan pengganti.
  if (input.verifiedEmail !== true) return ineligible("EMAIL_VERIFICATION_REQUIRED");

  // 5. Benefit harus bentuk goods version1 yang dikenal dan nominalnya positif.
  // Bentuk/kind/versi/precision tak didukung ditolak (BENEFIT_UNAVAILABLE), bukan
  // di-default ke fixed goods atau dibulatkan diam-diam.
  const benefit = input.offer.benefit;
  if (!benefit || typeof benefit !== "object") {
    return ineligible("BENEFIT_UNAVAILABLE");
  }
  const parsedBenefit = tryParseOfferBenefit({
    kind: benefit.kind,
    paramsVersion: benefit.paramsVersion,
    ...(benefit.kind === "fixed_goods"
      ? { fixedAmount: benefit.fixedAmount ?? null }
      : benefit.kind === "shipping"
        ? { capAmount: benefit.capAmount ?? null }
        : {
            rate: benefit.rate ?? null,
            // Kolom DB `cap_amount` yang NULL berarti memang tanpa cap; bentuk
            // lain tetap ditolak oleh parser bersama.
            capAmount: benefit.capAmount ?? null,
          }),
  });
  if (!parsedBenefit) return ineligible("BENEFIT_UNAVAILABLE");

  // 6. Nominal aktual sekali per order:
  // - goods: fixed di-clip ke subtotal; percentage floor dari subtotal setelah
  //   Markdown lalu di-clip ke subtotal dan cap.
  // - shipping: hanya delivery dengan ongkir valid positif; S=min(ongkir,cap),
  //   sisa ongkir hangus. Pickup/ongkir0 disabled dengan alasan eksplisit.
  // Benefit yang menjadi 0 (mis. subtotal50 rate1%) tidak pernah dipakai.
  let benefitAmount: bigint;
  if (parsedBenefit.kind === "shipping") {
    const fulfillmentMethod = input.fulfillmentMethod ?? "pickup";
    const shipping = parseMoney(input.shippingBeforeSubsidy ?? "0");
    if (fulfillmentMethod !== "delivery" || shipping === null || shipping <= ZERO) {
      return ineligible("FULFILLMENT_NOT_ELIGIBLE");
    }
    try {
      benefitAmount = shippingSubsidyAmount(parsedBenefit, {
        fulfillmentMethod,
        shippingBeforeSubsidy: shipping.toString(),
      });
    } catch {
      return ineligible("BENEFIT_UNAVAILABLE");
    }
  } else {
    benefitAmount = goodsBenefitAmount(parsedBenefit, goodsBasisSubtotal);
  }
  if (benefitAmount <= ZERO) return ineligible("BENEFIT_UNAVAILABLE");

  // 7. Jatah akun: reserved + consumed + 1 tidak boleh melebihi limit.
  // Released TIDAK dihitung (kapasitasnya sudah dikembalikan), tetapi baris
  // redemption-nya tetap retained sebagai histori.
  const perClientLimit = input.offer.perClientLimit;
  if (!Number.isSafeInteger(perClientLimit) || perClientLimit < 1 ||
      perClientLimit > MAX_COUNT) {
    return ineligible("INPUT_INVALID");
  }
  const clientCount = countOf(input.offer.clientUsage);
  if (clientCount === null) return ineligible("INPUT_INVALID");
  if (clientCount + 1 > perClientLimit) return ineligible("CAPACITY_UNAVAILABLE");

  // 8. Kuota global dan budget (pakai nominal aktual, bukan nominal mentah):
  // sisa budget yang lebih kecil dari benefit aktual menolak seluruh pemakaian,
  // bukan memperkecil diskon diam-diam.
  const usage = usageOf(input.offer.usage);
  if (usage === null) return ineligible("INPUT_INVALID");
  if (input.offer.quotaCount != null) {
    if (!Number.isSafeInteger(input.offer.quotaCount) || input.offer.quotaCount < 1 ||
        input.offer.quotaCount > MAX_COUNT) {
      return ineligible("INPUT_INVALID");
    }
    if (usage.count + 1 > input.offer.quotaCount) return ineligible("CAPACITY_UNAVAILABLE");
  }
  if (input.offer.budgetAmount != null) {
    const budget = parseMoney(input.offer.budgetAmount);
    if (budget === null || budget < ZERO) return ineligible("INPUT_INVALID");
    if (usage.amount + benefitAmount > budget) return ineligible("CAPACITY_UNAVAILABLE");
  }

  return { eligible: true, reason: null, benefitAmount: benefitAmount.toString() };
}

interface UsageTotals {
  count: number;
  amount: bigint;
}

/** Counts reserved+consumed; null when a counter is not a valid bounds value. */
function countOf(usage: OfferEligibilityUsage | null): number | null {
  if (usage == null) return 0;
  const reserved = usage.reservedCount;
  const consumed = usage.consumedCount;
  if (!Number.isSafeInteger(reserved) || !Number.isSafeInteger(consumed) ||
      reserved < 0 || consumed < 0 || reserved > MAX_COUNT || consumed > MAX_COUNT ||
      reserved + consumed > MAX_COUNT) {
    return null;
  }
  return reserved + consumed;
}

function usageOf(usage: OfferEligibilityUsage): UsageTotals | null {
  const count = countOf(usage);
  if (count === null) return null;
  const reserved = parseMoney(usage.reservedAmount);
  const consumed = parseMoney(usage.consumedAmount);
  if (reserved === null || consumed === null) return null;
  const amount = reserved + consumed;
  if (amount > MAX_MONEY) return null;
  return { count, amount };
}

/**
 * Menghitung kekurangan minimum belanja secara exact (minSubtotal - relevantSubtotal).
 * Mengembalikan null bila sudah terpenuhi atau input tidak valid.
 */
export function computeMinimumShortfall(
  minSubtotal: string | number,
  relevantSubtotal: string | number
): string | null {
  const min = parseMoney(minSubtotal);
  const current = parseMoney(relevantSubtotal);
  if (min === null || current === null || current >= min) return null;
  return (min - current).toString();
}

/**
 * Exact non-negative whole-Rupiah. Accepts the DB scale2 form ("25000.00") and
 * plain integers; a non-zero fraction, sign, exponent or separator is invalid.
 */
export function parseMoney(value: unknown): bigint | null {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    const amount = BigInt(value);
    return amount <= MAX_MONEY ? amount : null;
  }
  if (typeof value !== "string") return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return null;
  if (match[2] !== undefined && !/^0+$/.test(match[2])) return null;
  const amount = BigInt(match[1]);
  return amount <= MAX_MONEY ? amount : null;
}
