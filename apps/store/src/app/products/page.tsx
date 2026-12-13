import InfiniteProductGrid, {
  type Product,
  type Pagination,
} from "@/components/InfiniteProductGrid";
import ActiveProductFilters from "@/components/ActiveProductFilters";
import {
  buildProductsApiParams,
  parseProductFilters,
  type ProductQuery,
} from "@/lib/product-filters";
import { readFilterLabels } from "@/features/products/product-filter-repository";
import { GET as getProductsResponse } from "@/app/api/products/route";
import { NextRequest } from "next/server";

async function getProducts(searchParams: ProductQuery): Promise<{
  success: boolean;
  data: Product[];
  pagination: Pagination;
}> {
  // Forward every active URL filter (including repeated `size` and `hasDiscount`)
  // to the API via the shared serializer so SSR, panel, chips, and scroll agree.
  const params = buildProductsApiParams(searchParams, 20);

  const response = await getProductsResponse(
    new NextRequest(`http://internal.local/api/products?${params.toString()}`)
  );
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.error || "Failed to load products");
  }
  return data;
}

export const dynamic = "force-dynamic";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<ProductQuery>;
}) {
  const params = await searchParams;
  const filters = parseProductFilters(params);
  const [productsData, filterLabels] = await Promise.all([
    getProducts(params),
    readFilterLabels(filters),
  ]);
  const { data: products, pagination } = productsData;
  const gridKey = buildProductsApiParams(params, 20).toString();

  return (
    <div className="container mx-auto px-4 py-8">
      {/* key resets the grid state whenever filters/sort change so the
          accumulated list and pagination start fresh from the new SSR page. */}
      <InfiniteProductGrid
        key={gridKey}
        initialProducts={products}
        initialPagination={pagination}
        searchParams={params}
        heading={
          filters.search
            ? `Hasil pencarian: "${filters.search}"`
            : "Semua Produk"
        }
        activeFilters={
          <ActiveProductFilters key="filters" filters={filters} labels={filterLabels} />
        }
      />
    </div>
  );
}
