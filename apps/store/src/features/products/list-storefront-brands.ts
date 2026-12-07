import { and, asc, eq, exists, sql } from "drizzle-orm";
import { brands, db, products } from "@/db";
import { sellableProductSql } from "@/lib/storefront-stock";

export interface StorefrontBrandOption {
  id: string;
  name: string;
  slug: string;
}

/**
 * Daftar brand yang memiliki minimal satu produk aktif dengan varian sellable
 * di storefront, diurutkan ascending berdasarkan nama.
 */
export async function listStorefrontBrands(): Promise<StorefrontBrandOption[]> {
  const hasSellableProduct = db
    .select({ id: sql`1` })
    .from(products)
    .where(
      and(
        eq(products.brandId, brands.id),
        eq(products.status, "aktif"),
        sellableProductSql()
      )
    );

  return db
    .select({ id: brands.id, name: brands.name, slug: brands.slug })
    .from(brands)
    .where(exists(hasSellableProduct))
    .orderBy(asc(brands.name));
}
