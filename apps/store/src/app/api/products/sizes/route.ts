import { NextRequest, NextResponse } from "next/server";
import {
  listProductSizes,
  type SizeScope,
} from "@/features/products/list-product-sizes-service";
import { createModuleLogger, withRequestContext } from "@/lib/logger";

const log = createModuleLogger("products-sizes");

class RouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteLogError";
  }
}

function parseSizeScope(params: URLSearchParams): SizeScope | null {
  const scope: SizeScope = {};
  for (const key of ["category", "brand", "branch"] as const) {
    const values = params.getAll(key);
    if (!values.length) continue;
    // ID cabang tersinkronisasi memakai format jubelio:branch:<id>.
    const valid = key === "branch" ? /^[\w.:-]{1,128}$/ : /^[\w.-]{1,128}$/;
    if (values.length !== 1 || !valid.test(values[0])) return null;
    scope[key] = values[0];
  }
  return scope;
}

/** HTTP adapter publik: validasi cakupan filter, muat opsi size, map respons aman. */
async function getProductSizes(request: NextRequest): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);
    const scope = parseSizeScope(searchParams);

    if (!scope) {
      log.warn("products sizes rejected: invalid filter parameters");
      return NextResponse.json(
        { success: false, error: "Parameter filter tidak valid." },
        { status: 400 }
      );
    }

    const sizes = await listProductSizes(scope);

    log.info(
      `products sizes loaded: count ${sizes.length}, hasCategory ${Boolean(scope.category)}, hasBrand ${Boolean(scope.brand)}, hasBranch ${Boolean(scope.branch)}`
    );

    return NextResponse.json({
      success: true,
      data: sizes,
    });
  } catch {
    log.error(
      "products sizes failed",
      new RouteLogError("products sizes failed")
    );
    return NextResponse.json(
      { success: false, error: "Gagal memuat daftar size." },
      { status: 500 }
    );
  }
}

export const GET = withRequestContext(getProductSizes, "products-sizes");
