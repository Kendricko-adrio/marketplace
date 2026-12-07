# Fase 1 — Perbaikan Cepat Katalog & Ukuran Produk (#5, #8)

> **Status:** Done (2026-12-07). Semua AC-1 s.d. AC-5 terverifikasi.
> **Tingkat kesulitan:** Rendah (Quick Wins — terisolasi di katalog & PDP, tanpa perubahan schema DB maupun integrasi Jubelio).
> **Sumber triage asal:** [feedback-triage-2026-12-07.md](../../research/feedback-triage-2026-12-07.md).

## Cakupan Fase 1

### 1. Poin #5 — Pengurutan ukuran (size) di halaman detail produk (PDP)
- **Masukan user:** `Sizenya ga ngurut masi`
- **Akar masalah:**
  - `apps/store/src/features/products/get-product-detail.ts:188-194` hanya mengurutkan varian dengan `.orderBy(asc(productVariants.isDefault))`.
  - `apps/store/src/app/products/[id]/ProductDetailClient.tsx:49-56` mengambil `availableSizes` langsung dari urutan varian tanpa sorting.
- **Rencana perbaikan (ringkas — single-session):**
  - Tambahkan pure helper `apps/store/src/lib/size-sort.ts` (`compareSizes`, `sortSizes`) yang mengurutkan:
    1. Ukuran numerik / desimal secara numerik ascending (`36`, `36.5`, `37`, `40`, `41`, `42`), termasuk prefix seperti `EU 40` / `US 9`.
    2. Ukuran apparel standar sesuai urutan ukuran (`XXS`, `XS`, `S`, `M`, `L`, `XL`, `XXL`/`2XL`, `XXXL`/`3XL`, `4XL`, `5XL`, `OS`/`ONE SIZE`/`ALL SIZE`).
    3. Fallback `localeCompare(..., { numeric: true, sensitivity: "base" })` untuk format lain.
  - Terapkan `sortSizes` di `apps/store/src/features/products/get-product-detail.ts` (`sizes`) dan `apps/store/src/app/products/[id]/ProductDetailClient.tsx` (`availableSizes`).
- **Seam & verifikasi:**
  - Unit test: `apps/store/src/lib/size-sort.test.ts` (RED → GREEN).
  - E2E mock: verifikasi urutan tombol ukuran di PDP.

### 2. Poin #8 — Filter opsi Brand & Kategori hanya untuk produk aktif/sellable
- **Masukan user:** `filter brand dan kategori masih tidak sesuai opsi kebanyakan`
- **Akar masalah:**
  - `apps/store/src/app/api/brands/route.ts` mengembalikan semua baris tabel `brands` tanpa mengecek apakah brand memiliki produk aktif/sellable.
  - `apps/store/src/app/api/categories/route.ts` mengembalikan semua kategori `isActive = true` (ribuan baris hasil sync Jubelio) tanpa mengecek apakah kategori terhubung (`product_to_category`) ke produk aktif/sellable.
- **Rencana perbaikan (ringkas — single-session, sesuai `maintainable-code`):**
  - Ekstrak query terfokus ke modul fitur:
    - `apps/store/src/features/products/list-storefront-brands.ts` — filter `brands` yang memiliki minimal 1 produk dengan `products.status = 'active'` dan `sellableProductSql()`.
    - `apps/store/src/features/products/list-storefront-categories.ts` — filter `categories` dengan `categories.isActive = true` yang terhubung via `product_to_category` ke minimal 1 produk dengan `products.status = 'active'` dan `sellableProductSql()`.
  - `GET /api/brands` dan `GET /api/categories` memanggil modul query tersebut, mempertahankan kontrak HTTP `{ success: true, data: [...] }` dan logging contextual Pino existing.
- **Seam & verifikasi:**
  - Unit test: `apps/store/src/app/api/brands/route.test.ts`, `apps/store/src/app/api/categories/route.test.ts`, dan verifikasi predikat query di modul fitur.
  - E2E mock: verifikasi dropdown Brand & combobox Kategori di `/products` hanya menampilkan opsi yang memiliki produk aktif/sellable.

## Acceptance Criteria Fase 1

- **AC-1 (#5):** Pilihan ukuran pada PDP terurut logis (numerik ascending untuk angka/desimal dan standar apparel `XXS..5XL`) baik di `getProductDetailByIdOrSlug` maupun di `ProductDetailClient`.
- **AC-2 (#8):** `GET /api/brands` hanya mengembalikan brand yang memiliki minimal 1 produk aktif dengan varian sellable (`sellableProductSql()`), diurutkan ascending berdasarkan nama.
- **AC-3 (#8):** `GET /api/categories` hanya mengembalikan kategori `isActive = true` yang terhubung ke minimal 1 produk aktif dengan varian sellable (`sellableProductSql()`), diurutkan ascending berdasarkan nama.
- **AC-4 (Kontrak & Logging):** Kontrak response HTTP (`200`/`500`) dan contextual logging pada `GET /api/brands` dan `GET /api/categories` tetap terjaga.
- **AC-5 (UI/UX):** Di halaman `/products` dan PDP, tidak ada regresi layout/kontrol; filter brand & kategori menampilkan opsi terfilter dan urutan tombol size konsisten.
