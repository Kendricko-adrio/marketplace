import { NextResponse } from "next/server";
import { listStorefrontBrands } from "@/features/products/list-storefront-brands";
import { createModuleLogger, withRequestContext } from "@/lib/logger";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis.
 */
const log = createModuleLogger("store-brands");

/**
 * Proyeksi teknis statis untuk jalur kegagalan tak terduga. Nilai yang
 * tertangkap tidak pernah masuk log; kontrak HTTP tetap sama.
 */
class BrandsListLogError extends Error {
  constructor() {
    super("store brands: gagal memuat daftar brand");
    this.name = "BrandsListLogError";
  }
}

async function listBrands(): Promise<Response> {
  try {
    const allBrands = await listStorefrontBrands();

    log.info(`Brand storefront dimuat: ${allBrands.length}`);

    return NextResponse.json({
      success: true,
      data: allBrands,
    });
  } catch {
    log.error("Daftar brand gagal dimuat (outcome error)", new BrandsListLogError());
    return NextResponse.json(
      { success: false, error: "Gagal memuat daftar merek." },
      { status: 500 }
    );
  }
}

export const GET = withRequestContext(listBrands, "store-brands");
