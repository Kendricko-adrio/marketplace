import { and, asc, eq, exists, sql } from "drizzle-orm";
import { categories, db, products, productToCategory } from "@/db";
import { sellableProductSql } from "@/lib/storefront-stock";

/**
 * Daftar kategori aktif yang terhubung ke minimal satu produk aktif dengan
 * varian sellable di storefront, diurutkan ascending berdasarkan nama.
 */
export async function listStorefrontCategories() {
  const hasSellableProduct = db
    .select({ id: sql`1` })
    .from(productToCategory)
    .innerJoin(products, eq(productToCategory.productId, products.id))
    .where(
      and(
        eq(productToCategory.categoryId, categories.id),
        eq(products.status, "aktif"),
        sellableProductSql()
      )
    );

  return db
    .select()
    .from(categories)
    .where(and(eq(categories.isActive, true), exists(hasSellableProduct)))
    .orderBy(asc(categories.name));
}
