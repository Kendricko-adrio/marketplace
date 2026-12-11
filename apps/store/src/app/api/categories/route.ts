import { NextResponse } from "next/server";
import { listStorefrontCategories } from "@/features/products/list-storefront-categories";
import { createModuleLogger, withRequestContext } from "@/lib/logger";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis.
 */
const log = createModuleLogger("categories-route");

/**
 * HTTP adapter: baca kategori aktif yang memiliki produk sellable, lalu map
 * ke status/body existing.
 */
async function getCategories(): Promise<Response> {
  try {
    const allCategories = await listStorefrontCategories();

    // Data bisnis (jumlah kategori) hanya ada di message, bukan field log.
    log.info(`Kategori aktif dimuat: ${allCategories.length}`);

    return NextResponse.json({
      success: true,
      data: allCategories,
    });
  } catch (error) {
    log.error("Kategori gagal dimuat", error);
    return NextResponse.json(
      { success: false, error: "Gagal memuat daftar kategori." },
      { status: 500 }
    );
  }
}

/**
 * GET tanpa argumen di source; framework tetap memanggilnya dengan request
 * runtime, yang diteruskan apa adanya oleh wrapper (`x-request-id` + completion
 * HTTP ditambahkan di sana).
 */
export const GET = withRequestContext(getCategories, "categories-route");
