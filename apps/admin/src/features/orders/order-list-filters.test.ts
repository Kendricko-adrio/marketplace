import { describe, expect, it } from "vitest";
import { parseOrderListFilters } from "./order-list-filters";

describe("parseOrderListFilters", () => {
  it("menerima filter valid untuk tab delivery, pickup, dan semua pada mode export", () => {
    expect(
      parseOrderListFilters(
        new URLSearchParams(
          "fulfillment=delivery&queue=monitoring&stage=Dalam+pengiriman&issues=1&branchId=br-1&from=2026-12-13&to=2026-12-14&search=ORD-1&page=3&limit=20"
        ),
        "export"
      )
    ).toEqual({
      fulfillment: "delivery",
      queue: "monitoring",
      issuesOnly: true,
      stage: "Dalam pengiriman",
      status: null,
      branchId: "br-1",
      from: "2026-12-13",
      to: "2026-12-14",
      pickupFrom: null,
      pickupTo: null,
      search: "ORD-1",
    });

    expect(
      parseOrderListFilters(
        new URLSearchParams(
          "fulfillment=pickup&status=cancelled&pickupFrom=2026-12-13&pickupTo=2026-12-13&issues=false&page=2"
        ),
        "export"
      )
    ).toEqual({
      fulfillment: "pickup",
      queue: "actionable",
      issuesOnly: false,
      stage: null,
      status: "cancelled",
      branchId: null,
      from: null,
      to: null,
      pickupFrom: "2026-12-13",
      pickupTo: "2026-12-13",
      search: null,
    });

    expect(
      parseOrderListFilters(
        new URLSearchParams("status=completed&from=2026-12-01&to=2026-12-31"),
        "export"
      )
    ).toEqual({
      fulfillment: null,
      queue: "actionable",
      issuesOnly: false,
      stage: null,
      status: "completed",
      branchId: null,
      from: "2026-12-01",
      to: "2026-12-31",
      pickupFrom: null,
      pickupTo: null,
      search: null,
    });
  });

  it("menjaga paritas filter antara mode list dan export untuk query valid", () => {
    const queries = [
      "fulfillment=delivery&queue=all&from=2026-12-13&to=2026-12-13",
      "fulfillment=pickup&status=processing&branchId=br-2&issues=1",
      "search=08123&from=2026-12-01&to=2026-12-15",
    ];
    for (const query of queries) {
      expect(
        parseOrderListFilters(new URLSearchParams(query), "export")
      ).toEqual(parseOrderListFilters(new URLSearchParams(query), "list"));
    }
  });

  it.each([
    "fulfillment=all",
    "fulfillment=delivery&queue=followup",
    "fulfillment=delivery&stage=Tahap+Palsu",
    "fulfillment=delivery&status=completed",
    "fulfillment=delivery&pickupFrom=2026-12-13",
    "fulfillment=delivery&pickupTo=2026-12-13",
    "fulfillment=pickup&queue=all",
    "fulfillment=pickup&stage=Siapkan+barang",
    "queue=actionable",
    "stage=Siapkan+barang",
    "status=unknown_status",
    "issues=yes",
    "from=2026-02-30",
    "to=2026-13-01",
    "pickupFrom=2026-02-29",
    "from=2026-12-14&to=2026-12-13",
    "pickupFrom=2026-12-14&pickupTo=2026-12-13",
    "branchId=br-1&branchId=br-2",
    "search=+++",
    "unknownParam=1",
  ])("menolak filter export tidak valid atau lintas mode: %s", (query) => {
    expect(parseOrderListFilters(new URLSearchParams(query), "export")).toBeNull();
  });

  it("menolak nilai filter yang mengandung null byte pada mode export", () => {
    const params = new URLSearchParams();
    params.set("search", "ORD\0INJECT");
    expect(parseOrderListFilters(params, "export")).toBeNull();
  });

  it("mempertahankan kompatibilitas URL lama pada mode list", () => {
    const parsed = parseOrderListFilters(
      new URLSearchParams("fulfillment=pickup&extra=ignored"),
      "list"
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.fulfillment).toBe("pickup");
  });
});
