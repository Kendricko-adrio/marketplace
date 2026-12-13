"use client";

import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";

export interface ProductSizeFilterProps {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  isLoading?: boolean;
  id?: string;
}

export default function ProductSizeFilter({
  options,
  selected,
  onChange,
  disabled,
  isLoading = false,
  id = "filter-size",
}: ProductSizeFilterProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const filteredOptions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return options;
    return options.filter((option) => option.toLowerCase().includes(query));
  }, [options, search]);

  const toggleSize = (label: string) => {
    if (selectedSet.has(label)) {
      onChange(selected.filter((item) => item !== label));
      return;
    }
    onChange([...selected, label]);
  };

  const removeSize = (label: string) => {
    onChange(selected.filter((item) => item !== label));
  };

  const triggerText = useMemo(() => {
    if (isLoading) return "Memuat size...";
    if (selected.length === 0) return "Pilih size";
    if (selected.length <= 3) return selected.join(", ");
    return `${selected.slice(0, 2).join(", ")} (+${selected.length - 2})`;
  }, [isLoading, selected]);

  const isPopoverOpen = !disabled && open;

  return (
    <div className="space-y-2">
      <Popover
        open={isPopoverOpen}
        onOpenChange={(nextOpen) => {
          if (disabled) return;
          setOpen(nextOpen);
          if (!nextOpen) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={isPopoverOpen}
            aria-label="Size"
            disabled={disabled}
            className="w-full justify-between font-normal"
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              {isLoading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : null}
              <span className="truncate">{triggerText}</span>
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          portalled={false}
          className="w-[var(--radix-popover-trigger-width)] p-0"
          align="start"
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
          }}
        >
          <Command shouldFilter={false}>
            <CommandInput
              placeholder="Cari size..."
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              {options.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Tidak ada size tersedia untuk filter ini.
                </div>
              ) : filteredOptions.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Size tidak ditemukan.
                </div>
              ) : (
                <CommandGroup>
                  {filteredOptions.map((option, index) => {
                    const checked = selectedSet.has(option);
                    return (
                      <CommandItem
                        key={option}
                        value={`${index}:${option}`}
                        aria-checked={checked}
                        onSelect={() => toggleSize(option)}
                        className="cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-primary",
                            checked
                              ? "bg-primary text-primary-foreground"
                              : "bg-background"
                          )}
                        >
                          {checked ? <Check className="h-3 w-3" /> : null}
                        </span>
                        <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{option}</span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {selected.length > 0 ? (
        <div
          className="flex flex-wrap gap-1.5"
          aria-label="Ringkasan size terpilih"
        >
          {selected.map((size) => (
            <span
              key={size}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
            >
              <span className="break-all">{size}</span>
              <button
                type="button"
                aria-label={`Hapus size ${size}`}
                onClick={() => removeSize(size)}
                disabled={disabled}
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
