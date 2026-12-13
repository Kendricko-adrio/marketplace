import { describe, expect, it } from "vitest";

import { readZipEntries } from "@/lib/xlsx-container";

import {
  MAX_EXPORT_ITEMS,
  OrderExportCapacityError,
  type OrderExportRow,
} from "./order-export-contract";
import {
  MAX_ZIP32_BYTES,
  ORDER_EXPORT_HEADERS,
  ORDER_EXPORT_SHEET_NAME,
  OrderExportWorkbookError,
  buildOrderExportWorkbook,
} from "./order-export-workbook";

const EXPECTED_HEADERS = [
  "Nomor Order",
  "Tanggal Order (WIB)",
  "Cabang",
  "Total Bayar Order",
  "Status Pembayaran",
  "ID Grup",
  "Total Bayar Grup",
  "Cakupan Grup",
  "Status Pesanan",
  "Produk",
  "Varian",
  "Qty",
  "Harga Normal Satuan",
  "Markdown Item",
  "Harga Satuan Setelah Markdown",
  "Subtotal Item",
  "Alokasi Voucher Barang Item",
  "Nilai Bersih Item",
  "Voucher Barang",
  "ID Kode Barang",
  "Voucher Ongkir",
  "ID Kode Ongkir",
  "Harga Normal Barang Order",
  "Markdown Order",
  "Subtotal Order",
  "Diskon Voucher Barang Order",
  "Barang Bersih Order",
  "Pemenuhan",
  "Kurir",
  "Layanan",
  "Ongkir Asli",
  "Subsidi Ongkir",
  "Ongkir Dibayar",
  "PPN",
  "Biaya Layanan",
  "Metode Pembayaran",
  "Tanggal Pembayaran (WIB)",
  "ID Item",
  "Catatan",
] as const;

async function* asAsyncRows(rows: readonly OrderExportRow[]): AsyncIterable<OrderExportRow> {
  for (const row of rows) {
    yield row;
  }
}

function makeEmptyRow(): OrderExportRow {
  return Array.from({ length: 39 }, () => null);
}

function makeSampleRow(overrides: Partial<Record<number, string | null>> = {}): OrderExportRow {
  const row = makeEmptyRow();
  row[0] = "00012345"; // A: Nomor Order
  row[1] = "2026-12-13T16:50:00.000Z"; // B: Tanggal Order (2026-12-13 23:50:00 WIB)
  row[2] = "Jakarta"; // C: Cabang
  row[3] = "300000"; // D: Total Bayar Order
  row[4] = "Lunas"; // E: Status Pembayaran
  row[5] = "00999"; // F: ID Grup
  row[6] = "500000"; // G: Total Bayar Grup
  row[7] = "Lengkap"; // H: Cakupan Grup
  row[8] = "Selesai"; // I: Status Pesanan
  row[9] = "Kaus Olahraga"; // J: Produk
  row[10] = "Hitam / L"; // K: Varian
  row[11] = "2"; // L: Qty
  row[12] = "120000"; // M: Harga Normal Satuan
  row[13] = "20000"; // N: Markdown Item
  row[14] = "110000"; // O: Harga Satuan Setelah Markdown
  row[15] = "220000"; // P: Subtotal Item
  row[16] = "10000"; // Q: Alokasi Voucher Barang Item
  row[17] = "210000"; // R: Nilai Bersih Item
  row[18] = "DISC***10"; // S: Voucher Barang
  row[19] = "0042"; // T: ID Kode Barang
  row[20] = "ONGK***05"; // U: Voucher Ongkir
  row[21] = "0077"; // V: ID Kode Ongkir
  row[22] = "320000"; // W: Harga Normal Barang Order
  row[23] = "20000"; // X: Markdown Order
  row[24] = "300000"; // Y: Subtotal Order
  row[25] = "10000"; // Z: Diskon Voucher Barang Order
  row[26] = "290000"; // AA: Barang Bersih Order
  row[27] = "Pengiriman"; // AB: Pemenuhan
  row[28] = "JNE"; // AC: Kurir
  row[29] = "REG"; // AD: Layanan
  row[30] = "15000"; // AE: Ongkir Asli
  row[31] = "5000"; // AF: Subsidi Ongkir
  row[32] = "10000"; // AG: Ongkir Dibayar
  row[33] = "0"; // AH: PPN
  row[34] = "0.00"; // AI: Biaya Layanan
  row[35] = "Virtual Account"; // AJ: Metode Pembayaran
  row[36] = "2026-12-13T17:10:00.000Z"; // AK: Tanggal Pembayaran (2026-12-14 00:10:00 WIB)
  row[37] = "00001"; // AL: ID Item
  row[38] = "Catatan uji"; // AM: Catatan

  for (const [indexKey, value] of Object.entries(overrides)) {
    row[Number(indexKey)] = value ?? null;
  }
  return row;
}

interface ParsedCell {
  ref: string;
  style: string | null;
  type: string | null;
  value: string;
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function parseWorksheetCells(sheetXml: string): Map<string, ParsedCell> {
  const cells = new Map<string, ParsedCell>();
  const cellPattern =
    /<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let match: RegExpExecArray | null;
  while ((match = cellPattern.exec(sheetXml)) !== null) {
    const attrs = match[1];
    const body = match[2] ?? "";
    const refMatch = /\br="([^"]+)"/.exec(attrs);
    if (!refMatch) continue;
    const styleMatch = /\bs="([^"]+)"/.exec(attrs);
    const typeMatch = /\bt="([^"]+)"/.exec(attrs);
    let value = "";
    const inlineMatch = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/.exec(body);
    const valueMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
    if (inlineMatch) {
      value = decodeXml(inlineMatch[1]);
    } else if (valueMatch) {
      value = decodeXml(valueMatch[1]);
    }
    cells.set(refMatch[1], {
      ref: refMatch[1],
      style: styleMatch ? styleMatch[1] : null,
      type: typeMatch ? typeMatch[1] : null,
      value,
    });
  }
  return cells;
}

function readWorkbookXmlParts(buffer: ArrayBuffer): {
  entries: Map<string, Uint8Array>;
  workbookXml: string;
  relsXml: string;
  stylesXml: string;
  sheetXml: string;
} {
  const entries = readZipEntries(buffer, {
    maxCompressedBytes: 32 * 1024 * 1024,
    maxExpandedBytes: 128 * 1024 * 1024,
  });
  const decode = (name: string): string => {
    const bytes = entries.get(name);
    if (!bytes) {
      throw new Error(`Missing ZIP entry ${name}`);
    }
    return new TextDecoder("utf-8").decode(bytes);
  };
  return {
    entries,
    workbookXml: decode("xl/workbook.xml"),
    relsXml: decode("xl/_rels/workbook.xml.rels"),
    stylesXml: decode("xl/styles.xml"),
    sheetXml: decode("xl/worksheets/sheet1.xml"),
  };
}

describe("buildOrderExportWorkbook", () => {
  it("produces a single-sheet Pesanan XLSX with 39 headers, freeze panes A-C + row 1, autoFilter, and no unsafe parts", async () => {
    expect(ORDER_EXPORT_SHEET_NAME).toBe("Pesanan");
    expect(ORDER_EXPORT_HEADERS).toEqual(EXPECTED_HEADERS);

    const buffer = await buildOrderExportWorkbook(asAsyncRows([makeSampleRow()]));
    expect(buffer).toBeInstanceOf(ArrayBuffer);

    const { entries, workbookXml, relsXml, stylesXml, sheetXml } =
      readWorkbookXmlParts(buffer);

    expect([...entries.keys()].sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);

    // Exactly one visible sheet named Pesanan
    const sheetTags = workbookXml.match(/<sheet\b[^>]*>/g) ?? [];
    expect(sheetTags).toHaveLength(1);
    expect(sheetTags[0]).toContain('name="Pesanan"');
    expect(sheetTags[0]).not.toContain('state="hidden"');
    expect(sheetTags[0]).not.toContain('state="veryHidden"');

    // No macros, external links, merged cells, or formulas
    expect(relsXml).not.toContain('TargetMode="External"');
    expect(sheetXml).not.toContain("<mergeCells");
    expect(sheetXml).not.toContain("<f>");
    expect(sheetXml).not.toContain("<f ");

    // Freeze row 1 + columns A-C
    expect(sheetXml).toContain(
      '<pane xSplit="3" ySplit="1" topLeftCell="D2" activePane="bottomRight" state="frozen"/>'
    );
    // AutoFilter spans entire header + data range
    expect(sheetXml).toContain('<autoFilter ref="A1:AM2"/>');

    // Styles include text (@ = 49), thousands separator (3), decimals, WIB datetime, and wrapText
    expect(stylesXml).toContain('numFmtId="49"');
    expect(stylesXml).toContain('numFmtId="3"');
    expect(stylesXml).toContain('formatCode="#,##0.00"');
    expect(stylesXml).toContain('formatCode="yyyy-mm-dd hh:mm:ss"');
    expect(stylesXml).toContain('wrapText="1"');

    const cells = parseWorksheetCells(sheetXml);
    const columnLetters = [
      "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M",
      "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z",
      "AA", "AB", "AC", "AD", "AE", "AF", "AG", "AH", "AI", "AJ", "AK", "AL", "AM",
    ];
    EXPECTED_HEADERS.forEach((header, index) => {
      const cell = cells.get(`${columnLetters[index]}1`);
      expect(cell?.type).toBe("inlineStr");
      expect(cell?.value).toBe(header);
    });
  });

  it("encodes group G1 example without splitting Qty or repeating order/group totals and preserves leading zeros on IDs", async () => {
    // Spec example: G1 has Jakarta Rp300.000 (Kaus Qty 2, Celana Qty 1) + Bandung Rp200.000 (Sepatu Qty 1)
    const row1 = makeSampleRow({
      0: "000101",
      2: "Jakarta",
      3: "300000",
      5: "000G1",
      6: "500000",
      7: "Lengkap",
      9: "Kaus",
      11: "2",
      37: "000ITEM1",
    });
    const row2 = makeSampleRow({
      0: "000101",
      2: "Jakarta",
      3: null, // repeated order total left empty
      5: "000G1",
      6: null, // repeated group total left empty
      7: "Lengkap",
      9: "Celana",
      11: "1",
      22: null,
      23: null,
      24: null,
      25: null,
      26: null,
      30: null,
      31: null,
      32: null,
      33: null,
      34: null,
      37: "000ITEM2",
    });
    const row3 = makeSampleRow({
      0: "000102",
      2: "Bandung",
      3: "200000",
      5: "000G1",
      6: null, // group total already recorded on first exported row of group
      7: "Lengkap",
      9: "Sepatu",
      11: "1",
      37: "000ITEM3",
    });

    const buffer = await buildOrderExportWorkbook(asAsyncRows([row1, row2, row3]));
    const { sheetXml } = readWorkbookXmlParts(buffer);
    const cells = parseWorksheetCells(sheetXml);

    expect(sheetXml).toContain('<autoFilter ref="A1:AM4"/>');

    // Leading zeros preserved as inlineStr
    expect(cells.get("A2")).toMatchObject({ type: "inlineStr", value: "000101" });
    expect(cells.get("F2")).toMatchObject({ type: "inlineStr", value: "000G1" });
    expect(cells.get("AL2")).toMatchObject({ type: "inlineStr", value: "000ITEM1" });
    expect(cells.get("T2")).toMatchObject({ type: "inlineStr", value: "0042" });
    expect(cells.get("V2")).toMatchObject({ type: "inlineStr", value: "0077" });

    // Qty 2 stays one row
    expect(cells.get("L2")).toMatchObject({ type: null, value: "2" });
    expect(cells.get("L3")).toMatchObject({ type: null, value: "1" });
    expect(cells.get("L4")).toMatchObject({ type: null, value: "1" });

    // Repeated totals are omitted (empty cell), never zero
    expect(cells.get("D2")?.value).toBe("300000");
    expect(cells.has("D3")).toBe(false);
    expect(cells.get("D4")?.value).toBe("200000");

    expect(cells.get("G2")?.value).toBe("500000");
    expect(cells.has("G3")).toBe(false);
    expect(cells.has("G4")).toBe(false);

    // Independent SUM check matches Rp500.000 per column
    const sumOrderTotals = ["D2", "D3", "D4"].reduce(
      (sum, ref) => sum + Number(cells.get(ref)?.value ?? 0),
      0
    );
    const sumGroupTotals = ["G2", "G3", "G4"].reduce(
      (sum, ref) => sum + Number(cells.get(ref)?.value ?? 0),
      0
    );
    expect(sumOrderTotals).toBe(500_000);
    expect(sumGroupTotals).toBe(500_000);
  });

  it("distinguishes numeric zero from empty null cells and preserves decimal precision", async () => {
    const row = makeSampleRow({
      3: "170000.00",
      12: null, // legacy missing normal price
      22: "200000",
      23: "20000",
      24: "180000",
      25: "20000",
      26: "160000",
      27: "Ambil di Toko",
      28: null, // N/A courier for pickup
      29: null, // N/A service for pickup
      30: "0", // known zero shipping
      31: "0.00", // known zero subsidy
      32: "0",
      33: "18700.50", // 2-decimal PPN
      34: "1234.125", // >2-decimal precision
      36: null, // missing payment date
      38: "Harga normal tidak terekam",
    });

    const buffer = await buildOrderExportWorkbook(asAsyncRows([row]));
    const { sheetXml } = readWorkbookXmlParts(buffer);
    const cells = parseWorksheetCells(sheetXml);

    // Whole rupiah normalized without losing value, integer style s="3"
    expect(cells.get("D2")).toMatchObject({ type: null, style: "3", value: "170000" });
    // Known zero written as numeric 0
    expect(cells.get("AE2")).toMatchObject({ type: null, style: "3", value: "0" });
    expect(cells.get("AF2")).toMatchObject({ type: null, style: "3", value: "0" });
    // Legacy missing / N/A left empty
    expect(cells.has("M2")).toBe(false);
    expect(cells.has("AC2")).toBe(false);
    expect(cells.has("AD2")).toBe(false);
    expect(cells.has("AK2")).toBe(false);
    // Fractional precision preserved with matching style
    expect(cells.get("AH2")).toMatchObject({ type: null, style: "4", value: "18700.5" });
    expect(cells.get("AI2")).toMatchObject({ type: null, style: "5", value: "1234.125" });
    // Catatan uses wrapped text style s="2"
    expect(cells.get("AM2")).toMatchObject({
      type: "inlineStr",
      style: "2",
      value: "Harga normal tidak terekam",
    });
  });

  it("converts ISO UTC timestamps to WIB (UTC+7) Excel serial dates including midnight rollover", async () => {
    const row = makeSampleRow({
      1: "2026-12-13T16:50:00.000Z", // 2026-12-13 23:50:00 WIB -> serial 46369 + 143/144
      36: "2026-12-13T17:10:00.000Z", // 2026-12-14 00:10:00 WIB -> serial 46370 + 1/144
    });

    const buffer = await buildOrderExportWorkbook(asAsyncRows([row]));
    const { sheetXml } = readWorkbookXmlParts(buffer);
    const cells = parseWorksheetCells(sheetXml);

    const orderDateCell = cells.get("B2");
    const paidDateCell = cells.get("AK2");
    expect(orderDateCell?.type).toBeNull();
    expect(orderDateCell?.style).toBe("6");
    expect(paidDateCell?.type).toBeNull();
    expect(paidDateCell?.style).toBe("6");

    expect(Number(orderDateCell?.value)).toBeCloseTo(46369 + 143 / 144, 9);
    expect(Number(paidDateCell?.value)).toBeCloseTo(46370 + 1 / 144, 9);
  });

  it("writes formula-prefixed text and XML special characters as literal inlineStr without formulas", async () => {
    const row = makeSampleRow({
      9: "=SUM(A1:A2)",
      10: "+cmd|' /C calc'!A0",
      18: "-1+1 & <tag>",
      38: "@SUM(1+1) \"quote\"\u0000\u0007",
    });

    const buffer = await buildOrderExportWorkbook(asAsyncRows([row]));
    const { sheetXml } = readWorkbookXmlParts(buffer);
    const cells = parseWorksheetCells(sheetXml);

    expect(sheetXml).not.toContain("<f>");
    expect(sheetXml).not.toContain("<f ");
    expect(cells.get("J2")).toMatchObject({ type: "inlineStr", value: "=SUM(A1:A2)" });
    expect(cells.get("K2")).toMatchObject({
      type: "inlineStr",
      value: "+cmd|' /C calc'!A0",
    });
    expect(cells.get("S2")).toMatchObject({
      type: "inlineStr",
      value: "-1+1 & <tag>",
    });
    expect(cells.get("AM2")).toMatchObject({
      type: "inlineStr",
      value: '@SUM(1+1) "quote"',
    });
  });

  it("streams multi-chunk datasets cleanly and sets autoFilter to the final row", async () => {
    const rowCount = 300;
    async function* generateRows(): AsyncIterable<OrderExportRow> {
      for (let index = 1; index <= rowCount; index += 1) {
        yield makeSampleRow({
          0: `ORD-${String(index).padStart(6, "0")}`,
          37: `ITEM-${String(index).padStart(6, "0")}`,
        });
      }
    }

    const buffer = await buildOrderExportWorkbook(generateRows());
    const { sheetXml } = readWorkbookXmlParts(buffer);
    const cells = parseWorksheetCells(sheetXml);

    expect(sheetXml).toContain(`<autoFilter ref="A1:AM${rowCount + 1}"/>`);
    expect(cells.get("A2")?.value).toBe("ORD-000001");
    expect(cells.get(`A${rowCount + 1}`)?.value).toBe("ORD-000300");
    expect(cells.get(`AL${rowCount + 1}`)?.value).toBe("ITEM-000300");
  });

  it("preserves long text values without truncating", async () => {
    const longNote = "Catatan panjang: " + "X".repeat(5000);
    const buffer = await buildOrderExportWorkbook(
      asAsyncRows([makeSampleRow({ 38: longNote })])
    );
    const { sheetXml } = readWorkbookXmlParts(buffer);
    const cells = parseWorksheetCells(sheetXml);

    expect(cells.get("AM2")).toMatchObject({
      type: "inlineStr",
      style: "2",
      value: longNote,
    });
  });

  it("rejects XLSX row overflow with OrderExportCapacityError", async () => {
    expect(MAX_EXPORT_ITEMS).toBe(1_048_575);
    const rows = [makeSampleRow(), makeSampleRow(), makeSampleRow(), makeSampleRow()];

    await expect(
      buildOrderExportWorkbook(asAsyncRows(rows), { maxRows: 3 })
    ).rejects.toThrow(OrderExportCapacityError);
  });

  it("rejects ZIP32 entry or archive overflow with OrderExportCapacityError", async () => {
    expect(MAX_ZIP32_BYTES).toBe(0xffff_fffe);
    const rows = Array.from({ length: 40 }, () =>
      makeSampleRow({ 38: "A".repeat(250) })
    );

    await expect(
      buildOrderExportWorkbook(asAsyncRows(rows), { maxEntryBytes: 4096 })
    ).rejects.toThrow(OrderExportCapacityError);

    await expect(
      buildOrderExportWorkbook(asAsyncRows(rows), { maxArchiveBytes: 512 })
    ).rejects.toThrow(OrderExportCapacityError);
  });

  it("rejects malformed rows (wrong column count, invalid number, invalid ISO date)", async () => {
    const shortRow = makeSampleRow().slice(0, 38);
    await expect(
      buildOrderExportWorkbook(asAsyncRows([shortRow]))
    ).rejects.toThrow(OrderExportWorkbookError);

    const badMoneyRow = makeSampleRow({ 3: "Rp300.000" });
    await expect(
      buildOrderExportWorkbook(asAsyncRows([badMoneyRow]))
    ).rejects.toThrow(OrderExportWorkbookError);

    const badDateRow = makeSampleRow({ 1: "13/12/2026 23:50" });
    await expect(
      buildOrderExportWorkbook(asAsyncRows([badDateRow]))
    ).rejects.toThrow(OrderExportWorkbookError);
  });
});
