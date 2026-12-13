export type ProductQuery = Record<string, string | string[] | undefined>;

export interface ProductFilterState {
  search: string;
  category: string;
  brand: string;
  branch: string;
  sizes: string[];
  hasDiscount: boolean;
  minPrice: string;
  maxPrice: string;
  sortBy: string;
  sortOrder: string;
}

function first(value: ProductQuery[string]): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function distinctSizes(value: ProductQuery[string]): string[] {
  const labels = Array.isArray(value) ? value : [value ?? ""];
  return [...new Set(labels.filter(label => label.trim() !== ""))];
}

export function parseProductFilters(params: ProductQuery): ProductFilterState {
  return {
    search: first(params.search),
    category: first(params.category),
    brand: first(params.brand),
    branch: first(params.branch),
    sizes: distinctSizes(params.size),
    hasDiscount: first(params.hasDiscount) === "true",
    minPrice: first(params.minPrice),
    maxPrice: first(params.maxPrice),
    sortBy: first(params.sortBy) || "createdAt",
    sortOrder: first(params.sortOrder) || "desc",
  };
}

export function buildProductsQuery(filters: ProductFilterState): string {
  const { sizes, hasDiscount, sortBy, sortOrder, ...values } = filters;
  const params = buildProductsApiParams({
    ...values,
    size: sizes,
    hasDiscount: hasDiscount ? "true" : undefined,
    sortBy: sortBy === "createdAt" ? undefined : sortBy,
    sortOrder: sortOrder === "desc" ? undefined : sortOrder,
  });
  params.delete("limit");
  return params.toString();
}

/** SSR dan scroll hanya meneruskan parameter katalog publik, bukan status internal. */
export function buildProductsApiParams(query: ProductQuery, limit = 20): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of ["search", "category", "brand", "branch"]) {
    const value = first(query[key]);
    if (value) params.set(key, value);
  }
  for (const size of distinctSizes(query.size)) params.append("size", size);
  for (const key of ["minPrice", "maxPrice", "hasDiscount", "sortBy", "sortOrder", "sort"]) {
    const value = first(query[key]);
    if (value) params.set(key, value);
  }
  params.set("page", first(query.page) || "1");
  params.set("limit", String(limit));
  return params;
}
