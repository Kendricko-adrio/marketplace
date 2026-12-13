import { and, eq, isNotNull, sql } from "drizzle-orm";
import {
  branches,
  brands,
  categories,
  db,
  products,
  productToCategory,
  productVariants,
} from "@/db";
import { sellableVariantSql } from "@/lib/storefront-stock";

export interface SizeScope {
  category?: string;
  brand?: string;
  branch?: string;
}

/**
 * Membaca seluruh label size unik yang tidak kosong dari varian yang bisa
 * dijual pada produk aktif sesuai cakupan kategori, brand, dan cabang.
 */
export async function readAvailableSizes(scope: SizeScope): Promise<string[]> {
  const conditions = [
    eq(products.status, "aktif"),
    isNotNull(productVariants.size),
    sql`btrim(${productVariants.size}) <> ''`,
    sellableVariantSql(scope.branch ?? null),
  ];

  if (scope.brand) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${brands}
        WHERE ${brands.id} = ${products.brandId}
          AND ${brands.slug} = ${scope.brand}
      )`
    );
  }

  if (scope.category) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${productToCategory}
        JOIN ${categories} ON ${categories.id} = ${productToCategory.categoryId}
        WHERE ${productToCategory.productId} = ${products.id}
          AND ${categories.slug} = ${scope.category}
      )`
    );
  }

  const rows = await db
    .selectDistinct({ size: productVariants.size })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(...conditions));

  return rows
    .map((row) => row.size)
    .filter(
      (size): size is string => typeof size === "string" && size.trim().length > 0
    );
}

/**
 * Meresolusi nama tampilan kategori, brand, dan cabang secara batch untuk chip
 * filter aktif tanpa request HTTP per chip.
 */
export async function readFilterLabels(
  scope: SizeScope
): Promise<Partial<Record<keyof SizeScope, string>>> {
  const [categoryRows, brandRows, branchRows] = await Promise.all([
    scope.category
      ? db
          .select({ name: categories.name })
          .from(categories)
          .where(eq(categories.slug, scope.category))
          .limit(1)
      : Promise.resolve([]),
    scope.brand
      ? db
          .select({ name: brands.name })
          .from(brands)
          .where(eq(brands.slug, scope.brand))
          .limit(1)
      : Promise.resolve([]),
    scope.branch
      ? db
          .select({ name: branches.name })
          .from(branches)
          .where(eq(branches.id, scope.branch))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const labels: Partial<Record<keyof SizeScope, string>> = {};

  if (categoryRows[0]?.name) {
    labels.category = categoryRows[0].name;
  }
  if (brandRows[0]?.name) {
    labels.brand = brandRows[0].name;
  }
  if (branchRows[0]?.name) {
    labels.branch = branchRows[0].name;
  }

  return labels;
}
