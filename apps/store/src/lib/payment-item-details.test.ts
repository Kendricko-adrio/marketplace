import { describe, expect, it } from "vitest";
import { buildPaymentItemDetails } from "./payment-item-details";

describe("buildPaymentItemDetails", () => {
  it("adds the immutable PPN snapshot and preserves the gross-total invariant", () => {
    const details = buildPaymentItemDetails({
      items: [{ id: "sku-1", name: "Sepatu", price: "100000.00", quantity: 1 }],
      discount: "0.00",
      shippingCost: "5000.00",
      serviceFee: "1000.00",
      ppnRatePercent: "11",
      ppnAmount: "11000.00",
      total: "117000.00",
    });

    expect(details).toEqual([
      { id: "sku-1", name: "Sepatu", price: 100000, quantity: 1 },
      { id: "PPN", name: "PPN 11%", price: 11000, quantity: 1 },
      { id: "SHIPPING", name: "Shipping", price: 5000, quantity: 1 },
      { id: "SERVICE_FEE", name: "Service Fee", price: 1000, quantity: 1 },
    ]);
    expect(details.reduce((sum, item) => sum + item.price * item.quantity, 0)).toBe(117000);
  });

  it("limits a long product name to 50 characters in Midtrans details without changing its price", () => {
    const details = buildPaymentItemDetails({
      items: [{
        id: "sku-1",
        name: "Celana Pendek Neymar JR Creativity Training Shorts 658952 13",
        price: "699000.00",
        quantity: 1,
      }],
      discount: "0.00",
      shippingCost: "0.00",
      serviceFee: "0.00",
      ppnRatePercent: "11",
      ppnAmount: "76890.00",
      total: "775890.00",
    });

    expect(details).toEqual([
      { id: "sku-1", name: "Celana Pendek Neymar JR Creativity Training Shorts", price: 699000, quantity: 1 },
      { id: "PPN", name: "PPN 11%", price: 76890, quantity: 1 },
    ]);
  });

  it("represents discounts as a negative line and omits zero adjustments", () => {
    expect(buildPaymentItemDetails({
      items: [{ id: "sku-1", name: "Sepatu", price: "100000", quantity: 2 }],
      discount: "50000",
      shippingCost: "0",
      serviceFee: "0",
      ppnRatePercent: "11",
      ppnAmount: "16500",
      total: "166500",
    })).toEqual([
      { id: "sku-1", name: "Sepatu", price: 100000, quantity: 2 },
      { id: "DISCOUNT", name: "Discount", price: -50000, quantity: 1 },
      { id: "PPN", name: "PPN 11%", price: 16500, quantity: 1 },
    ]);
  });

  it("rejects a payload whose item details do not equal the order snapshot total", () => {
    expect(() => buildPaymentItemDetails({
      items: [{ id: "sku-1", name: "Sepatu", price: "100000", quantity: 1 }],
      discount: "0",
      shippingCost: "0",
      serviceFee: "0",
      ppnRatePercent: "11",
      ppnAmount: "11000",
      total: "100000",
    })).toThrow("Payment item details must equal order total");
  });

  it("produces unique item_details ids across branches when the same variant id appears in 2 branches and preserves orderGroup.total", () => {
    const details = buildPaymentItemDetails({
      items: [
        { id: "sku-1", branchId: "branch-a", name: "Sepatu Lari", price: "200000", quantity: 1 },
        { id: "sku-1", branchId: "branch-b", name: "Sepatu Lari", price: "200000", quantity: 2 },
      ],
      discount: "50000",
      shippingCost: "25000",
      serviceFee: "0",
      ppnRatePercent: "11",
      ppnAmount: "63250",
      total: "638250",
    });

    const productLines = details.filter((d) => d.name === "Sepatu Lari");
    expect(productLines).toHaveLength(2);
    expect(new Set(productLines.map((d) => d.id)).size).toBe(2);
    expect(details.reduce((sum, item) => sum + item.price * item.quantity, 0)).toBe(638250);
  });

  it("caps composite branchId:id length at 50 characters while remaining unique for UUIDs", () => {
    const branchA = "11111111-1111-4111-8111-111111111111";
    const branchB = "22222222-2222-4222-8222-222222222222";
    const variantId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const details = buildPaymentItemDetails({
      items: [
        { id: variantId, branchId: branchA, name: "Item A", price: "100000", quantity: 1 },
        { id: variantId, branchId: branchB, name: "Item B", price: "100000", quantity: 1 },
      ],
      discount: "0",
      shippingCost: "0",
      serviceFee: "0",
      ppnRatePercent: "0",
      ppnAmount: "0",
      total: "200000",
    });

    expect(details).toHaveLength(2);
    expect(details[0].id.length).toBeLessThanOrEqual(50);
    expect(details[1].id.length).toBeLessThanOrEqual(50);
    expect(details[0].id).not.toBe(details[1].id);
  });
});
