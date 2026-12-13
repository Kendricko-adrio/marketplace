export default function ProductsLoading() {
  return (
    <div
      className="container mx-auto space-y-6 px-4 py-8"
      aria-busy="true"
      aria-label="Memuat katalog produk"
    >
      <div className="flex flex-col items-start justify-between gap-4 border-b pb-4 sm:flex-row sm:items-center">
        <div className="h-8 w-44 animate-pulse rounded bg-foreground/10" />
        <div className="h-5 w-40 animate-pulse rounded bg-foreground/10" />
      </div>
      <div
        data-testid="product-grid-skeleton"
        className="grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-5 lg:gap-4"
      >
        {Array.from({ length: 15 }).map((_, i) => (
          <div
            key={i}
            data-testid="product-card-skeleton"
            className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card"
          >
            <div className="aspect-square w-full animate-pulse bg-foreground/10" />
            <div className="flex flex-1 flex-col gap-2 p-1.5 sm:p-2 lg:p-3">
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-foreground/10 lg:h-4" />
              <div className="h-3.5 w-2/3 animate-pulse rounded bg-foreground/10 lg:h-4" />
              <div className="mt-auto h-4 w-1/2 animate-pulse rounded bg-foreground/10 lg:h-5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
