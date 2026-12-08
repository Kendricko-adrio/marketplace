"use client";
import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { toast } from "sonner";
import {
  Trash2,
  Plus,
  Minus,
  ArrowRight,
  ShoppingBag,
  MapPin,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCart } from "@/providers/cart-provider";
import { calculateOrderPricing, shouldDisplayPpnLine } from "@/lib/order-pricing";

interface CartItem {
  id: string;
  quantity: number;
  available: number;
  variantId: string;
  branchId: string | null;
  variant: {
    id: string;
    sku: string;
    color: string | null;
    size: string | null;
    /** Effective price (Markdown applied when active). */
    price: string;
    /** Same variant's source price; present on fallback too. */
    sourcePrice?: string;
    storedTarget?: string | null;
    markdownActive?: boolean;
    markdownRevisionId?: string | null;
  };
  branch: {
    id: string;
    name: string;
    city: string;
  } | null;
  product: {
    id: string;
    name: string;
    slug: string;
    basePrice: string;
  };
  image: string | null;
}

interface CartData {
  id: string;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  ppnRatePercent: number;
}

interface InactiveBranchNotice {
  branchId: string;
  branchName: string | null;
  removedItemCount: number;
}

interface StockAdjustmentNotice {
  cartItemId: string;
  productName: string;
  requestedQuantity: number;
  availableQuantity: number;
  branchId?: string;
  branchName?: string;
}

export default function CartPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartData | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [validating, setValidating] = useState(false);
  const [inactiveDialogOpen, setInactiveDialogOpen] = useState(false);
  const [inactiveBranches, setInactiveBranches] = useState<
    InactiveBranchNotice[]
  >([]);
  const [stockDialogOpen, setStockDialogOpen] = useState(false);
  const [stockAdjustments, setStockAdjustments] = useState<
    StockAdjustmentNotice[]
  >([]);
  const { refreshCart } = useCart();

  const fetchCart = async () => {
    try {
      const res = await fetch("/api/cart");
      const data = await res.json();
      if (data.success) {
        setCart(data.data);
      }
    } catch (error) {
      console.error("Error fetching cart:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCart();
  }, []);

  const updateQuantity = async (itemId: string, newQuantity: number) => {
    const item = cart?.items.find((i) => i.id === itemId);
    if (!item || newQuantity < 1 || newQuantity > item.available) return;

    setUpdating(itemId);
    try {
      const res = await fetch(`/api/cart/items/${itemId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity: newQuantity }),
      });

      if (res.ok) {
        await fetchCart();
        refreshCart();
      } else {
        const data = await res.json();
        toast.error(data.error || "Gagal mengubah jumlah barang");
        await fetchCart();
      }
    } catch (error) {
      console.error("Error updating quantity:", error);
    } finally {
      setUpdating(null);
    }
  };

  const removeItem = async (itemId: string) => {
    setUpdating(itemId);
    try {
      const res = await fetch(`/api/cart/items/${itemId}`, {
        method: "DELETE",
      });

      if (res.ok) {
        // Remove from selection if it was selected
        setSelectedItemIds((prev) => {
          const next = new Set(prev);
          next.delete(itemId);
          return next;
        });
        await fetchCart();
        refreshCart();
      }
    } catch (error) {
      console.error("Error removing item:", error);
    } finally {
      setUpdating(null);
    }
  };

  // ===== Derived: grouped items by branch =====
  const branchGroups = useMemo(() => {
    if (!cart) return [];
    const groups = new Map<
      string,
      { id: string; name: string; city?: string; items: CartItem[] }
    >();
    for (const item of cart.items) {
      const key = item.branch?.id ?? "unknown";
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(key, {
          id: key,
          name: item.branch?.name ?? "Cabang tidak diketahui",
          city: item.branch?.city ?? undefined,
          items: [item],
        });
      }
    }
    return Array.from(groups.values());
  }, [cart]);

  // ===== Derived: selected items & multi-branch summaries =====
  const selectedItems = useMemo(
    () => (cart ? cart.items.filter((item) => selectedItemIds.has(item.id)) : []),
    [cart, selectedItemIds]
  );

  const selectedBranchSummaries = useMemo(() => {
    const groups = new Map<
      string,
      { id: string; name: string; itemCount: number; subtotal: number }
    >();
    for (const item of selectedItems) {
      const key = item.branch?.id ?? item.branchId ?? "unknown";
      const lineTotal = parseFloat(item.variant.price) * item.quantity;
      const existing = groups.get(key);
      if (existing) {
        existing.itemCount += 1;
        existing.subtotal += lineTotal;
      } else {
        groups.set(key, {
          id: key,
          name: item.branch?.name ?? "Cabang tidak diketahui",
          itemCount: 1,
          subtotal: lineTotal,
        });
      }
    }
    return Array.from(groups.values());
  }, [selectedItems]);

  const allCartSelected = useMemo(
    () =>
      Boolean(cart && cart.items.length > 0) &&
      cart!.items.every((item) => selectedItemIds.has(item.id)),
    [cart, selectedItemIds]
  );

  const stockAdjustmentsByBranch = useMemo(() => {
    const groups = new Map<
      string,
      {
        branchName: string;
        outOfStock: StockAdjustmentNotice[];
        adjusted: StockAdjustmentNotice[];
      }
    >();
    for (const item of stockAdjustments) {
      const key = item.branchId ?? item.branchName ?? "unknown";
      const branchName = item.branchName ?? "Cabang";
      const existing = groups.get(key) ?? {
        branchName,
        outOfStock: [],
        adjusted: [],
      };
      if (item.availableQuantity === 0) {
        existing.outOfStock.push(item);
      } else {
        existing.adjusted.push(item);
      }
      groups.set(key, existing);
    }
    return Array.from(groups.values());
  }, [stockAdjustments]);

  const selectedSubtotal = useMemo(
    () =>
      selectedItems.reduce(
        (sum, item) => sum + parseFloat(item.variant.price) * item.quantity,
        0
      ),
    [selectedItems]
  );
  const selectedPricing = useMemo(
    () => calculateOrderPricing({
      subtotal: selectedSubtotal,
      ppnRatePercent: cart?.ppnRatePercent ?? 0,
    }),
    [selectedSubtotal, cart?.ppnRatePercent]
  );

  // ===== Toggle item selection (multi-branch allowed) =====
  const toggleItem = (itemId: string) => {
    if (!cart) return;
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      const item = cart.items.find((i) => i.id === itemId);
      if (!item) return prev;

      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  // ===== Select / unselect all items across all branches =====
  const toggleAllItems = () => {
    if (!cart || cart.items.length === 0) return;
    if (allCartSelected) {
      setSelectedItemIds(new Set());
      return;
    }
    setSelectedItemIds(new Set(cart.items.map((item) => item.id)));
  };

  // ===== Select / unselect all items in a branch group =====
  const toggleBranchGroup = (_branchId: string, groupItems: CartItem[]) => {
    if (!cart) return;
    const allGroupSelected =
      groupItems.every((it) => selectedItemIds.has(it.id)) && groupItems.length > 0;

    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (allGroupSelected) {
        for (const it of groupItems) next.delete(it.id);
      } else {
        for (const it of groupItems) next.add(it.id);
      }
      return next;
    });
  };

  // ===== Proceed to checkout =====
  const handleCheckout = async () => {
    if (selectedItems.length === 0) {
      toast.error("Pilih minimal satu barang untuk di-checkout.");
      return;
    }

    setValidating(true);
    try {
      const res = await fetch("/api/cart/validate-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedItemIds: Array.from(selectedItemIds),
        }),
      });
      const data = await res.json();

      if (!data.success) {
        if (data.code === "BRANCH_INACTIVE") {
          const branchesList: InactiveBranchNotice[] = Array.isArray(
            data.inactiveBranches
          )
            ? data.inactiveBranches
            : [
                {
                  branchId: "unknown",
                  branchName: data.branchName ?? null,
                  removedItemCount: data.removedItemCount ?? 0,
                },
              ];
          const inactiveIds = new Set(branchesList.map((b) => b.branchId));
          setInactiveBranches(branchesList);
          setInactiveDialogOpen(true);
          setSelectedItemIds((prev) => {
            const next = new Set<string>();
            for (const id of prev) {
              const item = cart?.items.find((it) => it.id === id);
              if (item?.branchId && !inactiveIds.has(item.branchId)) {
                next.add(id);
              }
            }
            return next;
          });
          await fetchCart();
          refreshCart();
          return;
        }
        if (data.code === "CHECKOUT_STOCK_ADJUSTED") {
          const adjustments: StockAdjustmentNotice[] = data.adjustments ?? [];
          const unavailableIds = new Set(
            adjustments
              .filter((item) => item.availableQuantity === 0)
              .map((item) => item.cartItemId)
          );
          setStockAdjustments(adjustments);
          setStockDialogOpen(true);
          const remainingIds = new Set(
            [...selectedItemIds].filter((id) => !unavailableIds.has(id))
          );
          setSelectedItemIds(remainingIds);
          try {
            sessionStorage.setItem(
              "checkoutSelectedItemIds",
              JSON.stringify([...remainingIds])
            );
          } catch {
            // The current cart selection remains usable without sessionStorage.
          }
          await fetchCart();
          refreshCart();
          return;
        }
        toast.error(data.error || "Tidak dapat melanjutkan checkout.");
        return;
      }

      // Branches and live stock verified — store selection and proceed to checkout.
      try {
        sessionStorage.setItem(
          "checkoutSelectedItemIds",
          JSON.stringify(Array.from(selectedItemIds))
        );
      } catch {
        // sessionStorage may be unavailable — fall back to query-less navigation
      }
      router.push("/checkout");
    } catch {
      toast.error("Gagal memvalidasi checkout. Silakan coba lagi.");
    } finally {
      setValidating(false);
    }
  };

  // ===== Inactive-branch popup =====
  const inactiveBranchDialog = (
    <Dialog open={inactiveDialogOpen} onOpenChange={setInactiveDialogOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
              <AlertCircle className="h-5 w-5 text-destructive" />
            </div>
            <div className="flex-1">
              <DialogTitle>Cabang tidak lagi tersedia</DialogTitle>
              <DialogDescription className="mt-1.5" asChild>
                <div className="space-y-2 text-sm text-muted-foreground">
                  {inactiveBranches.length <= 1 ? (
                    <p>
                      Maaf, cabang{" "}
                      <span className="font-semibold text-foreground">
                        {inactiveBranches[0]?.branchName ?? "tersebut"}
                      </span>{" "}
                      sudah dinonaktifkan dan tidak dapat melayani pesanan.
                      {(inactiveBranches[0]?.removedItemCount ?? 0) > 0
                        ? ` ${inactiveBranches[0].removedItemCount} barang dari cabang ini telah dihapus otomatis dari keranjang Anda.`
                        : ""}
                    </p>
                  ) : (
                    <>
                      <p>
                        Maaf, cabang berikut sudah dinonaktifkan dan barangnya
                        telah dihapus otomatis dari keranjang Anda:
                      </p>
                      <ul className="list-disc pl-5 text-foreground space-y-1">
                        {inactiveBranches.map((b) => (
                          <li key={b.branchId}>
                            <span className="font-semibold">
                              {b.branchName ?? "Cabang"}
                            </span>
                            {b.removedItemCount > 0 ? (
                              <span className="text-muted-foreground">
                                {" "}
                                ({b.removedItemCount} barang dihapus)
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => setInactiveDialogOpen(false)}>Mengerti</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  // ===== Insufficient-stock popup =====
  const insufficientStockDialog = (
    <Dialog open={stockDialogOpen} onOpenChange={setStockDialogOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
              <AlertCircle className="h-5 w-5 text-destructive" />
            </div>
            <div className="flex-1">
              <DialogTitle>Stok barang tidak mencukupi</DialogTitle>
              <div className="mt-2 space-y-4 text-sm text-muted-foreground">
                {stockAdjustmentsByBranch.map((group) => (
                  <div key={group.branchName} className="space-y-2">
                    <h4 className="font-semibold text-foreground">
                      {group.branchName}
                    </h4>
                    {group.outOfStock.length > 0 && (
                      <div>
                        <p>
                          Barang berikut habis stoknya dan dikeluarkan dari
                          pilihan checkout:
                        </p>
                        <ul className="mt-1 list-disc pl-5 text-foreground">
                          {group.outOfStock.map((item) => (
                            <li key={item.cartItemId} className="font-medium">
                              {item.productName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {group.adjusted.length > 0 && (
                      <div>
                        <p>
                          Jumlah pesanan disesuaikan dengan stok tersedia:
                        </p>
                        <ul className="mt-1 list-disc pl-5 text-foreground">
                          {group.adjusted.map((item) => (
                            <li key={item.cartItemId} className="font-medium">
                              {item.productName}{" "}
                              <span className="text-muted-foreground font-normal">
                                (sisa {item.availableQuantity})
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => setStockDialogOpen(false)}>Mengerti</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="animate-pulse">
          <div className="h-10 bg-secondary/50 rounded w-64 mb-8"></div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="flex gap-4 p-4 border rounded-xl">
                  <div className="w-24 h-24 bg-secondary/50 rounded-lg"></div>
                  <div className="flex-1 space-y-2">
                    <div className="h-6 bg-secondary/50 rounded w-3/4"></div>
                    <div className="h-5 bg-secondary/50 rounded w-1/2"></div>
                  </div>
                </div>
              ))}
            </div>
            <div className="h-64 bg-secondary/50 rounded-xl"></div>
          </div>
        </div>
      </div>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <>
        <div className="container mx-auto px-4 py-16 text-center">
          <ShoppingBag className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
          <h1 className="text-2xl font-bold mb-2">Keranjang Kosong</h1>
          <p className="text-muted-foreground mb-8">
            Belum ada produk di keranjang belanja Anda.
          </p>
          <Link href="/products">
            <Button>Mulai Belanja</Button>
          </Link>
        </div>
        {inactiveBranchDialog}
        {insufficientStockDialog}
      </>
    );
  }

  return (
    <>
    <div className="container mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold mb-6">
        Keranjang Belanja ({cart.itemCount})
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Cart Items grouped by branch */}
        <div className="lg:col-span-2 space-y-6">
          {branchGroups.length >= 2 && (
            <label className="flex items-center gap-3 px-1 pb-3 border-b cursor-pointer select-none">
              <Checkbox
                checked={allCartSelected}
                onCheckedChange={toggleAllItems}
              />
              <span className="text-sm font-semibold">Pilih semua</span>
              <span className="ml-auto text-xs text-muted-foreground">
                {cart.items.length} barang · {branchGroups.length} cabang
              </span>
            </label>
          )}
          {branchGroups.map((group) => {
            const allGroupSelected =
              group.items.every((it) => selectedItemIds.has(it.id)) &&
              group.items.length > 0;
            return (
              <div key={group.id} className="space-y-3">
                {/* Branch group header — clickable to select all in branch */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleBranchGroup(group.id, group.items)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleBranchGroup(group.id, group.items);
                    }
                  }}
                  className="flex w-full items-center gap-3 px-1 py-1 text-left cursor-pointer select-none"
                >
                  <Checkbox checked={allGroupSelected} />
                  <MapPin className="h-4 w-4 text-primary" />
                  <div className="text-sm font-semibold flex-1">
                    {group.name}
                    {group.city ? ` · ${group.city}` : ""}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {group.items.length} barang
                  </span>
                </div>

                <div className="space-y-4">
                  {group.items.map((item) => {
                    const checked = selectedItemIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`flex gap-4 p-4 border rounded-xl bg-card text-card-foreground shadow-sm ${
                          updating === item.id ? "opacity-50" : ""
                        } ${checked ? "border-primary/40 bg-primary/5" : ""}`}
                      >
                        {/* Selection checkbox */}
                        <label className="flex items-start pt-1 cursor-pointer">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleItem(item.id)}
                          />
                        </label>

                        <div className="w-24 h-24 bg-secondary/50 rounded-lg flex-shrink-0 relative overflow-hidden">
                          {item.image && (
                            <Image
                              src={item.image}
                              alt={item.product.name}
                              fill
                              className="object-cover"
                            />
                          )}
                        </div>
                        <div className="flex-1 flex flex-col justify-between">
                          <div>
                            <Link href={`/products/${item.product.slug}`}>
                              <h3 className="font-semibold text-lg line-clamp-1 hover:text-primary">
                                {item.product.name}
                              </h3>
                            </Link>
                            {(item.variant.color || item.variant.size) && (
                              <p className="text-sm text-muted-foreground">
                                {[item.variant.color, item.variant.size]
                                  .filter(Boolean)
                                  .join(" / ")}
                              </p>
                            )}
                            <p className="text-sm text-muted-foreground mt-1">
                              {item.available > 0 ? `Stok terakhir: ${item.available}` : "Stok habis"}
                            </p>
                            <div className="text-primary font-bold mt-1">
                              Rp {parseFloat(item.variant.price).toLocaleString("id-ID")}
                            </div>
                            {item.variant.markdownActive &&
                              item.variant.sourcePrice &&
                              parseFloat(item.variant.sourcePrice) >
                                parseFloat(item.variant.price) && (
                              <div className="text-xs text-muted-foreground line-through">
                                Rp{" "}
                                {parseFloat(item.variant.sourcePrice).toLocaleString(
                                  "id-ID"
                                )}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between mt-2">
                            <div className="flex items-center border rounded-md">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label="Kurangi jumlah"
                                onClick={() => updateQuantity(item.id, item.quantity - 1)}
                                disabled={updating === item.id || item.quantity <= 1}
                              >
                                <Minus className="h-3 w-3" />
                              </Button>
                              <span className="w-8 text-center text-sm font-medium">
                                {item.quantity}
                              </span>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label="Tambah jumlah"
                                onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                disabled={updating === item.id || item.quantity >= item.available}
                              >
                                <Plus className="h-3 w-3" />
                              </Button>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => removeItem(item.id)}
                              disabled={updating === item.id}
                              className="text-destructive hover:text-destructive hover:bg-destructive/10 gap-1"
                            >
                              <Trash2 className="h-4 w-4" /> Hapus
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Summary */}
        <div>
          <Card className="sticky top-24 border-none shadow-md bg-secondary/30">
            <CardContent className="p-6">
              <h3 className="text-xl font-bold mb-6">Ringkasan Belanja</h3>

              {selectedItems.length === 0 ? (
                <p className="text-sm text-muted-foreground mb-6">
                  Pilih barang yang ingin di-checkout. Anda dapat memilih barang
                  dari satu atau beberapa cabang sekaligus.
                </p>
              ) : (
                <>
                  <p className="text-sm font-medium text-foreground mb-3">
                    {selectedItems.length} barang ·{" "}
                    {selectedBranchSummaries.length} cabang
                  </p>
                  {selectedBranchSummaries.length >= 2 ? (
                    <div className="space-y-2 mb-4">
                      {selectedBranchSummaries.map((branch) => (
                        <div
                          key={branch.id}
                          className="flex justify-between text-sm"
                        >
                          <span className="text-muted-foreground line-clamp-1 pr-2">
                            {branch.name} ({branch.itemCount} barang)
                          </span>
                          <span className="flex-shrink-0 font-medium">
                            Rp {branch.subtotal.toLocaleString("id-ID")}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2 mb-4">
                      {selectedItems.map((item) => (
                        <div
                          key={item.id}
                          className="flex justify-between text-sm"
                        >
                          <span className="text-muted-foreground line-clamp-1 pr-2">
                            {item.product.name} ×{item.quantity}
                          </span>
                          <span className="flex-shrink-0">
                            Rp{" "}
                            {(
                              parseFloat(item.variant.price) * item.quantity
                            ).toLocaleString("id-ID")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <hr className="border-t border-dashed border-muted-foreground/30 my-4" />
                  <div className="space-y-2 mb-3 text-muted-foreground">
                    <div className="flex justify-between">
                      <span>Subtotal ({selectedItems.length} barang)</span>
                      <span className="text-foreground">
                        Rp {selectedSubtotal.toLocaleString("id-ID")}
                      </span>
                    </div>
                    {shouldDisplayPpnLine(selectedPricing.ppnRatePercent, selectedPricing.ppnAmount) && (
                      <div className="flex justify-between">
                        <span>PPN ({selectedPricing.ppnRatePercent}%)</span>
                        <span className="text-foreground">
                          Rp {Number(selectedPricing.ppnAmount).toLocaleString("id-ID")}
                        </span>
                      </div>
                    )}
                  </div>
                  <hr className="border-t border-dashed border-muted-foreground/30 my-4" />
                  <div className="flex justify-between mb-8">
                    <span className="text-lg font-bold">Total Bayar</span>
                    <span className="text-lg font-bold text-primary">
                      Rp {Number(selectedPricing.total).toLocaleString("id-ID")}
                    </span>
                  </div>
                </>
              )}

              <p className="mb-3 text-xs text-muted-foreground">
                Ketersediaan stok dikonfirmasi dari Jubelio saat bayar.
              </p>
              <Button
                className="w-full gap-2"
                size="lg"
                disabled={selectedItems.length === 0 || validating}
                onClick={handleCheckout}
              >
                {validating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Memeriksa...
                  </>
                ) : (
                  <>
                    Checkout <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
    {inactiveBranchDialog}
    {insufficientStockDialog}
    </>
  );
}