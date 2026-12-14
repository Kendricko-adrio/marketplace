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
      reminder: null,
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
      reminder: null,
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
      reminder: null,
    });
  });

  it("menerima URL pengingat pengemasan kanonik dengan paritas mode list dan export", () => {
    const canonical =
      "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=packing";
    const expected = {
      fulfillment: "delivery",
      queue: "actionable",
      issuesOnly: false,
      stage: "Siapkan barang",
      status: null,
      branchId: null,
      from: null,
      to: null,
      pickupFrom: null,
      pickupTo: null,
      search: null,
      reminder: "packing",
    } as const;
    expect(
      parseOrderListFilters(new URLSearchParams(canonical), "list")
    ).toEqual(expected);
    expect(
      parseOrderListFilters(new URLSearchParams(canonical), "export")
    ).toEqual(expected);

    // Antrean boleh implisit (default actionable); issues/cabang/search boleh
    // menyempit dan tetap dibawa sampai query export.
    const narrowed = parseOrderListFilters(
      new URLSearchParams(
        "fulfillment=delivery&stage=Siapkan+barang&reminder=packing&issues=1&branchId=br-1&search=ORD-1"
      ),
      "export"
    );
    expect(narrowed?.reminder).toBe("packing");
    expect(narrowed?.issuesOnly).toBe(true);
    expect(narrowed?.branchId).toBe("br-1");
    expect(narrowed?.search).toBe("ORD-1");
  });

  it("menjaga paritas filter antara mode list dan export untuk query valid", () => {
    const queries = [
      "fulfillment=delivery&queue=all&from=2026-12-13&to=2026-12-13",
      "fulfillment=pickup&status=processing&branchId=br-2&issues=1",
      "search=08123&from=2026-12-01&to=2026-12-15",
      "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=packing&branchId=br-2&search=ORD",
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
    "fulfillment=delivery&queue=monitoring&stage=Siapkan+barang&reminder=packing",
    "fulfillment=delivery&queue=actionable&stage=Barang+siap&reminder=packing",
    "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=packing&from=2026-12-13",
    "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=packing&to=2026-12-13",
    "fulfillment=delivery&queue=actionable&reminder=packing",
    "fulfillment=pickup&reminder=packing",
    "reminder=packing",
    "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=daily",
    "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=",
  ])("menolak filter export tidak valid atau lintas mode: %s", (query) => {
    expect(parseOrderListFilters(new URLSearchParams(query), "export")).toBeNull();
  });

  it("menolak nilai filter yang mengandung null byte pada mode export", () => {
    const params = new URLSearchParams();
    params.set("search", "ORD\0INJECT");
    expect(parseOrderListFilters(params, "export")).toBeNull();
  });

  it("menolak parameter reminder berulang (ambigu) pada mode list", () => {
    expect(
      parseOrderListFilters(
        new URLSearchParams(
          "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=packing&reminder=packing"
        ),
        "list"
      )
    ).toBeNull();
  });

  it("mode list: reminder=packing menolak semua duplikasi ambigu, filter lintas mode, dan kombinasi bertentangan", () => {
    const base =
      "fulfillment=delivery&queue=actionable&stage=Siapkan+barang&reminder=packing";
    const rejected = [
      "&status=completed",
      "&pickupFrom=2026-12-13",
      "&pickupTo=2026-12-13",
      "&queue=actionable",
      "&stage=Siapkan+barang",
      "&fulfillment=delivery",
      "&issues=1&issues=0",
      "&search=ORD&search=ORD",
      "&branchId=br-1&branchId=br-1",
    ];
    for (const suffix of rejected) {
      expect(
        parseOrderListFilters(new URLSearchParams(base + suffix), "list")
      ).toBeNull();
    }
    // Dasar tetap valid tanpa duplikasi/lintas mode.
    expect(parseOrderListFilters(new URLSearchParams(base), "list")).not.toBeNull();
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
