"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export interface AdminFormActionsProps {
  cancelHref?: string;
  onCancel?: () => void;
  cancelLabel?: string;
  cancelDisabled?: boolean;
  disabledReason?: string | null;
  children: React.ReactNode;
}

export function AdminFormActions({
  cancelHref,
  onCancel,
  cancelLabel = "Batal",
  cancelDisabled = false,
  disabledReason,
  children,
}: AdminFormActionsProps) {
  return (
    <div className="space-y-2 border-t pt-4">
      {disabledReason ? (
        <p className="text-right text-xs text-muted-foreground" role="status">
          {disabledReason}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {cancelHref ? (
          <Button
            asChild
            variant="outline"
            disabled={cancelDisabled}
            className={cancelDisabled ? "pointer-events-none opacity-50" : undefined}
          >
            <Link href={cancelHref}>{cancelLabel}</Link>
          </Button>
        ) : onCancel ? (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={cancelDisabled}
          >
            {cancelLabel}
          </Button>
        ) : null}
        {children}
      </div>
    </div>
  );
}
