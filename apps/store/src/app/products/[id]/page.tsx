import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  buildProductMetadata,
  getCachedProductDetail,
} from "@/features/products/get-product-detail";
import ProductDetailClient from "./ProductDetailClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const product = await getCachedProductDetail(id);
  return buildProductMetadata(product);
}

function parseSingleBranchParam(
  rawBranch: string | string[] | undefined
): string | null {
  if (typeof rawBranch !== "string") {
    return null;
  }
  const trimmed = rawBranch.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ branch?: string | string[] }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const product = await getCachedProductDetail(id);

  if (!product) {
    notFound();
  }

  const preferredBranchId = parseSingleBranchParam(resolvedSearchParams.branch);

  return (
    <ProductDetailClient
      key={`${product.id}:${preferredBranchId ?? ""}`}
      product={product}
      preferredBranchId={preferredBranchId}
    />
  );
}
