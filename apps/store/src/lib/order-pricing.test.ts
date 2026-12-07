import { describe, expect, it } from "vitest";
import {
  DEFAULT_PPN_RATE_PERCENT,
  calculateLineItemSubtotal,
  calculateOrderPricing,
  resolvePpnRate,
  shouldDisplayPpnLine,
} from "./order-pricing";

describe("calculateLineItemSubtotal", () => {
  it("sums decimal line prices without binary floating-point drift", () => {
    expect(calculateLineItemSubtotal([
      { price: "0.10", quantity: 1 },
      { price: "0.20", quantity: 1 },
    ])).toBe("0.30");
  });
});

describe("calculateOrderPricing", () => {
  it("keeps pickup PPN on goods while delivery PPN includes the quoted shipping", () => {
    expect(calculateOrderPricing({ subtotal: "100000", shippingCost: "20000", ppnRatePercent: "11", fulfillmentMethod: "pickup" })).toMatchObject({
      taxableBase: "100000.00",
      ppnAmount: "11000.00",
      total: "131000.00",
    });
    expect(calculateOrderPricing({ subtotal: "100000", shippingCost: "20000", ppnRatePercent: "11", fulfillmentMethod: "delivery" })).toMatchObject({
      taxableBase: "120000.00",
      ppnAmount: "13200.00",
      total: "133200.00",
    });
  });

  it("charges 11% PPN without incrementing an already-whole result", () => {
    expect(calculateOrderPricing({ subtotal: "100000", ppnRatePercent: "11" })).toMatchObject({
      taxableBase: "100000.00",
      ppnAmount: "11000.00",
      total: "111000.00",
    });
  });

  it("rounds a fractional PPN upward to a whole Rupiah", () => {
    expect(calculateOrderPricing({ subtotal: "909092.82", ppnRatePercent: "11" }).ppnAmount).toBe("100001.00");
  });

  it("calculates PPN after discount", () => {
    expect(calculateOrderPricing({ subtotal: "200000", discount: "50000", ppnRatePercent: "11" })).toMatchObject({
      taxableBase: "150000.00",
      ppnAmount: "16500.00",
      total: "166500.00",
    });
  });

  it("clamps the taxable base when discount meets or exceeds subtotal", () => {
    expect(calculateOrderPricing({ subtotal: "100", discount: "100", ppnRatePercent: "11" }).ppnAmount).toBe("0.00");
    expect(calculateOrderPricing({ subtotal: "100", discount: "150", ppnRatePercent: "11" }).taxableBase).toBe("0.00");
  });

  it("supports zero and deterministic decimal rates", () => {
    expect(calculateOrderPricing({ subtotal: "100000", ppnRatePercent: "0" }).ppnAmount).toBe("0.00");
    expect(calculateOrderPricing({ subtotal: "99999.99", ppnRatePercent: "11.5" }).ppnAmount).toBe("11500.00");
  });

  it("includes shipping and service fees in total but not taxable base", () => {
    expect(calculateOrderPricing({ subtotal: "100000", shippingCost: "5000", serviceFee: "1000", ppnRatePercent: "11" }).total).toBe("117000.00");
  });
});

describe("resolvePpnRate", () => {
  it("uses 0 as DEFAULT_PPN_RATE_PERCENT", () => {
    expect(DEFAULT_PPN_RATE_PERCENT).toBe("0");
  });

  it.each(["invalid", "-1", "100.01", Number.NaN, Number.POSITIVE_INFINITY])(
    "falls back to 0 for invalid or out-of-range value %s",
    (value) => expect(resolvePpnRate(value)).toBe("0")
  );

  it("accepts rates from zero through one hundred", () => {
    expect(resolvePpnRate("0")).toBe("0");
    expect(resolvePpnRate("12.5")).toBe("12.5");
    expect(resolvePpnRate("100")).toBe("100");
  });
});

describe("shouldDisplayPpnLine", () => {
  it.each([
    ["0", "0.00"],
    [0, 0],
    ["0.000000", "0"],
    [null, undefined],
    ["", ""],
    ["invalid", "invalid"],
    ["-1", "-100"],
    [Number.NaN, Number.NaN],
  ])("returns false when both rate (%s) and amount (%s) are zero or non-positive", (rate, amount) => {
    expect(shouldDisplayPpnLine(rate, amount)).toBe(false);
  });

  it.each([
    ["11", "11000.00"],
    [11, 0],
    ["0", "11000.00"],
    [null, 500],
    ["0.5", "0.00"],
    ["11.000000", "0.00"],
  ])("returns true when rate (%s) or amount (%s) is positive", (rate, amount) => {
    expect(shouldDisplayPpnLine(rate, amount)).toBe(true);
  });
});
