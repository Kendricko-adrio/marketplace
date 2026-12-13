import { isValidTargetEntityId } from "@marketplace/db/src/discount-target";
import { DiscountAdministrationError } from "@/lib/discounts-administration";
import { createModuleLogger } from "@/lib/logger";
import {
  readTargetPage,
  type TargetOptionKind,
  type TargetPage,
  type TargetQuery,
} from "./discount-targets-repository";

const log = createModuleLogger("admin-discount-targets-list");

const MAX_SEARCH_LENGTH = 120;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_PAGE = 10000;

export interface ListDiscountTargetsInput {
  kind: unknown;
  search?: unknown;
  brandId?: unknown;
  page?: unknown;
  limit?: unknown;
}

function parsePositiveInt(
  raw: unknown,
  field: string,
  fallback: number,
  max: number
): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > max) {
      throw new DiscountAdministrationError(
        400,
        "INPUT_INVALID",
        `${field} harus bilangan bulat antara 1 dan ${max}`
      );
    }
    return raw;
  }
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) {
    throw new DiscountAdministrationError(
      400,
      "INPUT_INVALID",
      `${field} harus bilangan bulat positif`
    );
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new DiscountAdministrationError(
      400,
      "INPUT_INVALID",
      `${field} harus bilangan bulat antara 1 dan ${max}`
    );
  }
  return value;
}

export async function listDiscountTargets(
  input: ListDiscountTargetsInput
): Promise<TargetPage> {
  try {
    if (input.kind !== "brands" && input.kind !== "products") {
      throw new DiscountAdministrationError(
        400,
        "INPUT_INVALID",
        "kind harus brands atau products"
      );
    }
    const kind: TargetOptionKind = input.kind;

    let search: string | undefined;
    if (input.search !== undefined && input.search !== null && input.search !== "") {
      if (typeof input.search !== "string") {
        throw new DiscountAdministrationError(400, "INPUT_INVALID", "search harus berupa teks");
      }
      const trimmed = input.search.trim();
      if (trimmed.length > MAX_SEARCH_LENGTH) {
        throw new DiscountAdministrationError(
          400,
          "INPUT_INVALID",
          `search maksimal ${MAX_SEARCH_LENGTH} karakter`
        );
      }
      if (trimmed.length > 0) search = trimmed;
    }

    let brandId: string | undefined;
    if (input.brandId !== undefined && input.brandId !== null && input.brandId !== "") {
      if (kind !== "products") {
        throw new DiscountAdministrationError(
          400,
          "INPUT_INVALID",
          "brandId hanya berlaku untuk pencarian produk"
        );
      }
      if (!isValidTargetEntityId(input.brandId)) {
        throw new DiscountAdministrationError(400, "INPUT_INVALID", "brandId tidak valid");
      }
      brandId = input.brandId;
    }

    const page = parsePositiveInt(input.page, "page", 1, MAX_PAGE);
    const limit = parsePositiveInt(input.limit, "limit", DEFAULT_LIMIT, MAX_LIMIT);

    const query: TargetQuery = { kind, search, brandId, page, limit };
    const result = await readTargetPage(query);
    log.info(
      `Target options dimuat (kind ${kind}, page ${page}, limit ${limit}, totalItems ${result.pagination.totalItems})`
    );
    return result;
  } catch (error) {
    const code = error instanceof DiscountAdministrationError ? error.code : "UNEXPECTED";
    log.error(`Muat target options gagal (${code})`);
    throw error;
  }
}
