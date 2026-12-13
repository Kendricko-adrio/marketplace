import type { OrderExportRow } from "./order-export-contract";
import {
  ORDER_EXPORT_COLUMNS,
  ORDER_EXPORT_COLUMN_COUNT,
  ORDER_EXPORT_SHEET_NAME,
  OrderExportWorkbookError,
  STYLE_DATETIME_WIB,
  STYLE_HEADER,
  STYLE_TEXT,
  STYLE_WRAPPED_TEXT,
  escapeXmlText,
  isoUtcToWibExcelSerial,
  normalizeDecimalCell,
} from "./order-export-workbook-schema";

export interface StaticOoxmlPart {
  readonly name: string;
  readonly xml: string;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const WORKBOOK_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${ORDER_EXPORT_SHEET_NAME}" sheetId="1" r:id="rId1"/></sheets></workbook>`;

const WORKBOOK_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.####"/><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export const STATIC_OOXML_PARTS: readonly StaticOoxmlPart[] = [
  { name: "[Content_Types].xml", xml: CONTENT_TYPES_XML },
  { name: "_rels/.rels", xml: ROOT_RELS_XML },
  { name: "xl/workbook.xml", xml: WORKBOOK_XML },
  { name: "xl/_rels/workbook.xml.rels", xml: WORKBOOK_RELS_XML },
  { name: "xl/styles.xml", xml: STYLES_XML },
];

export const WORKSHEET_PART_NAME = "xl/worksheets/sheet1.xml";

function buildColsXml(): string {
  const cols = ORDER_EXPORT_COLUMNS.map((column, index) => {
    const colIndex = index + 1;
    return `<col min="${colIndex}" max="${colIndex}" width="${column.width}" style="${column.defaultStyle}" customWidth="1"/>`;
  }).join("");
  return `<cols>${cols}</cols>`;
}

function inlineStringCell(ref: string, styleIndex: number, value: string): string {
  return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(
    value
  )}</t></is></c>`;
}

function numericCell(ref: string, styleIndex: number, value: string): string {
  return `<c r="${ref}" s="${styleIndex}"><v>${value}</v></c>`;
}

function buildHeaderRowXml(): string {
  const cells = ORDER_EXPORT_COLUMNS.map((column) =>
    inlineStringCell(`${column.letter}1`, STYLE_HEADER, column.header)
  ).join("");
  return `<row r="1">${cells}</row>`;
}

export function buildWorksheetStartXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane xSplit="3" ySplit="1" topLeftCell="D2" activePane="bottomRight" state="frozen"/><selection pane="topRight" activeCell="D1" sqref="D1"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/><selection pane="bottomRight" activeCell="D2" sqref="D2"/></sheetView></sheetViews>${buildColsXml()}<sheetData>${buildHeaderRowXml()}`;
}

export function serializeOrderExportRowXml(
  rowNumber: number,
  row: OrderExportRow
): string {
  if (row.length !== ORDER_EXPORT_COLUMN_COUNT) {
    throw new OrderExportWorkbookError(
      "INVALID_ROW",
      `Baris ${rowNumber} memiliki ${row.length} kolom, seharusnya ${ORDER_EXPORT_COLUMN_COUNT}`
    );
  }

  let cellsXml = "";
  for (let index = 0; index < ORDER_EXPORT_COLUMN_COUNT; index += 1) {
    const raw = row[index];
    if (raw === null) continue;

    const column = ORDER_EXPORT_COLUMNS[index];
    const ref = `${column.letter}${rowNumber}`;

    if (column.kind === "text" || column.kind === "wrappedText") {
      if (raw.length === 0) continue;
      const style = column.kind === "wrappedText" ? STYLE_WRAPPED_TEXT : STYLE_TEXT;
      cellsXml += inlineStringCell(ref, style, raw);
      continue;
    }

    if (column.kind === "datetime") {
      const serial = isoUtcToWibExcelSerial(raw, column.letter, rowNumber);
      cellsXml += numericCell(ref, STYLE_DATETIME_WIB, serial);
      continue;
    }

    const normalized = normalizeDecimalCell(raw, column.letter, rowNumber);
    cellsXml += numericCell(ref, normalized.styleIndex, normalized.value);
  }

  return `<row r="${rowNumber}">${cellsXml}</row>`;
}

export function buildWorksheetEndXml(lastRowNumber: number): string {
  return `</sheetData><autoFilter ref="A1:AM${lastRowNumber}"/></worksheet>`;
}
