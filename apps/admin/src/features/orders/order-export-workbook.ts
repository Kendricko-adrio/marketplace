import { Zip, ZipDeflate } from "fflate";

import {
  MAX_EXPORT_ITEMS,
  OrderExportCapacityError,
  type OrderExportRow,
} from "./order-export-contract";
import {
  STATIC_OOXML_PARTS,
  WORKSHEET_PART_NAME,
  buildWorksheetEndXml,
  buildWorksheetStartXml,
  serializeOrderExportRowXml,
} from "./order-export-workbook-ooxml";
import { OrderExportWorkbookError } from "./order-export-workbook-schema";

export {
  ORDER_EXPORT_HEADERS,
  ORDER_EXPORT_SHEET_NAME,
  OrderExportWorkbookError,
  type OrderExportWorkbookErrorCode,
} from "./order-export-workbook-schema";

// Context7 checkpoint: /101arrowz/fflate — streaming `new Zip((err, data, final) => ...)`,
// `zip.add(new ZipDeflate(name, { level: 1 }))`, `entry.push(Uint8Array, final)`, `zip.end()`.

/**
 * Real non-ZIP64 32-bit size/offset ceiling (`0xffffffff` is reserved as the
 * ZIP64 sentinel in standard ZIP headers).
 */
export const MAX_ZIP32_BYTES = 0xffff_fffe;

const SHEET_FLUSH_THRESHOLD_CHARS = 65_536;
const DEFLATE_LEVEL = 1 as const;

export interface BuildOrderExportWorkbookOptions {
  /** Override ceiling for XLSX data rows (clamped to `MAX_EXPORT_ITEMS`). */
  maxRows?: number;
  /** Override ceiling for a single ZIP32 entry's uncompressed bytes (clamped to `MAX_ZIP32_BYTES`). */
  maxEntryBytes?: number;
  /** Override ceiling for the ZIP32 archive's total bytes (clamped to `MAX_ZIP32_BYTES`). */
  maxArchiveBytes?: number;
}

/**
 * Stream `OrderExportRow` records directly into a single-sheet (`Pesanan`)
 * OOXML `.xlsx` archive in the browser worker using `fflate`.
 *
 * Worksheet XML is flushed incrementally in ~64 KiB chunks into `ZipDeflate`
 * so uncompressed markup is never accumulated in full in memory, while real
 * XLSX row (`MAX_EXPORT_ITEMS`) and ZIP32 (`MAX_ZIP32_BYTES`) format limits
 * are enforced without truncating cell values.
 */
export async function buildOrderExportWorkbook(
  rows: AsyncIterable<OrderExportRow>,
  options: BuildOrderExportWorkbookOptions = {}
): Promise<ArrayBuffer> {
  const maxRows = Math.min(options.maxRows ?? MAX_EXPORT_ITEMS, MAX_EXPORT_ITEMS);
  const maxEntryBytes = Math.min(
    options.maxEntryBytes ?? MAX_ZIP32_BYTES,
    MAX_ZIP32_BYTES
  );
  const maxArchiveBytes = Math.min(
    options.maxArchiveBytes ?? MAX_ZIP32_BYTES,
    MAX_ZIP32_BYTES
  );

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let totalArchiveBytes = 0;
  let aborted = false;
  let abortError: unknown = null;

  let resolveZip!: (buffer: ArrayBuffer) => void;
  let rejectZip!: (error: unknown) => void;
  const zipFinished = new Promise<ArrayBuffer>((resolve, reject) => {
    resolveZip = resolve;
    rejectZip = reject;
  });
  zipFinished.catch(() => {});

  const fail = (error: unknown): void => {
    if (aborted) return;
    aborted = true;
    abortError = error;
    chunks.length = 0;
    try {
      zip.terminate();
    } catch {
      // Ignore secondary errors when terminating an already-failed stream.
    }
    rejectZip(error);
  };

  const finish = (): void => {
    if (aborted) return;
    const outputBuffer = new ArrayBuffer(totalArchiveBytes);
    const outputView = new Uint8Array(outputBuffer);
    let offset = 0;
    for (const chunk of chunks) {
      outputView.set(chunk, offset);
      offset += chunk.byteLength;
    }
    chunks.length = 0;
    resolveZip(outputBuffer);
  };

  const zip = new Zip((err, chunk, final) => {
    if (aborted) return;
    if (err) {
      fail(
        new OrderExportWorkbookError(
          "ZIP_ERROR",
          err.message || "Gagal membuat arsip XLSX",
          { cause: err }
        )
      );
      return;
    }
    if (chunk.byteLength > 0) {
      totalArchiveBytes += chunk.byteLength;
      if (totalArchiveBytes > maxArchiveBytes) {
        fail(
          new OrderExportCapacityError(
            `Ukuran arsip XLSX melebihi batas format ZIP32 (${maxArchiveBytes} byte)`
          )
        );
        return;
      }
      chunks.push(chunk);
    }
    if (final) {
      finish();
    }
  });

  const pushEntryChunk = (
    entry: ZipDeflate,
    entryState: { bytes: number },
    text: string,
    final: boolean
  ): void => {
    if (aborted) throw abortError;
    const bytes = encoder.encode(text);
    entryState.bytes += bytes.byteLength;
    if (entryState.bytes > maxEntryBytes) {
      const error = new OrderExportCapacityError(
        `Ukuran bagian XLSX melebihi batas format ZIP32 (${maxEntryBytes} byte)`
      );
      fail(error);
      throw error;
    }
    entry.push(bytes, final);
    if (aborted) throw abortError;
  };

  try {
    for (const part of STATIC_OOXML_PARTS) {
      const entry = new ZipDeflate(part.name, { level: DEFLATE_LEVEL });
      zip.add(entry);
      pushEntryChunk(entry, { bytes: 0 }, part.xml, true);
    }

    const sheetEntry = new ZipDeflate(WORKSHEET_PART_NAME, {
      level: DEFLATE_LEVEL,
    });
    const sheetState = { bytes: 0 };
    zip.add(sheetEntry);

    let xmlBuffer = buildWorksheetStartXml();
    let rowCount = 0;

    for await (const row of rows) {
      if (aborted) throw abortError;
      if (rowCount >= maxRows) {
        const error = new OrderExportCapacityError(
          `Jumlah item melebihi batas baris satu sheet XLSX (${maxRows} baris)`
        );
        fail(error);
        throw error;
      }
      rowCount += 1;
      xmlBuffer += serializeOrderExportRowXml(rowCount + 1, row);

      if (xmlBuffer.length >= SHEET_FLUSH_THRESHOLD_CHARS) {
        pushEntryChunk(sheetEntry, sheetState, xmlBuffer, false);
        xmlBuffer = "";
      }
    }

    xmlBuffer += buildWorksheetEndXml(rowCount + 1);
    pushEntryChunk(sheetEntry, sheetState, xmlBuffer, true);
    xmlBuffer = "";

    zip.end();
    return await zipFinished;
  } catch (error) {
    fail(error);
    throw abortError;
  }
}
