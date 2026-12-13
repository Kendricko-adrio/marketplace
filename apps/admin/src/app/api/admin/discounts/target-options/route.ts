import { NextRequest } from "next/server";

import { guard } from "@/lib/rbac/guard";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { DiscountAdministrationError } from "@/lib/discounts-administration";
import { listDiscountTargets } from "@/features/discounts/list-discount-targets-service";
import {
  discountFailureResponse,
  discountSuccessResponse,
} from "@/lib/discounts-http";

// =========================================================
// GET /api/admin/discounts/target-options        [discounts:edit]
// =========================================================
// Picker server-side untuk target brand atau produk induk pada editor diskon.
// Tidak mengekspos harga internal, stok cabang, atau akses katalog yang lebih
// luas di luar label pemilihan target.
export const dynamic = "force-dynamic";

const log = createModuleLogger("admin-discount-target-options");

function parseOptionalIntParam(raw: string | null): number | string | undefined {
  if (raw === null || raw === "") return undefined;
  return raw;
}

async function getTargetOptions(request: NextRequest): Promise<Response> {
  const guardResult = await guard("discounts", "edit");
  if (!guardResult.ok) return guardResult.response;
  const { ctx } = guardResult;

  try {
    const params = request.nextUrl.searchParams;
    const allowed = new Set(["kind", "search", "brandId", "page", "limit"]);
    for (const key of params.keys()) {
      if (!allowed.has(key)) {
        throw new DiscountAdministrationError(
          400,
          "INPUT_INVALID",
          "Parameter kueri tidak didukung"
        );
      }
    }

    const pageParam = parseOptionalIntParam(params.get("page"));
    const limitParam = parseOptionalIntParam(params.get("limit"));

    const page =
      typeof pageParam === "string" && /^\d+$/.test(pageParam)
        ? Number(pageParam)
        : pageParam;
    const limit =
      typeof limitParam === "string" && /^\d+$/.test(limitParam)
        ? Number(limitParam)
        : limitParam;

    const result = await listDiscountTargets({
      kind: params.get("kind"),
      search: params.get("search") ?? undefined,
      brandId: params.get("brandId") ?? undefined,
      page,
      limit,
    });

    log.info(
      `discounts target-options (kind ${result.kind}, page ${result.pagination.page}, returned ${result.items.length}, actor ${ctx.user.id}, outcome success)`
    );
    return discountSuccessResponse(result);
  } catch (error) {
    return discountFailureResponse(error, "discounts target-options gagal");
  }
}

export const GET = withRequestContext(
  getTargetOptions,
  "admin-discount-target-options"
);
