import { createModuleLogger } from "@/lib/logger";
import { sortSizes } from "@/lib/size-sort";
import {
  readAvailableSizes,
  type SizeScope,
} from "./product-filter-repository";

export type { SizeScope };

const log = createModuleLogger("product-sizes");

/**
 * Mengambil daftar opsi size unik yang bisa dijual sesuai cakupan kategori,
 * brand, dan cabang, mempertahankan label sumber persis, lalu mengurutkannya
 * memakai aturan urutan katalog (`sortSizes`).
 */
export async function listProductSizes(scope: SizeScope): Promise<string[]> {
  const rawSizes = await readAvailableSizes(scope);
  const uniqueSizes: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawSizes) {
    if (raw.trim().length === 0 || seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    uniqueSizes.push(raw);
  }

  const sorted = sortSizes(uniqueSizes);

  log.debug(
    `product sizes resolved: count ${sorted.length}, hasCategory ${Boolean(scope.category)}, hasBrand ${Boolean(scope.brand)}, hasBranch ${Boolean(scope.branch)}`
  );

  return sorted;
}
