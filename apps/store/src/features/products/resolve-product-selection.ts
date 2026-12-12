import type { ProductVariantDto } from "./get-product-detail";

export interface ProductSelection {
  variantId: string | null;
  branchId: string | null;
}

/**
 * Mengembalikan ID cabang pertama yang memiliki stok bisa dijual pada varian,
 * mengikuti urutan cabang dari data detail produk.
 */
export function firstAvailableBranchId(
  variant: ProductVariantDto
): string | null {
  const availableBranch = variant.branchStock.find((b) => b.available > 0);
  return availableBranch?.branchId ?? null;
}

/**
 * Menentukan pasangan varian dan cabang awal saat membuka halaman detail produk.
 * Preferensi cabang hanya dipakai saat masuk; bila tidak valid atau tidak punya
 * stok pada varian mana pun, jatuh kembali ke pemilihan tanpa filter.
 */
export function resolveProductSelection(
  variants: readonly ProductVariantDto[],
  preferredBranchId: string | null
): ProductSelection {
  const sellableVariants = variants.filter(
    (variant) => firstAvailableBranchId(variant) !== null
  );

  if (sellableVariants.length === 0) {
    return { variantId: null, branchId: null };
  }

  const normalizedPreferred = preferredBranchId?.trim() || null;
  if (normalizedPreferred) {
    const matchingVariants = sellableVariants.filter((variant) =>
      variant.branchStock.some(
        (branch) =>
          branch.branchId === normalizedPreferred && branch.available > 0
      )
    );

    if (matchingVariants.length > 0) {
      const chosenVariant =
        matchingVariants.find((variant) => variant.isDefault) ??
        matchingVariants[0];

      return {
        variantId: chosenVariant.id,
        branchId: normalizedPreferred,
      };
    }
  }

  const fallbackVariant =
    sellableVariants.find((variant) => variant.isDefault) ??
    sellableVariants[0];

  return {
    variantId: fallbackVariant.id,
    branchId: firstAvailableBranchId(fallbackVariant),
  };
}
