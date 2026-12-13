/**
 * Domain target barang untuk promo potongan goods (Fase 6).
 *
 * Pure & browser-safe: tanpa DB, HTTP, atau API khusus Node.
 * Satu kontrak tunggal `GoodsTarget` dipakai oleh draft admin, revisi published,
 * simulasi, discovery/ranking store, preview, dan transaksi reservasi place-order.
 *
 * Prinsip fail-closed:
 * - Revisi legacy `schemaVersion = 1` dengan `goodsTarget = null` atau `{ version: 1, mode: "all" }`
 *   diakui eksplisit sebagai `all`.
 * - Target kosong pada mode terbatas, field campuran, versi tidak dikenal, atau JSON rusak
 *   TIDAK pernah jatuh balik ke `all`.
 */

export type GoodsTarget =
  | { mode: "all" }
  | { mode: "brands"; brandIds: string[] }
  | { mode: "products"; productIds: string[] };

export interface GoodsTargetLabelEntry {
  id: string;
  name: string;
}

export type RevisionGoodsTarget =
  | { version: 1; mode: "all" }
  | { version: 1; mode: "brands"; brandIds: string[]; labels: GoodsTargetLabelEntry[] }
  | { version: 1; mode: "products"; productIds: string[]; labels: GoodsTargetLabelEntry[] };

export interface TargetLine {
  /** Identitas unik baris checkout (menyertakan cabang pada multi-cabang). */
  lineKey: string;
  variantId: string;
  productId: string;
  brandId: string | null;
  /** Nilai baris setelah Markdown (effectiveUnitPrice × quantity), whole Rupiah exact. */
  effectiveLineAmount: string | number;
}

export interface TargetResult {
  mode: GoodsTarget["mode"];
  restricted: boolean;
  hasMatch: boolean;
  matchedLineKeys: string[];
  matchedVariantIds: string[];
  /** Jumlah nilai baris yang cocok (whole Rupiah decimal string). */
  targetSubtotal: string;
}

export type NormalizeGoodsTargetResult =
  | { ok: true; target: GoodsTarget }
  | { ok: false; path: string; message: string };

export type ParseRevisionGoodsTargetResult =
  | { valid: true; target: GoodsTarget; labels: GoodsTargetLabelEntry[] }
  | { valid: false; reason: string };

export const ALL_GOODS_TARGET: GoodsTarget = { mode: "all" };

const TARGET_ENTITY_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const ZERO = BigInt(0);
const MAX_MONEY = BigInt("9999999999999");

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function compareLex(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function isValidTargetEntityId(value: unknown): value is string {
  return typeof value === "string" && TARGET_ENTITY_ID_PATTERN.test(value);
}

function parseExactMoney(value: string | number): bigint {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("Target line effectiveLineAmount must be a non-negative integer Rupiah amount");
    }
    const amount = BigInt(value);
    if (amount > MAX_MONEY) {
      throw new Error("Target line effectiveLineAmount exceeds Rupiah bound");
    }
    return amount;
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || (match[2] !== undefined && !/^0+$/.test(match[2]))) {
    throw new Error("Target line effectiveLineAmount must be a whole Rupiah decimal string");
  }
  const amount = BigInt(match[1]);
  if (amount > MAX_MONEY) {
    throw new Error("Target line effectiveLineAmount exceeds Rupiah bound");
  }
  return amount;
}

/**
 * Validasi dan normalisasi `GoodsTarget`: dedupe + urutan stabil.
 * Menolak mode asing, campuran `brandIds` + `productIds`, field asing, dan ID tidak sah.
 */
export function normalizeGoodsTarget(
  input: unknown,
  options?: { allowEmptySelection?: boolean }
): NormalizeGoodsTargetResult {
  const allowEmptySelection = options?.allowEmptySelection === true;
  if (!isPlainObject(input)) {
    return { ok: false, path: "goodsTarget", message: "Target produk tidak valid" };
  }
  const mode = input.mode;
  if (mode === "all") {
    for (const key of Object.keys(input)) {
      if (key !== "mode") {
        return { ok: false, path: `goodsTarget.${key}`, message: "Field target tidak didukung untuk mode semua produk" };
      }
    }
    return { ok: true, target: { mode: "all" } };
  }
  if (mode === "brands") {
    for (const key of Object.keys(input)) {
      if (key !== "mode" && key !== "brandIds") {
        return { ok: false, path: `goodsTarget.${key}`, message: "Field target tidak didukung untuk mode brand tertentu" };
      }
    }
    if (!Array.isArray(input.brandIds)) {
      return { ok: false, path: "goodsTarget.brandIds", message: "Daftar brand tidak valid" };
    }
    const unique = new Set<string>();
    for (let index = 0; index < input.brandIds.length; index += 1) {
      const id = input.brandIds[index];
      if (!isValidTargetEntityId(id)) {
        return { ok: false, path: `goodsTarget.brandIds.${index}`, message: "Identitas brand tidak valid" };
      }
      unique.add(id);
    }
    const brandIds = Array.from(unique).sort(compareLex);
    if (!allowEmptySelection && brandIds.length === 0) {
      return { ok: false, path: "goodsTarget.brandIds", message: "Pilih minimal satu brand." };
    }
    return { ok: true, target: { mode: "brands", brandIds } };
  }
  if (mode === "products") {
    for (const key of Object.keys(input)) {
      if (key !== "mode" && key !== "productIds") {
        return { ok: false, path: `goodsTarget.${key}`, message: "Field target tidak didukung untuk mode produk tertentu" };
      }
    }
    if (!Array.isArray(input.productIds)) {
      return { ok: false, path: "goodsTarget.productIds", message: "Daftar produk tidak valid" };
    }
    const unique = new Set<string>();
    for (let index = 0; index < input.productIds.length; index += 1) {
      const id = input.productIds[index];
      if (!isValidTargetEntityId(id)) {
        return { ok: false, path: `goodsTarget.productIds.${index}`, message: "Identitas produk tidak valid" };
      }
      unique.add(id);
    }
    const productIds = Array.from(unique).sort(compareLex);
    if (!allowEmptySelection && productIds.length === 0) {
      return { ok: false, path: "goodsTarget.productIds", message: "Pilih minimal satu produk." };
    }
    return { ok: true, target: { mode: "products", productIds } };
  }
  return { ok: false, path: "goodsTarget.mode", message: "Pilih mode target produk yang valid" };
}

/**
 * Evaluasi baris checkout terhadap `GoodsTarget` menggunakan fakta katalog server.
 * Fail-closed bila target kosong/tidak sah pada mode terbatas.
 */
export function resolveGoodsTarget(
  target: GoodsTarget,
  lines: readonly TargetLine[]
): TargetResult {
  const normalized = normalizeGoodsTarget(target, { allowEmptySelection: false });
  if (!normalized.ok) {
    const mode =
      isPlainObject(target) && (target.mode === "brands" || target.mode === "products")
        ? target.mode
        : "all";
    return {
      mode,
      restricted: true,
      hasMatch: false,
      matchedLineKeys: [],
      matchedVariantIds: [],
      targetSubtotal: "0",
    };
  }

  const validTarget = normalized.target;
  const idSet =
    validTarget.mode === "brands"
      ? new Set(validTarget.brandIds)
      : validTarget.mode === "products"
        ? new Set(validTarget.productIds)
        : null;

  const matchedLineKeys: string[] = [];
  const matchedVariantIdSet = new Set<string>();
  let subtotal = ZERO;

  for (const line of lines) {
    const lineAmount = parseExactMoney(line.effectiveLineAmount);
    let matches = false;
    if (validTarget.mode === "all") {
      matches = true;
    } else if (validTarget.mode === "brands") {
      matches = line.brandId !== null && idSet!.has(line.brandId);
    } else {
      matches = idSet!.has(line.productId);
    }
    if (matches) {
      matchedLineKeys.push(line.lineKey);
      matchedVariantIdSet.add(line.variantId);
      subtotal += lineAmount;
    }
  }

  return {
    mode: validTarget.mode,
    restricted: validTarget.mode !== "all",
    hasMatch: matchedLineKeys.length > 0,
    matchedLineKeys,
    matchedVariantIds: Array.from(matchedVariantIdSet),
    targetSubtotal: subtotal.toString(),
  };
}

function normalizeLabels(
  raw: unknown,
  allowedIds: ReadonlySet<string>
): GoodsTargetLabelEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const byId = new Map<string, string>();
  for (const entry of raw) {
    if (!isPlainObject(entry)) return null;
    const keys = Object.keys(entry);
    if (keys.length !== 2 || !Object.hasOwn(entry, "id") || !Object.hasOwn(entry, "name")) {
      return null;
    }
    if (!isValidTargetEntityId(entry.id) || typeof entry.name !== "string") return null;
    const name = entry.name.trim();
    if (name.length === 0 || name.length > 200) return null;
    if (allowedIds.has(entry.id)) {
      byId.set(entry.id, name);
    }
  }
  return Array.from(byId.entries())
    .sort(([left], [right]) => compareLex(left, right))
    .map(([id, name]) => ({ id, name }));
}

/**
 * Membaca `goodsTarget` dari baris `discount_offer_revision` secara fail-closed.
 * - `schemaVersion = 1` dan `goodsTarget = null` → revisi legacy (`all`).
 * - `schemaVersion = 1` dan `{ version: 1, mode: "all" }` → eksplisit `all`.
 * - `schemaVersion = 2` → wajib `brands` atau `products` dengan minimal 1 ID valid.
 * - Semua bentuk lain (versi tidak dikenal, `schemaVersion = 2` dengan null/all/kosong,
 *   atau `schemaVersion = 1` membawa target terbatas) ditolak (`valid: false`).
 */
export function parseRevisionGoodsTarget(input: {
  schemaVersion: number;
  goodsTarget: unknown;
}): ParseRevisionGoodsTargetResult {
  if (input.schemaVersion === 1) {
    if (input.goodsTarget === null || input.goodsTarget === undefined) {
      return { valid: true, target: { mode: "all" }, labels: [] };
    }
    if (!isPlainObject(input.goodsTarget)) {
      return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
    }
    const keys = Object.keys(input.goodsTarget);
    if (
      keys.length === 2 &&
      input.goodsTarget.version === 1 &&
      input.goodsTarget.mode === "all"
    ) {
      return { valid: true, target: { mode: "all" }, labels: [] };
    }
    return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
  }

  if (input.schemaVersion === 2) {
    if (!isPlainObject(input.goodsTarget) || input.goodsTarget.version !== 1) {
      return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
    }
    const mode = input.goodsTarget.mode;
    if (mode === "brands") {
      for (const key of Object.keys(input.goodsTarget)) {
        if (key !== "version" && key !== "mode" && key !== "brandIds" && key !== "labels") {
          return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
        }
      }
      const normalized = normalizeGoodsTarget(
        { mode: "brands", brandIds: input.goodsTarget.brandIds },
        { allowEmptySelection: false }
      );
      if (!normalized.ok || normalized.target.mode !== "brands") {
        return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
      }
      const idSet = new Set(normalized.target.brandIds);
      const labels =
        input.goodsTarget.labels === undefined
          ? []
          : normalizeLabels(input.goodsTarget.labels, idSet);
      if (labels === null) {
        return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
      }
      return { valid: true, target: normalized.target, labels };
    }
    if (mode === "products") {
      for (const key of Object.keys(input.goodsTarget)) {
        if (key !== "version" && key !== "mode" && key !== "productIds" && key !== "labels") {
          return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
        }
      }
      const normalized = normalizeGoodsTarget(
        { mode: "products", productIds: input.goodsTarget.productIds },
        { allowEmptySelection: false }
      );
      if (!normalized.ok || normalized.target.mode !== "products") {
        return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
      }
      const idSet = new Set(normalized.target.productIds);
      const labels =
        input.goodsTarget.labels === undefined
          ? []
          : normalizeLabels(input.goodsTarget.labels, idSet);
      if (labels === null) {
        return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
      }
      return { valid: true, target: normalized.target, labels };
    }
    return { valid: false, reason: "INVALID_REVISION_GOODS_TARGET" };
  }

  return { valid: false, reason: "UNSUPPORTED_REVISION_SCHEMA_VERSION" };
}

/**
 * Membangun payload revisi published immutable + schemaVersion yang sesuai.
 */
export function buildRevisionGoodsTarget(
  target: GoodsTarget,
  labels: readonly GoodsTargetLabelEntry[] = []
): { schemaVersion: 1 | 2; goodsTarget: RevisionGoodsTarget } {
  const normalized = normalizeGoodsTarget(target, { allowEmptySelection: false });
  if (!normalized.ok) {
    throw new Error(normalized.message);
  }
  const cleanTarget = normalized.target;
  if (cleanTarget.mode === "all") {
    return {
      schemaVersion: 1,
      goodsTarget: { version: 1, mode: "all" },
    };
  }
  const idList = cleanTarget.mode === "brands" ? cleanTarget.brandIds : cleanTarget.productIds;
  const labelMap = new Map<string, string>();
  for (const entry of labels) {
    const trimmed = entry.name.trim();
    if (trimmed.length > 0) {
      labelMap.set(entry.id, trimmed.slice(0, 200));
    }
  }
  const orderedLabels: GoodsTargetLabelEntry[] = idList.map((id) => ({
    id,
    name: labelMap.get(id) ?? id,
  }));
  if (cleanTarget.mode === "brands") {
    return {
      schemaVersion: 2,
      goodsTarget: {
        version: 1,
        mode: "brands",
        brandIds: cleanTarget.brandIds,
        labels: orderedLabels,
      },
    };
  }
  return {
    schemaVersion: 2,
    goodsTarget: {
      version: 1,
      mode: "products",
      productIds: cleanTarget.productIds,
      labels: orderedLabels,
    },
  };
}

export function getGoodsTargetIds(target: GoodsTarget): string[] {
  if (target.mode === "brands") return target.brandIds;
  if (target.mode === "products") return target.productIds;
  return [];
}

export function areGoodsTargetsEqual(left: GoodsTarget, right: GoodsTarget): boolean {
  if (left.mode !== right.mode) return false;
  if (left.mode === "all") return true;
  const leftIds = getGoodsTargetIds(left);
  const rightIds = getGoodsTargetIds(right);
  if (leftIds.length !== rightIds.length) return false;
  return leftIds.every((id, index) => id === rightIds[index]);
}

export function canonicalGoodsTargetKey(target: GoodsTarget): string {
  const normalized = normalizeGoodsTarget(target, { allowEmptySelection: true });
  if (!normalized.ok) return JSON.stringify(target);
  return JSON.stringify(normalized.target);
}

/** Label ringkas target untuk kartu promo checkout & ringkasan admin. */
export function formatGoodsTargetSummary(
  target: GoodsTarget,
  labels: readonly GoodsTargetLabelEntry[] = []
): string {
  if (target.mode === "all") return "Semua produk";
  const ids = getGoodsTargetIds(target);
  const labelMap = new Map(labels.map((entry) => [entry.id, entry.name.trim()] as const));
  if (target.mode === "brands") {
    if (ids.length === 0) return "Brand tertentu";
    if (ids.length === 1) {
      const name = labelMap.get(ids[0]);
      return name ? `Khusus ${name}` : "Khusus 1 brand";
    }
    return `Khusus ${ids.length} brand`;
  }
  if (ids.length === 0) return "Produk tertentu";
  if (ids.length === 1) {
    const name = labelMap.get(ids[0]);
    if (name && name.length <= 36) return `Khusus ${name}`;
    return "Khusus 1 produk";
  }
  return `Khusus ${ids.length} produk`;
}

/** Pesan aman ketika kode manual valid tidak cocok dengan target keranjang. */
export function describeTargetMismatchMessage(
  target: GoodsTarget,
  labels: readonly GoodsTargetLabelEntry[] = []
): string {
  if (target.mode === "all") {
    return "Promo ini tidak berlaku untuk produk yang dipilih.";
  }
  const ids = getGoodsTargetIds(target);
  const labelMap = new Map(labels.map((entry) => [entry.id, entry.name.trim()] as const));
  if (target.mode === "brands") {
    if (ids.length === 1) {
      const name = labelMap.get(ids[0]);
      if (name && name.length <= 40) return `Promo ini hanya berlaku untuk ${name}.`;
    }
    if (ids.length === 2) {
      const first = labelMap.get(ids[0]);
      const second = labelMap.get(ids[1]);
      if (first && second && first.length + second.length <= 40) {
        return `Promo ini hanya berlaku untuk ${first} dan ${second}.`;
      }
    }
    return "Promo ini hanya berlaku untuk brand tertentu.";
  }
  if (ids.length === 1) {
    const name = labelMap.get(ids[0]);
    if (name && name.length <= 40) return `Promo ini hanya berlaku untuk ${name}.`;
  }
  return "Promo ini hanya berlaku untuk produk tertentu.";
}
