"use client";

import { Button } from "@/components/ui/button";

export interface AdminPaginationProps {
  page: number;
  totalPages: number;
  total?: number;
  itemLabel?: string;
  disabled?: boolean;
  onPageChange: (page: number) => void;
  prevTestId?: string;
  nextTestId?: string;
}

export function AdminPagination({
  page,
  totalPages,
  total,
  itemLabel,
  disabled = false,
  onPageChange,
  prevTestId,
  nextTestId,
}: AdminPaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <p aria-live="polite">
        Halaman {safePage} dari {safeTotalPages}
        {typeof total === "number"
          ? ` · ${total}${itemLabel ? ` ${itemLabel}` : ""}`
          : ""}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid={prevTestId}
          disabled={disabled || safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          Sebelumnya
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid={nextTestId}
          disabled={disabled || safePage >= safeTotalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          Berikutnya
        </Button>
      </div>
    </div>
  );
}
