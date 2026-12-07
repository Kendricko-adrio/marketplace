"use client";

import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface AdminSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  testId?: string;
  disabled?: boolean;
}

export function AdminSearchInput({
  value,
  onChange,
  onClear,
  placeholder = "Cari...",
  ariaLabel,
  className,
  testId,
  disabled = false,
}: AdminSearchInputProps) {
  return (
    <div className={cn("relative", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-testid={testId}
        disabled={disabled}
        className="pl-9 pr-9"
      />
      {value.length > 0 && !disabled ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Hapus pencarian"
          onClick={() => {
            onChange("");
            onClear?.();
          }}
          className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}
