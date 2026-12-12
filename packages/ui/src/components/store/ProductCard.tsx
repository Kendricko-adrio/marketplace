import Link from "next/link";
import Image from "next/image";
import { ShoppingCart } from "lucide-react";
import { Card, CardContent } from "../ui/card";
import { Badge } from "../ui/badge";
import { StatusBadge } from "../ui/status-badge";
import { getStatusTone } from "../../lib/status-presentation";

export interface ProductCardSizeAvailability {
  size: string;
  available: boolean;
}

interface ProductCardProps {
  /** Product slug — used for the detail-page link (never the raw id, which is
   *  an internal PK and must not be exposed in customer-facing URLs). */
  slug: string;
  title: string;
  price: number;
  originalPrice?: number;
  image: string;
  preview?: boolean;
  gender?: string;
  collection?: string;
  /** True when the product has no sellable stock in any branch — the card is
   *  greyed out and the detail link is disabled. */
  outOfStock?: boolean;
  /** Last-known stock is zero; the product remains selectable until live check. */
  stockUnconfirmed?: boolean;
  /** Ketersediaan size informatif untuk kartu katalog (bukan kontrol interaktif). */
  sizeAvailability?: readonly ProductCardSizeAvailability[];
  /** Filter cabang aktif dari katalog untuk preferensi awal halaman detail. */
  branchId?: string;
  /** Layout density: "default" for carousels/preview, "compact" for dense catalog grids. */
  variant?: "default" | "compact";
}

const DEFAULT_IMAGE_SIZES =
  "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw";
const COMPACT_IMAGE_SIZES =
  "(max-width: 639px) 33vw, (max-width: 767px) 200px, (max-width: 1023px) 144px, (max-width: 1279px) 130px, (max-width: 1535px) 180px, 232px";

export default function ProductCard({
  slug,
  title,
  price,
  originalPrice,
  image,
  preview,
  gender,
  collection,
  outOfStock,
  stockUnconfirmed,
  sizeAvailability,
  branchId,
  variant = "default",
}: ProductCardProps) {
  const isCompact = variant === "compact";
  const trimmedBranchId = branchId?.trim();
  const detailHref = trimmedBranchId
    ? `/products/${slug}?branch=${encodeURIComponent(trimmedBranchId)}`
    : `/products/${slug}`;
  const discount = originalPrice
    ? Math.round(((originalPrice - price) / originalPrice) * 100)
    : 0;

  const stockBadge = outOfStock || stockUnconfirmed ? (
    <StatusBadge
      tone={getStatusTone("stock-visibility", outOfStock ? "unavailable" : "unconfirmed")}
      className={isCompact ? "px-1 py-0.5 text-xs" : "absolute top-2 left-2"}
    >
      {outOfStock ? "Stok Belum Tersedia" : "Cek stok saat bayar"}
    </StatusBadge>
  ) : null;

  const imageBlock = (
    <>
      {image ? (
        <Image
          src={image}
          alt={title}
          fill
          className="object-cover"
          sizes={isCompact ? COMPACT_IMAGE_SIZES : DEFAULT_IMAGE_SIZES}
        />
      ) : (
        <div className="flex items-center justify-center h-full text-muted-foreground">
          <ShoppingCart
            className={
              isCompact
                ? "h-7 w-7 sm:h-8 sm:w-8 lg:h-10 lg:w-10 opacity-20"
                : "h-10 w-10 opacity-20"
            }
          />
        </div>
      )}
      {discount > 0 && (
        <Badge
          className={
            isCompact
              ? "absolute top-1.5 right-1.5 lg:top-2 lg:right-2 px-1.5 py-0.5 text-[10px] leading-tight lg:px-2 lg:text-xs bg-[var(--status-error-foreground)] text-[color:var(--status-error-background)] hover:bg-[var(--status-error-foreground)]"
              : "absolute top-2 right-2 bg-destructive text-destructive-foreground hover:bg-destructive"
          }
        >
          {discount}%
        </Badge>
      )}
      {!isCompact && stockBadge}
    </>
  );

  const titleClassName = isCompact
    ? "font-medium text-xs lg:text-sm leading-snug text-card-foreground line-clamp-2 break-words mb-1.5 lg:mb-2 min-h-[2.05rem] lg:min-h-[2.5rem]"
    : "font-medium text-sm text-card-foreground line-clamp-2 mb-2 h-10";

  const interactiveTitleClassName = isCompact
    ? `${titleClassName} hover:text-primary transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1`
    : `${titleClassName} hover:text-primary transition-colors`;

  const titleBlock = (
    <span className={interactiveTitleClassName}>{title}</span>
  );

  return (
    <Card
      data-testid="product-card"
      className={`${isCompact ? "min-w-0 " : ""}overflow-hidden h-full flex flex-col hover:shadow-lg transition-shadow duration-200 ${
        outOfStock && !isCompact ? "opacity-50" : ""
      }`}
    >
      <div
        className="relative block aspect-square bg-muted overflow-hidden"
        {...(preview ? {} : { "data-href": detailHref })}
      >
        {preview ? (
          imageBlock
        ) : outOfStock ? (
          // Out of stock: no navigation — the card is greyed out and the
          // detail link is disabled (nothing to add to cart).
          <span className="contents">{imageBlock}</span>
        ) : (
          <Link
            href={detailHref}
            aria-label={isCompact ? title : undefined}
            className={
              isCompact
                ? "block relative h-full w-full focus-visible:outline-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                : "contents"
            }
          >
            {imageBlock}
          </Link>
        )}
      </div>

      <CardContent
        className={
          isCompact
            ? "p-1.5 sm:p-2 lg:p-3 flex-1 flex flex-col min-w-0"
            : "p-4 flex-1 flex flex-col"
        }
      >
        {isCompact && stockBadge && (
          <div className="mb-1 lg:mb-1.5 min-w-0">{stockBadge}</div>
        )}

        {preview ? (
          titleBlock
        ) : outOfStock ? (
          <span className={titleClassName}>{title}</span>
        ) : (
          <Link href={detailHref} className={interactiveTitleClassName}>
            {title}
          </Link>
        )}

        {(gender || collection) && (
          <div
            className={
              isCompact
                ? "mb-1.5 lg:mb-2.5 flex flex-wrap gap-1 lg:gap-1.5 min-w-0"
                : "mb-3 flex flex-wrap gap-2"
            }
          >
            {gender && (
              <span
                className={
                  isCompact
                    ? "inline-flex items-center max-w-full whitespace-normal break-words [overflow-wrap:anywhere] rounded bg-secondary text-secondary-foreground px-1.5 py-0.5 text-[10px] leading-tight lg:text-xs font-medium"
                    : "inline-flex items-center rounded-md bg-secondary text-secondary-foreground px-2 py-1 text-xs font-medium"
                }
              >
                {gender}
              </span>
            )}
            {collection && (
              <span
                className={
                  isCompact
                    ? "inline-flex items-center max-w-full whitespace-normal break-words [overflow-wrap:anywhere] rounded border border-border bg-accent/20 text-foreground px-1.5 py-0.5 text-[10px] leading-tight lg:text-xs font-medium"
                    : "inline-flex items-center rounded-md border border-border bg-accent/20 text-foreground px-2 py-1 text-xs font-medium"
                }
              >
                {collection}
              </span>
            )}
          </div>
        )}

        {!preview && sizeAvailability && sizeAvailability.length > 0 && (
          <ul
            aria-label="Ketersediaan ukuran"
            className={
              isCompact
                ? "mb-1.5 lg:mb-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[10px] leading-tight lg:text-xs min-w-0"
                : "mb-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs leading-snug min-w-0"
            }
          >
            {sizeAvailability.map((entry) => (
              <li
                key={entry.size}
                className={`max-w-full whitespace-normal break-words [overflow-wrap:anywhere] ${
                  entry.available
                    ? "text-card-foreground font-medium"
                    : "text-muted-foreground line-through"
                }`}
              >
                <span aria-hidden="true">{entry.size}</span>
                <span className="sr-only">
                  {entry.available
                    ? `${entry.size}, tersedia`
                    : `${entry.size}, habis`}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto">
          <div
            className={
              isCompact
                ? "flex flex-col gap-0.5"
                : "flex flex-col mb-2"
            }
          >
            {isCompact ? (
              <span className="text-xs sm:text-sm xl:text-base font-bold text-primary leading-tight tabular-nums break-words">
                <span>Rp </span>
                <span className="inline-block">
                  {price.toLocaleString("id-ID")}
                </span>
              </span>
            ) : (
              <span className="text-lg font-bold text-primary">
                Rp {price.toLocaleString("id-ID")}
              </span>
            )}
            {originalPrice &&
              (isCompact ? (
                <span className="text-[11px] lg:text-xs text-muted-foreground line-through leading-tight tabular-nums break-words">
                  <span>Rp </span>
                  <span className="inline-block line-through">
                    {originalPrice.toLocaleString("id-ID")}
                  </span>
                </span>
              ) : (
                <span className="text-xs text-muted-foreground line-through">
                  Rp {originalPrice.toLocaleString("id-ID")}
                </span>
              ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}