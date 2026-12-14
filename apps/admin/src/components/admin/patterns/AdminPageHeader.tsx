import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Breakpoint saat judul dan kelompok aksi mulai berbagi satu baris. Di bawah
 * breakpoint ini keduanya menumpuk (flex-col). Default "sm" mempertahankan
 * layout existing untuk semua halaman; halaman dengan kelompok aksi lebar
 * (mis. Notifikasi dengan tiga tombol) memilih breakpoint lebih lebar agar
 * judul tidak terampatkan pada konten sempit akibat sidebar.
 */
export type AdminPageHeaderRowFrom = "sm" | "md" | "lg" | "xl";

// Kelas lengkap sebagai literal agar Tailwind JIT memindainya.
const ROW_LAYOUT_CLASSES: Record<
  AdminPageHeaderRowFrom,
  { row: string; actions: string }
> = {
  sm: {
    row: "sm:flex-row sm:items-start sm:justify-between",
    actions: "sm:shrink-0",
  },
  md: {
    row: "md:flex-row md:items-start md:justify-between",
    actions: "md:shrink-0",
  },
  lg: {
    row: "lg:flex-row lg:items-start lg:justify-between",
    actions: "lg:shrink-0",
  },
  xl: {
    row: "xl:flex-row xl:items-start xl:justify-between",
    actions: "xl:shrink-0",
  },
};

export interface AdminPageHeaderProps {
  title: string;
  description?: React.ReactNode;
  eyebrow?: string;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
  /** Breakpoint baris judul+aksi; default "sm" (perilaku existing). */
  rowFrom?: AdminPageHeaderRowFrom;
}

export function AdminPageHeader({
  title,
  description,
  eyebrow,
  backHref,
  backLabel = "Kembali",
  actions,
  rowFrom = "sm",
}: AdminPageHeaderProps) {
  const rowLayout = ROW_LAYOUT_CLASSES[rowFrom];
  return (
    <div className="space-y-2">
      {backHref ? (
        <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit">
          <Link href={backHref}>
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden />
            {backLabel}
          </Link>
        </Button>
      ) : null}
      <div className={`flex flex-col gap-4 ${rowLayout.row}`}>
        <div className="min-w-0 space-y-1">
          {eyebrow ? (
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {description ? (
            <div className="text-sm text-muted-foreground">{description}</div>
          ) : null}
        </div>
        {actions ? (
          <div className={`flex flex-wrap items-center gap-2 ${rowLayout.actions}`}>
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}
