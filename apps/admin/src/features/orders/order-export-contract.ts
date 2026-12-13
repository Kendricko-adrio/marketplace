/** Format wire v1: A–AM. Desimal dan ID dikirim tanpa konversi ke Number. */
export const ORDER_EXPORT_COLUMN_COUNT = 39;

export type OrderExportRow = (string | null)[];
export type OrderExportEvent =
  | { type: "meta"; version: 1; generatedAt: string; totalItems?: number }
  | { type: "row"; seq: number; row: OrderExportRow }
  | { type: "end"; items: number; orders: number }
  | { type: "error"; code: "capacity" | "internal" };

export const MAX_EXPORT_ITEMS = 1_048_575; // Satu baris untuk header.

export class OrderExportCapacityError extends Error {
  constructor(message = "Order export capacity exceeded") {
    super(message);
    this.name = "OrderExportCapacityError";
  }
}
