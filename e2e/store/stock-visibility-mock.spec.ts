/**
 * Stok storefront: seam HTTP + browser, PG disposable dan provider mock.
 * SQL hanya menyiapkan fixture; hasil diverifikasi melalui HTTP/UI.
 */
import fs from "node:fs";
import path from "node:path";
import { test, expect, type BrowserContext } from "@playwright/test";
import { Pool } from "pg";
import dotenv from "dotenv";
import { TEST_USERS } from "../config";

dotenv.config({ path: ".env" });
const baseURL = process.env.E2E_MOCK_STORE_BASE_URL ?? "http://localhost:3110";
const dbName = new URL(process.env.DATABASE_URL ?? "postgres://invalid/invalid").pathname.slice(1);
if (process.env.E2E_PROVIDER_MOCKS !== "true" ||
    !/^marketplace_discounts_test_[A-Za-z0-9_]+$/.test(dbName) ||
    !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname) ||
    new URL(baseURL).port !== "3110") {
  throw new Error("stock-visibility requires isolated mock config and disposable DB");
}

const prefix = "e2e-stock-visible";
const detailPrefix = "e2e-detail-branch";
const catalogPrefix = "e2e-catalog-size";
const mixed = `${prefix}-mixed`;
const empty = `${prefix}-empty`;
const unknown = `${prefix}-unknown`;
const held = `${prefix}-held`;
const multi = `${detailPrefix}-multi`;
const fallbackProd = `${detailPrefix}-fallback`;
const sizeMatrixProd = `${catalogPrefix}-matrix`;
const noSizeProd = `${catalogPrefix}-nosize`;
const shoeSizesProd = `${catalogPrefix}-shoes`;
const zero = `${prefix}-zero`;
const redM = `${prefix}-red-m`;
const blueL = `${prefix}-blue-l`;
const emptyVariant = `${prefix}-empty-variant`;
const multiRedM = `${detailPrefix}-multi-red-m`;
const multiRedL = `${detailPrefix}-multi-red-l`;
const multiBlueM = `${detailPrefix}-multi-blue-m`;
const fallbackDefaultM = `${detailPrefix}-fallback-m`;
const fallbackOtherL = `${detailPrefix}-fallback-l`;
const matrixSBlack = `${catalogPrefix}-m-s-blk`;
const matrixMBlack = `${catalogPrefix}-m-m-blk`;
const matrixMWhite = `${catalogPrefix}-m-m-wht`;
const matrixLBlack = `${catalogPrefix}-m-l-blk`;
const matrixXLBlack = `${catalogPrefix}-m-xl-blk`;
const matrixUnlinkedXXL = `${catalogPrefix}-m-xxl-unlinked`;
const matrixBlankSize = `${catalogPrefix}-m-blank`;
const noSizeVariant = `${catalogPrefix}-nosize-v1`;
const shoeSizeLabels = [
  "39",
  "40",
  "40.5",
  "40 2/3",
  "41 1/3",
  "42",
  "42 2/3",
  "43 1/3",
  "44",
] as const;
const shoeVariants = shoeSizeLabels.map(
  (_, idx) => `${catalogPrefix}-shoe-v${idx + 1}`
);
const pageFillerProducts = Array.from(
  { length: 19 },
  (_, idx) => `${catalogPrefix}-page-${String(idx + 1).padStart(2, "0")}`
);
const pageFillerLast = pageFillerProducts[pageFillerProducts.length - 1];
const pageFillerVariants = pageFillerProducts.map((id) => `${id}-m`);
const pageFillerLastExtraL = `${pageFillerLast}-l`;
const fallbackDefaultImageUrl = "/favicon.ico?variant=fallback-m";
const fallbackOtherImageUrl = "/favicon.ico?variant=fallback-l";
const variants = [zero, redM, blueL, unknown, held, emptyVariant];
const detailVariants = [
  multiRedM,
  multiRedL,
  multiBlueM,
  fallbackDefaultM,
  fallbackOtherL,
];
const catalogVariants = [
  matrixSBlack,
  matrixMBlack,
  matrixMWhite,
  matrixLBlack,
  matrixXLBlack,
  matrixUnlinkedXXL,
  matrixBlankSize,
  noSizeVariant,
  ...shoeVariants,
  ...pageFillerVariants,
  pageFillerLastExtraL,
];
const allVariants = [...variants, ...detailVariants, ...catalogVariants];
const products = [mixed, empty, unknown, held];
const catalogProducts = [
  sizeMatrixProd,
  noSizeProd,
  shoeSizesProd,
  ...pageFillerProducts,
];
const allProducts = [...products, multi, fallbackProd, ...catalogProducts];
let pool: Pool;
let context: BrowserContext;
let branchA: string;
let branchB: string;
let branchNameA: string;
let branchNameB: string;
let firstBranch: string;
let secondBranch: string;
let firstBranchName: string;
let secondBranchName: string;

const priceProduct = "e2e-f4-price";
const priceVariants = ["e2e-f4-m", "e2e-f4-l", "e2e-f4-slash", "e2e-f4-al", "e2e-f4-ab"];

async function cleanup() {
  await pool.query("DELETE FROM variant_price_current WHERE variant_id=$1", [priceVariants[1]]);
  await pool.query("DELETE FROM variant_price_revision WHERE variant_id=$1", [priceVariants[1]]);
  await pool.query("DELETE FROM price_change_batch WHERE id=$1", [priceProduct]);
  await pool.query("DELETE FROM branch_stock WHERE product_variant_id = ANY($1::text[])", [priceVariants]);
  await pool.query("DELETE FROM product_variant WHERE id = ANY($1::text[])", [priceVariants]);
  await pool.query("DELETE FROM product WHERE id=$1", [priceProduct]);
  await pool.query("DELETE FROM cart_item WHERE variant_id = ANY($1::text[])", [allVariants]);
  await pool.query("DELETE FROM homepage_section WHERE id LIKE $1", [`${prefix}%`]);
  await pool.query("DELETE FROM product_image WHERE variant_id = ANY($1::text[])", [allVariants]);
  await pool.query("DELETE FROM branch_stock WHERE product_variant_id = ANY($1::text[])", [allVariants]);
  await pool.query("DELETE FROM product_variant WHERE id = ANY($1::text[])", [allVariants]);
  await pool.query("DELETE FROM product WHERE id = ANY($1::text[])", [allProducts]);
}

test.beforeAll(async ({ browser }) => {
  pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  await cleanup();
  const branches = await pool.query(
    "SELECT id, name FROM branch WHERE status='aktif' AND jubelio_location_id IS NOT NULL ORDER BY id LIMIT 2"
  );
  expect(branches.rows.length).toBe(2);
  [branchA, branchB] = branches.rows.map(b => b.id);
  [branchNameA, branchNameB] = branches.rows.map(b => b.name);
  const orderedBranches = await pool.query(
    "SELECT id, name FROM branch WHERE id = ANY($1::text[]) ORDER BY name ASC",
    [[branchA, branchB]]
  );
  [firstBranch, secondBranch] = orderedBranches.rows.map(b => b.id);
  [firstBranchName, secondBranchName] = orderedBranches.rows.map(b => b.name);
  for (const id of products) {
    await pool.query(
      "INSERT INTO product(id,name,slug,base_price,status) VALUES($1,$2,$1,'100000','aktif')",
      [id, `Stock Visibility ${id}`]
    );
  }
  for (const id of [multi, fallbackProd]) {
    await pool.query(
      "INSERT INTO product(id,name,slug,base_price,status) VALUES($1,$2,$1,'100000','aktif')",
      [id, `Detail Branch ${id}`]
    );
  }
  await pool.query(
    `INSERT INTO product(id,name,slug,base_price,status,created_at) VALUES
      ($1, 'Catalog Size Matrix ${catalogPrefix}', $1, '150000', 'aktif', '2026-01-22T00:00:00Z'),
      ($2, 'Catalog Tanpa Size ${catalogPrefix}', $2, '120000', 'aktif', '2026-01-20T00:00:00Z'),
      ($3, 'Sepatu Lari Profesional Ringan Panjang ${catalogPrefix}', $3, '850000', 'aktif', '2026-01-21T00:00:00Z')`,
    [sizeMatrixProd, noSizeProd, shoeSizesProd]
  );
  for (const [idx, id] of pageFillerProducts.entries()) {
    const day = String(19 - idx).padStart(2, "0");
    await pool.query(
      `INSERT INTO product(id,name,slug,base_price,status,created_at)
        VALUES($1,$2,$1,'90000','aktif',$3)`,
      [id, `Catalog Halaman ${String(idx + 1).padStart(2, "0")} ${catalogPrefix}`, `2026-01-${day}T00:00:00Z`]
    );
  }
  await pool.query(
    `INSERT INTO product_variant(id,product_id,sku,price,is_default,color,size,jubelio_item_id) VALUES
      ($1,$4,$1,'10000',true,'Red','S',980001),
      ($2,$4,$2,'20000',false,'Red','M',980002),
      ($3,$4,$3,'30000',false,'Blue','L',980003),
      ($5,$5,$5,'5000',true,NULL,NULL,980004),
      ($6,$6,$6,'5000',true,NULL,NULL,980005)`,
    [zero, redM, blueL, mixed, unknown, held]
  );
  // Produk empty memakai varian zero terpisah agar URL langsung dapat diuji.
  await pool.query(
    "INSERT INTO product_variant(id,product_id,sku,price,is_default,jubelio_item_id) VALUES($1,$2,$1,'10000',true,980006)",
    [emptyVariant, empty]
  );
  await pool.query(
    `INSERT INTO product_variant(id,product_id,sku,price,is_default,color,size,jubelio_item_id) VALUES
      ($1,$6,$1,'25000',true,'Red','M',980101),
      ($2,$6,$2,'27000',false,'Red','L',980102),
      ($3,$6,$3,'29000',false,'Blue','M',980103),
      ($4,$7,$4,'21000',true,'Red','M',980104),
      ($5,$7,$5,'31000',false,'Blue','L',980105)`,
    [multiRedM, multiRedL, multiBlueM, fallbackDefaultM, fallbackOtherL, multi, fallbackProd]
  );
  // Matriks spec #10: S hitam, M hitam/putih, L hitam, XL hitam (lebih murah tapi habis),
  // XXL tidak terhubung Jubelio, dan label kosong.
  await pool.query(
    `INSERT INTO product_variant(id,product_id,sku,price,is_default,color,size,jubelio_item_id) VALUES
      ($1,$9,$1,'50000',true,'Hitam','S',980201),
      ($2,$9,$2,'55000',false,'Hitam','M',980202),
      ($3,$9,$3,'55000',false,'Putih','M',980203),
      ($4,$9,$4,'60000',false,'Hitam','L',980204),
      ($5,$9,$5,'5000',false,'Hitam','XL',980205),
      ($6,$9,$6,'4000',false,'Hitam','XXL',NULL),
      ($7,$9,$7,'45000',false,'Hitam','   ',980206),
      ($8,$10,$8,'70000',true,'Hitam',NULL,980207)`,
    [
      matrixSBlack,
      matrixMBlack,
      matrixMWhite,
      matrixLBlack,
      matrixXLBlack,
      matrixUnlinkedXXL,
      matrixBlankSize,
      noSizeVariant,
      sizeMatrixProd,
      noSizeProd,
    ]
  );
  await pool.query(
    `INSERT INTO product_image(id,variant_id,url,display_order) VALUES
      ($1,$2,$3,0),
      ($4,$5,$6,0)`,
    [
      `${fallbackDefaultM}-img`,
      fallbackDefaultM,
      fallbackDefaultImageUrl,
      `${fallbackOtherL}-img`,
      fallbackOtherL,
      fallbackOtherImageUrl,
    ]
  );
  for (const [idx, label] of shoeSizeLabels.entries()) {
    await pool.query(
      `INSERT INTO product_variant(id,product_id,sku,price,is_default,color,size,jubelio_item_id)
        VALUES($1,$2,$1,'799000',$3,'Putih',$4,$5)`,
      [shoeVariants[idx], shoeSizesProd, idx === 0, label, 980300 + idx]
    );
  }
  for (const [idx, productId] of pageFillerProducts.entries()) {
    await pool.query(
      `INSERT INTO product_variant(id,product_id,sku,price,is_default,color,size,jubelio_item_id)
        VALUES($1,$2,$1,'90000',true,'Hitam','M',$3)`,
      [pageFillerVariants[idx], productId, 980400 + idx]
    );
  }
  await pool.query(
    `INSERT INTO product_variant(id,product_id,sku,price,is_default,color,size,jubelio_item_id)
      VALUES($1,$2,$1,'95000',false,'Hitam','L',980499)`,
    [pageFillerLastExtraL, pageFillerLast]
  );
  for (const variant of variants) {
    for (const branch of [branchA, branchB]) {
      await pool.query(
        `INSERT INTO branch_stock(branch_id,product_variant_id,stock,available_stock,pending_remote_stock)
          VALUES($1,$2,10,$3,$4)`,
        [branch, variant, variant === unknown ? null : variant === redM && branch === branchA ? 3 :
          variant === blueL && branch === branchB ? 1 : variant === held ? 2 : 0,
         variant === redM && branch === branchA ? 1 : variant === held ? 2 : 0]
      );
    }
  }
  const detailStockMatrix: Array<[string, string, number]> = [
    [multiRedM, firstBranch, 2],
    [multiRedM, secondBranch, 4],
    [multiRedL, firstBranch, 3],
    [multiRedL, secondBranch, 5],
    [multiBlueM, firstBranch, 2],
    [multiBlueM, secondBranch, 3],
    [fallbackDefaultM, firstBranch, 3],
    [fallbackDefaultM, secondBranch, 0],
    [fallbackOtherL, firstBranch, 0],
    [fallbackOtherL, secondBranch, 2],
  ];
  for (const [variantId, branchId, availableStock] of detailStockMatrix) {
    await pool.query(
      `INSERT INTO branch_stock(branch_id,product_variant_id,stock,available_stock,pending_remote_stock)
        VALUES($1,$2,10,$3,0)`,
      [branchId, variantId, availableStock]
    );
  }
  const catalogStockMatrix: Array<[string, string, number]> = [
    [matrixSBlack, firstBranch, 0],
    [matrixSBlack, secondBranch, 3],
    [matrixMBlack, firstBranch, 0],
    [matrixMBlack, secondBranch, 0],
    [matrixMWhite, firstBranch, 5],
    [matrixMWhite, secondBranch, 0],
    [matrixLBlack, firstBranch, 2],
    [matrixLBlack, secondBranch, 1],
    [matrixXLBlack, firstBranch, 0],
    [matrixXLBlack, secondBranch, 0],
    [matrixUnlinkedXXL, firstBranch, 0],
    [matrixUnlinkedXXL, secondBranch, 0],
    [matrixBlankSize, firstBranch, 0],
    [matrixBlankSize, secondBranch, 0],
    [noSizeVariant, firstBranch, 4],
    [noSizeVariant, secondBranch, 0],
  ];
  for (const [idx, variantId] of shoeVariants.entries()) {
    catalogStockMatrix.push([variantId, firstBranch, idx % 2 === 0 ? 3 : 0]);
    catalogStockMatrix.push([variantId, secondBranch, idx % 3 === 0 ? 2 : 0]);
  }
  for (const variantId of pageFillerVariants) {
    catalogStockMatrix.push([variantId, firstBranch, 2]);
    catalogStockMatrix.push([variantId, secondBranch, 0]);
  }
  catalogStockMatrix.push([pageFillerLastExtraL, firstBranch, 0]);
  catalogStockMatrix.push([pageFillerLastExtraL, secondBranch, 0]);
  for (const [variantId, branchId, availableStock] of catalogStockMatrix) {
    await pool.query(
      `INSERT INTO branch_stock(branch_id,product_variant_id,stock,available_stock,pending_remote_stock)
        VALUES($1,$2,10,$3,0)`,
      [branchId, variantId, availableStock]
    );
  }
  context = await browser.newContext({ baseURL });
  const login = await context.request.post("/api/auth/sign-in/email", { data: TEST_USERS.store });
  expect(login.ok(), await login.text()).toBe(true);
});

test("Fase 4: kandidat harga, stok, label persis dan batas harga sebelum pagination", async () => {
  await pool.query(
    "INSERT INTO product(id,name,slug,base_price,status,created_at) VALUES($1,$1,$1,300000,'aktif','2020-01-01')",
    [priceProduct]
  );
  const labels = ["M", "L", "A/L", "AL", "A/L AB"];
  for (const [i, variant] of priceVariants.entries()) {
    await pool.query(
      "INSERT INTO product_variant(id,product_id,sku,price,is_default,size,jubelio_item_id) VALUES($1,$2,$1,$3,$4,$5,$6)",
      [variant, priceProduct, [200000, 300000, 310000, 320000, 330000][i], i === 0, labels[i], 981500 + i]
    );
    await pool.query(
      "INSERT INTO branch_stock(branch_id,product_variant_id,stock,available_stock,pending_remote_stock) VALUES ($1,$2,3,3,0)",
      [i === 1 ? branchB : branchA, variant]
    );
  }
  await pool.query(
    `INSERT INTO price_change_batch(id,actor_identity,request_key,fingerprint,source,state,row_count,applied_count,unchanged_count,failed_count,pending_count)
     VALUES ($1,'seed','931bf6a1-26e6-4be5-9bab-ca6bad87c720',$2,'manual','applied',1,1,0,0,0)`,
    [priceProduct, "a".repeat(64)]
  );
  await pool.query(
    `INSERT INTO variant_price_revision(id,variant_id,revision_no,action,target_unit_price,source_unit_price,
      effective_unit_price,previous_effective_unit_price,markdown_active,previous_markdown_active,batch_id,batch_row_id,actor_identity)
     VALUES ('e2e-f4-rev',$1,1,'set_price',250000,300000,250000,300000,true,false,$2,'e2e-f4-row','seed')`,
    [priceVariants[1], priceProduct]
  );
  await pool.query("INSERT INTO variant_price_current(variant_id,revision_id,version) VALUES($1,'e2e-f4-rev',1)", [priceVariants[1]]);
  const read = async (path: string) => {
    const res = await context.request.get("/api/products" + path);
    expect(res.status()).toBe(200);
    return res.json();
  };
  // Produk uji bertanggal lebih lama dari seluruh 22 produk fixture katalog.
  const initial = await read("?limit=20");
  expect(initial.data.map((item: { id: string }) => item.id)).not.toContain(priceProduct);
  const options = await read("/sizes?branch=" + encodeURIComponent(branchA));
  expect(options.data).toEqual(expect.arrayContaining(["A/L", "AL", "A/L AB"]));
  expect((await read("/sizes?brand=unknown-f4")).data).toEqual([]);
  expect((await read("/sizes?branch=" + encodeURIComponent(branchB))).data).not.toContain("A/L AB");
  expect((await read("/sizes?branch=jubelio%3Abranch%3Aunknown")).data).toEqual([]);
  expect((await context.request.get("/api/products/sizes?brand=a&brand=b")).status()).toBe(400);
  const ordered = (page: number) => read("?search=" + catalogPrefix +
    "&size=M&size=L&sortBy=price&sortOrder=asc&limit=10&page=" + page);
  const first = await ordered(1);
  const second = await ordered(2);
  expect(second.pagination).toMatchObject({ total: 20, totalPages: 2 });
  expect([...first.data, ...second.data].map(item => item.id)).toEqual([sizeMatrixProd, ...pageFillerProducts]);
  expect(first.data[0].price).toBe("55000");
  expect(second.data[9].price).toBe("90000");
  const list = (query: string) => read("?search=" + priceProduct + "&" + query);
  const both = "size=M&size=L";
  const sale = both + "&hasDiscount=true";
  expect((await list(both)).data[0]).toMatchObject({ price: "200000", markdownActive: false });
  for (const query of [sale, "hasDiscount=true", sale + "&minPrice=250000&maxPrice=250000"]) {
    expect((await list(query)).data[0]).toMatchObject({ price: "250000", sourcePrice: "300000", markdownActive: true });
  }
  for (const query of ["size=M&hasDiscount=true", sale + "&maxPrice=225000",
    sale + "&branch=" + encodeURIComponent(branchA), both + "&minPrice=225000"]) {
    const result = await list(query);
    expect(result.pagination.total).toBe(0);
    expect(result.data).toEqual([]);
  }
  for (const [label, price] of [["A/L", "310000"], ["AL", "320000"], ["A/L AB", "330000"]]) {
    expect((await list("size=" + encodeURIComponent(label))).data[0].price).toBe(price);
  }
  const page = await context.newPage();
  try {
    await page.goto("/products?search=" + priceProduct + "&" + sale);
    const card = page.getByTestId("product-card");
    await expect(card).toContainText("250.000");
    await expect(card).toContainText("300.000");
    await expect(card).toContainText("17%");
  } finally {
    await page.close();
  }
});

test.afterAll(async () => {
  await context?.close();
  if (pool) { await cleanup(); await pool.end(); }
});

test.beforeEach(async () => {
  await pool.query("DELETE FROM cart_item WHERE variant_id = ANY($1::text[])", [allVariants]);
});

test("API menolak stok nol, null, dan stok yang seluruhnya tertahan", async () => {
  for (const variantId of [zero, unknown, held]) {
    const response = await context.request.post("/api/cart/items", {
      data: { variantId, branchId: branchA, quantity: 1 },
    });
    expect(response.status(), variantId).toBe(400);
    expect((await response.json()).success).toBe(false);
  }
  const cart = await (await context.request.get("/api/cart")).json();
  expect(cart.data.items.filter((i: { variantId: string }) => variants.includes(i.variantId))).toEqual([]);
});

test("katalog dan detail hanya mengembalikan stok tersedia dengan harga dan pagination sesuai", async () => {
  const list = async (query = "") => (await context.request.get(`/api/products?search=${prefix}${query}`)).json();
  const catalog = await list("&limit=1");
  expect(catalog.data.map((p: { id: string }) => p.id)).toEqual([mixed]);
  expect(catalog.pagination).toMatchObject({ total: 1, totalPages: 1 });
  expect(catalog.data[0]).toMatchObject({ price: "20000", sourcePrice: "20000", hasStock: true });
  const branchFiltered = await list(`&branch=${branchB}`);
  expect(branchFiltered.data.map((p: { id: string }) => p.id)).toEqual([mixed]);
  expect(branchFiltered.data[0].price).toBe("30000");
  expect((await list("&maxPrice=10000")).pagination.total).toBe(0);
  const detail = await (await context.request.get(`/api/products/${mixed}`)).json();
  expect(detail.data.variants.map((v: { id: string }) => v.id).sort()).toEqual([redM, blueL].sort());
  expect(detail.data.sizes.sort()).toEqual(["L", "M"]);
  const red = detail.data.variants.find((v: { id: string }) => v.id === redM);
  expect(red.branchStock.map((b: { branchId: string; available: number }) => [b.branchId, b.available])).toEqual([[branchA, 2]]);
  const soldOut = await (await context.request.get(`/api/products/${empty}`)).json();
  expect(soldOut.data.variants).toEqual([]);
  expect(soldOut.data.sizes).toEqual([]);
});

test("homepage manual dan filter menyembunyikan produk habis sebelum limit", async () => {
  for (const [suffix, content] of [
    ["manual", { mode: "manual" }],
    ["filter", { mode: "filter", filter: { search: prefix }, limit: 1 }],
    ["price", { mode: "filter", filter: { search: prefix, maxPrice: "10000" }, limit: 1 }],
  ] as const) {
    await pool.query("INSERT INTO homepage_section(id,type,title,content) VALUES($1,'carousel_product',$1,$2)",
      [`${prefix}-${suffix}`, JSON.stringify(content)]);
  }
  for (const [index, id] of products.entries()) {
    await pool.query("INSERT INTO homepage_section_product(section_id,product_id,display_order) VALUES($1,$2,$3)",
      [`${prefix}-manual`, id, index]);
  }
  const home = await (await context.request.get("/api/homepage")).json();
  for (const suffix of ["manual", "filter"]) {
    const section = home.data.find((s: { id: string }) => s.id === `${prefix}-${suffix}`);
    expect(section.products.map((p: { id: string }) => p.id)).toEqual([mixed]);
    expect(section.products[0].price).toBe("20000");
  }
  expect(home.data.find((s: { id: string }) => s.id === `${prefix}-price`).products).toEqual([]);
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: `${prefix}-manual`, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: `Stock Visibility ${empty}`, exact: true })).toHaveCount(0);
  } finally { await page.close(); }
});

test("browser hanya menawarkan kombinasi tersedia dan membatasi quantity sebelum add", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`/products/${mixed}`);
    await page.getByRole("button", { name: "Red", exact: true }).click();
    await expect(page.getByRole("button", { name: "S", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "M", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "L", exact: true })).toHaveCount(0);
    const add = page.getByRole("button", { name: "Masukkan Keranjang", exact: true });
    await expect(page.getByRole("button", { name: new RegExp(branchNameB) })).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(branchNameA) })).toHaveAttribute("aria-pressed", "true");
    await expect(add).toBeEnabled();
    await page.getByRole("button", { name: "Tambah jumlah", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Jumlah", exact: true })).toHaveValue("2");
    await expect(page.getByRole("button", { name: "Tambah jumlah", exact: true })).toBeDisabled();
    await add.click();
    await expect(page.getByText("Produk berhasil ditambahkan ke keranjang!")).toBeVisible();
    const cart = await (await context.request.get("/api/cart")).json();
    expect(cart.data.items.find((i: { variantId: string }) => i.variantId === redM)).toMatchObject({
      branchId: branchA,
      quantity: 2,
    });
    await page.getByRole("button", { name: "Blue", exact: true }).click();
    await expect(page.getByRole("button", { name: "M", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "L", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: new RegExp(branchNameB) })).toHaveAttribute("aria-pressed", "true");
    await expect(add).toBeEnabled();
    await expect(page.getByRole("textbox", { name: "Jumlah", exact: true })).toHaveValue("1");
    await expect(page.getByRole("button", { name: "Tambah jumlah", exact: true })).toBeDisabled();
    await page.goto(`/products/${empty}`);
    await expect(
      page.getByRole("main").getByText("Stok habis", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Masukkan Keranjang", exact: true })).toBeDisabled();
    await page.goto(`/products?search=${prefix}`);
    const mixedLinks = page.getByRole("link", {
      name: `Stock Visibility ${mixed}`,
      exact: true,
    });
    await expect(mixedLinks).toHaveCount(2);
    await expect(mixedLinks.nth(0)).toBeVisible();
    await expect(mixedLinks.nth(1)).toBeVisible();
    await expect(page.getByRole("link", { name: `Stock Visibility ${empty}`, exact: true })).toHaveCount(0);
  } finally { await page.close(); }
});

test("keranjang membatasi tombol quantity dan tetap menyimpan item yang kemudian habis", async () => {
  const added = await context.request.post("/api/cart/items", { data: { variantId: redM, branchId: branchA, quantity: 2 } });
  expect(added.status()).toBe(200);
  const cart = await (await context.request.get("/api/cart")).json();
  const item = cart.data.items.find((i: { variantId: string }) => i.variantId === redM);
  expect(item.available).toBe(2);
  const page = await context.newPage();
  try {
    await page.goto("/cart");
    await expect(page.getByRole("heading", { name: `Stock Visibility ${mixed}`, exact: true })).toBeVisible();
    const row = page.getByRole("heading", { name: `Stock Visibility ${mixed}`, exact: true }).locator("xpath=ancestor::div[contains(@class, 'bg-card')][1]");
    await expect(row.getByRole("button", { name: "Tambah jumlah", exact: true })).toBeDisabled();
    await pool.query("UPDATE branch_stock SET available_stock=0 WHERE product_variant_id=$1 AND branch_id=$2", [redM, branchA]);
    await page.reload();
    await expect(row.getByText("Stok habis", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Tambah jumlah", exact: true })).toBeDisabled();
    const after = await (await context.request.get("/api/cart")).json();
    expect(after.data.items.find((i: { id: string }) => i.id === item.id)).toMatchObject({ quantity: 2, available: 0 });
  } finally {
    await pool.query("UPDATE branch_stock SET available_stock=3 WHERE product_variant_id=$1 AND branch_id=$2", [redM, branchA]);
    await page.close();
  }
});

test("cabang nonaktif atau mapping hilang tidak meloloskan quantity item lama", async () => {
  const added = await context.request.post("/api/cart/items", { data: { variantId: redM, branchId: branchA, quantity: 1 } });
  expect(added.status()).toBe(200);
  const cart = await (await context.request.get("/api/cart")).json();
  const item = cart.data.items.find((i: { variantId: string }) => i.variantId === redM);
  try {
    await pool.query("UPDATE branch SET status='nonaktif' WHERE id=$1", [branchA]);
    expect((await context.request.put(`/api/cart/items/${item.id}`, { data: { quantity: 1 } })).status()).toBe(400);
    const list = await (await context.request.get(`/api/products?search=${prefix}&branch=${branchA}`)).json();
    expect(list.pagination.total).toBe(0);
    await pool.query("UPDATE branch SET status='aktif' WHERE id=$1", [branchA]);
    await pool.query("UPDATE product_variant SET jubelio_item_id=NULL WHERE id=$1", [redM]);
    expect((await context.request.put(`/api/cart/items/${item.id}`, { data: { quantity: 1 } })).status()).toBe(400);
    const detail = await (await context.request.get(`/api/products/${mixed}`)).json();
    expect(detail.data.variants.map((v: { id: string }) => v.id)).toEqual([blueL]);
  } finally {
    await pool.query("UPDATE branch SET status='aktif' WHERE id=$1", [branchA]);
    await pool.query("UPDATE product_variant SET jubelio_item_id=980002 WHERE id=$1", [redM]);
  }
});

test("quantity kumulatif dibatasi stok termasuk request konkuren dan update", async () => {
  const add = (quantity: number) => context.request.post("/api/cart/items", {
    data: { variantId: redM, branchId: branchA, quantity },
  });
  expect((await add(3)).status()).toBe(400); // 3 available - 1 pending = 2.
  const responses = await Promise.all([add(1), add(1), add(1)]);
  expect(responses.map(r => r.status()).sort()).toEqual([200, 200, 400]);
  const cart = await (await context.request.get("/api/cart")).json();
  const item = cart.data.items.find((i: { variantId: string }) => i.variantId === redM);
  expect(item.quantity).toBe(2);
  const update = (quantity: number) => context.request.put(`/api/cart/items/${item.id}`, { data: { quantity } });
  expect((await update(3)).status()).toBe(400);
  expect((await update(1)).status()).toBe(200);
  try {
    await pool.query("UPDATE branch_stock SET available_stock=0 WHERE product_variant_id=$1 AND branch_id=$2", [redM, branchA]);
    expect((await update(1)).status()).toBe(400);
    const after = await (await context.request.get("/api/cart")).json();
    expect(after.data.items.find((i: { id: string }) => i.id === item.id).quantity).toBe(1);
  } finally {
    await pool.query("UPDATE branch_stock SET available_stock=3 WHERE product_variant_id=$1 AND branch_id=$2", [redM, branchA]);
  }
});

test("detail memilih cabang otomatis, memprioritaskan filter awal, dan mereset ke cabang pertama saat varian berubah", async () => {
  const page = await context.newPage();
  try {
    // AC4: masuk langsung tanpa filter memilih cabang pertama dan bisa langsung tambah ke keranjang.
    await page.goto(`/products/${multi}`);
    const firstBranchBtn = page.getByRole("button", { name: new RegExp(firstBranchName) });
    const secondBranchBtn = page.getByRole("button", { name: new RegExp(secondBranchName) });
    const addBtn = page.getByRole("button", { name: "Masukkan Keranjang", exact: true });

    await expect(firstBranchBtn).toHaveAttribute("aria-pressed", "true");
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "false");
    await expect(addBtn).toBeEnabled();
    await addBtn.click();
    await expect(page.getByText("Produk berhasil ditambahkan ke keranjang!")).toBeVisible();
    const cartAfterDirect = await (await context.request.get("/api/cart")).json();
    expect(
      cartAfterDirect.data.items.find((i: { variantId: string }) => i.variantId === multiRedM)
    ).toMatchObject({ branchId: firstBranch, quantity: 1 });

    // AC5: masuk dengan ?branch=secondBranch memprioritaskan cabang kedua meski cabang pertama urutan atas.
    await page.goto(`/products/${multi}?branch=${encodeURIComponent(secondBranch)}`);
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");
    await expect(firstBranchBtn).toHaveAttribute("aria-pressed", "false");

    // Klik ulang warna dan size aktif tidak menimpa pilihan cabang.
    await page.getByRole("button", { name: "Red", exact: true }).click();
    await page.getByRole("button", { name: "M", exact: true }).click();
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");

    // AC6 & AC8: ganti size ke L memilih ulang cabang pertama meski cabang kedua masih tersedia,
    // mereset jumlah ke 1, mengumumkan cabang terpilih tanpa memindahkan fokus.
    await page.getByRole("button", { name: "Tambah jumlah", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Jumlah", exact: true })).toHaveValue("2");
    const sizeLBtn = page.getByRole("button", { name: "L", exact: true });
    await sizeLBtn.click();
    await expect(firstBranchBtn).toHaveAttribute("aria-pressed", "true");
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("textbox", { name: "Jumlah", exact: true })).toHaveValue("1");
    await expect(
      page.getByRole("main").getByRole("status").filter({
        hasText: `Cabang terpilih: ${firstBranchName}`,
      })
    ).toHaveCount(1);
    await expect(sizeLBtn).toBeFocused();

    // Ganti warna ke Blue memilih ulang cabang pertama dan mereset jumlah.
    await page.getByRole("button", { name: "Blue", exact: true }).click();
    await expect(firstBranchBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("textbox", { name: "Jumlah", exact: true })).toHaveValue("1");

    // AC6 & AC8: pilih cabang kedua via keyboard, naikkan jumlah, lalu tambah ke keranjang.
    await secondBranchBtn.focus();
    await page.keyboard.press("Enter");
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Tambah jumlah", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Jumlah", exact: true })).toHaveValue("2");
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");
    await addBtn.click();
    await expect(page.getByText("Produk berhasil ditambahkan ke keranjang!")).toBeVisible();
    const cartAfterManual = await (await context.request.get("/api/cart")).json();
    expect(
      cartAfterManual.data.items.find((i: { variantId: string }) => i.variantId === multiBlueM)
    ).toMatchObject({ branchId: secondBranch, quantity: 2 });
  } finally {
    await page.close();
  }
});

test("detail menyelaraskan varian saat default tidak tersedia di cabang filter dan mengabaikan parameter tidak valid", async () => {
  const page = await context.newPage();
  try {
    // AC5 edge case 1: default M hanya di firstBranch, L tersedia di secondBranch (termasuk foto varian).
    await page.goto(`/products/${fallbackProd}?branch=${encodeURIComponent(secondBranch)}`);
    await expect(page.getByRole("button", { name: "Blue", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "L", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: new RegExp(secondBranchName) })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: /Rp\s*31\.000/ })).toBeVisible();
    await expect(
      page.getByRole("img", { name: `Detail Branch ${fallbackProd}`, exact: true })
    ).toHaveAttribute("src", fallbackOtherImageUrl);

    // AC5 edge case 2: parameter tidak valid jatuh kembali ke default + cabang pertama (foto default M).
    await page.goto(`/products/${fallbackProd}?branch=cabang-tidak-valid`);
    await expect(page.getByRole("button", { name: "Red", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "M", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: new RegExp(firstBranchName) })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: /Rp\s*21\.000/ })).toBeVisible();
    await expect(
      page.getByRole("img", { name: `Detail Branch ${fallbackProd}`, exact: true })
    ).toHaveAttribute("src", fallbackDefaultImageUrl);

    // AC5 edge case 2: parameter berulang diabaikan.
    await page.goto(
      `/products/${fallbackProd}?branch=${encodeURIComponent(firstBranch)}&branch=${encodeURIComponent(secondBranch)}`
    );
    await expect(page.getByRole("button", { name: "Red", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: new RegExp(firstBranchName) })).toHaveAttribute("aria-pressed", "true");
  } finally {
    await page.close();
  }
});

test("detail menolak submit saat stok cabang berubah menjadi habis tanpa memindahkan cabang otomatis", async () => {
  const page = await context.newPage();
  try {
    await page.goto(`/products/${multi}?branch=${encodeURIComponent(secondBranch)}`);
    const secondBranchBtn = page.getByRole("button", { name: new RegExp(secondBranchName) });
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");

    await pool.query(
      "UPDATE branch_stock SET available_stock=0 WHERE product_variant_id=$1 AND branch_id=$2",
      [multiRedM, secondBranch]
    );

    const [addResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/api/cart/items") &&
          response.request().method() === "POST"
      ),
      page.getByRole("button", { name: "Masukkan Keranjang", exact: true }).click(),
    ]);
    expect(addResponse.status()).toBe(400);
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");
    const cart = await (await context.request.get("/api/cart")).json();
    expect(cart.data.items.filter((i: { variantId: string }) => i.variantId === multiRedM)).toEqual([]);
  } finally {
    await pool.query(
      "UPDATE branch_stock SET available_stock=4 WHERE product_variant_id=$1 AND branch_id=$2",
      [multiRedM, secondBranch]
    );
    await page.close();
  }
});

test("katalog menampilkan status size lintas warna, menghormati filter cabang, pagination scroll, dan membawa cabang ke detail (AC1–AC3, AC5)", async () => {
  // AC1 & AC3: API tanpa filter mengembalikan sizeAvailability terurut pada halaman 1 & 2 tanpa varian tidak terhubung/kosong dan harga tidak terpengaruh XL habis.
  const page1 = await (
    await context.request.get(`/api/products?search=${catalogPrefix}&limit=20&page=1`)
  ).json();
  const page2 = await (
    await context.request.get(`/api/products?search=${catalogPrefix}&limit=20&page=2`)
  ).json();
  expect(page1.pagination.total).toBe(22);
  expect(page1.data.length).toBe(20);
  expect(page2.data.length).toBe(2);

  const matrixUnfiltered = page1.data.find((p: { id: string }) => p.id === sizeMatrixProd);
  expect(matrixUnfiltered.price).toBe("50000");
  expect(matrixUnfiltered.sizeAvailability).toEqual([
    { size: "S", available: true },
    { size: "M", available: true },
    { size: "L", available: true },
    { size: "XL", available: false },
  ]);
  const noSizeUnfiltered = page1.data.find((p: { id: string }) => p.id === noSizeProd);
  expect(noSizeUnfiltered.sizeAvailability).toEqual([]);
  const shoeUnfiltered = page1.data.find((p: { id: string }) => p.id === shoeSizesProd);
  expect(shoeUnfiltered.sizeAvailability.map((s: { size: string }) => s.size)).toEqual([...shoeSizeLabels]);
  const page2Last = page2.data.find((p: { id: string }) => p.id === pageFillerLast);
  expect(page2Last.sizeAvailability).toEqual([
    { size: "M", available: true },
    { size: "L", available: false },
  ]);

  // AC2: API dengan filter secondBranch menandai M & XL habis dan menyembunyikan noSizeProd.
  const filtered = await (
    await context.request.get(
      `/api/products?search=${catalogPrefix}&branch=${encodeURIComponent(secondBranch)}`
    )
  ).json();
  expect(filtered.pagination.total).toBe(2);
  expect(filtered.data.map((p: { id: string }) => p.id)).not.toContain(noSizeProd);
  const matrixFiltered = filtered.data.find((p: { id: string }) => p.id === sizeMatrixProd);
  expect(matrixFiltered.sizeAvailability).toEqual([
    { size: "S", available: true },
    { size: "M", available: false },
    { size: "L", available: true },
    { size: "XL", available: false },
  ]);

  // Browser: halaman 1 + scroll ke halaman 2 + filter cabang lewat UI + reset + klik tautan foto & nama.
  const page = await context.newPage();
  const main = page.getByRole("main");
  try {
    await page.goto(`/products?search=${catalogPrefix}`);
    await expect(main.getByText("Menampilkan 20 dari 22 produk")).toBeVisible();
    const matrixCard = main
      .getByTestId("product-card")
      .filter({ hasText: `Catalog Size Matrix ${catalogPrefix}` });
    const sizeList = matrixCard.getByRole("list", { name: "Ketersediaan ukuran" });
    await expect(sizeList).toBeVisible();
    await expect(sizeList.getByRole("button")).toHaveCount(0);
    await expect(sizeList.getByRole("listitem")).toHaveCount(4);
    await expect(sizeList).toContainText("S, tersedia");
    await expect(sizeList).toContainText("M, tersedia");
    await expect(sizeList).toContainText("L, tersedia");
    await expect(sizeList).toContainText("XL, habis");
    const matrixLinks = matrixCard.getByRole("link");
    await expect(matrixLinks).toHaveCount(2);
    await expect(matrixLinks.nth(0)).toHaveAttribute("href", `/products/${sizeMatrixProd}`);
    await expect(matrixLinks.nth(1)).toHaveAttribute("href", `/products/${sizeMatrixProd}`);

    const noSizeCard = main
      .getByTestId("product-card")
      .filter({ hasText: `Catalog Tanpa Size ${catalogPrefix}` });
    await expect(noSizeCard.getByRole("list", { name: "Ketersediaan ukuran" })).toHaveCount(0);

    // AC3: scroll ke bawah memuat halaman kedua dan menampilkan status size kartu halaman 2.
    const page2ResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/products") &&
        res.url().includes("page=2") &&
        res.status() === 200
    );
    await main.getByTestId("product-card").last().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page2ResponsePromise;
    await expect(main.getByText("Menampilkan 22 dari 22 produk")).toBeVisible();
    const page2Card = main
      .getByTestId("product-card")
      .filter({ hasText: `Catalog Halaman 19 ${catalogPrefix}` });
    const page2SizeList = page2Card.getByRole("list", { name: "Ketersediaan ukuran" });
    await expect(page2SizeList).toContainText("M, tersedia");
    await expect(page2SizeList).toContainText("L, habis");

    // AC2 & AC3: ubah filter cabang lewat UI dan pastikan daftar & halaman di-reset.
    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    const branchSelect = page.getByRole("dialog")
      .locator("select")
      .filter({ has: page.locator("option", { hasText: "Semua cabang" }) });
    await expect(branchSelect.locator(`option[value="${secondBranch}"]`)).toBeAttached();
    await branchSelect.selectOption(secondBranch);
    await page.getByRole("button", { name: "Lihat Produk", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`branch=${encodeURIComponent(secondBranch)}`));
    await expect(main.getByText("Menampilkan 2 dari 2 produk")).toBeVisible();
    await expect(
      main.getByTestId("product-card").filter({ hasText: `Catalog Tanpa Size ${catalogPrefix}` })
    ).toHaveCount(0);
    await expect(
      main.getByTestId("product-card").filter({ hasText: `Catalog Halaman 19 ${catalogPrefix}` })
    ).toHaveCount(0);

    const filteredCard = main
      .getByTestId("product-card")
      .filter({ hasText: `Catalog Size Matrix ${catalogPrefix}` });
    const filteredSizeList = filteredCard.getByRole("list", {
      name: "Ketersediaan ukuran",
    });
    const sItem = filteredSizeList.getByRole("listitem").filter({ hasText: "S, tersedia" });
    const mItem = filteredSizeList.getByRole("listitem").filter({ hasText: "M, habis" });
    const xlItem = filteredSizeList.getByRole("listitem").filter({ hasText: "XL, habis" });
    await expect(filteredSizeList).toContainText("L, tersedia");
    await expect(sItem).toHaveCSS("text-decoration-line", "none");
    await expect(mItem).toHaveCSS("text-decoration-line", /line-through/);
    await expect(xlItem).toHaveCSS("text-decoration-line", /line-through/);

    const expectedDetailHref = `/products/${sizeMatrixProd}?branch=${encodeURIComponent(secondBranch)}`;
    const links = filteredCard.getByRole("link");
    await expect(links.nth(0)).toHaveAttribute("href", expectedDetailHref);
    await expect(links.nth(1)).toHaveAttribute("href", expectedDetailHref);
    await expect(filteredCard.locator(`[data-href="${expectedDetailHref}"]`)).toHaveCount(1);

    // AC5: klik tautan FOTO menuju detail -> secondBranch otomatis terpilih.
    await links.nth(0).click();
    await expect(page).toHaveURL(new RegExp(`/products/${sizeMatrixProd}\\?branch=`));
    await expect(
      page.getByRole("button", { name: new RegExp(secondBranchName) })
    ).toHaveAttribute("aria-pressed", "true");

    // AC5: kembali ke katalog berfilter, klik tautan NAMA -> secondBranch otomatis terpilih.
    await page.goto(
      `/products?search=${catalogPrefix}&branch=${encodeURIComponent(secondBranch)}`
    );
    await main
      .getByTestId("product-card")
      .filter({ hasText: `Catalog Size Matrix ${catalogPrefix}` })
      .getByRole("link")
      .nth(1)
      .click();
    await expect(page).toHaveURL(new RegExp(`/products/${sizeMatrixProd}\\?branch=`));
    await expect(
      page.getByRole("button", { name: new RegExp(secondBranchName) })
    ).toHaveAttribute("aria-pressed", "true");

    // AC2 & AC3: hapus filter cabang lewat UI -> M kembali tersedia & reset ke halaman 1 (20 dari 22).
    await page.goto(
      `/products?search=${catalogPrefix}&branch=${encodeURIComponent(secondBranch)}`
    );
    await main.getByRole("button", { name: "Hapus cabang " + secondBranchName }).click();
    await expect(page).not.toHaveURL(/branch=/);
    await expect(main.getByText("Menampilkan 20 dari 22 produk")).toBeVisible();
    await expect(
      main
        .getByTestId("product-card")
        .filter({ hasText: `Catalog Size Matrix ${catalogPrefix}` })
        .getByRole("list", { name: "Ketersediaan ukuran" })
    ).toContainText("M, tersedia");
  } finally {
    await page.close();
  }
});

test("viewport responsif tanpa overflow horizontal, aksesibilitas keyboard, dan capture opsional review Fase 3 (AC8)", async () => {
  const viewports = [
    { width: 320, height: 700 },
    { width: 375, height: 812 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ] as const;
  const shouldCapture = process.env.F3_REVIEW === "1";
  const captureDir = path.resolve(process.cwd(), "playwright/mcp/fase-3");
  if (shouldCapture) {
    fs.mkdirSync(captureDir, { recursive: true });
  }

  const page = await context.newPage();
  const main = page.getByRole("main");
  const collectOverflowDiagnostics = async () =>
    page.evaluate(() => {
      const innerWidth = window.innerWidth;
      const scrollWidth = document.documentElement.scrollWidth;
      const offenders = Array.from(document.querySelectorAll<HTMLElement>("*"))
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            testId: el.dataset.testid ?? null,
            className: typeof el.className === "string" ? el.className.slice(0, 80) : "",
            text: (el.textContent ?? "").trim().slice(0, 40),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
          };
        })
        .filter((item) => item.right > innerWidth + 1 && item.width > 0)
        .slice(0, 5);
      return {
        overflow: scrollWidth > innerWidth,
        scrollWidth,
        innerWidth,
        offenders,
      };
    });

  try {
    for (const vp of viewports) {
      await page.setViewportSize(vp);

      await page.goto(`/products?search=${catalogPrefix}`);
      const shoeSizeList = main
        .getByTestId("product-card")
        .filter({ hasText: `Sepatu Lari Profesional Ringan Panjang ${catalogPrefix}` })
        .getByRole("list", { name: "Ketersediaan ukuran" });
      await expect(shoeSizeList).toBeVisible();
      await shoeSizeList.evaluate((el) =>
        el.scrollIntoView({ block: "center", inline: "nearest" })
      );
      const catalogDiag = await collectOverflowDiagnostics();
      expect(
        catalogDiag.overflow,
        `catalog overflow at ${vp.width}x${vp.height}: ${JSON.stringify(catalogDiag)}`
      ).toBe(false);
      if (shouldCapture) {
        await page.screenshot({
          path: path.join(captureDir, `catalog-${vp.width}x${vp.height}.png`),
          fullPage: false,
        });
      }

      await page.goto(`/products/${multi}?branch=${encodeURIComponent(secondBranch)}`);
      const secondBranchBtn = page.getByRole("button", {
        name: new RegExp(secondBranchName),
      });
      await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "true");
      await secondBranchBtn.evaluate((el) =>
        el.scrollIntoView({ block: "center", inline: "nearest" })
      );
      const detailDiag = await collectOverflowDiagnostics();
      expect(
        detailDiag.overflow,
        `detail overflow at ${vp.width}x${vp.height}: ${JSON.stringify(detailDiag)}`
      ).toBe(false);
      if (shouldCapture) {
        await page.screenshot({
          path: path.join(captureDir, `detail-${vp.width}x${vp.height}.png`),
          fullPage: false,
        });
      }
    }

    // Verifikasi pemilihan cabang lewat keyboard (Space) dan live region tidak stale setelah pilih manual.
    const firstBranchBtn = page.getByRole("button", {
      name: new RegExp(firstBranchName),
    });
    const secondBranchBtn = page.getByRole("button", {
      name: new RegExp(secondBranchName),
    });
    await firstBranchBtn.focus();
    await page.keyboard.press("Space");
    await expect(firstBranchBtn).toHaveAttribute("aria-pressed", "true");
    await expect(secondBranchBtn).toHaveAttribute("aria-pressed", "false");
    await expect(main.getByRole("status")).toHaveText("");
  } finally {
    await page.close();
  }
});
