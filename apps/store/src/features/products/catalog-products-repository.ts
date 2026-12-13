import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  branchStocks,
  branches,
  brands,
  categories,
  db,
  genders,
  productImages,
  productToCategory,
  productVariants,
  products,
  variantPriceCurrent,
  variantPriceRevisions,
} from "@/db";
import { parseListParams } from "@/lib/list-params";
import { sellableVariantSql } from "@/lib/storefront-stock";
import {
  effectivePriceSql,
  markdownActiveSql,
} from "@/lib/variant-price-projection";

export interface CatalogProductRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  basePrice: string;
  status: string;
  createdAt: Date;
  collection: string | null;
  gender: string | null;
  thumbnail: string | null;
  winnerVariantId: string;
  winnerSourcePrice: string;
  winnerStoredTargetPrice: string | null;
  winnerMarkdownRevisionId: string | null;
  winnerRevisionVariantId: string | null;
}

export interface CatalogStockRow {
  productId: string;
  stock: number;
  pendingRemoteStock: number;
  availableStock: number | null;
}

export interface CatalogFallbackImageRow {
  productId: string;
  url: string;
}

export interface CatalogPageRows {
  page: number;
  limit: number;
  sortBy: "price" | "createdAt";
  sortOrder: "asc" | "desc";
  branchId: string | null;
  hasDiscount: boolean;
  total: number;
  products: CatalogProductRow[];
  stockRows: CatalogStockRow[];
  fallbackImages: CatalogFallbackImageRow[];
}

/**
 * Membaca satu halaman katalog produk beserta kandidat varian pemenang per
 * produk, total produk setelah penyaringan, stok cabang, dan fallback gambar
 * secara batch (tanpa N+1).
 *
 * Pemilihan pemenang dilakukan di SQL (`DISTINCT ON (product_id)`) sesudah
 * filter stok/cabang, size (OR antar-size persis), dan Markdown aktif (bila
 * `hasDiscount=true`), lalu sebelum filter rentang harga, count, sorting, dan
 * pagination.
 */
export async function readCatalogPage(
  params: URLSearchParams
): Promise<CatalogPageRows> {
  const search = params.get("search") || "";
  const categorySlug = params.get("category");
  const brandSlug = params.get("brand");
  const branchId = params.get("branch");
  const minPrice = params.get("minPrice");
  const maxPrice = params.get("maxPrice");
  const status = params.get("status") || "aktif";
  const hasDiscount = params.get("hasDiscount") === "true";
  const sizes = Array.from(
    new Set(params.getAll("size").filter((value) => value.trim().length > 0))
  );
  const { page, limit, offset, sortBy, sortOrder } = parseListParams(params);

  const effectivePriceExpr = effectivePriceSql(
    productVariants.price,
    variantPriceRevisions.targetUnitPrice
  );

  const candidateConditions: SQL[] = [sellableVariantSql(branchId)];
  if (sizes.length > 0) {
    candidateConditions.push(inArray(productVariants.size, sizes));
  }
  if (hasDiscount) {
    candidateConditions.push(
      markdownActiveSql(
        productVariants.price,
        variantPriceRevisions.targetUnitPrice
      )
    );
  }

  const winnerSq = db
    .selectDistinctOn([productVariants.productId], {
      productId: productVariants.productId,
      variantId: productVariants.id,
      sourceUnitPrice: productVariants.price,
      storedTargetUnitPrice: variantPriceRevisions.targetUnitPrice,
      markdownRevisionId: sql<string | null>`${variantPriceRevisions.id}`.as("winner_revision_id"),
      revisionVariantId: variantPriceRevisions.variantId,
      effectivePrice: sql<string>`${effectivePriceExpr}`.as("effectivePrice"),
    })
    .from(productVariants)
    .leftJoin(
      variantPriceCurrent,
      eq(variantPriceCurrent.variantId, productVariants.id)
    )
    .leftJoin(
      variantPriceRevisions,
      and(
        eq(variantPriceRevisions.id, variantPriceCurrent.revisionId),
        eq(variantPriceRevisions.variantId, variantPriceCurrent.variantId)
      )
    )
    .where(and(...candidateConditions))
    .orderBy(
      asc(productVariants.productId),
      asc(effectivePriceExpr),
      asc(productVariants.id)
    )
    .as("vp");

  const conditions = [];

  if (search) {
    conditions.push(
      or(
        ilike(products.name, `%${search}%`),
        ilike(products.description, `%${search}%`)
      )
    );
  }

  if (status) {
    conditions.push(eq(products.status, status));
  }

  if (minPrice) {
    conditions.push(gte(winnerSq.effectivePrice, minPrice));
  }

  if (maxPrice) {
    conditions.push(lte(winnerSq.effectivePrice, maxPrice));
  }

  if (brandSlug) {
    const brand = await db
      .select({ id: brands.id })
      .from(brands)
      .where(eq(brands.slug, brandSlug))
      .limit(1);
    conditions.push(
      brand.length ? eq(products.brandId, brand[0].id) : sql`false`
    );
  }

  if (categorySlug) {
    const category = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, categorySlug))
      .limit(1);
    if (category.length) {
      conditions.push(
        inArray(
          products.id,
          db
            .select({ productId: productToCategory.productId })
            .from(productToCategory)
            .where(eq(productToCategory.categoryId, category[0].id))
        )
      );
    } else {
      conditions.push(sql`false`);
    }
  }

  const chosenSort =
    sortBy === "price"
      ? sortOrder === "asc"
        ? asc(winnerSq.effectivePrice)
        : desc(winnerSq.effectivePrice)
      : sortOrder === "asc"
      ? asc(products.createdAt)
      : desc(products.createdAt);

  const orderBy = [chosenSort, asc(products.id)];
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const productRows: CatalogProductRow[] = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      description: products.description,
      basePrice: products.basePrice,
      status: products.status,
      createdAt: products.createdAt,
      collection: products.collection,
      gender: genders.name,
      thumbnail: products.thumbnail,
      winnerVariantId: winnerSq.variantId,
      winnerSourcePrice: winnerSq.sourceUnitPrice,
      winnerStoredTargetPrice: winnerSq.storedTargetUnitPrice,
      winnerMarkdownRevisionId: winnerSq.markdownRevisionId,
      winnerRevisionVariantId: winnerSq.revisionVariantId,
    })
    .from(products)
    .innerJoin(winnerSq, eq(products.id, winnerSq.productId))
    .leftJoin(genders, eq(products.genderId, genders.id))
    .where(where)
    .orderBy(...orderBy)
    .limit(limit)
    .offset(offset);

  const countResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(products)
    .innerJoin(winnerSq, eq(products.id, winnerSq.productId))
    .where(where);

  const total = Number(countResult[0]?.count || 0);

  if (productRows.length === 0) {
    return {
      page,
      limit,
      sortBy,
      sortOrder,
      branchId,
      hasDiscount,
      total,
      products: [],
      stockRows: [],
      fallbackImages: [],
    };
  }

  const winnerVariantIds = productRows.map((p) => p.winnerVariantId);
  const variantToProduct = new Map(
    productRows.map((p) => [p.winnerVariantId, p.id])
  );

  const stockConditions = [
    inArray(branchStocks.productVariantId, winnerVariantIds),
    eq(branches.status, "aktif"),
    isNotNull(branches.jubelioLocationId),
  ];
  if (branchId) {
    stockConditions.push(eq(branchStocks.branchId, branchId));
  }

  const rawStockRows = await db
    .select({
      productVariantId: branchStocks.productVariantId,
      stock: branchStocks.stock,
      pendingRemoteStock: branchStocks.pendingRemoteStock,
      availableStock: branchStocks.availableStock,
    })
    .from(branchStocks)
    .innerJoin(branches, eq(branchStocks.branchId, branches.id))
    .where(and(...stockConditions));

  const stockRows: CatalogStockRow[] = [];
  for (const row of rawStockRows) {
    const productId = variantToProduct.get(row.productVariantId);
    if (!productId) continue;
    stockRows.push({
      productId,
      stock: row.stock,
      pendingRemoteStock: row.pendingRemoteStock,
      availableStock: row.availableStock,
    });
  }

  const missingThumbnailIds = productRows
    .filter((p) => !p.thumbnail)
    .map((p) => p.id);

  const fallbackImages: CatalogFallbackImageRow[] = missingThumbnailIds.length
    ? await db
        .selectDistinctOn([productVariants.productId], {
          productId: productVariants.productId,
          url: productImages.url,
        })
        .from(productVariants)
        .innerJoin(
          productImages,
          eq(productImages.variantId, productVariants.id)
        )
        .where(
          and(
            inArray(productVariants.productId, missingThumbnailIds),
            eq(productVariants.isDefault, true)
          )
        )
        .orderBy(
          asc(productVariants.productId),
          asc(productImages.displayOrder),
          asc(productImages.id)
        )
    : [];

  return {
    page,
    limit,
    sortBy,
    sortOrder,
    branchId,
    hasDiscount,
    total,
    products: productRows,
    stockRows,
    fallbackImages,
  };
}
