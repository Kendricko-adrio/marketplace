import { hasAvailableStock } from "@/lib/stock";
import { projectRow } from "@/lib/variant-price-projection";
import {
  listProductSizeAvailability,
  type ProductSizeAvailabilityItem,
} from "./list-product-size-availability-service";
import { readCatalogPage } from "./catalog-products-repository";

export interface CatalogProductItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  basePrice: string;
  status: string;
  createdAt: Date;
  price: string;
  sourcePrice: string;
  markdownActive: boolean;
  markdownRevisionId: string | null;
  collection: string | null;
  gender: string | null;
  thumbnail: string | null;
  image: string | null;
  hasStock: boolean;
  lastKnownInStock: boolean;
  sizeAvailability: ProductSizeAvailabilityItem[];
}

export interface CatalogListResult {
  success: true;
  data: CatalogProductItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/**
 * Orkestrasi daftar katalog produk: mengambil halaman produk beserta varian
 * pemenang dari repository, menggabungkan status ketersediaan seluruh size
 * (kontrak Fase 3), dan memproyeksikan harga/diskon kartu dari kandidat
 * pemenang yang sama.
 */
export async function listCatalogProducts(
  params: URLSearchParams
): Promise<CatalogListResult> {
  const pageRows = await readCatalogPage(params);
  const productIds = pageRows.products.map((product) => product.id);
  const sizeAvailabilityByProduct = await listProductSizeAvailability(
    productIds,
    pageRows.branchId
  );

  const stockByProduct = new Map<
    string,
    {
      stock: number;
      pendingRemoteStock: number;
      availableStock: number | null;
    }[]
  >();
  for (const row of pageRows.stockRows) {
    const list = stockByProduct.get(row.productId) ?? [];
    list.push({
      stock: row.stock,
      pendingRemoteStock: row.pendingRemoteStock,
      availableStock: row.availableStock,
    });
    stockByProduct.set(row.productId, list);
  }

  const fallbackImageByProduct = new Map<string, string>();
  for (const row of pageRows.fallbackImages) {
    if (!fallbackImageByProduct.has(row.productId)) {
      fallbackImageByProduct.set(row.productId, row.url);
    }
  }

  const data: CatalogProductItem[] = pageRows.products.map((product) => {
    const projection = projectRow({
      variantId: product.winnerVariantId,
      sourceUnitPrice: product.winnerSourcePrice,
      storedTargetUnitPrice: product.winnerStoredTargetPrice,
      markdownRevisionId:
        product.winnerRevisionVariantId === null
          ? null
          : product.winnerMarkdownRevisionId,
    });
    const inStock = hasAvailableStock(stockByProduct.get(product.id) ?? []);
    const image =
      product.thumbnail ?? fallbackImageByProduct.get(product.id) ?? null;

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      basePrice: product.basePrice,
      status: product.status,
      createdAt: product.createdAt,
      price: projection.effectiveUnitPrice,
      sourcePrice: projection.sourceUnitPrice,
      markdownActive: projection.markdownActive,
      markdownRevisionId: projection.markdownRevisionId,
      collection: product.collection,
      gender: product.gender,
      thumbnail: product.thumbnail,
      image,
      hasStock: inStock,
      lastKnownInStock: inStock,
      sizeAvailability: sizeAvailabilityByProduct.get(product.id) ?? [],
    };
  });

  return {
    success: true,
    data,
    pagination: {
      page: pageRows.page,
      limit: pageRows.limit,
      total: pageRows.total,
      totalPages: Math.ceil(pageRows.total / pageRows.limit),
    },
  };
}
