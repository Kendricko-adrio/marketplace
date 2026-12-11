# 07 — Cart Multi-Cabang Varian Sama, Promo Picker, & Reset Kurir Stock Adjustment

Label: ready-for-agent
Type: task
Status: resolved
Assignee: pi-t24
Blocked by: none
Parent: [Implementation map perbaikan](map-perbaikan.md)
Spec: [Spesifikasi Fase 5.1 — Perbaikan Bug Pasca-Implementasi Checkout Multi-Cabang](../plan/perbaikan-bug-multi-cabang-spec.md)
Acceptance IDs: AC-01, AC-02, AC-03
Owner authorization: approved by user 2026-12-08 (Herdr multi-agent Pi gpt-6.1-terra high)

## Perilaku yang dibangun

Customer yang memasukkan varian produk yang sama dari dua cabang berbeda dapat membuka `/cart` dan melihat seluruh barang beserta subtotalnya tanpa error `500`, lalu lanjut ke `/checkout` dan membuka daftar promo publik (`POST /api/discounts/available`) dengan perhitungan eligibility lintas cabang. Apabila terjadi `CHECKOUT_STOCK_ADJUSTED` pada checkout multi-cabang, pilihan kurir cabang pengiriman otomatis di-reset dan customer kembali ke langkah 1 untuk mengambil quote ongkir terbaru.

**Demo path:** Tambahkan varian SKU yang sama dari Cabang A dan Cabang B ke keranjang → buka `/cart` (barang tampil lengkap, badge cart menunjukkan total qty) → pilih semua & klik `Checkout` → di `/checkout` buka picker promo (daftar promo tampil sesuai subtotal gabungan tanpa error 400) → bila stok berubah saat submit, pilihan kurir cabang pengiriman ter-reset dan kembali ke Step 1.

## Acceptance criteria

- [x] **AC-01:** `GET /api/cart` mengembalikan HTTP `200` dengan seluruh item dan subtotal gabungan yang akurat ketika cart memiliki `variantId` yang sama di ≥2 cabang berbeda (dengan `discounts.contractVersion = 1`) — gagal di commit awal karena `getCart` mengirim seluruh `displayItems` ke satu `buildPricingSnapshot(...)` yang melempar `PricingContractError` (`duplicates another cart line`) dan membalas HTTP `500`.
- [x] **AC-02:** `POST /api/discounts/available` (via `loadPickupSelectionContext` & `readAvailablePromoCandidates`) menerima `selectedItemIds` dari ≥2 cabang termasuk `variantId` sama lintas cabang, menghitung eligibility & ranking promo berdasarkan subtotal gabungan setelah Markdown + ongkir gabungan, dan mengembalikan HTTP `200` — gagal di commit awal karena `loadPickupSelectionContext` menolak `branches.size !== 1` dengan HTTP `400` dan `readAvailablePromoCandidates` memanggil satu `buildPricingSnapshot` untuk seluruh baris.
- [x] **AC-03:** Di `/checkout` mode multi-cabang (`isMultiBranch`), saat `handleStockAdjustment` menerima `CHECKOUT_STOCK_ADJUSTED`, `deliveryService` pada cabang pengiriman di `branchStates` ikut di-reset ke `null` dan step kembali ke `1` — gagal di commit awal karena `handleStockAdjustment` hanya memeriksa `fulfillmentMethod === "delivery"` (state single-branch) dan membiarkan `branchStates[branchId].deliveryService` lama tetap terpilih.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/app/api/cart/route.ts` | modify | Kelompokkan `displayItems` per `branchId` sebelum memanggil `buildPricingSnapshot` pada kontrak v1, lalu jumlahkan subtotal antar cabang. | `route.ts` | `apps/store/src/app/api/cart/route.test.ts` |
| `apps/store/src/lib/discount-availability.ts` | modify | Izinkan `selectedItemIds` lintas cabang di `loadPickupSelectionContext` dan bangun baseline promo lintas cabang tanpa bentrok duplikasi `variantId` di `readAvailablePromoCandidates`. | domain lib | `apps/store/src/lib/discount-availability.db.test.ts` |
| `apps/store/src/app/checkout/page.tsx` | modify | Reset `deliveryService` per cabang delivery di `branchStates` dan kembali ke Step 1 saat `handleStockAdjustment` berjalan pada mode multi-cabang. | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |

Kontrak export:
- `apps/store/src/lib/discount-availability.ts`: `loadPickupSelectionContext(input: { clientId: string; selectedItemIds: readonly string[] }, database?: Database)` — memperluas return type dengan `branchIds: string[]` dan `linesByBranch: Map<string, PricingLineInput[]>` sambil mempertahankan `branchId` untuk kompatibilitas pemanggil existing.

## Seam dan test pertama

- **Seam publik yang diuji:** HTTP handler `GET /api/cart`, fungsi publik `readAvailableOffers` / `readAvailablePromoCandidates`, dan alur browser `/cart` → `/checkout`.
- **Test RED pertama:**
  1. `apps/store/src/app/api/cart/route.test.ts` — request `GET /api/cart` dengan 2 item ber-`variantId` sama dari 2 `branchId` berbeda (kontrak v1) mengembalikan HTTP `200` dengan `items.length === 2` dan `subtotal` sebesar penjumlahan kedua baris.
  2. `apps/store/src/lib/discount-availability.db.test.ts` — pemanggilan `readAvailablePromoCandidates` / `readAvailableOffers` dengan `selectedItemIds` dari 2 cabang (termasuk varian sama) sukses tanpa `DiscountAvailabilityError("INPUT_INVALID")`.
- **Prior art:** `apps/store/src/app/api/cart/validate-checkout/route.test.ts` dan `apps/store/src/lib/discount-availability.db.test.ts`.

## Batas keputusan

- Jangan menghapus validasi keunikan `variantId` di dalam `packages/db/src/versioned-pricing.ts` (`buildPricingSnapshot`); invariant 1-order/1-cabang harus tetap ketat.
- Jangan mengubah skema database maupun kontrak response `GET /api/cart` di luar perbaikan error 500.
- Rujukan otoritas: [perbaikan-bug-multi-cabang-spec.md](../plan/perbaikan-bug-multi-cabang-spec.md) §Implementation Decisions & §Rancangan UX.

## Verifikasi

- L0: `npm run verify:types:store` dan `npm run lint:store`.
- L1: `npm run verify:unit:slice -- apps/store/src/app/api/cart/route.test.ts apps/store/src/lib/discount-availability.db.test.ts` (RED → GREEN).
- Author skenario tambahan di `e2e/store/multi-branch-checkout-mock.spec.ts` (varian sama lintas cabang di `/cart`, promo picker multi-cabang di `/checkout`, dan reset kurir saat `CHECKOUT_STOCK_ADJUSTED`); eksekusi E2E & UX rendered browser review dilakukan pada final gate L2.

## Batas dan handoff

- Promosi checkout attempt ke database ditangani di Tiket 08; repayment & payment recovery di Tiket 09; late-paid review & tampilan promo admin di Tiket 10.
- Tidak termasuk commit, push, atau perubahan DB development.

## Deviation log

- Menambahkan `stockResetVersion` pada `itemsKey` `<BranchCourierSelector>` di `apps/store/src/app/checkout/page.tsx` (ditemukan saat final gate E2E mock) agar state internal `selected` radio pada `BranchCourierSelector` ikut ter-reset dan quote ongkir baru dipicu bahkan ketika kuantitas cabang pengiriman tidak berubah.
- Verifikasi (2026-12-08): `verify:types:store` 0 errors; ESLint 0 errors; `cart/route.test.ts` + `discount-availability.db.test.ts` 13 passed (PostgreSQL nyata); `verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` 8/8 passed.
