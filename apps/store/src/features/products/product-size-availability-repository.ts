import { and, inArray, isNotNull, sql } from "drizzle-orm";
import { db, productVariants } from "@/db";
import { sellableVariantSql } from "@/lib/storefront-stock";

export interface ProductSizeRow {
  productId: string;
  size: string | null;
  available: boolean;
}

/**
 * Membaca seluruh varian produk yang terhubung ke item Jubelio dalam satu query
 * batch untuk daftar produk pada halaman katalog, disertai proyeksi boolean
 * ketersediaan stok berdasarkan aturan storefront (`sellableVariantSql`).
 */
export async function readProductSizeRows(
  productIds: readonly string[],
  branchId: string | null
): Promise<ProductSizeRow[]> {
  if (productIds.length === 0) {
    return [];
  }

  const rows = await db
    .select({
      productId: productVariants.productId,
      size: productVariants.size,
      // Bungkus proyeksi dalam sql<boolean> agar Drizzle mempertahankan
      // qualifier tabel `product_variant.id` di subquery EXISTS pada select
      // single-table (tanpa pembungkus, `id` kehilangan qualifier dan mengarah
      // ke `branch.id`).
      available: sql<boolean>`${sellableVariantSql(branchId)}`.as("available"),
    })
    .from(productVariants)
    .where(
      and(
        inArray(productVariants.productId, [...productIds]),
        isNotNull(productVariants.jubelioItemId)
      )
    );

  return rows.map((row) => ({
    productId: row.productId,
    size: row.size,
    available: Boolean(row.available),
  }));
}
