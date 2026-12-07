# Fase 2 — Diagnostik Operasional, Pengiriman & Ketersediaan Cabang (#1, #4, #7)

> **Status:** Done / Ditutup tanpa perubahan kode (2026-12-07 — dikonfirmasi user tidak perlu follow-up karena kondisi operasional/environment memang demikian).
> **Tingkat kesulitan:** Rendah–Menengah (dominan pengecekan env/konfigurasi/data; perubahan kode hanya jika ditemukan bug atau disepakati peningkatan UX).
> **Sumber triage asal:** [feedback-triage-2026-12-07.md](../../research/feedback-triage-2026-12-07.md).

## Cakupan Fase 2

### 1. Poin #1 — Data katalog baru Brooks & Adidas (sandbox)
- **Masukan user:** `cir ini semua data belum ke upload ya ? baru brooks dan adidas ? ini karena menggunakan sandbox`
- **Temuan codebase:**
  - `packages/db/src/import-jubelio.ts` dan `docs/features/jubelio-sync.md:197` menggunakan `JUBELIO_SYNC_MAX_PRODUCTS` untuk membatasi jumlah produk saat dev/testing.
  - Katalog yang masuk juga bergantung pada isi akun/tenant Jubelio (`JUBELIO_EMAIL` / `JUBELIO_PASSWORD`).
- **Tindak lanjut:** Cek env target & jalankan full import (`JUBELIO_SYNC_MAX_PRODUCTS=""` / `--full`) sesuai prosedur operasional. Tidak butuh perubahan kode.

### 2. Poin #4 — Hitung ongkir masih belum bisa
- **Masukan user:** `yg hitung ongkirnya masih belum bisa`
- **Temuan codebase:**
  - `POST /api/checkout/delivery-quote` (`apps/store/src/app/api/checkout/delivery-quote/route.ts`) dan `DeliveryQuotePanel.tsx` sudah terimplementasi dengan desain *fail-closed*.
  - Prasyarat yang harus dicek di environment testing:
    1. Env Jubelio Shipment: `JUBELIO_SHIPMENT_URL`, `JUBELIO_SHIPMENT_CLIENT_ID`, `JUBELIO_SHIPMENT_CLIENT_SECRET`.
    2. Data origin cabang (`branches`): `status = "aktif"`, region ID lengkap (`hasConfiguredBranchRegion`), `shippingPhone`, `shippingAddress`, `shippingPostalCode` (`apps/store/src/lib/delivery-quote-data.ts:190-206`).
    3. Konfigurasi `system_config`: `shipment.packagingWeightGrams` dan `shipment.parcelFallback` (`apps/store/src/lib/delivery-quote-data.ts:67-82`).
    4. Alamat tujuan customer memiliki region chain valid (`loadRevalidatedDestination`).
- **Tindak lanjut:** Periksa response error aktual dari `/api/checkout/delivery-quote` dan log `checkout-delivery-quote` di environment testing untuk membedakan masalah konfigurasi vs bug integrasi.

### 3. Poin #7 — Di PDP barang hanya terlihat di 1 cabang
- **Masukan user:** `pas di klik barangnya semua masih ada di 1 cabang aja ga keliatan beda beda cabang,`
- **Temuan codebase:**
  - `apps/store/src/features/products/get-product-detail.ts:212-236` sudah mengambil semua cabang aktif (`status = "aktif"`, `jubelioLocationId IS NOT NULL`, `sellable > 0`) untuk tiap varian.
  - `apps/store/src/app/products/[id]/ProductDetailClient.tsx:57-58,250-299` hanya menampilkan `availableBranches` milik `selectedVariant` (warna + ukuran terpilih).
- **Tindak lanjut:**
  1. Cek data `branch_stock` & `branches.jubelio_location_id` di DB environment testing.
  2. Jika secara data memang multi-cabang tetapi tersebar di ukuran berbeda, diskusikan opsi UX untuk menampilkan ringkasan ketersediaan cabang pada PDP.
