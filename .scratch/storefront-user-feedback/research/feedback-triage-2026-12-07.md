# Triage Feedback Pengguna Storefront (2026-12-07)

Dokumen ini mencatat 8 masukan dari hasil pengujian website storefront (`apps/store`), hasil verifikasi fakta pada codebase, klasifikasi apakah diperlukan perubahan kode (*code change*) atau operasional/konfigurasi, serta keputusan terbuka (*open items*) agar sesi agent berikutnya dapat melanjutkan tanpa kehilangan konteks.

> **Status dokumen:** Research / Triage (bukan plan atau izin implementasi). Implementasi poin apa pun tetap mengikuti gate di [`AGENTS.md`](../../../AGENTS.md) dan [`development-workflow`](../../../.agents/skills/development-workflow/SKILL.md).

---

## 1. Masukan Asli Pengguna (Verbatim)

1. `cir ini semua data belum ke upload ya ? baru brooks dan adidas ? ini karena menggunakan sandbox`
2. `Barang sudah termasuk ppn jadi pas checkout gausah tambah ppn lagi`
3. `masih gabisa checkout beda cabang`
4. `yg hitung ongkirnya masih belum bisa`
5. `Sizenya ga ngurut masi`
6. `pas login keknya gaperlu lngsng tny umur brp deh ? kan link ke google anggepan udah pakai age di google ?`
7. `pas di klik barangnya semua masih ada di 1 cabang aja ga keliatan beda beda cabang,`
8. `filter brand dan kategori masih tidak sesuai opsi kebanyakan`

---

## 2. Ringkasan Triage

| # | Topik | Status Saat Ini di Codebase | Butuh Code Change? | Kategori / Kompleksitas | Status Tindak Lanjut |
|---|---|---|---|---|---|
| 1 | Katalog baru Brooks & Adidas (sandbox) | Impor dikontrol `db:import-jubelio` + `JUBELIO_SYNC_MAX_PRODUCTS` dan isi akun Jubelio target | **Tidak** | Operasional / Env / Data | Cek env & jalankan full import di target |
| 2 | Harga sudah termasuk PPN (tax-inclusive) | Pricing checkout masih tax-exclusive (PPN 11% ditambahkan di atas `netGoods`) | **Ya** | Perubahan aturan bisnis & kontrak pajak (Besar) | Menunggu keputusan produk & akuntansi Jubelio |
| 3 | Checkout beda cabang sekaligus | Keranjang mendukung multi-cabang, tetapi checkout sengaja diblokir lintas cabang (1 order = 1 cabang) | **Ya** (jika ingin didukung) | Perubahan arsitektur order/payment/SO (Besar) | Menunggu keputusan produk (split order vs tetap 1 cabang) |
| 4 | Hitung ongkir belum bisa | Fitur `POST /api/checkout/delivery-quote` sudah ada, bersifat *fail-closed* bila env/cabang/parcel/alamat belum lengkap | **Kemungkinan tidak** | Konfigurasi / Data / Diagnostik | Cek response error & log aktual di environment testing |
| 5 | Urutan size tidak terurut di PDP | `availableSizes` di `ProductDetailClient.tsx` tidak di-sort | **Ya** | Bug / UX Fix (Kecil) | Siap masuk scope perbaikan cepat |
| 6 | Onboarding mewajibkan umur (`birthDate`) | `birthDate` (min 13 tahun) wajib di `/onboarding`; tidak dipakai fitur lain selain tampilan di Admin Customers | **Ya** (jika disetujui) | Penyederhanaan UX (Kecil) | Menunggu konfirmasi hapus atau jadikan opsional |
| 7 | PDP hanya terlihat 1 cabang | Backend sudah memuat semua cabang berstok per varian; UI hanya menampilkan cabang milik varian (warna+size) terpilih | **Cek data + opsi UX** | Data / UX Enhancement (Sedang) | Cek data stok cabang di DB; putuskan apakah perlu ringkasan cabang lintas varian |
| 8 | Filter brand & kategori terlalu banyak opsi | `GET /api/brands` & `GET /api/categories` mengembalikan semua baris master tanpa cek produk aktif/sellable | **Ya** | Bug / UX Fix (Kecil–Sedang) | Siap masuk scope perbaikan cepat |

---

## 3. Detail Temuan per Poin

### Poin 1 — Data belum ke-upload semua / baru Brooks & Adidas (sandbox)
- **Fakta codebase:**
  - Script impor ada di `packages/db/src/import-jubelio.ts` (`npm run db:import-jubelio`).
  - Env `JUBELIO_SYNC_MAX_PRODUCTS` (`.env.example:115-117`, `docs/features/jubelio-sync.md:197`) membatasi jumlah produk yang ditarik saat dev/testing. Jika kosong (`""`) atau menggunakan mode `--full`, seluruh produk pada akun Jubelio (`JUBELIO_EMAIL` / `JUBELIO_PASSWORD`) akan ditarik.
  - Data yang tersedia bergantung pada isi katalog di akun/tenant Jubelio yang terhubung (termasuk bila memakai akun sandbox/staging).
- **Kesimpulan:** Tidak butuh *code change*. Perlu verifikasi env dan menjalankan full import terhadap tenant Jubelio yang dituju.

### Poin 2 — Barang sudah termasuk PPN, checkout tidak perlu menambah PPN lagi
- **Fakta codebase:**
  - `packages/db/src/versioned-pricing.ts:178-182`: `taxableBase = netGoods`, `ppnAmount = ceilDiv(taxableBase * rateScaled, ...)`, lalu `total = netGoods + ppnAmount + shippingCost + serviceFee`.
  - `apps/store/src/lib/order-pricing.ts:78-85`: perhitungan legacy/quote juga menambahkan `ppnAmount` di atas `goodsBase`.
  - `apps/store/src/app/checkout/page.tsx:2288-2291`: UI menampilkan baris `PPN (11%)` yang ditambahkan ke total pembayaran customer.
  - `apps/store/src/features/checkout/prepare-checkout-tax-service.ts:75-129`: preflight pajak memvalidasi pasangan `jubelio.salesTaxId` + `tax.ppnRatePercent` terhadap master `GET /taxes/` Jubelio untuk kontrak `provider3` (pencatatan PPN pada Sales Order/invoice/payment Jubelio).
- **Kesimpulan:** **Butuh code change signifikan** jika beralih dari model *tax-exclusive* ke *tax-inclusive*.
- **Keputusan terbuka (wajib sebelum spec):**
  1. Apakah harga jual di Jubelio sudah termasuk PPN 11% sehingga customer membayar `total = netGoods + shippingCost` (tanpa tambahan PPN)?
  2. Bagaimana pencatatan ke Sales Order Jubelio: apakah DPP dan PPN tetap dipecah (back-calculate `DPP = netGoods / 1.11`, `PPN = netGoods - DPP`) dengan `tax_id` PPN, atau dikirim dengan `tax.ppnRatePercent = 0` / No Tax, atau menggunakan flag tax-inclusive di Jubelio (perlu cek kontrak API Jubelio)?

### Poin 3 — Belum bisa checkout beda cabang
- **Fakta codebase:**
  - `apps/store/src/app/cart/page.tsx:236-237` dan `:269-270`: keranjang mengelompokkan barang per cabang, tetapi sengaja memblokir pemilihan lintas cabang dengan toast `"Tidak bisa checkout barang di branch yang berbeda."`.
  - `apps/store/src/app/products/[id]/ProductDetailClient.tsx:412-414`: komentar menjelaskan bahwa keranjang mendukung multi-cabang, tetapi single-branch checkout ditegakkan di halaman cart/checkout.
  - `apps/store/src/lib/delivery-quote-data.ts:138-143` dan `apps/store/src/features/checkout/checkout-attempt-repository.ts:202,222-250`: model `orders`, quote ongkir (origin), Sales Order Jubelio (`locationId`), dan pembayaran Midtrans semuanya terikat 1:1 dengan satu `branchId`.
- **Kesimpulan:** Ini batasan arsitektur saat ini, bukan bug sederhana.
- **Keputusan terbuka (wajib sebelum spec):**
  - Apakah bisnis benar-benar membutuhkan **multi-branch split checkout** (1 kali bayar menghasilkan beberapa order/SO/ongkir per cabang), atau tetap 1 cabang per transaksi dengan peningkatan UX (mis. tombol checkout per grup cabang di keranjang)?

### Poin 4 — Hitung ongkir masih belum bisa
- **Fakta codebase:**
  - Endpoint `POST /api/checkout/delivery-quote` (`apps/store/src/app/api/checkout/delivery-quote/route.ts`) dan UI `apps/store/src/components/checkout/DeliveryQuotePanel.tsx` sudah terimplementasi lengkap.
  - Endpoint bersifat **fail-closed** dan memerlukan 4 prasyarat agar dapat mengembalikan tarif kurir:
    1. Env Jubelio Shipment terisi valid: `JUBELIO_SHIPMENT_URL` (`https://api-shipment.jubelio.com`), `JUBELIO_SHIPMENT_CLIENT_ID`, `JUBELIO_SHIPMENT_CLIENT_SECRET` (`.env.example:77-80`, `docs/jubelio-api/shipment-v1.8.md`).
    2. Cabang asal siap kirim (`loadQuoteOriginBranch` di `apps/store/src/lib/delivery-quote-data.ts:190-206`): `status = "aktif"`, region lengkap (`hasConfiguredBranchRegion`), `shippingPhone`, `shippingAddress`, `shippingPostalCode`.
    3. Konfigurasi parcel di `system_config` (`loadShipmentParcelConfig` di `apps/store/src/lib/delivery-quote-data.ts:67-82`): `shipment.packagingWeightGrams` terisi, serta `shipment.parcelFallback` valid jika SKU belum memiliki `parcelDimensions`.
    4. Alamat tujuan customer memiliki region chain yang valid saat direvalidasi terhadap Shipment region gateway (`loadRevalidatedDestination`).
- **Kesimpulan:** Kemungkinan besar kendala konfigurasi/data di environment yang dites. Perlu cek response HTTP (400/502/500) dan pesan error aktual dari `POST /api/checkout/delivery-quote` serta log module `checkout-delivery-quote`.

### Poin 5 — Size tidak mengurut
- **Fakta codebase:**
  - `apps/store/src/features/products/get-product-detail.ts:188-194`: query varian hanya `.orderBy(asc(productVariants.isDefault))`.
  - `apps/store/src/app/products/[id]/ProductDetailClient.tsx:49-56`: `availableSizes` langsung dibentuk dari urutan `sellableVariants` tanpa pengurutan.
  - Sebagai referensi, admin sudah memiliki helper `sizeCompare` di `apps/admin/src/lib/branch-stock.ts:111-119` (mengurutkan numerik secara ascending, lalu fallback string). Untuk storefront perlu mendukung baik ukuran angka/pecahan (`36`, `36.5`, `37`, `40`, `41`, `42`) maupun urutan standar apparel (`XXS`, `XS`, `S`, `M`, `L`, `XL`, `XXL`, `3XL`, dll.).
- **Kesimpulan:** **Butuh code change** (kecil, jelas, dapat di-unit-test).

### Poin 6 — Login/onboarding tidak perlu langsung menanyakan umur (`birthDate`)
- **Fakta codebase:**
  - User yang belum `onboardingCompleted` diarahkan ke `/onboarding` (`apps/store/src/app/onboarding/page.tsx`, `apps/store/src/lib/server-access.ts:10`).
  - `apps/store/src/components/onboarding/identity-form.tsx:91-111` dan `apps/store/src/app/onboarding/actions.ts:13-28` mewajibkan 3 field: `phone` (`+62`), `birthDate` (minimal usia 13 tahun), dan `gender`.
  - Berdasarkan pencarian `birthDate` di seluruh monorepo, kolom `clients.birth_date` (`packages/db/src/schema/auth.ts:18`) sudah nullable dan hanya dibaca untuk tampilan daftar/detail customer di Admin (`apps/admin/src/app/admin/customers/`). Tidak ada fitur checkout, promo, atau validasi bisnis lain yang bergantung padanya.
- **Kesimpulan:** **Butuh code change** ringan jika disetujui.
- **Keputusan terbuka:** Apakah `birthDate` dihapus total dari form `/onboarding` (cukup `phone` + `gender`), atau tetap ada tetapi bersifat opsional? (Catatan: apakah Google OAuth tetap butuh `phone` & `gender` di `/onboarding`?)

### Poin 7 — Di PDP barang hanya terlihat di 1 cabang, tidak kelihatan beda-beda cabang
- **Fakta codebase:**
  - Backend `apps/store/src/features/products/get-product-detail.ts:212-236` sudah mengambil seluruh cabang yang memenuhi `branches.status = "aktif"`, `branches.jubelioLocationId IS NOT NULL`, dan `COALESCE(available_stock, 0) - pending_remote_stock > 0` untuk **setiap varian**.
  - UI `apps/store/src/app/products/[id]/ProductDetailClient.tsx:57-58` dan `:250-299` hanya menampilkan `availableBranches` milik `selectedVariant` (kombinasi warna + ukuran yang sedang aktif).
- **Kesimpulan:** Ada dua kemungkinan penyebab yang perlu dicek bersamaan:
  1. **Data:** di DB/sandbox yang dites, produk tersebut memang hanya punya stok/lokasi aktif di 1 cabang.
  2. **UX:** jika ukuran default hanya tersedia di 1 cabang sementara ukuran lain tersedia di cabang berbeda, user tidak melihat keberadaan cabang lain sebelum mengganti ukuran.
- **Keputusan terbuka:** Setelah cek data DB, apakah perlu penyesuaian UX di PDP (mis. menampilkan ringkasan cabang yang memiliki stok produk ini atau indikator cabang per ukuran)?

### Poin 8 — Filter brand dan kategori tidak sesuai, opsinya kebanyakan
- **Fakta codebase:**
  - `apps/store/src/app/api/brands/route.ts:26-29`: `GET /api/brands` mengembalikan seluruh baris di tabel `brands` tanpa mengecek apakah brand memiliki produk aktif/sellable di storefront.
  - `apps/store/src/app/api/categories/route.ts:19-23`: `GET /api/categories` mengembalikan seluruh baris `categories` dengan `isActive = true` tanpa mengecek relasi `product_to_category` ke produk aktif/sellable. Bahkan `apps/store/src/components/ProductFilters.tsx:177-179` mencatat jumlah kategori ribuan dari sync Jubelio.
- **Kesimpulan:** **Butuh code change** untuk membatasi hasil `GET /api/brands` dan `GET /api/categories` (atau menyediakan filter storefront-only) agar hanya menampilkan brand dan kategori yang benar-benar memiliki minimal 1 produk aktif/sellable di storefront (konsisten dengan kriteria `sellableVariantSql()` di `apps/store/src/app/api/products/route.ts`).

---

## 4. Rekomendasi Pengelompokan Tindak Lanjut untuk Sesi Berikutnya

Agar pengerjaan rapi dan tidak saling memblokir:

1. **Batch A — Quick Wins (UX & Bug Jelas, Risiko Rendah):**
   - **Poin #5:** Pengurutan size di PDP (`ProductDetailClient.tsx` + pure helper + unit & E2E test).
   - **Poin #8:** Filter opsi `GET /api/brands` dan `GET /api/categories` agar hanya menampilkan yang punya produk aktif/sellable.
   - **Poin #6:** Hapus/opsionalkan `birthDate` pada `/onboarding` (setelah konfirmasi user).
2. **Batch B — Verifikasi Operasional & Diagnostik (Non-Code / Cek Environment):**
   - **Poin #1:** Pastikan status `JUBELIO_SYNC_MAX_PRODUCTS` dan kelengkapan impor katalog dari akun Jubelio target.
   - **Poin #4:** Cek error aktual `POST /api/checkout/delivery-quote` (env Shipment, data origin cabang, `system_config` parcel, alamat tujuan).
   - **Poin #7:** Cek data `branch_stock` & `branches.jubelio_location_id` pada produk yang dites; evaluasi apakah perlu peningkatan UX di PDP.
3. **Batch C — Perubahan Arsitektur / Aturan Bisnis (Perlu Alignment & Spec Terpisah):**
   - **Poin #2:** Perubahan kebijakan PPN ke tax-inclusive (memengaruhi `versioned-pricing.ts`, `order-pricing.ts`, UI checkout/detail order, dan kontrak SO/invoice Jubelio `provider3`).
   - **Poin #3:** Evaluasi apakah perlu fitur multi-branch split checkout atau cukup peningkatan UX single-branch checkout di keranjang.
