import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface AdminPageHeaderProps {
  title: string;
  description?: React.ReactNode;
  eyebrow?: string;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
}

export function AdminPageHeader({
  title,
  description,
  eyebrow,
  backHref,
  backLabel = "Kembali",
  actions,
}: AdminPageHeaderProps) {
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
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
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}
