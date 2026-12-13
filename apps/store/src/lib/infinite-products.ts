import { buildProductsApiParams, type ProductQuery } from "./product-filters";

export function buildLoadMoreProductsUrl(
  searchParams: ProductQuery,
  nextPage: number,
  pageSize: number
): string {
  const params = buildProductsApiParams({ ...searchParams, page: String(nextPage) }, pageSize);
  return `/api/products?${params.toString()}`;
}
