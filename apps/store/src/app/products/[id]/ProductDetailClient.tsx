"use client";

import { useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { ShoppingCart, Minus, Plus, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { sanitizeProductHtml } from "@marketplace/ui";
import { useCart } from "@/providers/cart-provider";
import { computeDiscountPercent } from "@/lib/pricing";
import { sortSizes } from "@/lib/size-sort";
import type {
  ProductDetailDto,
  ProductVariantDto,
} from "@/features/products/get-product-detail";
import {
  firstAvailableBranchId,
  resolveProductSelection,
} from "@/features/products/resolve-product-selection";

export default function ProductDetailClient({
  product,
  preferredBranchId = null,
}: {
  product: ProductDetailDto;
  preferredBranchId?: string | null;
}) {
  const { refreshCart } = useCart();

  const initialSelection = resolveProductSelection(
    product.variants,
    preferredBranchId
  );

  const [quantity, setQuantity] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    initialSelection.variantId
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(
    initialSelection.branchId
  );
  const [branchAnnouncement, setBranchAnnouncement] = useState<{
    key: number;
    text: string;
  } | null>(null);
  const [addingToCart, setAddingToCart] = useState(false);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);

  const sellableVariants = product.variants.filter((v) =>
    v.branchStock.some((b) => b.available > 0)
  );
  const selectedVariant =
    sellableVariants.find((v) => v.id === selectedVariantId) ?? null;
  const selectedColor = selectedVariant?.color ?? null;
  const selectedSize = selectedVariant?.size ?? null;
  const availableColors = [
    ...new Set(
      sellableVariants
        .map((v) => v.color)
        .filter((c): c is string => !!c)
    ),
  ];
  const availableSizes = sortSizes([
    ...new Set(
      sellableVariants
        .filter((v) => v.color === selectedColor)
        .map((v) => v.size)
        .filter((s): s is string => !!s)
    ),
  ]);
  const availableBranches =
    selectedVariant?.branchStock.filter((b) => b.available > 0) ?? [];
  const selectedBranchStock = availableBranches.find(
    (b) => b.branchId === selectedBranchId
  );
  const maxQuantity = selectedBranchStock?.available ?? 0;

  const selectVariant = (variant: ProductVariantDto | undefined) => {
    if (!variant || variant.id === selectedVariantId) return;
    const nextBranchId = firstAvailableBranchId(variant);
    const nextBranch = variant.branchStock.find(
      (b) => b.branchId === nextBranchId && b.available > 0
    );
    setSelectedVariantId(variant.id);
    setSelectedBranchId(nextBranchId);
    setQuantity(1);
    setSelectedImageIndex(0);
    setBranchAnnouncement((prev) =>
      nextBranch
        ? {
            key: (prev?.key ?? 0) + 1,
            text: `Cabang terpilih: ${nextBranch.name}`,
          }
        : null
    );
  };

  const handleAddToCart = async () => {
    if (
      !selectedVariant ||
      !selectedBranchStock ||
      quantity < 1 ||
      quantity > maxQuantity
    ) {
      return;
    }
    setAddingToCart(true);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variantId: selectedVariant.id,
          branchId: selectedBranchId,
          quantity,
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success("Produk berhasil ditambahkan ke keranjang!");
        refreshCart();
      } else {
        toast.error(data.error || "Gagal menambahkan ke keranjang");
      }
    } catch (error) {
      console.error("Error adding to cart:", error);
      toast.error("Terjadi kesalahan. Silakan coba lagi.");
    } finally {
      setAddingToCart(false);
    }
  };

  const currentPrice = parseFloat(selectedVariant?.price || product.basePrice);

  // Only an ACTIVE Markdown shows a coretan, and the original is the SAME
  // variant's source price — the group RRP (product.basePrice) is not used.
  const sourcePrice = selectedVariant?.sourcePrice
    ? parseFloat(selectedVariant.sourcePrice)
    : undefined;
  const originalPrice =
    selectedVariant?.markdownActive && sourcePrice && sourcePrice > currentPrice
      ? sourcePrice
      : undefined;
  const discount = originalPrice
    ? computeDiscountPercent(originalPrice, currentPrice)
    : 0;

  const stockLabel = selectedBranchStock
    ? `Stok terakhir: ${selectedBranchStock.available}`
    : availableBranches.length > 0
      ? "Pilih cabang"
      : "Stok habis";

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12">
        {/* Image Gallery */}
        <div className="min-w-0">
          <div className="aspect-square bg-secondary/50 rounded-xl mb-4 relative">
            {selectedVariant?.images[selectedImageIndex] && (
              <Image
                src={selectedVariant.images[selectedImageIndex]}
                alt={product.name}
                fill
                className="object-cover rounded-xl"
              />
            )}
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 -mx-1 px-1 [scrollbar-width:thin]">
            {(selectedVariant?.images || []).map((img, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setSelectedImageIndex(i)}
                className={`relative shrink-0 w-24 sm:w-28 aspect-square bg-secondary/30 rounded-lg cursor-pointer border-2 ${
                  i === selectedImageIndex
                    ? "border-primary"
                    : "border-transparent hover:border-primary/50"
                } transition-colors overflow-hidden`}
              >
                {img && (
                  <Image src={img} alt="" fill className="object-cover" />
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Product Info */}
        <div className="min-w-0">
          <h1 className="text-3xl font-bold mb-2 break-words [overflow-wrap:anywhere]">
            {product.name}
          </h1>

          <div className="mb-6 text-sm text-muted-foreground">
            <span className="font-medium">{stockLabel}</span>
            <p className="mt-1">Ketersediaan stok dikonfirmasi saat pembayaran.</p>
          </div>

          <div className="mb-8">
            <h2 className="text-4xl font-bold text-primary">
              Rp {currentPrice.toLocaleString("id-ID")}
            </h2>
            {discount > 0 && originalPrice !== undefined && (
              <div className="flex gap-4 items-center mt-2">
                <span className="text-muted-foreground line-through">
                  Rp {originalPrice.toLocaleString("id-ID")}
                </span>
                <Badge variant="destructive">Hemat {discount}%</Badge>
              </div>
            )}
          </div>

          <hr className="my-6 border-border" />

          {/* Color Variants */}
          {availableColors.length > 0 && (
            <div className="mb-6">
              <h3 className="mb-3 font-medium">
                Warna:{" "}
                <span className="font-normal text-muted-foreground">
                  {selectedColor}
                </span>
              </h3>
              <div className="flex gap-3 flex-wrap">
                {availableColors.map((color) => (
                  <Button
                    key={color}
                    variant={selectedColor === color ? "default" : "outline"}
                    aria-pressed={selectedColor === color}
                    onClick={() => {
                      if (color === selectedColor) return;
                      selectVariant(
                        sellableVariants.find(
                          (v) => v.color === color && v.size === selectedSize
                        ) ?? sellableVariants.find((v) => v.color === color)
                      );
                    }}
                    className="rounded-full"
                  >
                    {color}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Size Variants */}
          {availableSizes.length > 0 && (
            <div className="mb-8">
              <h3 className="mb-3 font-medium">
                Ukuran:{" "}
                <span className="font-normal text-muted-foreground">
                  {selectedSize}
                </span>
              </h3>
              <div className="flex gap-3 flex-wrap">
                {availableSizes.map((size) => (
                  <Button
                    key={size}
                    variant={selectedSize === size ? "default" : "outline"}
                    aria-pressed={selectedSize === size}
                    onClick={() => {
                      if (size === selectedSize) return;
                      selectVariant(
                        sellableVariants.find(
                          (v) => v.color === selectedColor && v.size === size
                        )
                      );
                    }}
                    className="min-w-12 h-12 px-3 rounded-lg text-sm"
                  >
                    {size}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Branch Picker */}
          {availableBranches.length > 0 && (
            <div className="mb-8">
              <h3 className="mb-3 font-medium flex items-center gap-2">
                <MapPin className="h-4 w-4" />
                Pilih Cabang
              </h3>
              <div
                className="sr-only"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {branchAnnouncement && (
                  <span key={branchAnnouncement.key}>
                    {branchAnnouncement.text}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {availableBranches.map((b) => {
                  const isSelected = selectedBranchId === b.branchId;
                  return (
                    <button
                      key={b.branchId}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        if (b.branchId === selectedBranchId) return;
                        setSelectedBranchId(b.branchId);
                        setQuantity(1);
                        setBranchAnnouncement(null);
                      }}
                      className={`flex flex-wrap items-center justify-between gap-3 w-full min-w-0 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                        isSelected
                          ? "border-primary bg-primary/5"
                          : "border-input hover:bg-muted"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className={`h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center ${
                            isSelected
                              ? "border-primary"
                              : "border-muted-foreground/40"
                          }`}
                        >
                          {isSelected && (
                            <div className="h-2 w-2 rounded-full bg-primary" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium break-words">
                            {b.name}
                          </div>
                          <div className="text-xs text-muted-foreground break-words">
                            {b.city} · {b.code}
                          </div>
                        </div>
                      </div>
                      <Badge variant="secondary" className="ml-auto shrink-0">
                        Stok terakhir: {b.available}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="flex flex-wrap items-stretch gap-3 sm:gap-4 mb-8 min-w-0">
            <div className="flex items-center border border-input rounded-md w-fit shrink-0">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Kurangi jumlah"
                disabled={quantity <= 1 || !selectedBranchStock}
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                className="h-10 w-10 text-muted-foreground hover:text-foreground"
              >
                <Minus className="w-4 h-4" />
              </Button>
              <input
                type="text"
                aria-label="Jumlah"
                value={quantity}
                readOnly
                className="w-12 text-center border-none bg-transparent focus:outline-none"
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Tambah jumlah"
                disabled={!selectedBranchStock || quantity >= maxQuantity}
                onClick={() =>
                  setQuantity(Math.min(maxQuantity, quantity + 1))
                }
                className="h-10 w-10 text-muted-foreground hover:text-foreground"
              >
                <Plus className="w-4 h-4" />
              </Button>
            </div>

            <Button
              className="flex-1 min-w-[12rem] gap-2"
              size="lg"
              disabled={
                addingToCart || !selectedBranchStock || quantity > maxQuantity
              }
              onClick={handleAddToCart}
            >
              <ShoppingCart className="w-5 h-5" />
              {addingToCart ? "Menambahkan..." : "Masukkan Keranjang"}
            </Button>
          </div>

          {/* Brand / Gender / Collection / Season / Article / SKU metadata */}
          {(product.brand ||
            product.gender ||
            product.collection ||
            product.season ||
            product.articleNumber ||
            selectedVariant?.sku) && (
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-border pt-6 text-sm">
              {product.brand && (
                <div>
                  <dt className="text-muted-foreground">Brand</dt>
                  <dd className="font-medium">{product.brand}</dd>
                </div>
              )}
              {product.gender && (
                <div>
                  <dt className="text-muted-foreground">Gender</dt>
                  <dd className="font-medium">{product.gender}</dd>
                </div>
              )}
              {product.collection && (
                <div>
                  <dt className="text-muted-foreground">Koleksi</dt>
                  <dd className="font-medium">{product.collection}</dd>
                </div>
              )}
              {product.season && (
                <div>
                  <dt className="text-muted-foreground">Season</dt>
                  <dd className="font-medium">{product.season}</dd>
                </div>
              )}
              {product.articleNumber && (
                <div>
                  <dt className="text-muted-foreground">Kode Artikel</dt>
                  <dd className="font-medium">{product.articleNumber}</dd>
                </div>
              )}
              {selectedVariant?.sku && (
                <div className="min-w-0">
                  <dt className="text-muted-foreground">SKU</dt>
                  <dd className="font-medium break-words [overflow-wrap:anywhere]">
                    {selectedVariant.sku}
                  </dd>
                </div>
              )}
            </dl>
          )}

          {/* Categories */}
          {product.categories.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {product.categories.map((cat) => (
                <span
                  key={cat.id}
                  className="inline-flex items-center rounded-md bg-primary/10 text-primary px-2.5 py-1 text-xs font-medium"
                >
                  {cat.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Branch Switch Confirmation Modal removed — cart now supports
          items from multiple branches simultaneously. Branch grouping and
          single-branch checkout is enforced on the checkout page. */}

      {/* Description */}
      <div className="mt-16">
        <div className="flex border-b border-border mb-8">
          <button className="px-8 py-4 border-b-2 border-primary text-primary font-bold bg-transparent">
            Deskripsi
          </button>
        </div>

        <div className="max-w-3xl leading-relaxed text-muted-foreground">
          {product.description ? (
            // Jubelio sends the description as HTML (<p>, <br>, ...). Sanitize
            // through the shared allowlist helper before rendering to prevent
            // stored XSS while keeping safe formatting readable.
            <div
              className="[&_p]:mb-4 [&_p:last-child]:mb-0 [&_br]:block [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mb-1"
              dangerouslySetInnerHTML={{
                __html: sanitizeProductHtml(product.description),
              }}
            />
          ) : (
            <p className="mb-4 text-muted-foreground italic">
              Tidak ada deskripsi.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
