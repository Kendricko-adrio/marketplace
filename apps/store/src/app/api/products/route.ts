import { NextRequest, NextResponse } from "next/server";
import { parseListParams } from "@/lib/list-params";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { listCatalogProducts } from "@/features/products/list-catalog-products-service";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis
 * (`withRequestContext` di export handler membuka scope tersebut).
 */
const log = createModuleLogger("products-list");

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli dari DB/Next/provider
 * tidak pernah masuk log, hanya pesan yang ditulis module ini.
 */
class RouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteLogError";
  }
}

/** HTTP adapter: baca parameter query, delegasikan ke service katalog, map respons & logging. */
async function listProducts(request: NextRequest): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);
    const hasDiscount = searchParams.get("hasDiscount") === "true";
    const { sortBy, sortOrder } = parseListParams(searchParams);

    const result = await listCatalogProducts(searchParams);

    // Nilai query mentah (search/category/brand/branch/harga/size) tidak masuk log;
    // hanya fakta bisnis halaman + boolean filter yang aman.
    log.info(
      `products list loaded: page ${result.pagination.page}, limit ${result.pagination.limit}, returned ${result.data.length}, total ${result.pagination.total}, sortBy ${sortBy}, sortOrder ${sortOrder}, hasDiscount ${hasDiscount}`
    );

    return NextResponse.json(result);
  } catch {
    log.error("products list failed", new RouteLogError("products list failed"));
    return NextResponse.json(
      { success: false, error: "Gagal memuat produk." },
      { status: 500 }
    );
  }
}

/** HTTP entry: wrapper menambahkan `x-request-id` kanonik + satu baris completion. */
export const GET = withRequestContext(listProducts, "products-list");
