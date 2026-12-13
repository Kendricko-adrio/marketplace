export const ORDER_EXPORT_SHEET_NAME = "Pesanan";
export const ORDER_EXPORT_COLUMN_COUNT = 39;

export const STYLE_TEXT = 1;
export const STYLE_WRAPPED_TEXT = 2;
export const STYLE_INTEGER = 3;
export const STYLE_DECIMAL_2 = 4;
export const STYLE_DECIMAL_4 = 5;
export const STYLE_DATETIME_WIB = 6;
export const STYLE_HEADER = 7;

export type OrderExportColumnKind =
  | "text"
  | "wrappedText"
  | "integer"
  | "money"
  | "datetime";

export interface OrderExportColumnDef {
  readonly letter: string;
  readonly header: string;
  readonly kind: OrderExportColumnKind;
  readonly width: number;
  readonly defaultStyle: number;
}

export const ORDER_EXPORT_COLUMNS: readonly OrderExportColumnDef[] = [
  { letter: "A", header: "Nomor Order", kind: "text", width: 24, defaultStyle: STYLE_TEXT },
  { letter: "B", header: "Tanggal Order (WIB)", kind: "datetime", width: 20, defaultStyle: STYLE_DATETIME_WIB },
  { letter: "C", header: "Cabang", kind: "text", width: 18, defaultStyle: STYLE_TEXT },
  { letter: "D", header: "Total Bayar Order", kind: "money", width: 18, defaultStyle: STYLE_INTEGER },
  { letter: "E", header: "Status Pembayaran", kind: "text", width: 18, defaultStyle: STYLE_TEXT },
  { letter: "F", header: "ID Grup", kind: "text", width: 24, defaultStyle: STYLE_TEXT },
  { letter: "G", header: "Total Bayar Grup", kind: "money", width: 18, defaultStyle: STYLE_INTEGER },
  { letter: "H", header: "Cakupan Grup", kind: "text", width: 30, defaultStyle: STYLE_TEXT },
  { letter: "I", header: "Status Pesanan", kind: "text", width: 18, defaultStyle: STYLE_TEXT },
  { letter: "J", header: "Produk", kind: "text", width: 28, defaultStyle: STYLE_TEXT },
  { letter: "K", header: "Varian", kind: "text", width: 22, defaultStyle: STYLE_TEXT },
  { letter: "L", header: "Qty", kind: "integer", width: 8, defaultStyle: STYLE_INTEGER },
  { letter: "M", header: "Harga Normal Satuan", kind: "money", width: 18, defaultStyle: STYLE_INTEGER },
  { letter: "N", header: "Markdown Item", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "O", header: "Harga Satuan Setelah Markdown", kind: "money", width: 22, defaultStyle: STYLE_INTEGER },
  { letter: "P", header: "Subtotal Item", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "Q", header: "Alokasi Voucher Barang Item", kind: "money", width: 22, defaultStyle: STYLE_INTEGER },
  { letter: "R", header: "Nilai Bersih Item", kind: "money", width: 18, defaultStyle: STYLE_INTEGER },
  { letter: "S", header: "Voucher Barang", kind: "text", width: 20, defaultStyle: STYLE_TEXT },
  { letter: "T", header: "ID Kode Barang", kind: "text", width: 20, defaultStyle: STYLE_TEXT },
  { letter: "U", header: "Voucher Ongkir", kind: "text", width: 20, defaultStyle: STYLE_TEXT },
  { letter: "V", header: "ID Kode Ongkir", kind: "text", width: 20, defaultStyle: STYLE_TEXT },
  { letter: "W", header: "Harga Normal Barang Order", kind: "money", width: 22, defaultStyle: STYLE_INTEGER },
  { letter: "X", header: "Markdown Order", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "Y", header: "Subtotal Order", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "Z", header: "Diskon Voucher Barang Order", kind: "money", width: 22, defaultStyle: STYLE_INTEGER },
  { letter: "AA", header: "Barang Bersih Order", kind: "money", width: 18, defaultStyle: STYLE_INTEGER },
  { letter: "AB", header: "Pemenuhan", kind: "text", width: 16, defaultStyle: STYLE_TEXT },
  { letter: "AC", header: "Kurir", kind: "text", width: 14, defaultStyle: STYLE_TEXT },
  { letter: "AD", header: "Layanan", kind: "text", width: 16, defaultStyle: STYLE_TEXT },
  { letter: "AE", header: "Ongkir Asli", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "AF", header: "Subsidi Ongkir", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "AG", header: "Ongkir Dibayar", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "AH", header: "PPN", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "AI", header: "Biaya Layanan", kind: "money", width: 16, defaultStyle: STYLE_INTEGER },
  { letter: "AJ", header: "Metode Pembayaran", kind: "text", width: 20, defaultStyle: STYLE_TEXT },
  { letter: "AK", header: "Tanggal Pembayaran (WIB)", kind: "datetime", width: 22, defaultStyle: STYLE_DATETIME_WIB },
  { letter: "AL", header: "ID Item", kind: "text", width: 24, defaultStyle: STYLE_TEXT },
  { letter: "AM", header: "Catatan", kind: "wrappedText", width: 42, defaultStyle: STYLE_WRAPPED_TEXT },
] as const;

export const ORDER_EXPORT_HEADERS: readonly string[] = ORDER_EXPORT_COLUMNS.map(
  (column) => column.header
);

export type OrderExportWorkbookErrorCode = "INVALID_ROW" | "ZIP_ERROR";

export class OrderExportWorkbookError extends Error {
  constructor(
    readonly code: OrderExportWorkbookErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = "OrderExportWorkbookError";
  }
}

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;
const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Excel 1900 date system offset for Unix epoch 1970-01-01T00:00:00Z. */
const EXCEL_EPOCH_OFFSET_DAYS = 25_569;
const MS_PER_DAY = 86_400_000;
/** Asia/Jakarta (WIB) is a fixed UTC+7 offset without DST. */
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Strip XML 1.0 forbidden control characters and escape XML entities.
 * Always used inside `t="inlineStr"` so formula prefixes stay literal text.
 */
export function escapeXmlText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export interface NormalizedNumericCell {
  readonly value: string;
  readonly styleIndex: number;
}

/**
 * Validate and normalize a decimal wire string without converting through
 * IEEE-754 `Number`, preserving stored precision and choosing a matching
 * thousands-separator format.
 */
export function normalizeDecimalCell(
  raw: string,
  columnLabel: string,
  rowNumber: number
): NormalizedNumericCell {
  const match = DECIMAL_PATTERN.exec(raw);
  if (!match) {
    throw new OrderExportWorkbookError(
      "INVALID_ROW",
      `Nilai numerik tidak valid pada baris ${rowNumber} kolom ${columnLabel}`
    );
  }
  const sign = match[1];
  const intPart = match[2].replace(/^0+(?=\d)/, "");
  const trimmedFrac = (match[3] ?? "").replace(/0+$/, "");

  if (intPart === "0" && trimmedFrac.length === 0) {
    return { value: "0", styleIndex: STYLE_INTEGER };
  }
  if (trimmedFrac.length === 0) {
    return { value: `${sign}${intPart}`, styleIndex: STYLE_INTEGER };
  }
  if (trimmedFrac.length <= 2) {
    return {
      value: `${sign}${intPart}.${trimmedFrac}`,
      styleIndex: STYLE_DECIMAL_2,
    };
  }
  return {
    value: `${sign}${intPart}.${trimmedFrac}`,
    styleIndex: STYLE_DECIMAL_4,
  };
}

/**
 * Convert an ISO-8601 UTC timestamp to an Excel serial date shifted to WIB
 * (UTC+7), matching the `(WIB)` timezone documented in the date headers.
 */
export function isoUtcToWibExcelSerial(
  raw: string,
  columnLabel: string,
  rowNumber: number
): string {
  if (!ISO_TIMESTAMP_PATTERN.test(raw)) {
    throw new OrderExportWorkbookError(
      "INVALID_ROW",
      `Format tanggal ISO tidak valid pada baris ${rowNumber} kolom ${columnLabel}`
    );
  }
  const epochMs = Date.parse(raw);
  if (!Number.isFinite(epochMs)) {
    throw new OrderExportWorkbookError(
      "INVALID_ROW",
      `Nilai tanggal tidak valid pada baris ${rowNumber} kolom ${columnLabel}`
    );
  }
  const serial = (epochMs + WIB_OFFSET_MS) / MS_PER_DAY + EXCEL_EPOCH_OFFSET_DAYS;
  return String(serial);
}
