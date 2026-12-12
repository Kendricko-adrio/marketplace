import { createModuleLogger } from "@/lib/logger";
import { sortSizes } from "@/lib/size-sort";
import { readProductSizeRows } from "./product-size-availability-repository";

const log = createModuleLogger("product-size-availability");

export interface ProductSizeAvailabilityItem {
  size: string;
  available: boolean;
}

/**
 * Mengagregasi status ketersediaan setiap size per produk lintas warna
 * (logika minimal satu kombinasi warna + cabang tersedia) dan mengurutkannya
 * memakai aturan urutan katalog (`sortSizes`).
 */
export async function listProductSizeAvailability(
  productIds: readonly string[],
  branchId: string | null
): Promise<Map<string, ProductSizeAvailabilityItem[]>> {
  const result = new Map<string, ProductSizeAvailabilityItem[]>();
  if (productIds.length === 0) {
    return result;
  }

  const rows = await readProductSizeRows(productIds, branchId);
  const byProduct = new Map<string, Map<string, boolean>>();

  for (const productId of productIds) {
    byProduct.set(productId, new Map<string, boolean>());
  }

  for (const row of rows) {
    const label = row.size?.trim() ?? "";
    if (!label) {
      continue;
    }

    let sizeMap = byProduct.get(row.productId);
    if (!sizeMap) {
      sizeMap = new Map<string, boolean>();
      byProduct.set(row.productId, sizeMap);
    }

    sizeMap.set(label, (sizeMap.get(label) ?? false) || row.available);
  }

  for (const [productId, sizeMap] of byProduct.entries()) {
    const sortedLabels = sortSizes([...sizeMap.keys()]);
    result.set(
      productId,
      sortedLabels.map((size) => ({
        size,
        available: sizeMap.get(size) ?? false,
      }))
    );
  }

  log.debug(
    `size availability aggregated: products ${productIds.length}, rows ${rows.length}, branchFiltered ${Boolean(branchId)}`
  );

  return result;
}
