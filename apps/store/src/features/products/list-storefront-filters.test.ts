import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

const { capturedWhere, capturedRows } = vi.hoisted(() => ({
  capturedWhere: [] as SQL[],
  capturedRows: { brands: [] as unknown[], categories: [] as unknown[] },
}));

vi.mock("@/db", async () => {
  const productsSchema = await import("@marketplace/db/src/schema/products");
  const branchesSchema = await import("@marketplace/db/src/schema/branches");

  function makeSelectBuilder(mode: "subquery" | "outer", table?: unknown) {
    return {
      from: (fromTable: unknown) => {
        const isBrands = fromTable === productsSchema.brands;
        const isCategories = fromTable === productsSchema.categories;
        const inner = {
          innerJoin: () => ({
            where: (cond: SQL) => ({
              _subquery: true,
              fromTable,
              cond,
              getSQL: () => cond,
            }),
          }),
          where: (cond: SQL) => {
            if (isBrands || isCategories) {
              capturedWhere.push(cond);
              return {
                orderBy: async () =>
                  isBrands ? capturedRows.brands : capturedRows.categories,
              };
            }
            return {
              _subquery: true,
              fromTable,
              cond,
              getSQL: () => cond,
            };
          },
        };
        return inner;
      },
      _mode: mode,
      _table: table,
    };
  }

  return {
    ...productsSchema,
    ...branchesSchema,
    db: {
      select: () => makeSelectBuilder("outer"),
    },
  };
});

import { listStorefrontBrands } from "./list-storefront-brands";
import { listStorefrontCategories } from "./list-storefront-categories";

const dialect = new PgDialect();

describe("listStorefrontBrands & listStorefrontCategories", () => {
  it("listStorefrontBrands memfilter brand yang memiliki produk aktif dan sellable", async () => {
    capturedWhere.length = 0;
    capturedRows.brands = [
      { id: "b-1", name: "Adidas", slug: "adidas" },
      { id: "b-2", name: "Brooks", slug: "brooks" },
    ];

    const result = await listStorefrontBrands();
    expect(result).toEqual(capturedRows.brands);
    expect(capturedWhere).toHaveLength(1);

    const { sql, params } = dialect.sqlToQuery(capturedWhere[0]);
    expect(sql).toContain("exists");
    expect(sql).toContain('"product"."brand_id" = "brand"."id"');
    expect(sql).toContain('"product"."status" = $1');
    expect(params).toContain("aktif");
    expect(sql).toContain('"product_variant"');
    expect(sql).toContain('"branch_stock"');
    expect(sql).toContain('"branch"."status" = \'aktif\'');
    expect(sql).toContain('"branch"."jubelio_location_id" IS NOT NULL');
    expect(sql).toContain('"product_variant"."jubelio_item_id" IS NOT NULL');
  });

  it("listStorefrontCategories memfilter kategori aktif yang terhubung ke produk aktif dan sellable", async () => {
    capturedWhere.length = 0;
    capturedRows.categories = [
      { id: "c-1", name: "Running", slug: "running", isActive: true },
    ];

    const result = await listStorefrontCategories();
    expect(result).toEqual(capturedRows.categories);
    expect(capturedWhere).toHaveLength(1);

    const { sql, params } = dialect.sqlToQuery(capturedWhere[0]);
    expect(sql).toContain('"category"."is_active" = $1');
    expect(sql).toContain("exists");
    expect(sql).toContain('"product_to_category"."category_id" = "category"."id"');
    expect(sql).toContain('"product"."status" = $2');
    expect(params).toEqual([true, "aktif"]);
    expect(sql).toContain('"product_variant"');
    expect(sql).toContain('"branch_stock"');
    expect(sql).toContain('"branch"."status" = \'aktif\'');
  });
});
