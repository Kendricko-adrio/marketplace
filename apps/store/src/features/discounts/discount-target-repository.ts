import { asc, eq, inArray } from "drizzle-orm";
import { brands, db, products, productVariants } from "@/db";
import type { TargetLine } from "@marketplace/db/src/discount-target";

export type TargetReadDatabase = Pick<typeof db, "select">;

export interface TargetLineFact {
  variantId: string;
  productId: string;
  brandId: string | null;
}

export interface TargetLineSource {
  lineKey: string;
  variantId: string;
  /** Nilai baris setelah Markdown, sebelum potongan kupon (effectiveUnitPrice × quantity). */
  effectiveLineAmount: string;
}

/**
 * Membaca fakta katalog (productId & brandId terkini) untuk sekumpulan variantId
 * secara batch (`inArray`). Tidak pernah melakukan query per item/promo.
 *
 * Saat `options.lockProducts` bernilai `true` (di dalam transaksi reservasi),
 * baris `product` dikunci `FOR SHARE` dengan urutan deterministik `ORDER BY id ASC`
 * sehingga perubahan `product.brand_id` yang berjalan bersamaan terserialisasi
 * tanpa mengunci `product_variant` dengan `FOR SHARE` (menghindari upgrade deadlock
 * dengan Group 4 `product_variant FOR UPDATE`).
 */
export async function readTargetLineFacts(
  database: TargetReadDatabase,
  variantIds: readonly string[],
  options?: { lockProducts?: boolean }
): Promise<Map<string, TargetLineFact>> {
  const uniqueIds = Array.from(new Set(variantIds)).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  if (uniqueIds.length === 0) return new Map();

  if (options?.lockProducts) {
    const variantRows = await database
      .select({
        variantId: productVariants.id,
        productId: productVariants.productId,
      })
      .from(productVariants)
      .where(inArray(productVariants.id, uniqueIds))
      .orderBy(asc(productVariants.id));

    if (variantRows.length === 0) return new Map();

    const sortedProductIds = Array.from(
      new Set(variantRows.map((row) => row.productId))
    ).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const lockedProducts = await database
      .select({
        id: products.id,
        brandId: products.brandId,
      })
      .from(products)
      .where(inArray(products.id, sortedProductIds))
      .orderBy(asc(products.id))
      .for("share");

    const brandByProductId = new Map(
      lockedProducts.map((row) => [row.id, row.brandId] as const)
    );

    const facts = new Map<string, TargetLineFact>();
    for (const row of variantRows) {
      if (!brandByProductId.has(row.productId)) continue;
      facts.set(row.variantId, {
        variantId: row.variantId,
        productId: row.productId,
        brandId: brandByProductId.get(row.productId) ?? null,
      });
    }
    return facts;
  }

  const rows = await database
    .select({
      variantId: productVariants.id,
      productId: productVariants.productId,
      brandId: products.brandId,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(inArray(productVariants.id, uniqueIds));

  return new Map(rows.map((row) => [row.variantId, row] as const));
}

/**
 * Membaca nama brand dan produk yang aman untuk tampilan customer dalam maksimal
 * 2 query batch (1 untuk brands, 1 untuk products). Tidak memuat harga/stok internal.
 */
export async function readTargetLabelsBatch(
  database: TargetReadDatabase,
  input: { brandIds: readonly string[]; productIds: readonly string[] }
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const uniqueBrands = Array.from(new Set(input.brandIds));
  const uniqueProducts = Array.from(new Set(input.productIds));

  if (uniqueBrands.length > 0) {
    const brandRows = await database
      .select({ id: brands.id, name: brands.name })
      .from(brands)
      .where(inArray(brands.id, uniqueBrands));
    for (const row of brandRows) {
      labels.set(row.id, row.name);
    }
  }

  if (uniqueProducts.length > 0) {
    const productRows = await database
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(inArray(products.id, uniqueProducts));
    for (const row of productRows) {
      labels.set(row.id, row.name);
    }
  }

  return labels;
}

/**
 * Menggabungkan baris harga (setelah Markdown) dengan fakta katalog server.
 * Fail-closed bila ada variant yang tidak ditemukan pada peta fakta.
 */
export function buildTargetLines(
  entries: readonly {
    lineKey: string;
    variantId: string;
    effectiveLineAmount: string | number;
  }[],
  facts: ReadonlyMap<string, TargetLineFact>
): TargetLine[] {
  return entries.map((entry) => {
    const fact = facts.get(entry.variantId);
    if (!fact) {
      throw new Error(`Missing catalog target fact for variant ${entry.variantId}`);
    }
    return {
      lineKey: entry.lineKey,
      variantId: entry.variantId,
      productId: fact.productId,
      brandId: fact.brandId,
      effectiveLineAmount: entry.effectiveLineAmount,
    };
  });
}
