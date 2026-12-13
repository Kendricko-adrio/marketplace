"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStatusToneClassName } from "@marketplace/ui/src/lib/status-styles";
import { cn } from "@/lib/utils";
import {
  formatOrderExportProgress,
  startOrderExport,
  type OrderExportFilters,
  type OrderExportHandle,
  type OrderExportProgress,
} from "@/features/orders/order-export-client";

type FeedbackState =
  | { kind: "idle" }
  | { kind: "running"; progress: OrderExportProgress }
  | { kind: "success"; message: string }
  | { kind: "empty"; message: string }
  | { kind: "cancelled"; message: string }
  | { kind: "error"; message: string };

export interface OrderExportButtonProps {
  filters: OrderExportFilters;
  disabled?: boolean;
  onAccessDenied?: () => void;
}

export function OrderExportButton({
  filters,
  disabled = false,
  onAccessDenied,
}: OrderExportButtonProps) {
  const [feedback, setFeedback] = useState<FeedbackState>({ kind: "idle" });
  const activeHandleRef = useRef<OrderExportHandle | null>(null);
  const runIdRef = useRef(0);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      activeHandleRef.current?.cancel();
      activeHandleRef.current = null;
    };
  }, []);

  const isExporting = feedback.kind === "running";

  function handleStart() {
    if (disabled || activeHandleRef.current) return;

    const runId = ++runIdRef.current;
    const boundFilters: OrderExportFilters = { ...filters };

    const handle = startOrderExport(boundFilters, (progress) => {
      if (runId !== runIdRef.current) return;
      setFeedback({ kind: "running", progress });
    });

    activeHandleRef.current = handle;

    void handle.promise.then((outcome) => {
      if (runId !== runIdRef.current) return;
      activeHandleRef.current = null;

      switch (outcome.status) {
        case "success":
          setFeedback({
            kind: "success",
            message: "File Excel siap diunduh.",
          });
          break;
        case "empty":
          setFeedback({
            kind: "empty",
            message: "Tidak ada pesanan yang pernah lunas untuk filter ini.",
          });
          break;
        case "cancelled":
          setFeedback({
            kind: "cancelled",
            message: "Export dibatalkan.",
          });
          break;
        case "error":
          if (outcome.code === "forbidden" || outcome.code === "unauthorized") {
            onAccessDenied?.();
          }
          setFeedback({
            kind: "error",
            message: outcome.message,
          });
          break;
      }
    });
  }

  function handleCancel() {
    const handle = activeHandleRef.current;
    if (!handle) return;
    handle.cancel();
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || isExporting}
          onClick={handleStart}
          aria-describedby="order-export-hint"
        >
          {isExporting ? (
            <Loader2
              className="mr-1.5 h-4 w-4 animate-spin"
              aria-hidden="true"
            />
          ) : (
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
          )}
          Export Excel
        </Button>

        {isExporting && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCancel}
          >
            <X className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Batalkan
          </Button>
        )}
      </div>

      <p
        id="order-export-hint"
        className="text-xs text-muted-foreground sm:text-right"
      >
        Semua halaman sesuai filter, hanya pesanan yang pernah lunas.
      </p>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="w-full sm:w-auto"
      >
        {feedback.kind === "running" && (
          <div
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium",
              getStatusToneClassName("info"),
            )}
          >
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin"
              aria-hidden="true"
            />
            <span>{formatOrderExportProgress(feedback.progress)}</span>
          </div>
        )}

        {feedback.kind === "success" && (
          <div
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium",
              getStatusToneClassName("success"),
            )}
          >
            <CheckCircle2
              className="h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>{feedback.message}</span>
          </div>
        )}

        {(feedback.kind === "empty" || feedback.kind === "cancelled") && (
          <div
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium",
              getStatusToneClassName("progress"),
            )}
          >
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{feedback.message}</span>
          </div>
        )}

        {feedback.kind === "error" && (
          <div
            role="alert"
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium",
              getStatusToneClassName("error"),
            )}
          >
            <AlertCircle
              className="h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>{feedback.message}</span>
          </div>
        )}
      </div>
    </div>
  );
}
