# 03 — Checkout Step 1–2 Multi-Cabang & Preview Harga

Label: ready-for-agent
Type: task
Status: resolved
Assignee: none
Blocked by: 01, 02
Parent: [Implementation map](map.md)
Spec: [Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang](../plan/checkout-multi-cabang-spec.md)
Acceptance IDs: AC-02, AC-03
Owner authorization: none

## Perilaku yang dibangun

Customer yang masuk ke `/checkout` dengan item dari satu atau beberapa cabang dapat mengatur metode pemenuhan (*Ambil di cabang* atau *Kirim ke alamat*) secara independen per cabang pada Step 1, memakai satu Blok Alamat Pengiriman Bersama di bagian atas (muncul otomatis saat ≥1 cabang memilih *Delivery*) dengan kurir independen per cabang, melihat indikator kesiapan tiap cabang, lalu lanjut ke Step 2 untuk melihat ringkasan per cabang, menerapkan maksimal satu kupon/promo gabungan (`PromoSelector`), dan melihat satu Total Bayar Gabungan yang terverifikasi server (`POST /api/checkout/preview`).

**Demo path:** Dari `/cart` dengan 2 cabang masuk ke `/checkout` → set Cabang A = *Pickup* (pilih tanggal & jam) dan Cabang B = *Delivery* (pilih alamat di blok atas + pilih kurir Cabang B) → klik `Lanjut ke Pembayaran` → di Step 2 terapkan 1 kupon gabungan → lihat rincian barang & ongkir per cabang serta Total Bayar Gabungan akurat (dan bila alamat diubah di Step 1, ongkir cabang Delivery otomatis refresh).

## Acceptance criteria

- [ ] `SharedDeliveryAddressSection` muncul di atas daftar kartu cabang pada Step 1 hanya bila ≥1 cabang memilih *Delivery*; mengubah alamat otomatis membersihkan pilihan kurir lama & me-refresh quote ongkir seluruh cabang *Delivery* — gagal di commit awal karena `DeliveryQuotePanel` menggabungkan alamat + kurir untuk 1 cabang saja.
- [ ] Setiap kartu cabang di Step 1 memiliki toggle *Ambil di cabang* vs *Kirim ke alamat*, indikator kesiapan (`Perlu pilih kurir` / `Perlu pilih jadwal` / `Siap`), serta kontrol jadwal pickup (sesuai `operatingHours` cabang) atau `BranchCourierSelector` independen — gagal di commit awal karena `/checkout` hanya punya 1 toggle fulfillment global.
- [ ] `loadOwnedQuoteCartItems` (`delivery-quote-data.ts`) dan `POST /api/checkout/delivery-quote` mendukung quote untuk subset item milik satu cabang spesifik dari keranjang multi-cabang — gagal di commit awal karena quote menolak keranjang/pilihan lintas cabang.
- [ ] `POST /api/checkout/preview` menerima konfigurasi per cabang (`branches[]` + `addressId` tunggal bersama) dan menggunakan `calculateMultiBranchPricing` untuk mengembalikan total gabungan, breakdown per cabang, status promo gabungan, dan `reviewToken` bertanda tangan — gagal di commit awal karena preview hanya menerima 1 cabang & 1 `fulfillmentMethod`.
- [ ] Di Step 2 `/checkout`, ringkasan pesanan dikelompokkan per cabang (barang, metode/kurir/jadwal, subtotal, ongkir cabang), `PromoSelector` tetap 1 slot di level transaksi, dan Total Bayar Gabungan menampilkan total potongan promo (tanpa memecah alokasi diskon di kartu cabang customer) — gagal di commit awal karena Step 2 hanya merender 1 blok fulfillment.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/lib/delivery-quote-data.ts` | modify | Dukung loader quote untuk `itemIds` milik 1 cabang dalam konteks keranjang multi-cabang | `-repository.ts` / Loader | `apps/store/src/lib/delivery-quote.test.ts` |
| `apps/store/src/app/api/checkout/preview/route.ts` | modify | Terima `branches[]` (campuran Pickup/Delivery) + `addressId` bersama, hitung `calculateMultiBranchPricing`, terbitkan `reviewToken` gabungan | `route.ts` | `apps/store/src/features/checkout/place-checkout-service.test.ts` |
| `apps/store/src/components/checkout/SharedDeliveryAddressSection.tsx` | create | Ekstrak pemilih alamat buku alamat + `CheckoutAddressCard` + `CheckoutAddressDialog` bersama | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/components/checkout/BranchCourierSelector.tsx` | create | Ekstrak daftar layanan kurir + filter kategori + pagination + refresh ongkir khusus 1 cabang | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/app/checkout/page.tsx` | modify | Susun Step 1 (Alamat Bersama di atas + kartu per cabang + Kontak) & Step 2 (ringkasan per cabang + 1 `PromoSelector` + Total Gabungan) | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |

Kontrak export:
- `SharedDeliveryAddressSection`: props `{ addressId, onAddressChange, onAddressSelected, onAddressPendingChange }`.
- `BranchCourierSelector`: props `{ branchId, branchName, itemIds, itemsKey, addressId, onServiceChange, onPendingChange, repriceSync }`.
- `POST /api/checkout/preview`: body mendukung `branches: Array<{ branchId, selectedItemIds, fulfillmentMethod, pickupDate?, pickupTime?, courierId?, serviceId? }>` + `addressId?`, `contactPhone`, `contactEmail`, `promoSelection`.

## Seam dan test pertama

- **Seam publik yang diuji:** `POST /api/checkout/preview` (dan `delivery-quote-data`) + perilaku UI Step 1–2 `/checkout`.
- **Test RED pertama:** `apps/store/src/lib/delivery-quote.test.ts` & test preview multi-cabang — preview 2 cabang (Pickup + Delivery) dengan 1 kupon menghasilkan `reviewToken` valid dan total gabungan sama dengan jumlah per cabang.
- **Prior art:** `apps/store/src/lib/delivery-quote.test.ts`, `apps/store/src/lib/checkout-review.test.ts`.

## Batas keputusan

- Jangan menaruh Blok Alamat Pengiriman di bawah daftar cabang (keputusan UX §4.6: di atas).
- Jangan menampilkan nominal alokasi diskon per cabang di kartu cabang UI customer (keputusan UX §4.6: tampil di Ringkasan Pembayaran Gabungan saja).
- Jangan mengizinkan multi-alamat tujuan dalam 1 checkout (keputusan D4).
- Rujukan otoritas: [checkout-multi-cabang-spec.md](../plan/checkout-multi-cabang-spec.md) §4.6, §5, §6.2.

## Verifikasi

- L0: `npm run verify:types:store`.
- L1: `npm run verify:unit:slice -- apps/store/src/lib/delivery-quote.test.ts apps/store/src/lib/checkout-review.test.ts apps/store/src/lib/multi-branch-pricing.test.ts`.
- Tambah skenario Step 1–2 `/checkout` di `e2e/store/multi-branch-checkout-mock.spec.ts` (eksekusi E2E final di tiket 06).

## Batas dan handoff

- Tombol `Bayar Sekarang` di Step 2 akan mengirim payload multi-cabang ke `POST /api/checkout/place-order` yang diimplementasikan di tiket 04.

## Answer — Worker Agent (2026-12-07)

### Ringkasan Perubahan
1. **Quote Loader & Route (`apps/store/src/lib/delivery-quote-data.ts`, `apps/store/src/app/api/checkout/delivery-quote/route.ts`):**
   - Menambahkan parameter opsional `expectedBranchId` pada `loadOwnedQuoteCartItems` serta field opsional `branchId` pada `quoteRequestSchema` di `POST /api/checkout/delivery-quote` agar quote ongkir dapat dijalankan untuk subset item milik 1 cabang spesifik dari keranjang multi-cabang.
2. **Review Fingerprint & Preview Multi-Cabang (`apps/store/src/lib/checkout-review.ts`, `apps/store/src/app/api/checkout/preview/route.ts`):**
   - Menambahkan `buildMultiBranchCheckoutReviewContextFingerprint` di `checkout-review.ts` untuk mengikat konfigurasi per cabang (`fulfillmentMethod`, jadwal pickup / kurir, `shippingBeforeSubsidy`), `addressId`, kontak, promo, pricing gabungan, dan line items.
   - Menambahkan `handleMultiBranchPreview` di `POST /api/checkout/preview` yang menerima `branches[]` (campuran Pickup/Delivery) + `addressId` bersama, memvalidasi slot pickup & quote kurir per cabang, menghitung harga via `calculateMultiBranchPricing`, mengevaluasi 1 slot promo gabungan + replacement/invalidation, dan menerbitkan `reviewToken` gabungan dengan structured logging (`log.info`/`log.warn`/`log.error`).
3. **Komponen UI Checkout Terpisah:**
   - Membuat `apps/store/src/components/checkout/SharedDeliveryAddressSection.tsx` (pemilih buku alamat, `CheckoutAddressCard`, `CheckoutAddressDialog`, tombol `+ Tambah alamat`).
   - Membuat `apps/store/src/components/checkout/BranchCourierSelector.tsx` (quote ongkir per cabang, filter kategori, pagination, refresh ongkir, auto-clear & re-quote saat `addressId`/isi alamat berubah, dan copy netral saat alamat belum dipilih).
4. **Halaman `/checkout` Step 1–2 (`apps/store/src/app/checkout/page.tsx`):**
   - Step 1: Menampilkan `SharedDeliveryAddressSection` di atas daftar kartu cabang hanya bila ≥1 cabang memilih *Kirim ke alamat*; tiap kartu cabang memiliki toggle *Ambil di cabang* vs *Kirim ke alamat*, `StatusBadge` kesiapan (`Perlu pilih kurir` / `Perlu pilih jadwal` / `Siap`), kontrol jadwal pickup per cabang (`operatingHours`), atau `BranchCourierSelector`, diikuti 1 blok Kontak Pemesan dan hint jumlah cabang belum lengkap.
   - Step 2: Menampilkan `Ringkasan Pesanan per Cabang` (barang, metode/kurir/jadwal, subtotal cabang, ongkir cabang tanpa memecah alokasi diskon), Alamat Pengiriman (bila ada Delivery), Kontak Pemesan, 1 `PromoSelector` + `PromoSelectionDialog` di level transaksi, dan `Rincian Pembayaran` gabungan.
5. **E2E Mock Spec (`e2e/store/multi-branch-checkout-mock.spec.ts`):**
   - Menambahkan skenario `Multi-branch /checkout Step 1-2` (campuran Pickup Jakarta + Delivery Bandung, kemunculan blok alamat bersama di atas kartu cabang, pemilihan kurir & jadwal, serta preview gabungan).

### Daftar File
- `apps/store/src/lib/delivery-quote-data.ts` (modify)
- `apps/store/src/app/api/checkout/delivery-quote/route.ts` (modify)
- `apps/store/src/lib/checkout-review.ts` (modify)
- `apps/store/src/lib/checkout-review.test.ts` (modify)
- `apps/store/src/app/api/checkout/preview/route.ts` (modify)
- `apps/store/src/components/checkout/SharedDeliveryAddressSection.tsx` (create)
- `apps/store/src/components/checkout/BranchCourierSelector.tsx` (create)
- `apps/store/src/app/checkout/page.tsx` (modify)
- `e2e/store/multi-branch-checkout-mock.spec.ts` (modify)

### Context7 Checkpoint & UX Gate
- **Context7 checkpoint:** Tidak ada API library eksternal baru yang ditambahkan di luar pola React/Next.js/Zod/Drizzle yang sudah terverifikasi sebelumnya (`drizzle-orm` sudah terverifikasi di Tiket 01).
- **UX Gate (`ux-design`):** Mengikuti keputusan UX §4.6 dan state matrix §6.2 (Blok Alamat Bersama di atas kartu cabang saat ≥1 Delivery, `StatusBadge` kesiapan per cabang, copy netral saat alamat belum dipilih, 1 `PromoSelector` gabungan, tanpa menampilkan alokasi diskon per cabang di kartu customer). Rendered browser verification dijadwalkan bersama eksekusi E2E final di Tiket 06.

### Hasil Verifikasi
- **L1 (`npm run verify:unit:slice -- apps/store/src/lib/delivery-quote.test.ts apps/store/src/lib/checkout-review.test.ts apps/store/src/lib/multi-branch-pricing.test.ts`):** **PASS** (3 test files, 58 tests passed).
- **Lint (`npm run lint:store`):** **PASS** (0 errors, 6 pre-existing/unrelated warnings).
- **L0 (`npm run verify:types:store`):** **0 error pada seluruh file yang diubah/dibuat Tiket 03** (error yang tersisa hanya pada file downstream Tiket 04/05 di luar scope Tiket 03).
- **Belum dijalankan (sesuai batas tiket):** Playwright E2E (`e2e/store/multi-branch-checkout-mock.spec.ts`), `db:push`, dan rendered browser review (tiket 06).
