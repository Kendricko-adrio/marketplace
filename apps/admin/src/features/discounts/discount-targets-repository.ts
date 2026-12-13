import { and, asc, count, eq, exists, ilike, inArray, or, sql } from "drizzle-orm";
import { brands, db, products, productVariants } from "@/db";
import type { Executor } from "@/lib/admin-command";
import type { GoodsTarget, GoodsTargetLabelEntry } from "@marketplace/db/src/discount-target";

export type TargetOptionKind = "brands" | "products";

export interface TargetQuery {
  kind: TargetOptionKind;
  search?: string;
  brandId?: string;
  page: number;
  limit: number;
}

export interface BrandTargetOption {
  id: string;
  name: string;
}

export interface ProductTargetOption {
  id: string;
  name: string;
  brandId: string | null;
  brandName: string | null;
  matchedSkus: string[];
}

export interface TargetPagePagination {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export type TargetPage =
  | {
      kind: "brands";
      items: BrandTargetOption[];
      pagination: TargetPagePagination;
    }
  | {
      kind: "products";
      items: ProductTargetOption[];
      pagination: TargetPagePagination;
    };

export interface ResolvedTargetIds {
  labels: GoodsTargetLabelEntry[];
  missingIds: string[];
}

export interface SimulationVariantFact {
  variantId: string;
  productId: string;
  brandId: string | null;
}

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

/**
 * Membaca halaman picker target di server (brand atau produk induk unik).
 * Pencarian SKU memakai `EXISTS` pada `product_variant` sehingga produk multi-SKU
 * selalu muncul tepat satu baris dan pagination menghitung produk unik.
 * Tidak mengembalikan harga internal atau stok cabang.
 */
export async function readTargetPage(
  query: TargetQuery,
  executor: Executor = db
): Promise<TargetPage> {
  const trimmedSearch = query.search?.trim() ?? "";
  const pattern = trimmedSearch ? `%${escapeLike(trimmedSearch)}%` : null;
  const offset = (query.page - 1) * query.limit;

  if (query.kind === "brands") {
    const whereClause = pattern ? ilike(brands.name, pattern) : undefined;
    const [countRow] = await executor
      .select({ total: count() })
      .from(brands)
      .where(whereClause);
    const totalItems = Number(countRow?.total ?? 0);
    const rows = await executor
      .select({ id: brands.id, name: brands.name })
      .from(brands)
      .where(whereClause)
      .orderBy(asc(brands.name), asc(brands.id))
      .limit(query.limit)
      .offset(offset);

    return {
      kind: "brands",
      items: rows,
      pagination: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: totalItems === 0 ? 1 : Math.ceil(totalItems / query.limit),
      },
    };
  }

  const conditions = [];
  if (query.brandId) {
    conditions.push(eq(products.brandId, query.brandId));
  }
  if (pattern) {
    const skuMatch = exists(
      executor
        .select({ one: sql`1` })
        .from(productVariants)
        .where(
          and(
            eq(productVariants.productId, products.id),
            ilike(productVariants.sku, pattern)
          )
        )
    );
    conditions.push(or(ilike(products.name, pattern), skuMatch));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await executor
    .select({ total: count() })
    .from(products)
    .where(whereClause);
  const totalItems = Number(countRow?.total ?? 0);

  const productRows = await executor
    .select({
      id: products.id,
      name: products.name,
      brandId: products.brandId,
      brandName: brands.name,
    })
    .from(products)
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(whereClause)
    .orderBy(asc(products.name), asc(products.id))
    .limit(query.limit)
    .offset(offset);

  const matchedSkuMap = new Map<string, string[]>();
  if (pattern && productRows.length > 0) {
    const productIds = productRows.map((row) => row.id);
    const variantRows = await executor
      .select({
        productId: productVariants.productId,
        sku: productVariants.sku,
      })
      .from(productVariants)
      .where(
        and(
          inArray(productVariants.productId, productIds),
          ilike(productVariants.sku, pattern)
        )
      )
      .orderBy(asc(productVariants.sku));
    for (const row of variantRows) {
      const list = matchedSkuMap.get(row.productId) ?? [];
      list.push(row.sku);
      matchedSkuMap.set(row.productId, list);
    }
  }

  return {
    kind: "products",
    items: productRows.map((row) => ({
      id: row.id,
      name: row.name,
      brandId: row.brandId,
      brandName: row.brandName ?? null,
      matchedSkus: matchedSkuMap.get(row.id) ?? [],
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      totalItems,
      totalPages: totalItems === 0 ? 1 : Math.ceil(totalItems / query.limit),
    },
  };
}

/**
 * Validasi batch dan resolusi label untuk ID brand atau produk terpilih.
 * Selalu satu query `inArray`, tidak pernah query per item.
 */
export async function resolveTargetIds(
  selection: GoodsTarget,
  executor: Executor = db
): Promise<ResolvedTargetIds> {
  if (selection.mode === "all") {
    return { labels: [], missingIds: [] };
  }
  if (selection.mode === "brands") {
    if (selection.brandIds.length === 0) {
      return { labels: [], missingIds: [] };
    }
    const rows = await executor
      .select({ id: brands.id, name: brands.name })
      .from(brands)
      .where(inArray(brands.id, selection.brandIds));
    const found = new Map(rows.map((row) => [row.id, row.name] as const));
    const labels: GoodsTargetLabelEntry[] = [];
    const missingIds: string[] = [];
    for (const id of selection.brandIds) {
      const name = found.get(id);
      if (name === undefined) missingIds.push(id);
      else labels.push({ id, name });
    }
    return { labels, missingIds };
  }
  if (selection.productIds.length === 0) {
    return { labels: [], missingIds: [] };
  }
  const rows = await executor
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(inArray(products.id, selection.productIds));
  const found = new Map(rows.map((row) => [row.id, row.name] as const));
  const labels: GoodsTargetLabelEntry[] = [];
  const missingIds: string[] = [];
  for (const id of selection.productIds) {
    const name = found.get(id);
    if (name === undefined) missingIds.push(id);
    else labels.push({ id, name });
  }
  return { labels, missingIds };
}

/**
 * Lookup batch fakta katalog untuk varian simulasi promo bertarget.
 */
export async function readSimulationVariantFacts(
  variantIds: readonly string[],
  executor: Executor = db
): Promise<Map<string, SimulationVariantFact>> {
  const uniqueIds = Array.from(new Set(variantIds));
  if (uniqueIds.length === 0) return new Map();
  const rows = await executor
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
