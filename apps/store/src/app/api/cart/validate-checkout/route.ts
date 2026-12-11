import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  carts,
  cartItems,
  branches,
  productVariants,
  products,
} from "@/db";
import { eq, and, inArray } from "drizzle-orm";
import { requireOnboardedApiSession } from "@/lib/route-access";
import { z } from "zod";
import { verifyAndAdjustCheckoutStock } from "@/features/checkout/verify-checkout-stock-service";
import {
  checkoutStockAdjustmentMessage,
  type CheckoutStockAdjustment,
} from "@/lib/checkout-stock-adjustment";
import { createModuleLogger, withRequestContext } from "@/lib/logger";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis
 * (`withRequestContext` di export handler membuka scope tersebut).
 */
const log = createModuleLogger("cart-validate-checkout");

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli dari DB/Next/provider
 * tidak pernah masuk log, hanya pesan yang ditulis module ini.
 */
class RouteLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteLogError";
  }
}

// Pre-checkout validation: verifies that the branch of the selected items is
// still active before the customer is allowed to proceed to /checkout. If the
// branch has been disabled (status !== "aktif") or removed, ALL of that
// branch's items are removed from the customer's cart (only for that customer)
// and the response signals the cart page to show an error popup.
const validateCheckoutSchema = z.object({
  selectedItemIds: z
    .array(z.string())
    .min(1, "Select at least one item to checkout"),
});

async function validateCheckout(request: NextRequest): Promise<Response> {
  log.info("checkout validation requested");
  try {
    const access = await requireOnboardedApiSession();
    if (!access.ok) return access.response;
    const { session } = access;

    const body = await request.json();
    const parsed = validateCheckoutSchema.safeParse(body);

    if (!parsed.success) {
      // Detail issue zod tidak masuk log: hanya jumlahnya (pesan bisnis).
      log.warn(
        `invalid request body: ${parsed.error.issues.length} issue, user ${session.user.id}`
      );
      return NextResponse.json(
        {
          success: false,
          error: "Data yang dikirim tidak valid. Silakan periksa kembali.",
          details: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const { selectedItemIds } = parsed.data;

    // ===== Load the user's cart =====
    const cartRows = await db
      .select()
      .from(carts)
      .where(eq(carts.userId, session.user.id))
      .limit(1);

    if (cartRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "Keranjang belanja Anda masih kosong." },
        { status: 400 }
      );
    }

    const cart = cartRows[0];

    // ===== Load the selected cart items (scoped to this user's cart) =====
    // Joined with variant + product so we can check stock and report the
    // product name back to the cart page. Same join shape as place-order.
    const selectedItems = await db
      .select({
        id: cartItems.id,
        branchId: cartItems.branchId,
        variantId: cartItems.variantId,
        quantity: cartItems.quantity,
        productName: products.name,
        jubelioItemId: productVariants.jubelioItemId,
      })
      .from(cartItems)
      .innerJoin(productVariants, eq(cartItems.variantId, productVariants.id))
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(
        and(eq(cartItems.cartId, cart.id), inArray(cartItems.id, selectedItemIds))
      );

    if (selectedItems.length !== new Set(selectedItemIds).size) {
      return NextResponse.json(
        { success: false, error: "Pilih minimal satu produk untuk melanjutkan checkout." },
        { status: 400 }
      );
    }

    // ===== Group selected items by branch (multi-branch supported) =====
    if (selectedItems.some((i) => !i.branchId)) {
      return NextResponse.json(
        { success: false, error: "Produk yang dipilih belum memiliki cabang." },
        { status: 400 }
      );
    }

    const itemsByBranch = new Map<string, typeof selectedItems>();
    for (const item of selectedItems) {
      const branchId = item.branchId!;
      const group = itemsByBranch.get(branchId);
      if (group) {
        group.push(item);
      } else {
        itemsByBranch.set(branchId, [item]);
      }
    }

    const branchList = Array.from(itemsByBranch.keys());
    if (branchList.length === 0) {
      return NextResponse.json(
        { success: false, error: "Produk yang dipilih belum memiliki cabang." },
        { status: 400 }
      );
    }

    // ===== Check all selected branches' status =====
    const branchRows = await db
      .select({
        id: branches.id,
        name: branches.name,
        status: branches.status,
        jubelioLocationId: branches.jubelioLocationId,
      })
      .from(branches)
      .where(inArray(branches.id, branchList));

    const branchMap = new Map(branchRows.map((b) => [b.id, b]));
    const inactiveBranchIds: string[] = [];
    for (const branchId of branchList) {
      const branch = branchMap.get(branchId);
      if (!branch || branch.status !== "aktif") {
        inactiveBranchIds.push(branchId);
      }
    }

    if (inactiveBranchIds.length > 0) {
      // Remove ALL items of inactive branches from the customer's cart.
      const itemsToRemove = await db
        .select({ id: cartItems.id, branchId: cartItems.branchId })
        .from(cartItems)
        .where(
          and(
            eq(cartItems.cartId, cart.id),
            inArray(cartItems.branchId, inactiveBranchIds)
          )
        );

      const removedCountByBranch = new Map<string, number>();
      for (const item of itemsToRemove) {
        if (!item.branchId) continue;
        removedCountByBranch.set(
          item.branchId,
          (removedCountByBranch.get(item.branchId) ?? 0) + 1
        );
      }

      await db
        .delete(cartItems)
        .where(
          and(
            eq(cartItems.cartId, cart.id),
            inArray(cartItems.branchId, inactiveBranchIds)
          )
        );

      await db
        .update(carts)
        .set({ updatedAt: new Date() })
        .where(eq(carts.id, cart.id));

      const inactiveBranches = inactiveBranchIds.map((branchId) => ({
        branchId,
        branchName: branchMap.get(branchId)?.name ?? null,
        removedItemCount: removedCountByBranch.get(branchId) ?? 0,
      }));
      const totalRemoved = inactiveBranches.reduce(
        (sum, b) => sum + b.removedItemCount,
        0
      );

      log.warn(
        `inactive branches removed from cart (${inactiveBranches
          .map((b) => `${b.branchId}:${b.branchName ?? "-"}`)
          .join(", ")})`
      );

      return NextResponse.json({
        success: false,
        code: "BRANCH_INACTIVE",
        branchName: inactiveBranches[0]?.branchName ?? null,
        removedItemCount: totalRemoved,
        inactiveBranches,
      });
    }

    const unmappedBranchId = branchList.find(
      (branchId) => branchMap.get(branchId)?.jubelioLocationId == null
    );
    const unmappedItem = selectedItems.find((item) => item.jubelioItemId == null);
    if (unmappedBranchId || unmappedItem) {
      log.warn(
        `checkout validation rejected — missing Jubelio mapping (branch ${
          unmappedBranchId ?? unmappedItem?.branchId ?? "-"
        })`
      );
      return NextResponse.json(
        {
          success: false,
          error:
            "Produk atau cabang ini belum tersedia untuk dipesan. Silakan hubungi kami.",
        },
        { status: 409 }
      );
    }

    // Snapshot katalog hanya advisory; jangan mengubah quantity tanpa live read.
    // Place-order mengulang verifikasi dan memperoleh hold secara independen.
    const branchChecks = await Promise.all(
      branchList.map(async (branchId) => {
        const branch = branchMap.get(branchId)!;
        const groupItems = itemsByBranch.get(branchId)!;
        const stockCheck = await verifyAndAdjustCheckoutStock(
          db,
          cart.id,
          groupItems.map((item) => ({
            cartItemId: item.id,
            branchId,
            variantId: item.variantId,
            itemId: item.jubelioItemId!,
            locationId: branch.jubelioLocationId!,
            quantity: item.quantity,
            productName: item.productName,
          }))
        );
        return { branchId, branchName: branch.name, stockCheck };
      })
    );

    const unavailableCheck = branchChecks.find(
      (entry) => !entry.stockCheck.ok && entry.stockCheck.reason === "unavailable"
    );
    if (unavailableCheck && !unavailableCheck.stockCheck.ok && unavailableCheck.stockCheck.reason === "unavailable") {
      log.error(
        `checkout validation rejected — Jubelio stock unavailable (branch ${unavailableCheck.branchId}, detail ${unavailableCheck.stockCheck.detail ?? "-"})`
      );
      return NextResponse.json(
        {
          success: false,
          error:
            "Ketersediaan stok belum dapat diperiksa saat ini. Silakan coba beberapa saat lagi.",
        },
        { status: 503 }
      );
    }

    const allAdjustments: Array<
      CheckoutStockAdjustment & { branchId: string; branchName: string }
    > = [];
    for (const entry of branchChecks) {
      if (!entry.stockCheck.ok && entry.stockCheck.reason === "insufficient") {
        for (const adjustment of entry.stockCheck.adjustments) {
          allAdjustments.push({
            ...adjustment,
            branchId: entry.branchId,
            branchName: entry.branchName,
          });
        }
      }
    }

    if (allAdjustments.length > 0) {
      log.warn(
        `checkout validation adjusted stock: user ${session.user.id}, items ${allAdjustments.length}`
      );
      return NextResponse.json(
        {
          success: false,
          code: "CHECKOUT_STOCK_ADJUSTED",
          adjustments: allAdjustments,
          error: checkoutStockAdjustmentMessage(allAdjustments),
        },
        { status: 409 }
      );
    }

    log.info(
      `checkout validation passed: user ${session.user.id}, branches ${branchList.join(",")}`
    );
    return NextResponse.json({ success: true });
  } catch {
    log.error(
      "validate-checkout failed",
      new RouteLogError("validate-checkout failed")
    );
    return NextResponse.json(
      { success: false, error: "Gagal memeriksa pesanan. Silakan coba lagi." },
      { status: 500 }
    );
  }
}

/** HTTP entry: wrapper menambahkan `x-request-id` kanonik + satu baris completion. */
export const POST = withRequestContext(validateCheckout, "cart-validate-checkout");
