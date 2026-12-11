# Spesifikasi Fase 5.1 — Perbaikan Bug Pasca-Implementasi Checkout Multi-Cabang

> Status plan secara keseluruhan hanya dicatat di [index fitur](../../index.md).
> Dokumen ini menyintesis hasil investigasi bug pada implementasi Fase 5 (`c5a2c41` — [checkout-multi-cabang-spec.md](checkout-multi-cabang-spec.md)) dan disusun menggunakan struktur `to-spec` ditambah Technical & UX Blueprint sesuai `development-workflow`.

## Approval

- **Kesepahaman bersama dikonfirmasi user:** 2026-12-08 (hasil audit 9 bug pasca-implementasi Fase 5; user meminta dibuatkan spec dan tiket perbaikan).
- **Complete scope dan acceptance/verify criteria disetujui user:** Disetujui eksplisit oleh user pada 2026-12-08 ("tolong fixing sesuai dengan map-perbaikan.md. gunakan herdr multi agent dimana ini adalah sesi orchestratornya dan gunakan agent pi dengan model gpt 6.1 terra dengan thinking effort high sebagai worker. tolong kerjakan hingga selesai.").

> Otorisasi ini mencakup implementasi seluruh 4 tiket (07–10) dan delegasi ke Herdr multi-agent Pi (`gpt-6.1-terra`, thinking `high`). Tidak mencakup commit, push, atau deployment tanpa instruksi terpisah.

---

## Problem Statement

Setelah implementasi Fase 5 Checkout Multi-Cabang (`c5a2c41`), ditemukan 9 celah/bug di alur keranjang, promo picker, promosi checkout attempt ke PostgreSQL, recovery cron, repayment/payment recovery, late-paid review, dan detail order admin/store:

1. **Checkout v1 gagal 100% di PostgreSQL (`promoteCheckoutAttempt`)** — blok `attempt.snapshot.version === 2` (yang dipakai **baik single-branch maupun multi-branch**) menyisipkan baris `order_payment_session` **3 kali berturut-turut** dengan `order_group_id` dan `provider_reference` yang sama, memicu `23505` unique constraint violation tepat setelah Sales Order Jubelio dan sesi Midtrans Snap terlanjur dibuat.
2. **Keranjang (`GET /api/cart`) mengembalikan HTTP `500`** ketika varian produk yang sama dimasukkan dari ≥2 cabang berbeda — `getCart` masih memanggil satu `buildPricingSnapshot` untuk semua item lintas cabang, yang menolak duplikasi `variantId`. Akibatnya barang di keranjang tidak tampil dan badge cart menjadi `0`.
3. **Promo picker (`POST /api/discounts/available`) selalu gagal `400`** pada checkout multi-cabang — `loadPickupSelectionContext` masih menolak `branches.size !== 1` dan `readAvailablePromoCandidates` membangun satu `buildPricingSnapshot` tunggal atas seluruh item lintas cabang.
4. **Recovery cron untuk never-sent SO pada attempt v2 salah target** — `recoverCheckoutAttempts` memanggil `dispatchJubelioSalesCreate` tanpa `reservedOrderId`, dan pasca-konfirmasi memanggil `accountConfirmedAttemptCreateHold` yang menolak `snapshot.version !== 1`.
5. **Info promo hilang (`promo: null`) di Admin Order Detail & direct child order lookup** — semua order baru (`lifecycleVersion: 3`) menautkan `discount_redemption` ke `order_group_id` (`order_id = NULL`), sedangkan query masih mencari `discount_redemptions.order_id = order.id`.
6. **Late payment setelah release redemption tidak mencatat `late_paid_review` dan tidak memblokir fulfillment Order Group** — `claimPaidOrderGroup` & `processLateGroupSettlement` memanggil `recordLatePaidReview` dengan `childOrderIds[0]` pada kolom `order_id`, padahal redemption berada di `order_group_id`.
7. **Inkonsistensi `readOwnedOrderPaymentRecovery` & `POST /api/payments/midtrans/create` untuk Order Group** — `GET /api/orders/[id]` membaca sesi pembayaran lewat `firstBranch.orderId` (`order_id`), bukan `order_group_id`; dan `POST /api/payments/midtrans/create` masih bisa membuka jalur single-order jika dipanggil dengan child `orderId`, serta memanggil `createCheckoutPayment` untuk `orderGroupId` tanpa klaim/lock di `order_payment_session`.
8. **Stock adjustment di checkout multi-cabang tidak mereset pilihan kurir cabang** — `handleStockAdjustment` di `/checkout` hanya mereset `deliveryService` single-branch, membiarkan quote ongkir cabang lama tetap terpilih saat qty barang berubah.
9. **Fallback sweep cron tidak menyaring child order** — saat `dueGroups` dan `dueLegacyOrders` kosong, fallback `listDuePendingPaymentOrders` melakukan query `orders` tanpa filter `isNull(orders.orderGroupId)`.

---

## Solution

Menyelaraskan seluruh jalur baca/tulis, recovery, pembayaran, dan tampilan detail terhadap kontrak `Order Group` (`lifecycleVersion: 3`, `snapshot.version === 2`) tanpa mengubah skema database maupun memutus kompatibilitas order legacy:

- Menghitung snapshot harga `GET /api/cart` per cabang (selaras dengan `multi-branch-pricing`) dan memperbarui `discount-availability` agar mendukung pemilihan item lintas cabang termasuk varian yang sama di cabang berbeda.
- Memperbaiki `promoteCheckoutAttempt` agar hanya menyisipkan tepat **satu** baris `order_payment_session` per `orderGroupId`, serta memperbaiki `recoverCheckoutAttempts` untuk menargetkan operasi SO per `(checkoutAttemptId, reservedOrderId)` dan menggunakan `accountConfirmedAttemptBranchCreateHold`.
- Menyelaraskan `readOwnedOrderPaymentRecovery`, `POST /api/payments/midtrans/create`, dan `listDuePendingPaymentOrders` terhadap `order_group_id` (termasuk mencegah pembuatan sesi Midtrans terpisah untuk child order milik `order_group` dan menegakkan klaim atomik untuk repayment grup).
- Memperluas `recordLatePaidReview` serta query promo pada Admin Order Detail dan Store Order Detail agar membaca redemption berdasarkan `orderGroupId` bila ada (dengan fallback `orderId` untuk order legacy).
- Mereset state `deliveryService` per cabang pada `handleStockAdjustment` di `/checkout` saat mode multi-cabang aktif.

---

## User Stories

1. Sebagai customer, saya ingin dapat melihat seluruh isi keranjang saya di `/cart` dan badge keranjang meskipun saya memasukkan varian produk yang sama dari dua cabang berbeda, agar barang yang sudah saya tambahkan tidak hilang karena error `500`.
2. Sebagai customer yang melakukan checkout lintas cabang di `/checkout`, saya ingin melihat daftar promo publik yang tersedia dan memenuhi syarat berdasarkan total gabungan lintas cabang, agar saya dapat memilih dan menerapkan promo pada transaksi multi-cabang.
3. Sebagai customer yang mengalami penyesuaian stok saat checkout multi-cabang, saya ingin pilihan kurir cabang pengiriman ikut di-reset dan diminta quote ulang, agar saya tidak membayar ongkir berdasarkan berat/nilai paket lama.
4. Sebagai customer yang menekan "Bayar Sekarang" (baik single-branch maupun multi-branch pada kontrak v1), saya ingin checkout attempt berhasil dipromosikan menjadi Order Group + Branch Orders tanpa gagal duplikasi sesi pembayaran di database, agar pesanan saya tercatat dan pembayaran dapat dilanjutkan.
5. Sebagai sistem/operator cron recovery, saya ingin attempt v2 yang terputus sebelum dispatch SO ke Jubelio dapat dilanjutkan per cabang dengan `reservedOrderId` masing-masing dan hold accounting v2 yang benar, agar tidak ada attempt yang macet permanen.
6. Sebagai customer yang membuka detail pesanan Order Group atau melakukan repayment, saya ingin status pemulihan pembayaran dibaca secara akurat dari sesi pembayaran milik Order Group dan tidak mungkin terbentuk sesi Midtrans terpisah hanya untuk satu cabang, agar tidak terjadi pembayaran ganda atau parsial.
7. Sebagai sistem cron sweep, saya ingin daftar pesanan `pending_payment` jatuh tempo tidak pernah mengambil child order milik Order Group sebagai target rekonsiliasi mandiri, agar rekonsiliasi Midtrans selalu memakai `orderGroupId`.
8. Sebagai sistem/operator saat terjadi late payment setelah redemption promo dilepas pada Order Group, saya ingin event `late_paid_review` tercatat dan fulfillment seluruh cabang diblokir otomatis, agar promo yang sudah lepas kapasitasnya tidak tetap dipenuhi tanpa verifikasi manual.
9. Sebagai admin (baik `own_branch` maupun `all_branches`) dan customer yang melihat detail order baru, saya ingin informasi promo/kupon yang digunakan pada transaksi tersebut tampil lengkap meskipun redemption tersimpan di `order_group_id`, agar audit dan layanan pelanggan akurat.

---

## Acceptance Criteria

| AC ID | Kriteria yang dapat diamati | Tiket |
|---|---|---|
| **AC-01** | `GET /api/cart` mengembalikan HTTP `200` dengan seluruh item dan subtotal yang akurat ketika cart memiliki `variantId` yang sama di ≥2 cabang berbeda (dengan `discounts.contractVersion = 1`). | 07 |
| **AC-02** | `POST /api/discounts/available` menerima `selectedItemIds` dari ≥2 cabang (termasuk `variantId` sama lintas cabang), menghitung eligibility & ranking promo berdasarkan subtotal gabungan setelah Markdown + ongkir gabungan, dan mengembalikan HTTP `200` tanpa error `"Checkout hanya untuk satu cabang..."`. | 07 |
| **AC-03** | Di `/checkout` mode multi-cabang, ketika `handleStockAdjustment` menerima `CHECKOUT_STOCK_ADJUSTED`, `deliveryService` pada cabang pengiriman yang terdampak ikut di-reset (`null`) dan customer kembali ke langkah 1 untuk mengambil quote ongkir terbaru. | 07 |
| **AC-04** | `promoteCheckoutAttempt` untuk `snapshot.version === 2` (baik 1 cabang maupun ≥2 cabang) menyisipkan tepat **1** baris `order_payment_session` untuk `orderGroupId` dan berhasil commit pada database PostgreSQL nyata tanpa error `23505`. | 08 |
| **AC-05** | `recoverCheckoutAttempts` untuk attempt `snapshot.version === 2` dengan SO `intent` never-sent men-dispatch masing-masing cabang berdasarkan `(checkoutAttemptId, reservedOrderId)` dan mencatat hold via `accountConfirmedAttemptBranchCreateHold` tanpa error `snapshot.version !== 1`. | 08 |
| **AC-06** | `GET /api/orders/[id]` untuk Order Group membaca `paymentRecovery` dari `order_group` + `order_payment_session.order_group_id` (bukan `firstBranch.orderId`), sehingga state `ready`/`paid`/`expired`/`manual_review`/`dispatched_unknown` tercermin akurat. | 09 |
| **AC-07** | `POST /api/payments/midtrans/create` menolak/mengarahkan child `orderId` yang memiliki `orderGroupId` agar tidak pernah membuat sesi Midtrans mandiri untuk 1 cabang saja, dan inisialisasi/repayment `orderGroupId` menggunakan klaim atomik pada `order_payment_session` (tidak ada double-POST saat paralel). | 09 |
| **AC-08** | `listDuePendingPaymentOrders` menyaring `isNull(orders.orderGroupId)` sehingga fallback sweep cron tidak pernah mengembalikan child order ID milik Order Group. | 09 |
| **AC-09** | `recordLatePaidReview` mendukung target `orderGroupId`; saat `claimPaidOrderGroup` atau `processLateGroupSettlement` menerima pembayaran setelah redemption `released`, event `late_paid_review` tercatat di `discount_redemption_event` dan fulfillment child orders diblokir (`fulfillmentBlockedReason` terisi). | 10 |
| **AC-10** | `GET /api/admin/orders/[id]` dan `GET /api/orders/[id]` (fallback direct child lookup) menampilkan objek `promo` yang sesuai untuk order baru yang redemption-nya tersimpan di `discount_redemption.order_group_id` (sambil tetap mendukung order legacy via `order_id`). | 10 |

---

## Implementation Decisions (Rancangan Teknis)

### Prinsip & Batasan Arsitektur

- **Tanpa perubahan skema database (`packages/db/src/schema/`)** — seluruh perbaikan bekerja di atas skema Fase 5 yang sudah ada (`order_group`, `order_payment_session.order_group_id`, `discount_redemption.order_group_id`, `jubelio_sales_operation.reserved_order_id`). Tidak perlu `db:push` maupun perubahan seeder.
- **Kompatibilitas penuh order legacy** — order lama (`orderGroupId = null`, `lifecycleVersion = 2`, `snapshot.version = 1`) tetap melewati jalur lama tanpa regresi.
- **Logging terstruktur** — seluruh route/service backend tetap menggunakan module-scoped logger (`createModuleLogger` + `withRequestContext`) dengan proyeksi error statis tanpa membocorkan teks raw DB/provider atau PII.

### Tabel File (Technical Blueprint)

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/app/api/cart/route.ts` | modify | Kelompokkan `displayItems` per `branchId` sebelum memanggil `buildPricingSnapshot` pada kontrak v1, lalu jumlahkan subtotal antar cabang. | `route.ts` | `apps/store/src/app/api/cart/route.test.ts` (create) |
| `apps/store/src/lib/discount-availability.ts` | modify | Izinkan `selectedItemIds` lintas cabang di `loadPickupSelectionContext` (hilangkan blokir `branches.size !== 1`) dan agregasi/kelompokkan per cabang saat membangun baseline `PricingSnapshot` di `readAvailablePromoCandidates` agar varian sama lintas cabang valid. | `-service.ts` / domain lib | `apps/store/src/lib/discount-availability.db.test.ts` |
| `apps/store/src/app/checkout/page.tsx` | modify | Pada `handleStockAdjustment`, reset `deliveryService` di `branchStates` untuk cabang delivery saat `isMultiBranch` dan arahkan kembali ke step 1 bila ada cabang delivery terdampak. | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/features/checkout/checkout-attempt-repository.ts` | modify | Hapus 2 duplikasi `tx.insert(orderPaymentSessions)` di `promoteCheckoutAttempt` (`snapshot.version === 2`) sehingga hanya menyisipkan tepat 1 baris per `orderGroupId`. | `-repository.ts` | `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` |
| `apps/store/src/features/checkout/recover-checkout-service.ts` | modify | Perbaiki recovery never-sent SO untuk `snapshot.version === 2` agar mengklaim & men-dispatch per operasi `jubelioSalesOperations` (`reservedOrderId`) dan memanggil `accountConfirmedAttemptBranchCreateHold`. | `-service.ts` | `apps/store/src/features/checkout/recover-checkout-service.test.ts` (create) |
| `apps/store/src/features/payments/order-payment-repository.ts` | modify | Tambah `readOwnedOrderGroupPaymentRecovery` (join `order_group` + `order_payment_session.order_group_id`), blokir `loadRepaymentOrderContext` / `claimOrderPaymentInitialization` terhadap child order milik `orderGroupId`, dan tambah klaim atomik untuk sesi `orderGroupId`. | `-repository.ts` | `apps/store/src/features/payments/initialize-order-payment-service.db.test.ts` |
| `apps/store/src/app/api/orders/[id]/route.ts` | modify | Gunakan `readOwnedOrderGroupPaymentRecovery` untuk jalur `orderGroup`, dan pada fallback child lookup baca promo via `orderGroupId ?? null` dengan fallback `orderId`. | `route.ts` | `apps/store/src/app/api/orders/[id]/route.test.ts` (create) |
| `apps/store/src/app/api/payments/midtrans/create/route.ts` | modify | Arahkan/tolak child `orderId` yang memiliki `orderGroupId` agar memakai jalur `orderGroupId`, dan gunakan klaim atomik `order_payment_session` sebelum memanggil `createCheckoutPayment` untuk `orderGroupId`. | `route.ts` | `apps/store/src/app/api/payments/midtrans/create/route.test.ts` (create) |
| `apps/store/src/features/orders/transaction-recovery-repository.ts` | modify | Tambahkan `isNull(orders.orderGroupId)` pada `listDuePendingPaymentOrders`. | `-repository.ts` | `apps/store/src/app/api/cron/sweep-reservations/route.test.ts` |
| `apps/store/src/lib/discount-lifecycle.ts` | modify | Perluas `recordLatePaidReview` menerima target `{ orderId }` atau `{ orderGroupId }` (atau fallback lookup via `orderGroupId`). | domain lib | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/store/src/lib/order-finalize.ts` | modify | Ubah pemanggilan `recordLatePaidReview` di `claimPaidOrderGroup` dan `processLateGroupSettlement` agar mengirim `{ orderGroupId }` (bukan `orderId: childOrderIds[0]`). | domain lib | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/admin/src/app/api/admin/orders/[id]/route.ts` | modify | Baca `discountRedemptions` berdasarkan `orderGroupId` bila `persistedOrder.orderGroupId` ada, dengan fallback `eq(discountRedemptions.orderId, persistedOrder.id)` untuk order legacy. | `route.ts` | `apps/admin/src/app/api/admin/orders/[id]/route.test.ts` |

### Kontrak Export Baru / Berubah

- `apps/store/src/lib/discount-availability.ts`:
  - `loadPickupSelectionContext(input: { clientId: string; selectedItemIds: readonly string[] }, database?: Database): Promise<{ subtotalAfterMarkdown: bigint; branchId: string; branchIds: string[]; verifiedEmail: boolean; lines: PricingLineInput[]; linesByBranch: Map<string, PricingLineInput[]> }>` — mendukung ≥1 cabang (mempertahankan `branchId` untuk kompatibilitas pemanggil 1-cabang; `linesByBranch` dipakai membangun baseline multi-cabang tanpa bentrok duplikasi `variantId`).
- `apps/store/src/features/payments/order-payment-repository.ts`:
  - `readOwnedOrderGroupPaymentRecovery(input: { orderGroupId: string; clientId: string; now: Date }, database?: Pick<typeof db, "select">): Promise<OrderPaymentRecoveryView | null>` — membaca state pemulihan pembayaran dari `order_group` + `order_payment_session.order_group_id`.
  - `claimOrderGroupPaymentInitialization(input: { orderGroupId: string; clientId: string; now: Date }, database?: OrderPaymentWriteDatabase): Promise<OrderPaymentClaim>` — CAS atomik `intent → dispatched_unknown` untuk Order Group agar repayment paralel tidak melakukan double-POST.
- `apps/store/src/lib/discount-lifecycle.ts`:
  - `recordLatePaidReview(tx: RedemptionTx, input: ({ orderId: string; orderGroupId?: never } | { orderGroupId: string; orderId?: never }) & { correlation?: string | null; reason: string; source?: string }): Promise<boolean>` — mencatat event `late_paid_review` untuk order legacy maupun Order Group.

### Keputusan Struktur Non-Obvious

- **Keputusan:** Tidak mengubah `buildPricingSnapshot` untuk mengizinkan duplikasi `variantId` dalam satu snapshot. · **Alasan:** Kontrak `PricingSnapshot` adalah kontrak 1-order/1-cabang (di mana setiap baris unik per `variantId` untuk alokasi diskon/pajak dan mapping SO Jubelio). Memecah kalkulasi per cabang di `GET /api/cart` dan `discount-availability` menjaga invariant `versioned-pricing` tetap ketat. · **Ditolak:** Menghapus cek duplikasi `variantId` di `buildPricingSnapshot` karena akan melemahkan validasi integritas order.
- **Keputusan:** Mempertahankan 1 baseline `PricingSnapshot` sintetis atau evaluasi per-cabang di `readAvailablePromoCandidates` untuk ranking promo. · **Alasan:** `rankAvailablePromos` hanya membutuhkan subtotal gabungan setelah Markdown, ongkir gabungan, dan PPN untuk menghitung nominal benefit & urutan promo (bukan identitas per-line), sehingga membangun baseline via `calculateMultiBranchPricing` (atau agregasi per-cabang) menghasilkan angka identik dengan `POST /api/checkout/preview` tanpa error duplikasi `variantId`. · **Ditolak:** Menyalin logika ranking promo terpisah untuk multi-cabang.

---

## Rancangan UX

- **Tugas dan pengguna:** Customer yang berbelanja produk dari ≥2 cabang (termasuk varian sama di cabang berbeda) membuka `/cart` dan `/checkout`, memilih promo, serta melanjutkan pembayaran setelah penyesuaian stok.
- **Halaman/pattern referensi:** Halaman existing [apps/store/src/app/cart/page.tsx](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/apps/store/src/app/cart/page.tsx) dan [apps/store/src/app/checkout/page.tsx](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/apps/store/src/app/checkout/page.tsx) (tidak menambah halaman atau komponen visual baru).
- **Hierarki dan primary action:** Tidak berubah dari Fase 5 (`Checkout` di `/cart`, `Lanjut ke Pembayaran` / `Bayar Sekarang` di `/checkout`).
- **Component reuse map:** 100% reuse komponen existing (`BranchCourierSelector`, `PromoPicker`, dialog stok, `OrderPaymentSummary`). Tidak ada komponen UI baru.
- **State matrix (hanya state yang terdampak perbaikan):**

| Layar / komponen | Kondisi sebelum perbaikan | Kondisi sesudah perbaikan (copy/state final) |
|---|---|---|
| `/cart` (varian sama di ≥2 cabang) | Gagal `500`, keranjang tampil kosong (`0` item) | Tampil normal: item dikelompokkan per cabang, badge cart menampilkan total qty, subtotal akurat |
| `/checkout` Promo Picker (multi-cabang) | Error `400`: `"Checkout hanya untuk satu cabang. Pilih barang dari satu cabang saja."` | Daftar promo publik tampil normal dengan status eligible/ineligible sesuai subtotal & ongkir gabungan |
| `/checkout` Multi-cabang setelah `CHECKOUT_STOCK_ADJUSTED` | Banner stok tampil, tetapi quote kurir lama masih terpilih (`Siap`) | Banner stok tampil (`stockAdjustmentMessage`), kurir cabang pengiriman di-reset ke belum dipilih (`Perlu pilih kurir`), langkah kembali ke Step 1 agar quote baru diambil |
| `/admin/orders/[id]` (order baru) | Bagian promo tidak muncul (`promo: null`) | Bagian promo tampil dengan nama promo, nominal benefit, dan status redemption (mengikuti pola existing) |

- **Viewport & Accessibility:** Tidak ada perubahan layout; tetap diverifikasi pada desktop (`1280x800`) dan mobile (`375x812`) saat final gate E2E mock.

---

## Testing Decisions

- **Prinsip pengujian:** Menguji perilaku eksternal pada public seam (route handler, repository dengan PostgreSQL nyata untuk constraint DB, service recovery, dan Playwright E2E mock untuk alur browser). Tidak menguji detail internal implementasi.
- **Seam & Prior Art:**
  - `GET /api/cart` → `apps/store/src/app/api/cart/route.test.ts` (prior art: `apps/store/src/app/api/cart/validate-checkout/route.test.ts`).
  - `discount-availability` → `apps/store/src/lib/discount-availability.db.test.ts` (tambah kasus multi-cabang + varian sama lintas cabang).
  - `promoteCheckoutAttempt` v2 → `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` (verifikasi nyata di PostgreSQL dengan unique constraint `order_payment_session_order_group_unique` & `order_payment_session_reference_unique`).
  - `recoverCheckoutAttempts` v2 → `apps/store/src/features/checkout/recover-checkout-service.test.ts` (prior art: `apps/store/src/features/checkout/checkout-attempt.test.ts`).
  - Repayment & payment recovery Order Group → `apps/store/src/features/payments/initialize-order-payment-service.db.test.ts`, `apps/store/src/app/api/payments/midtrans/create/route.test.ts`, `apps/store/src/app/api/orders/[id]/route.test.ts`.
  - Sweep fallback → `apps/store/src/app/api/cron/sweep-reservations/route.test.ts`.
  - Late paid review → `apps/store/src/lib/order-finalize.test.ts`.
  - Admin Order Detail promo → `apps/admin/src/app/api/admin/orders/[id]/route.test.ts`.
  - Browser E2E mock → tambahkan skenario varian sama lintas cabang & promo picker multi-cabang di `e2e/store/multi-branch-checkout-mock.spec.ts` (dijalankan di final gate L2).

---

## Out of Scope

- Perubahan skema database baru, migrasi kolom baru, atau reset database development user.
- Fitur bisnis baru di luar perbaikan 9 bug temuan audit Fase 5.
- Perubahan logika `buildPricingSnapshot` single-order agar mengizinkan duplikasi `variantId`.
- Pengujian live ke server Jubelio/Midtrans produksi atau staging.

---

## Implementation Notes & Rencana Pemecahan Tiket

Perbaikan dipecah menjadi **4 tiket vertikal** di [map-perbaikan.md](../ticket/map-perbaikan.md):

1. **Tiket 07** — `GET /api/cart`, Promo Picker Multi-Cabang (`POST /api/discounts/available`), & Reset Kurir pada Stock Adjustment (AC-01, AC-02, AC-03).
2. **Tiket 08** — Perbaikan `promoteCheckoutAttempt` (hapus triple-insert `order_payment_session`) & Recovery Cron Attempt v2 (AC-04, AC-05).
3. **Tiket 09** — Konsistensi Payment Recovery, Repayment Atomik Order Group, & Filter Sweep Cron (AC-06, AC-07, AC-08).
4. **Tiket 10** — `recordLatePaidReview` Order Group & Tampilan Promo di Admin/Store Order Detail (AC-09, AC-10).

---

## Retirement Checklist (saat plan mencapai Done)

- [x] Seluruh AC-01 s.d. AC-10 berstatus `Verified` dengan bukti test L0/L1/L2 (termasuk DB test PostgreSQL untuk `promoteCheckoutAttempt` dan `discount-availability`, serta E2E mock + rendered UX check).
- [x] Seluruh tiket 07–10 berstatus `resolved` dengan `Deviation log` terisi (atau `Tidak ada deviasi`).
- [x] Entri [index fitur](../../index.md) diperbarui ke `Done` dengan tanggal dan ringkasan bukti verifikasi.
