import { describe, expect, it } from "vitest";
import { compareSizes, sortSizes } from "./size-sort";

describe("sortSizes & compareSizes", () => {
  it("mengurutkan ukuran sepatu numerik dan desimal secara ascending", () => {
    const input = ["42", "39", "40.5", "40", "41", "38.5", "9"];
    expect(sortSizes(input)).toEqual(["9", "38.5", "39", "40", "40.5", "41", "42"]);
    // Tidak memutasi array input
    expect(input).toEqual(["42", "39", "40.5", "40", "41", "38.5", "9"]);
  });

  it("mengurutkan ukuran pecahan ala Adidas (mis. 40 2/3, 41 1/3) dan koma desimal", () => {
    const input = ["42 2/3", "40", "41 1/3", "40 2/3", "42", "40,5"];
    expect(sortSizes(input)).toEqual([
      "40",
      "40,5",
      "40 2/3",
      "41 1/3",
      "42",
      "42 2/3",
    ]);
  });

  it("mengurutkan ukuran dengan prefix standar (EU/US/UK/CM)", () => {
    const input = ["EU 42", "EU 39.5", "EU 40", "EU 41"];
    expect(sortSizes(input)).toEqual(["EU 39.5", "EU 40", "EU 41", "EU 42"]);
  });

  it("mengurutkan ukuran apparel standar dari XXS hingga 4XL dan All Size", () => {
    const input = ["XL", "S", "XXL", "M", "XS", "L", "3XL", "XXS", "All Size"];
    expect(sortSizes(input)).toEqual([
      "XXS",
      "XS",
      "S",
      "M",
      "L",
      "XL",
      "XXL",
      "3XL",
      "All Size",
    ]);
  });

  it("menangani alias apparel (2XL setara XXL, One Size / OS) secara deterministik", () => {
    const input = ["2XL", "M", "OS", "S", "L"];
    expect(sortSizes(input)).toEqual(["S", "M", "L", "2XL", "OS"]);
  });

  it("mengurutkan fallback teks lain secara natural dan compareSizes konsisten", () => {
    const input = ["Kids 10", "Kids 2", "Kids 1"];
    expect(sortSizes(input)).toEqual(["Kids 1", "Kids 2", "Kids 10"]);
    expect(compareSizes("40", "41")).toBeLessThan(0);
    expect(compareSizes("XL", "M")).toBeGreaterThan(0);
    expect(compareSizes("M", "m")).toBe(0);
  });
});
