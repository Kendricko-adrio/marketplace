"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface AdminErrorBannerProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function AdminErrorBanner({
  message,
  onRetry,
  retryLabel = "Coba lagi",
}: AdminErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
    >
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span>{message}</span>
      </div>
      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

export interface AdminEmptyStateProps {
  isFiltered: boolean;
  emptyMessage: string;
  filteredMessage: string;
  action?: React.ReactNode;
}

export function AdminEmptyState({
  isFiltered,
  emptyMessage,
  filteredMessage,
  action,
}: AdminEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed px-6 py-10 text-center">
      <p className="text-sm text-muted-foreground">
        {isFiltered ? filteredMessage : emptyMessage}
      </p>
      {action ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}

export interface AdminLoadingStateProps {
  label?: string;
}

export function AdminLoadingState({
  label = "Memuat data...",
}: AdminLoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      <span>{label}</span>
    </div>
  );
}
