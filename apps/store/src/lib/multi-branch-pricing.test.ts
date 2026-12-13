import { describe, expect, it } from "vitest";
import { calculateMultiBranchPricing } from "./multi-branch-pricing";
import { PricingContractError } from "./versioned-pricing";

describe("calculateMultiBranchPricing", () => {
  it("allocates fixed_goods proportionally across Pickup + Delivery branches with zero drift", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-a",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-a",
              quantity: 2,
              sourceUnitPrice: "100000",
              effectiveUnitPrice: "100000",
              markdownRevisionId: null,
            },
          ],
        },
        {
          branchId: "branch-b",
          fulfillmentMethod: "delivery",
          shippingBeforeSubsidy: "30000",
          lines: [
            {
              variantId: "var-b",
              quantity: 1,
              sourceUnitPrice: "120000",
              effectiveUnitPrice: "100000",
              markdownRevisionId: "rev-1",
            },
          ],
        },
      ],
      ppnRatePercent: "11",
      providerTax: { taxId: -2, ratePercent: "11" },
      offerBenefit: { kind: "fixed_goods", amount: "45000" },
    });

    expect(result.group).toEqual({
      subtotal: "300000",
      goodsDiscount: "45000",
      netGoods: "255000",
      shippingBeforeSubsidy: "30000",
      shippingSubsidy: "0",
      shippingCost: "30000",
      ppnRatePercent: "11",
      ppnAmount: "28050",
      total: "313050",
    });

    expect(result.branches).toHaveLength(2);
    expect(result.branches[0].snapshot.goodsDiscount).toBe("30000");
    expect(result.branches[0].snapshot.netGoods).toBe("170000");
    expect(result.branches[0].snapshot.ppnAmount).toBe("18700");
    expect(result.branches[0].snapshot.shippingSubsidy).toBe("0");
    expect(result.branches[0].snapshot.total).toBe("188700");

    expect(result.branches[1].snapshot.goodsDiscount).toBe("15000");
    expect(result.branches[1].snapshot.netGoods).toBe("85000");
    expect(result.branches[1].snapshot.ppnAmount).toBe("9350");
    expect(result.branches[1].snapshot.shippingCost).toBe("30000");
    expect(result.branches[1].snapshot.total).toBe("124350");

    const sumChildTotal = result.branches.reduce(
      (sum, b) => sum + BigInt(b.snapshot.total),
      BigInt(0)
    );
    expect(sumChildTotal.toString()).toBe(result.group.total);
  });

  it("allocates shipping subsidy only to delivery branches (pickup always gets 0)", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-pickup",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-1",
              quantity: 1,
              sourceUnitPrice: "100000",
              effectiveUnitPrice: "100000",
              markdownRevisionId: null,
            },
          ],
        },
        {
          branchId: "branch-delivery",
          fulfillmentMethod: "delivery",
          shippingBeforeSubsidy: "25000",
          lines: [
            {
              variantId: "var-2",
              quantity: 1,
              sourceUnitPrice: "100000",
              effectiveUnitPrice: "100000",
              markdownRevisionId: null,
            },
          ],
        },
      ],
      ppnRatePercent: "11",
      providerTax: null,
      offerBenefit: { kind: "shipping", capAmount: "15000" },
    });

    expect(result.group.shippingBeforeSubsidy).toBe("25000");
    expect(result.group.shippingSubsidy).toBe("15000");
    expect(result.group.shippingCost).toBe("10000");
    expect(result.branches[0].snapshot.shippingSubsidy).toBe("0");
    expect(result.branches[0].snapshot.shippingCost).toBe("0");
    expect(result.branches[1].snapshot.shippingSubsidy).toBe("15000");
    expect(result.branches[1].snapshot.shippingCost).toBe("10000");
    expect(result.branches[1].snapshot.merchantFunding).toBe("15000");

    const sumChildTotal = result.branches.reduce(
      (sum, b) => sum + BigInt(b.snapshot.total),
      BigInt(0)
    );
    expect(sumChildTotal.toString()).toBe(result.group.total);
  });

  it("distributes shipping subsidy across multiple delivery branches using largest remainder", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-a",
          fulfillmentMethod: "delivery",
          shippingBeforeSubsidy: "10000",
          lines: [
            {
              variantId: "var-1",
              quantity: 1,
              sourceUnitPrice: "50000",
              effectiveUnitPrice: "50000",
              markdownRevisionId: null,
            },
          ],
        },
        {
          branchId: "branch-b",
          fulfillmentMethod: "delivery",
          shippingBeforeSubsidy: "20000",
          lines: [
            {
              variantId: "var-2",
              quantity: 1,
              sourceUnitPrice: "50000",
              effectiveUnitPrice: "50000",
              markdownRevisionId: null,
            },
          ],
        },
      ],
      ppnRatePercent: "0",
      providerTax: null,
      offerBenefit: { kind: "shipping", capAmount: "10000" },
    });

    expect(result.branches[0].snapshot.shippingSubsidy).toBe("3333");
    expect(result.branches[1].snapshot.shippingSubsidy).toBe("6667");
    expect(result.group.shippingSubsidy).toBe("10000");
    expect(result.group.shippingCost).toBe("20000");
    expect(result.group.total).toBe("120000");
  });

  it("allocates capped percentage_goods with deterministic tie-breaking and zero drift", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-b",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-2",
              quantity: 1,
              sourceUnitPrice: "10000",
              effectiveUnitPrice: "10000",
              markdownRevisionId: null,
            },
            {
              variantId: "var-3",
              quantity: 1,
              sourceUnitPrice: "10000",
              effectiveUnitPrice: "10000",
              markdownRevisionId: null,
            },
          ],
        },
        {
          branchId: "branch-a",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-1",
              quantity: 1,
              sourceUnitPrice: "10000",
              effectiveUnitPrice: "10000",
              markdownRevisionId: null,
            },
          ],
        },
      ],
      ppnRatePercent: "0",
      providerTax: null,
      offerBenefit: { kind: "percentage_goods", rate: "10", capAmount: "1000" },
    });

    expect(result.group.goodsDiscount).toBe("1000");
    // branch-a comes before branch-b in deterministic ordinal tie-break
    expect(result.branches[0].snapshot.goodsDiscount).toBe("666");
    expect(result.branches[1].snapshot.goodsDiscount).toBe("334");
    expect(result.group.netGoods).toBe("29000");
    expect(result.group.total).toBe("29000");
  });

  it("supports no offerBenefit and single-branch checkout", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-1",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-1",
              quantity: 1,
              sourceUnitPrice: "50000",
              effectiveUnitPrice: "50000",
              markdownRevisionId: null,
            },
          ],
        },
      ],
      ppnRatePercent: "11",
      providerTax: null,
      offerBenefit: null,
    });

    expect(result.group.subtotal).toBe("50000");
    expect(result.group.goodsDiscount).toBe("0");
    expect(result.group.ppnAmount).toBe("5500");
    expect(result.group.total).toBe("55500");
    expect(result.branches[0].snapshot.total).toBe("55500");
  });

  it("rejects empty branches or duplicate branchIds", () => {
    expect(() =>
      calculateMultiBranchPricing({
        branches: [],
        ppnRatePercent: "11",
        providerTax: null,
        offerBenefit: null,
      })
    ).toThrow(PricingContractError);

    expect(() =>
      calculateMultiBranchPricing({
        branches: [
          {
            branchId: "branch-1",
            fulfillmentMethod: "pickup",
            shippingBeforeSubsidy: "0",
            lines: [
              {
                variantId: "var-1",
                quantity: 1,
                sourceUnitPrice: "50000",
                effectiveUnitPrice: "50000",
                markdownRevisionId: null,
              },
            ],
          },
          {
            branchId: "branch-1",
            fulfillmentMethod: "pickup",
            shippingBeforeSubsidy: "0",
            lines: [
              {
                variantId: "var-2",
                quantity: 1,
                sourceUnitPrice: "50000",
                effectiveUnitPrice: "50000",
                markdownRevisionId: null,
              },
            ],
          },
        ],
        ppnRatePercent: "11",
        providerTax: null,
        offerBenefit: null,
      })
    ).toThrow(PricingContractError);
  });

  it("lintas cabang bertarget: Jakarta Adidas 150.000 + Bandung Adidas 250.000 + Bandung Nike 100.000 (10%) → 15.000 / 25.000 / 0, net grup 460.000", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-jkt",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-adidas-jkt",
              quantity: 1,
              sourceUnitPrice: "150000",
              effectiveUnitPrice: "150000",
              markdownRevisionId: null,
            },
          ],
        },
        {
          branchId: "branch-bdg",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-adidas-bdg",
              quantity: 1,
              sourceUnitPrice: "250000",
              effectiveUnitPrice: "250000",
              markdownRevisionId: null,
            },
            {
              variantId: "var-nike-bdg",
              quantity: 1,
              sourceUnitPrice: "100000",
              effectiveUnitPrice: "100000",
              markdownRevisionId: null,
            },
          ],
        },
      ],
      ppnRatePercent: "11",
      providerTax: { taxId: -2, ratePercent: "11" },
      offerBenefit: { kind: "percentage_goods", rate: "10", capAmount: null },
      eligibleLineKeys: [
        "branch-jkt\u0000var-adidas-jkt",
        "branch-bdg\u0000var-adidas-bdg",
      ],
    });

    expect(result.group.subtotal).toBe("500000");
    expect(result.group.goodsDiscount).toBe("40000");
    expect(result.group.netGoods).toBe("460000");

    const jkt = result.branches.find((b) => b.branchId === "branch-jkt")!;
    const bdg = result.branches.find((b) => b.branchId === "branch-bdg")!;

    expect(jkt.snapshot.goodsDiscount).toBe("15000");
    expect(jkt.snapshot.lines[0].goodsDiscountAmount).toBe("15000");
    expect(jkt.snapshot.lines[0].netLineAmount).toBe("135000");

    expect(bdg.snapshot.goodsDiscount).toBe("25000");
    expect(
      Object.fromEntries(bdg.snapshot.lines.map((l) => [l.variantId, l.goodsDiscountAmount]))
    ).toEqual({
      "var-adidas-bdg": "25000",
      "var-nike-bdg": "0",
    });
    expect(
      Object.fromEntries(bdg.snapshot.lines.map((l) => [l.variantId, l.netLineAmount]))
    ).toEqual({
      "var-adidas-bdg": "225000",
      "var-nike-bdg": "100000",
    });

    const sumChildTotal = result.branches.reduce(
      (sum, b) => sum + BigInt(b.snapshot.total),
      BigInt(0)
    );
    expect(sumChildTotal.toString()).toBe(result.group.total);
  });

  it("cabang tanpa barang target menerima potongan 0 dan sisa nominal tidak berpindah ke non-target", () => {
    const result = calculateMultiBranchPricing({
      branches: [
        {
          branchId: "branch-target",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-adidas",
              quantity: 1,
              sourceUnitPrice: "60000",
              effectiveUnitPrice: "60000",
              markdownRevisionId: null,
            },
          ],
        },
        {
          branchId: "branch-other",
          fulfillmentMethod: "pickup",
          shippingBeforeSubsidy: "0",
          lines: [
            {
              variantId: "var-nike",
              quantity: 1,
              sourceUnitPrice: "200000",
              effectiveUnitPrice: "200000",
              markdownRevisionId: null,
            },
          ],
        },
      ],
      ppnRatePercent: "11",
      providerTax: null,
      offerBenefit: { kind: "fixed_goods", amount: "100000" },
      eligibleLineKeys: ["branch-target\u0000var-adidas"],
    });

    expect(result.group.goodsDiscount).toBe("60000");
    expect(result.group.netGoods).toBe("200000");
    expect(result.branches[0].snapshot.goodsDiscount).toBe("60000");
    expect(result.branches[0].snapshot.netGoods).toBe("0");
    expect(result.branches[1].snapshot.goodsDiscount).toBe("0");
    expect(result.branches[1].snapshot.netGoods).toBe("200000");
  });

  it("menolak eligibleLineKeys pada subsidi ongkir", () => {
    expect(() =>
      calculateMultiBranchPricing({
        branches: [
          {
            branchId: "branch-a",
            fulfillmentMethod: "delivery",
            shippingBeforeSubsidy: "20000",
            lines: [
              {
                variantId: "var-1",
                quantity: 1,
                sourceUnitPrice: "100000",
                effectiveUnitPrice: "100000",
                markdownRevisionId: null,
              },
            ],
          },
        ],
        ppnRatePercent: "11",
        providerTax: null,
        offerBenefit: { kind: "shipping", capAmount: "15000" },
        eligibleLineKeys: ["branch-a\u0000var-1"],
      })
    ).toThrow(PricingContractError);
  });
});
