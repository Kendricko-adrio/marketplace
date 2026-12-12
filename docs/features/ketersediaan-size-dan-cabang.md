# Ketersediaan Size di Katalog & Pemilihan Cabang Otomatis di Detail Produk

Fitur ini memudahkan customer membandingkan ketersediaan size langsung di katalog (`/products` dan hasil pencarian) serta mempercepat proses tambah ke keranjang di halaman detail (`/products/[id]`) dengan memilih cabang secara otomatis tanpa menghilangkan kontrol manual.

## Ringkasan perilaku

### 1. Status size di kartu katalog (`GET /api/products` & `ProductCard`)

- `GET /api/products` mengembalikan field tambahan `data[].sizeAvailability: Array<{ size: string; available: boolean }>` (selalu array; `[]` bila produk tidak memiliki label size yang valid).
- **Sumber label:** hanya varian yang terhubung ke item Jubelio (`product_variant.jubelio_item_id IS NOT NULL`). Label kosong atau spasi saja diabaikan; label dideduplikasi setelah `trim` lintas warna dan diurutkan memakai `sortSizes`.
- **Aturan stok:** memakai predikat yang sama dengan visibilitas stok storefront (`sellableVariantSql(branchId)`): cabang `status = 'aktif'`, `jubelio_location_id IS NOT NULL`, `jubelio_item_id IS NOT NULL`, dan `COALESCE(available_stock, 0) - pending_remote_stock > 0`.
  - Tanpa filter `branch`: size bernilai `available: true` bila **minimal satu** kombinasi warna dan cabang memenuhi aturan stok.
  - Dengan filter `branch`: status dihitung hanya pada cabang tersebut (tetap lintas warna). Size yang dimiliki produk tetapi habis di cabang filter tetap tampil dengan `available: false` (dicoret), sementara produk yang seluruh variannya habis pada cakupan filter tetap tidak ditampilkan.
- **Tampilan kartu:** daftar semantik `<ul aria-label="Ketersediaan ukuran">` ditempatkan setelah judul & metadata (`gender`/`collection`), sebelum harga. Label bersifat informatif (bukan tombol/tautan), memakai teks aksesibel `"{size}, tersedia"` atau `"{size}, habis"`, dan membungkus ke baris berikutnya tanpa memotong daftar. Preview admin dan kartu di luar katalog tanpa props baru tidak berubah.
- **Harga, diskon, total, dan pagination:** tidak berubah. Varian habis yang lebih murah tidak memengaruhi harga kartu. Query size dilakukan satu kali secara batch **setelah** pagination.

### 2. Tautan katalog → detail & prioritas cabang di halaman detail

- Saat filter cabang aktif di katalog, tautan foto, tautan judul, dan atribut `data-href` pada kartu katalog mengarah ke `/products/{slug}?branch={encodeURIComponent(branchId)}`. Tanpa filter cabang, URL tetap `/products/{slug}`.
- `apps/store/src/app/products/[id]/page.tsx` membaca hanya parameter `branch` tunggal non-kosong dari `searchParams` (parameter berulang/array diabaikan) lalu meneruskannya ke `ProductDetailClient` bersama `key` berbasis produk + preferensi agar state awal selalu sinkron tanpa mengubah `generateMetadata` atau `getCachedProductDetail`.
- Urutan pemilihan cabang di detail (`resolveProductSelection` & `firstAvailableBranchId`):
  1. **Masuk langsung / tanpa filter:** pilih varian default (atau varian pertama yang bisa dijual) dan cabang pertama yang tersedia sesuai urutan nama cabang.
  2. **Masuk dari katalog berfilter (`?branch=...`):** prioritaskan cabang filter saat pertama masuk. Bila varian default tidak tersedia di cabang filter, pilih varian pertama yang cocok di cabang tersebut (mengutamakan default bila cocok) sehingga foto, harga, warna, size, dan stok tetap sinkron.
  3. **Parameter cabang tidak valid, berulang, nonaktif, atau habis:** abaikan preferensi URL dan jatuh kembali ke pemilihan tanpa filter; bila seluruh stok habis, tidak ada cabang terpilih (`"Stok habis"` dan `"Masukkan Keranjang"` nonaktif).
  4. **Pilihan cabang manual:** berlaku untuk varian saat ini, mengembalikan jumlah ke `1`, dan memakai batas stok cabang baru.
  5. **Mengganti size atau warna:** memilih ulang cabang pertama yang tersedia untuk varian baru (walaupun cabang manual atau cabang filter awal masih tersedia), mereset jumlah ke `1`, dan mengumumkan `"Cabang terpilih: {nama}"` melalui live region `aria-live="polite"` tanpa memindahkan fokus.
  6. **Pilihan tidak berubah:** klik ulang warna, size, atau cabang yang sedang aktif, serta perubahan jumlah, tidak menimpa pilihan cabang manual.
  7. **Submit ke keranjang:** validasi server (`POST /api/cart/items`) tetap menjadi sumber kebenaran; bila stok habis saat submit, error ditampilkan tanpa mengalihkan cabang secara diam-diam.

## Arsitektur modul

| Path | Peran |
|---|---|
| `apps/store/src/features/products/product-size-availability-repository.ts` | Pembacaan batch varian terhubung + proyeksi boolean `sellableVariantSql(branchId)`. |
| `apps/store/src/features/products/list-product-size-availability-service.ts` | Agregasi lintas warna, trim/dedup, pengurutan `sortSizes`, dan logging module-scope. |
| `apps/store/src/app/api/products/route.ts` | Memanggil service sekali per halaman dan melampirkan `sizeAvailability`. |
| `apps/store/src/components/InfiniteProductGrid.tsx` | Meneruskan `sizeAvailability` dan `branchId` aktif ke `ProductCard` (SSR & infinite scroll). |
| `packages/ui/src/components/store/ProductCard.tsx` | Merender daftar informatif `Ketersediaan ukuran` dan URL detail dengan `?branch=` bila aktif. |
| `apps/store/src/features/products/resolve-product-selection.ts` | Logika murni `resolveProductSelection` (masuk awal) dan `firstAvailableBranchId` (ganti varian). |
| `apps/store/src/app/products/[id]/page.tsx` | Membaca parameter `branch` tunggal dan meneruskan `preferredBranchId`. |
| `apps/store/src/app/products/[id]/ProductDetailClient.tsx` | Integrasi pemilihan awal, pergantian varian, pilihan manual, `aria-pressed`, dan live region. |

## Pengujian

- Unit resolver detail: `apps/store/src/features/products/resolve-product-selection.test.ts`
- Unit agregasi size katalog: `apps/store/src/features/products/list-product-size-availability-service.test.ts`
- E2E mock HTTP + browser: `e2e/store/stock-visibility-mock.spec.ts`
