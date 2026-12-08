# Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang (#3)

> **Status:** `Ready` — disetujui user pada 2026-12-07 (`"oke disetujui"`), mencakup seluruh spesifikasi, `AC-01` s.d. `AC-10`, test seams (§7), dan 3 default UX (§4.6). Menunggu approval terpisah untuk breakdown tiket sebelum publikasi/implementasi serta izin eksplisit sebelum `db:push` ke DB development.
> **Fitur induk:** `storefront-user-feedback` ([index.md](../../index.md))
> **Sumber riset & keputusan:** [multi-cabang.md](../research/multi-cabang.md), [ui-multi-cabang.md](../research/ui-multi-cabang.md), [feedback-triage-2026-12-07.md](../../research/feedback-triage-2026-12-07.md)
> **Glosarium domain:** [CONTEXT.md](../../../../CONTEXT.md) (`Order Group`, `Branch Order`, `Redemption`, `Home Branch`, `Branch Analytics`)

---

## 1. Pernyataan Masalah (Problem Statement)

Customer ADFSport saat ini sudah dapat memasukkan produk dari berbagai cabang ke dalam keranjang belanja yang sama (`cart_item` menyimpan `branchId` per baris), tetapi sistem memblokir pemilihan lintas cabang saat checkout (`"Tidak bisa checkout barang di branch yang berbeda."`). Akibatnya, customer yang ingin membeli beberapa barang yang stoknya tersebar di beberapa cabang terpaksa melakukan checkout, pengisian data, dan pembayaran Midtrans berulang kali satu per satu per cabang, serta tidak dapat memanfaatkan satu kupon/promo untuk total belanja gabungannya.

Di sisi teknis, tabel `orders` dan seluruh subsistem operasional (`order_item`, `delivery_shipment`, `jubelio_sales_operation`, `order_communication_event`, RBAC `own_branch`, dan `Branch Analytics`) sudah dibangun dengan model **1 transaksi = 1 cabang**. Mengubah `orders` menjadi Master Order dan memigrasi seluruh subsistem ke tabel baru `sub_orders` akan menimbulkan risiko regresi besar dan churn yang tidak perlu.

---

## 2. Solusi (Solution)

Memungkinkan customer memilih barang dari satu atau banyak cabang sekaligus di `/cart`, mengatur metode pemenuhan (*Pickup* atau *Delivery*) secara independen per cabang di `/checkout` (dengan satu alamat tujuan bersama untuk cabang *Delivery* dan pilihan kurir independen per cabang), menerapkan maksimal satu kupon/promo gabungan, dan menyelesaikan **satu kali pembayaran via Midtrans Snap** (`Order Group`).

Secara arsitektur, tabel `orders` dipertahankan sebagai **Branch Order** (satuan operasional 1 cabang = 1 Sales Order Jubelio = 1 Invoice Jubelio = 1 Payment Jubelio = 1 `delivery_shipment` = 1 unit kerja Admin Cabang), sementara satu tabel induk tipis **`order_group`** ditambahkan di atasnya sebagai pemilik transaksi gabungan dan sesi pembayaran Midtrans. Seluruh checkout baru (1 cabang maupun multi-cabang) memakai jalur tunggal `Order Group`, sementara order historis lama (`order_group_id IS NULL`) tetap terbaca dan berjalan tanpa regresi.

---

## 3. User Stories

1. Sebagai **customer**, saya ingin mencentang dan memilih barang dari dua atau lebih cabang sekaligus di halaman keranjang (`/cart`), agar saya tidak perlu melakukan checkout terpisah untuk setiap cabang.
2. Sebagai **customer**, saya ingin tombol **"Pilih semua"** di halaman keranjang (`/cart`), agar saya dapat memilih seluruh barang lintas cabang dalam satu klik.
3. Sebagai **customer**, saya ingin melihat jumlah barang dan jumlah cabang yang terpilih beserta ringkasan subtotal di sidebar `/cart`, agar saya tahu cakupan belanja sebelum masuk ke `/checkout`.
4. Sebagai **customer**, saya ingin jika salah satu cabang nonaktif atau stoknya berkurang saat saya klik *Checkout* di `/cart`, sistem menahan saya di `/cart` dan menampilkan ringkasan penyesuaian yang dikelompokkan per cabang, agar saya dapat mengonfirmasi ulang pilihan saya sebelum lanjut.
5. Sebagai **customer**, saya ingin di halaman `/checkout` dapat memilih metode pemenuhan (**Ambil di cabang** atau **Kirim ke alamat**) secara independen untuk setiap cabang, agar saya bisa mengambil barang di cabang terdekat sambil meminta cabang lain mengirim barang ke rumah saya dalam satu transaksi.
6. Sebagai **customer**, saya ingin ketika lebih dari satu cabang memilih **Kirim ke alamat**, saya cukup memilih **satu alamat tujuan** untuk seluruh cabang tersebut, agar saya tidak perlu mengisi alamat berulang kali.
7. Sebagai **customer**, saya ingin setiap cabang yang memilih **Kirim ke alamat** menampilkan pilihan kurir dan ongkos kirim masing-masing berdasarkan lokasi cabang asal dan alamat tujuan saya, agar saya bebas memilih layanan kurir terbaik per cabang.
8. Sebagai **customer**, saya ingin ketika saya mengubah alamat tujuan di `/checkout`, ongkos kirim seluruh cabang *Delivery* otomatis diperbarui dan pilihan kurir lama dibersihkan, agar saya tidak pernah membayar dengan ongkir yang basi.
9. Sebagai **customer**, saya ingin setiap cabang yang memilih **Ambil di cabang** menampilkan pemilih tanggal dan jam pickup sesuai jam operasional cabang tersebut, agar estimasi pengambilan saya valid.
10. Sebagai **customer**, saya ingin melihat indikator kesiapan di setiap kartu cabang pada Step 1 `/checkout` (mis. *Perlu pilih kurir*, *Perlu pilih jadwal*, atau *Siap*), agar saya langsung tahu cabang mana yang masih perlu dilengkapi sebelum lanjut ke pembayaran.
11. Sebagai **customer**, saya ingin memakai maksimal satu kupon publik atau kode promo manual pada transaksi multi-cabang, dengan syarat `minSubtotal` dihitung dari total belanja gabungan lintas cabang dan kuota promo hanya terpakai satu kali, agar saya mendapatkan manfaat promo yang adil.
12. Sebagai **customer**, saya ingin kupon subsidi ongkir pada transaksi multi-cabang mengurangi total ongkos kirim gabungan (dan hanya dialokasikan ke cabang yang memilih *Delivery*), agar subsidi ongkir tetap berfungsi pada checkout campuran *Pickup* + *Delivery*.
13. Sebagai **customer**, saya ingin di Step 2 `/checkout` melihat ringkasan barang, metode pemenuhan, dan ongkir per cabang, diikuti satu rincian total pembayaran gabungan, lalu membayar **satu kali** melalui Midtrans Snap.
14. Sebagai **customer**, saya ingin jika salah satu cabang gagal reservasi stok di Jubelio saat saya menekan *Bayar Sekarang*, sistem tidak membuat tagihan Midtrans dan otomatis membatalkan reservasi cabang lain yang sempat dibuat, agar saya tidak membayar sebagian pesanan yang gagal.
15. Sebagai **customer**, saya ingin setelah kembali dari Midtrans ke `/checkout/result`, saya melihat status pembayaran gabungan yang akurat (termasuk info jika pembayaran sudah lunas namun sebagian cabang sedang diverifikasi tanpa menyuruh saya membayar ulang).
16. Sebagai **customer**, saya ingin di riwayat pesanan (`/account?tab=orders`) setiap sesi checkout multi-cabang tampil sebagai **satu kartu transaksi** yang memperlihatkan total bayar gabungan dan status ringkas masing-masing cabang, agar riwayat belanja saya rapi dan mudah dipindai.
17. Sebagai **customer**, saya ingin ketika mengklik transaksi di riwayat pesanan, saya masuk ke **satu halaman detail transaksi gabungan** (`/account/orders/[id]`) yang menampilkan satu ringkasan pembayaran/invoice, satu tombol *Bayar Sekarang* (saat belum bayar), dan kartu pemenuhan independen per cabang (Kode Pickup untuk cabang *Pickup*, atau No. Resi + tracking + POD untuk cabang *Delivery*).
18. Sebagai **customer**, saya ingin jika pembayaran transaksi multi-cabang kedaluwarsa (`expire`), saya hanya menerima **satu email** pemberitahuan pembayaran gagal (bukan beberapa email duplikat sejumlah cabang), sementara notifikasi pengiriman/pickup tetap dikirim per cabang saat masing-masing paket bergerak.
19. Sebagai **customer**, saya ingin tetap dapat membuka dan melihat detail pesanan lama saya yang dibuat sebelum fitur multi-cabang tanpa error atau perubahan data historis.
20. Sebagai **Admin Cabang (`own_branch`)**, saya ingin daftar order, detail order, verifikasi pickup, proses packing/booking/handoff delivery, dan `Branch Analytics` saya tetap hanya menampilkan `Branch Order` milik `Home Branch` saya tanpa kebocoran data cabang lain, agar operasional harian cabang tidak terganggu.
21. Sebagai **Admin Pusat (`all_branches`)**, saya ingin daftar order tetap per `Branch Order`, namun pada halaman detail order saya dapat melihat badge *"Transaksi Gabungan"*, total bayar Midtrans gabungan, serta tautan ke `Branch Order` cabang lain dalam `Order Group` yang sama, agar saya mudah menelusuri transaksi lintas cabang saat membantu customer atau finance.
22. Sebagai **staf operasional / finance**, saya ingin setiap `Branch Order` menghasilkan transaksi Jubelio 1:1:1 independen (1 Sales Order → 1 Sales Invoice → 1 Sales Payment) dengan nominal `expectedProviderPayable` yang sudah memperhitungkan alokasi diskon proporsional dan ongkir cabang tersebut, sehingga jumlah seluruh Payment Jubelio sama persis dengan nominal `gross_amount` Midtrans dan laporan penjualan per cabang di `Branch Analytics` tetap akurat.
23. Sebagai **staf operasional**, saya ingin jika settlement Jubelio pada satu cabang mengalami timeout/ambigu setelah Midtrans *paid*, cabang lain dalam `Order Group` yang sama tetap berjalan normal ke tahap *ready_for_pickup* / *processing* dan hanya cabang yang bermasalah yang masuk antrean review / retry sweep cron.

---

## 4. Keputusan Implementasi (Implementation Decisions)

### 4.1. Model Data: Wrapper `Order Group` di Atas `Branch Order` (`orders`)
- **Tabel baru `order_group` (`packages/db/src/schema/orders.ts`):**
  - Menyimpan identitas transaksi gabungan (`id`, `userId`, `contactPhone`, `contactEmail`, `addressId` nullable `onDelete: set null`), status pembayaran tunggal (`paymentStatus`: `pending | paid | failed`, `paymentMethod`, `paymentFailureReason`, `midtransFailureStatus`, `midtransTransactionId`, `snapRedirectUrl`), agregat uang Rupiah utuh (`subtotal`, `shippingCost`, `discount`, `shippingBeforeSubsidy`, `shippingSubsidy`, `merchantFunding`, `serviceFee`, `ppnRate`, `ppnAmount`, `total`), `pricingContractVersion`, `pricingSnapshot` (ringkasan gabungan), `expiresAt`, `createdAt`, `updatedAt`.
  - **Tidak menyimpan kolom status fulfillment gabungan tersendiri** agar tidak pernah out-of-sync; status ringkasan fulfillment `Order Group` diturunkan secara deterministik (*derived*) dari himpunan status seluruh child `Branch Order` miliknya.
- **Kolom baru pada tabel `orders`:**
  - Tambah kolom nullable `orderGroupId` (`order_group_id`) dengan FK ke `order_group.id` (`onDelete: restrict`) dan index `(orderGroupId, branchId)` serta `unique(orderGroupId, branchId)` (dalam 1 `Order Group`, maksimal 1 `Branch Order` per cabang).
  - Seluruh checkout baru (1 cabang maupun ≥2 cabang) **selalu** membuat 1 `order_group` + $N$ `orders` (1 jalur tunggal). Order lama sebelum cutover tetap memiliki `order_group_id IS NULL` dan dibaca lewat fallback kompatibilitas.
  - Seluruh tabel operasional (`order_item`, `delivery_shipment`, `jubelio_sales_operation`, `order_communication_event`, `order_email_job`) **tidak berubah FK-nya** — tetap menunjuk `orders.id`.

### 4.2. Checkout Attempt, Pembayaran Midtrans & Recovery Multi-Cabang
- **`checkout_attempt` (`packages/db/src/schema/checkout.ts`):**
  - Mendukung `lifecycleVersion = 3` (atau perpanjangan snapshot `version: 2`) untuk multi-cabang: `branchId` menjadi nullable (karena 1 attempt dapat mencakup banyak cabang), `reservedOrderId` merepresentasikan `reservedOrderGroupId`, dan `orderGroupId` merepresentasikan hasil promosi `Order Group`.
  - Snapshot `version: 2` menyimpan `group` draft + array `branches[]` (tiap cabang memuat `reservedBranchOrderId`, `branchId`, `order` draft, `items[]`, `cart[]`, `createRequest` Jubelio SO). Attempt legacy `version: 1` tetap terbaca oleh recovery.
- **`jubelio_sales_operation` (`packages/db/src/schema/jubelio-sales.ts`):**
  - Tambah kolom nullable `reservedOrderId` (`reserved_order_id`) untuk mengidentifikasi target `Branch Order` saat masih pre-promotion.
  - Perluas unique index pre-promotion dari `(checkoutAttemptId, type)` menjadi `(checkoutAttemptId, reservedOrderId, type)` (dengan kompatibilitas baris lama saat `reservedOrderId IS NULL`), sehingga 1 `checkout_attempt` dapat menyimpan operasi `create` dan `cancel` untuk $N$ cabang secara independen.
- **`order_payment_session` (`packages/db/src/schema/payment-sessions.ts`):**
  - Tambah kolom nullable `orderGroupId` (`order_group_id`, unique, FK ke `order_group.id`), dan jadikan `orderId` nullable dengan CHECK tepat salah satu (`orderId` atau `orderGroupId`) terisi.
  - Untuk transaksi baru (`Order Group`), `providerReference = orderGroup.id` dan `expectedAmount = orderGroup.total`.
- **Midtrans Snap, Webhook & Sweep Cron:**
  - `buildPaymentItemDetails` (`apps/store/src/lib/payment-item-details.ts`) merakit `item_details` dari seluruh item di semua cabang (ID baris unik per cabang+varian, nama dipotong maks 50 karakter), ditambah baris penyesuaian (`DISCOUNT`, `PPN`, `SHIPPING` total net ongkir gabungan, `SERVICE_FEE`) dengan invariant `SUM(price * quantity) === orderGroup.total`.
  - Webhook Midtrans (`apps/store/src/app/api/webhooks/midtrans/route.ts`), repayment (`apps/store/src/app/api/payments/midtrans/create/route.ts`), dan sweep cron (`apps/store/src/app/api/cron/sweep-reservations/route.ts`) me-resolve `order_id` dari Midtrans terhadap `order_group.id` terlebih dahulu, lalu fallback ke `orders.id` untuk order legacy (`order_group_id IS NULL`).
  - Pada `settlement`: satu transaksi DB menandai `order_group` + seluruh child `orders` menjadi `paymentStatus = 'paid'` & `status = 'processing'` dan mengubah `discount_redemption` → `consumed`; selanjutnya menjalankan `settleJubelioSalesOrder(child.id)` secara independen untuk setiap cabang (dijalankan bounded parallel lewat `JubelioRequestScheduler`).
  - Pada `expire`: menandai `order_group` gagal bayar dan menjalankan `failOrderWithEvidence(child.id)` per cabang (cancel SO + lepas hold + `discount_redemption` → `released`).

### 4.3. Orkestrasi Jubelio 1:1:1 & Kompensasi Saga
- Setiap `Branch Order` tetap menjalankan kontrak Jubelio 1:1:1 existing (`POST /sales/orders/` → `POST /sales/packlists/create-invoice` → `POST /sales/payments/`, Path 1 only, `note = SO_PAYMENT:<orderId>:<uuid>`).
- **Partial Failure saat Create SO (Pre-Payment):**
  - Create SO untuk $N$ cabang dijalankan via `JubelioRequestScheduler` (`maxConcurrent = 10`, `maxRequestsPerMinute = 450`).
  - Midtrans Snap **hanya boleh dipanggil bila seluruh $N$ SO berstatus `confirmed`**.
  - Jika ada ≥1 cabang `rejected`: attempt masuk `compensating`, memanggil `dispatchJubelioSalesCancel` untuk seluruh cabang yang sudah `confirmed`, menunggu konfirmasi cancel + melepas hold, lalu menandai attempt `rejected` (atau `manual_review` bila ada cancel gagal/ambigu).
  - Jika ada ≥1 cabang `dispatched_unknown` / `manual_review` (aged): attempt ditandai `manual_review` (tidak re-POST buta, tidak buat sesi Midtrans).
- **Partial Failure saat Settlement Pasca-Paid:**
  - Kegagalan/ambigu pada 1 cabang hanya memberi `fulfillmentBlockedReason` pada cabang tersebut; cabang lain dalam `Order Group` yang sama tetap selesai settlement dan lanjut ke `ready_for_pickup` / `processing` + channel mirror `Siap Proses`.

### 4.4. Pricing & Alokasi Diskon Proporsional (Zero Drift)
- **`discount_redemption` (`packages/db/src/schema/discounts.ts`):**
  - Tambah kolom nullable `orderGroupId` (`order_group_id`, unique, composite FK `(orderGroupId, clientId) -> order_group(id, userId)`), dan relaksasi CHECK agar owner saat promoted boleh `orderGroupId` (transaksi baru) atau `orderId` (transaksi legacy).
  - `minSubtotal` dievaluasi terhadap subtotal gabungan (setelah Markdown) seluruh cabang dalam `Order Group`.
  - **Alokasi diskon barang (`fixed_goods` / `percentage_goods`):** dialokasikan secara proporsional ke setiap baris `order_item` di seluruh cabang menggunakan remainder allocation deterministik (Rupiah utuh integer). Setiap child `orders` menjumlahkan alokasi item miliknya.
  - **Alokasi subsidi ongkir (`shipping`):** cap subsidi berlaku atas total `shippingBeforeSubsidy` gabungan lintas cabang, lalu dialokasikan proporsional ke tiap cabang berdasarkan `shippingBeforeSubsidy` masing-masing dengan remainder allocation deterministik. Cabang *Pickup* memiliki `shippingBeforeSubsidy = 0`, sehingga otomatis menerima subsidi `0`.
  - **Invariant mutlak:** `SUM(child.subtotal) === group.subtotal`, `SUM(child.discount) === group.discount`, `SUM(child.shippingCost) === group.shippingCost`, `SUM(child.ppnAmount) === group.ppnAmount`, dan `SUM(child.total) === group.total === Midtrans gross_amount`.
  - `order_discount_allocation` tetap mencatat baris per `(orderId, orderItemId)` untuk `markdown`/`offer_goods` dan per `(orderId)` untuk `offer_shipping` yang menunjuk `redemptionId` yang sama (relaksasi partial unique `order_discount_allocation_shipping_unique` dari `(redemptionId)` menjadi `(redemptionId, orderId)` agar 1 redemption subsidi ongkir dapat memiliki alokasi pada beberapa cabang).

### 4.5. Konsolidasi Komunikasi Email & Notifikasi
- Event fulfillment (`pickup_ready`, `pickup_completed`, `delivery_ready`, `delivery_in_transit`, `delivery_delivered`, `delivery_closed_manually`) **tetap per `Branch Order` (`orders.id`)** tanpa perubahan.
- Event kegagalan pembayaran (`payment_failed`) dikonsolidasi **1× per `Order Group`** (tidak mengirim $N$ email duplikat): hanya 1 event/email `payment_failed` yang diterbitkan mewakili `Order Group` (mencantumkan daftar cabang/ringkasan transaksi).

### 4.6. Keputusan UX Default dalam Draft Ini (Untuk Dikonfirmasi saat Approval)
Tiga poin UX dari [ui-multi-cabang.md](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/.scratch/storefront-user-feedback/fase-5/research/ui-multi-cabang.md#L121-L133) ditetapkan memakai opsi rekomendasi sebagai dasar blueprint di bawah — mohon dikonfirmasi saat review draft ini:
1. **Posisi Blok Alamat Pengiriman Bersama di Step 1 `/checkout`:** diletakkan **di atas** daftar kartu cabang (muncul otomatis bila ≥1 cabang memilih *Delivery*).
2. **Tampilan alokasi diskon di UI Customer:** total potongan promo ditampilkan pada **Ringkasan Pembayaran Gabungan** saja; kartu tiap cabang menampilkan subtotal barang + ongkir cabang (alokasi diskon per cabang tetap tersimpan di DB & tampil di Admin).
3. **URL Route Detail Transaksi Customer:** tetap memakai **`/account/orders/[id]`** (menerima `orderGroupId` untuk transaksi baru dan `orderId` untuk order legacy).

---

## 5. Blueprint Teknis (File-Level Technical Blueprint)

### 5.1. Tabel File

| File Path | Action | Layer | Tanggung Jawab | Test Seam |
|---|---|---|---|---|
| `packages/db/src/schema/orders.ts` | Modify | Schema (`packages/db`) | Tambah tabel `orderGroups` (`order_group`), relasi, dan kolom nullable `orders.orderGroupId` + unique `(orderGroupId, branchId)` | `packages/db/src/schema/orders.test.ts` (atau `checkout.test.ts`) |
| `packages/db/src/schema/checkout.ts` | Modify | Schema (`packages/db`) | Tambah `CheckoutAttemptSnapshotV2` (multi-cabang), relaksasi `branchId` nullable & tambah `orderGroupId` pada `checkout_attempt` | `packages/db/src/schema/checkout.test.ts` |
| `packages/db/src/schema/jubelio-sales.ts` | Modify | Schema (`packages/db`) | Tambah kolom nullable `reservedOrderId` + perluas unique index pre-promotion `(checkoutAttemptId, reservedOrderId, type)` | `packages/db/src/schema/jubelio-sales.test.ts` |
| `packages/db/src/schema/payment-sessions.ts` | Modify | Schema (`packages/db`) | Tambah kolom nullable `orderGroupId` (unique), relaksasi `orderId` nullable dengan CHECK eksklusif `(orderId XOR orderGroupId)` | `packages/db/src/schema/checkout.test.ts` |
| `packages/db/src/schema/discounts.ts` | Modify | Schema (`packages/db`) | Tambah `orderGroupId` pada `discount_redemption` + perluas partial unique `order_discount_allocation_shipping_unique` menjadi `(redemptionId, orderId)` | `apps/store/src/lib/discount-reservation.db.test.ts` |
| `packages/db/src/schema/order-communications.ts` | Modify | Schema (`packages/db`) | Tambah kolom nullable `orderGroupId` pada `order_communication_event` & `order_email_job` untuk konsolidasi `payment_failed` 1× per group | `apps/store/src/features/order-communications/send-order-emails-service.db.test.ts` |
| `packages/db/src/seed.ts` | Modify | DB Seeder | Pertahankan FK-ordered delete untuk `order_group` & pastikan seed data tetap valid | `db:reset && db:seed` (dengan izin user) |
| `apps/store/src/lib/multi-branch-pricing.ts` | Create | Store Domain / Pure Helper | Agregasi pricing lintas cabang, evaluasi promo gabungan, alokasi proporsional diskon barang & subsidi ongkir ke tiap cabang (integer IDR, zero drift) | `apps/store/src/lib/multi-branch-pricing.test.ts` |
| `apps/store/src/lib/delivery-quote-data.ts` | Modify | Store Repository / Loader | Dukung loader quote per cabang (terima `branchId` + `itemIds` milik cabang tersebut) tanpa memblokir keranjang multi-cabang di level pemanggil | `apps/store/src/lib/delivery-quote.test.ts` |
| `apps/store/src/app/api/cart/validate-checkout/route.ts` | Modify | Store Route (`route.ts`) | Validasi multi-cabang (cek seluruh cabang terpilih aktif + terhubung Jubelio + live stock paralel per cabang; kembalikan daftar cabang nonaktif/penyesuaian dikelompokkan per cabang) | `apps/store/src/app/api/cart/validate-checkout/route.test.ts` |
| `apps/store/src/app/api/checkout/preview/route.ts` | Modify | Store Route (`route.ts`) | Terima konfigurasi per cabang (`branches[]`: `pickup` / `delivery`, `addressId` tunggal bersama) dan kembalikan `pricing` gabungan + breakdown per cabang + `reviewToken` | `apps/store/src/features/checkout/place-checkout-service.test.ts` |
| `apps/store/src/features/checkout/place-order-input.ts` | Modify | Store Service / Input | Schema Zod input multi-cabang (`branches[]`, `addressId` opsional bila ada delivery, kontak tunggal, `promoSelection`, `reviewToken`, `requestKey`) | `apps/store/src/features/checkout/place-order-input.test.ts` |
| `apps/store/src/features/checkout/place-checkout-service.ts` | Modify | Store Service (`-service.ts`) | Validasi semua cabang, verifikasi stok & quote per cabang, hitung `multi-branch-pricing`, verifikasi `reviewToken`, dan delegasikan ke `placeCheckout` | `apps/store/src/features/checkout/place-checkout-service.test.ts` |
| `apps/store/src/features/checkout/place-order-service.ts` | Modify | Store Service (`-service.ts`) | Orkestrasi Saga multi-cabang: `reserve` → create $N$ SO Jubelio (compensating cancel bila ada yang rejected) → 1 Midtrans Snap (`orderGroupId`) → `promote` (`order_group` + $N$ `orders`) | `apps/store/src/features/checkout/checkout-attempt.test.ts` |
| `apps/store/src/features/checkout/checkout-attempt-repository.ts` | Modify | Store Repository (`-repository.ts`) | Reserve, claim payment, dan promote atomik 1 `order_group` + $N$ `orders` + `order_items` + `order_payment_session` + `discount_redemption` + `order_discount_allocation` | `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` |
| `apps/store/src/features/checkout/recover-checkout-service.ts` | Modify | Store Service (`-service.ts`) | Recovery & compensating cancel multi-SO untuk `checkout_attempt` snapshot v2 | `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` |
| `apps/store/src/app/api/webhooks/midtrans/route.ts` | Modify | Store Route (`route.ts`) | Resolve `order_id` ke `order_group` (fallback `orders` legacy), verifikasi `gross_amount`, `claimPaidOrderGroup` → jalankan `settleJubelioSalesOrder` per child order, atau `claimAndFailOrderGroup` | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/store/src/lib/order-finalize.ts` | Modify | Store Service | Tambah `claimPaidOrderGroup`, `claimAndFailOrderGroup`, `processLateGroupSettlement` (atomik pada `order_group` + semua child `orders` + 1 `discount_redemption` + 1 event `payment_failed`) | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/store/src/app/api/payments/midtrans/create/route.ts` | Modify | Store Route (`route.ts`) | Dukung repayment berbasis `orderGroupId` (fallback `orderId` legacy) lewat `order_payment_session` | `apps/store/src/features/payments/initialize-order-payment-service.db.test.ts` |
| `apps/store/src/app/api/cron/sweep-reservations/route.ts` | Modify | Store Route (`route.ts`) | Scan & reconcile `pending_payment` untuk `order_group` yang jatuh tempo (selain legacy `orders`) | `apps/store/src/features/payments/reconcile-pending-payment-service.test.ts` |
| `apps/store/src/app/api/orders/route.ts` & `apps/store/src/app/api/orders/[id]/route.ts` | Modify | Store Route (`route.ts`) | List mengembalikan transaksi dikelompokkan per `Order Group` (legacy sebagai group 1-cabang); detail menerima `orderGroupId` atau `orderId` legacy dan mengembalikan DTO gabungan + `branches[]` | `apps/store/src/app/api/orders/route.test.ts` |
| `apps/store/src/app/cart/page.tsx` | Modify | Store UI Page | Lepas blokir lintas cabang, tambah "Pilih semua", ringkasan multi-cabang, dialog validasi per cabang | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/components/checkout/SharedDeliveryAddressSection.tsx` & `BranchCourierSelector.tsx` | Create | Store UI Component | Ekstrak pemilih alamat bersama & pemilih kurir per cabang dari `DeliveryQuotePanel.tsx` (reuse `CheckoutAddressCard`, `CheckoutAddressDialog`) | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/app/checkout/page.tsx` | Modify | Store UI Page | Step 1 per cabang (campuran Pickup/Delivery + 1 alamat bersama + indikator kesiapan); Step 2 review per cabang + 1 promo + 1 total bayar | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/app/checkout/result/page.tsx` | Modify | Store UI Page | Dukung presentasi DTO `Order Group` (`paid`, `paid-blocked` bila ≥1 cabang tertahan, `pending`, `failed`, `cancelled`) | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/app/account/page.tsx` & `apps/store/src/app/account/orders/[id]/page.tsx` | Modify | Store UI Page | 1 kartu per `Order Group` di riwayat; 1 halaman detail transaksi gabungan dengan kartu pemenuhan independen per cabang | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/admin/src/app/api/admin/orders/[id]/route.ts` & `apps/admin/src/app/admin/orders/[id]/page.tsx` | Modify | Admin Route & UI | Khusus `all_branches`: sertakan `orderGroup` summary & daftar `siblingOrders[]` pada detail order; `own_branch` tetap `null` (tidak bocor) | `e2e/admin/admin-order-group-mock.spec.ts` |

*(Catatan: `discovery:` — cek apakah ada file test existing untuk `apps/store/src/app/api/orders/` dan `apps/store/src/app/api/cart/validate-checkout/` saat slice implementasi dimulai; bila belum ada, buat sesuai tabel di atas.)*

### 5.2. Exported Contracts (Tanpa Body)

```ts
// apps/store/src/lib/multi-branch-pricing.ts
export interface BranchPricingInput {
  branchId: string;
  fulfillmentMethod: "pickup" | "delivery";
  shippingBeforeSubsidy: string; // "0" untuk pickup
  lines: ReadonlyArray<{
    variantId: string;
    quantity: number;
    sourceUnitPrice: string;
    effectiveUnitPrice: string;
    markdownRevisionId: string | null;
  }>;
}

export interface MultiBranchPricingResult {
  group: {
    subtotal: string;
    goodsDiscount: string;
    netGoods: string;
    shippingBeforeSubsidy: string;
    shippingSubsidy: string;
    shippingCost: string;
    ppnRatePercent: string;
    ppnAmount: string;
    total: string;
  };
  branches: Array<{
    branchId: string;
    snapshot: PricingSnapshot;
  }>;
}

export function calculateMultiBranchPricing(input: {
  branches: readonly BranchPricingInput[];
  ppnRatePercent: string;
  providerTax: ValidatedProviderTax | null;
  offerBenefit: { kind: "fixed_goods" | "percentage_goods" | "shipping"; amount?: string; rate?: string; capAmount?: string | null } | null;
}): MultiBranchPricingResult;

// apps/store/src/lib/order-finalize.ts
export function deriveOrderGroupStatus(
  paymentStatus: "pending" | "paid" | "failed",
  branchStatuses: readonly string[],
  anyFulfillmentBlocked: boolean
): "pending_payment" | "processing" | "partially_completed" | "completed" | "failed_payment" | "cancelled" | "paid_blocked";

export function claimPaidOrderGroup(
  orderGroupId: string,
  paymentAttributes?: PaymentAttributes
): Promise<{ claimed: boolean; childOrderIds: string[] }>;

export function claimAndFailOrderGroup(
  orderGroupId: string,
  reason: string,
  midtransStatus: string,
  paymentAttributes?: PaymentAttributes
): Promise<{ claimed: boolean; childOrderIds: string[] }>;
```

### 5.3. Keputusan Struktur Non-Obvious & Alternatif yang Ditolak
- **Mempertahankan `orders` sebagai `Branch Order` + wrapper `order_group`:** Ditolak alternatif *refactor `orders` → Master + buat `sub_orders`* karena memaksa migrasi FK di 7+ tabel dan penulisan ulang seluruh workflow Admin/Delivery/Jubelio/Analytics.
- **Semua checkout baru (termasuk 1 cabang) melalui `order_group`:** Ditolak alternatif *2 jalur terpisah (1 cabang pakai jalur lama, ≥2 cabang pakai `order_group`)* karena menggandakan logika checkout, webhook, sweep, promo, dan UI customer.
- **Memecah `DeliveryQuotePanel` menjadi `SharedDeliveryAddressSection` + `BranchCourierSelector`:** Ditolak alternatif *merender 1 `DeliveryQuotePanel` utuh per cabang* karena akan menduplikasi pemilih buku alamat di setiap kartu cabang padahal aturan bisnisnya 1 alamat tujuan bersama.

---

## 6. Blueprint UX (UX Blueprint)

### 6.1. Referensi Halaman & Peta Reuse Komponen
- **Referensi konsistensi:** [cart/page.tsx](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/apps/store/src/app/cart/page.tsx), [checkout/page.tsx](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/apps/store/src/app/checkout/page.tsx), [account/orders/[id]/page.tsx](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/apps/store/src/app/account/orders/[id]/page.tsx), [admin/orders/[id]/page.tsx](file:///C:/Users/USER/Documents/1. Project Okcir/5. marketplace/marketplace/apps/admin/src/app/admin/orders/[id]/page.tsx), dan mapping warna status di `packages/ui/src/lib/status-presentation.ts` (`StatusBadge`).
- **Component Reuse Map:**
  - `StatusBadge` (`@marketplace/ui/src/components/ui/status-badge`) — untuk semua badge status transaksi & per cabang (tidak membuat warna badge ad hoc).
  - `CheckoutAddressCard` & `CheckoutAddressDialog` (`apps/store/src/components/checkout/`) — dipakai ulang langsung di `SharedDeliveryAddressSection`.
  - `PromoSelector` & `PromoSelectionDialog` (`apps/store/src/components/checkout/`) — dipakai ulang tanpa perubahan layout di Step 2 `/checkout`.
  - `OrderPaymentSummary` (`apps/store/src/components/orders/OrderPaymentSummary.tsx`) — dipakai ulang untuk ringkasan pembayaran gabungan (menghormati `shouldDisplayPpnLine` Fase 4).
  - `Card`, `Button`, `Checkbox`, `Dialog`, `Select` (`apps/store/src/components/ui/`) — mengikuti token, radius, dan spacing scale existing.

### 6.2. State Matrix & Final Copy per Layar

| Layar | State | Tampilan & Copy Final | Primary Action / CTA |
|---|---|---|---|
| **`/cart`** | Idle (kosong pilihan) | Sidebar: `"Pilih barang yang ingin di-checkout. Anda dapat memilih barang dari satu atau beberapa cabang sekaligus."` | `Checkout` (disabled) |
| **`/cart`** | Selected (≥2 cabang) | Header atas daftar: checkbox `"Pilih semua"`. Sidebar: `"X barang · Y cabang"`, subtotal per cabang + Total Bayar. | `Checkout` (aktif) |
| **`/cart`** | Validasi gagal (cabang nonaktif / stok berubah) | Dialog eksisting mengelompokkan daftar barang bermasalah per nama cabang (`Nama Cabang` sebagai subheading list). | `Mengerti` (tutup dialog, tetap di `/cart`) |
| **`/checkout` Step 1** | Cabang belum lengkap | Badge di header kartu cabang: `"Perlu pilih kurir"` atau `"Perlu pilih jadwal"` (tone `progress`). Hint dekat tombol: `"Lengkapi pilihan pengiriman pada N cabang untuk melanjutkan."` | `Lanjut ke Pembayaran` (disabled) |
| **`/checkout` Step 1** | Delivery tanpa alamat | Di dalam `BranchCourierSelector`: teks netral `"Pilih alamat pengiriman di atas untuk melihat pilihan kurir dan ongkir."` | (Customer pilih alamat di `SharedDeliveryAddressSection`) |
| **`/checkout` Step 1** | Quote loading / error | Skeleton/spinner per kartu cabang; bila gagal: `"Ongkir belum dapat dimuat."` + tombol `"Coba lagi"` (cabang lain tetap independen). | `Lanjut ke Pembayaran` (disabled saat ada loading/error) |
| **`/checkout` Step 1** | Semua cabang siap | Badge header tiap kartu cabang: `"Siap"` (tone `success`). | `Lanjut ke Pembayaran` (aktif) |
| **`/checkout` Step 2** | Review siap bayar | Kartu ringkasan per cabang (barang, metode/kurir/jadwal, subtotal, ongkir cabang) + Alamat (bila ada Delivery) + Kontak + `PromoSelector` + Total Bayar Gabungan. | `Bayar Sekarang` (1 CTA dominan) |
| **`/checkout` Step 2** | Partial SO failure / promo berubah | Alert amber (`progress`) dengan pesan spesifik cabang/promo + langkah pemulihan (tidak membuat tagihan Midtrans). | `Periksa ulang pesanan` / `Kembali ke Keranjang` |
| **`/checkout/result`** | `paid` / `paid-blocked` | `paid`: `"Pembayaran diterima"`. `paid-blocked`: `"Pembayaran diterima, sebagian pesanan sedang diverifikasi"` + `"Pembayaran sudah tercatat. Tidak perlu membayar ulang."` | `Lihat detail pesanan` |
| **`/account?tab=orders`** | Multi-cabang | 1 `Card` per `Order Group`: Header (tanggal, ID, `StatusBadge` gabungan), Body (baris per cabang: Nama Cabang · `N barang` · `StatusBadge` cabang), Footer (Total Bayar Gabungan). | `Lihat Detail` (atau `Bayar Sekarang` bila `pending_payment`) |
| **`/account/orders/[id]`** | `pending_payment` | Banner batas waktu pembayaran + CTA utama `Bayar Sekarang` + `Periksa Status` + Total Bayar + daftar barang per cabang (tanpa panel tracking/pickup kosong). | `Bayar Sekarang` |
| **`/account/orders/[id]`** | `paid` / aktif / selesai | Kolom utama: Kartu per cabang (status cabang, barang, **Kode Pickup + Salin** bila Pickup ready, atau **No. Resi + Lacak + timeline + POD** bila Delivery; banner verifikasi bila cabang tertahan). Sidebar: Ringkasan Pembayaran Gabungan + Alamat + Kontak. | Aksi per cabang (`Salin Kode` / `Lacak Pengiriman`) |
| **`/admin/orders/[id]`** | `all_branches` + multi-cabang | Section `"Transaksi Gabungan"`: ID `Order Group`, Total Bayar Midtrans, daftar cabang lain + `StatusBadge` + link klikable ke detail order cabang tersebut. | Link ke `/admin/orders/[siblingId]` |
| **`/admin/orders/[id]`** | `own_branch` | Tidak menampilkan section `"Transaksi Gabungan"`. | (Sama seperti existing) |

### 6.3. Viewport, Responsive & Accessibility
- **Viewport target:** Mobile (`375px`–`430px`) dan Desktop (`1280px+`).
- **Komposisi mobile:** Di `/checkout`, kartu cabang tersusun vertikal penuh tanpa tabel horizontal; badge kesiapan wrap rapi tanpa memotong nama cabang; di `/account/orders/[id]`, urutan DOM memastikan banner status/aksi bayar tampil paling atas di mobile sebelum kartu cabang dan ringkasan pembayaran.
- **Keyboard & Focus:** Checkbox "Pilih semua", toggle Pickup/Delivery per cabang, pilihan kurir, dan tombol aksi seluruhnya menggunakan elemen semantik (`button`, `input`/`Checkbox`, `Link`) dengan focus ring terlihat dan kontras teks ≥ 4.5:1 (menggunakan token semantik `StatusBadge`).

---

## 7. Keputusan Pengujian (Testing Decisions)

- **Prinsip pengujian:** Menguji perilaku eksternal pada **public seam tertinggi** (kontrak fungsi domain, service/repository DB terisolasi, HTTP route, dan alur E2E browser dengan provider mock terkontrol), bukan detail internal. Nilai ekspektasi dihitung secara independen (bukan tautologis).
- **Test seams utama:**
  1. **Pure Pricing Seam:** `calculateMultiBranchPricing` (`apps/store/src/lib/multi-branch-pricing.test.ts`) — verifikasi alokasi diskon barang, subsidi ongkir (termasuk campuran Pickup+Delivery), pembulatan integer IDR, dan invariant `SUM(child.total) === group.total`.
  2. **Checkout Saga & DB Repository Seam:** `placeCheckout`, `recoverCheckoutAttempts`, `checkout-attempt-repository` (`checkout-attempt.test.ts`, `checkout-attempt-repository.db.test.ts`) — verifikasi 3 cabang sukses → 1 Midtrans Snap + 1 `order_group` + 3 `orders`; partial SO failure → compensating cancel SO cabang lain & 0 sesi Midtrans; idempotency replay.
  3. **Payment Finalize, Webhook & Sweep Seam:** `claimPaidOrderGroup`, `claimAndFailOrderGroup`, `settleJubelioSalesOrder`, `reconcilePendingPayment` (`order-finalize.test.ts`, `reconcile-pending-payment-service.test.ts`) — verifikasi `settlement` 1× memicu 3 settlement Jubelio terisolasi (1 gagal tidak memblokir 2 lainnya); `expire` membatalkan 3 SO + hanya 1 email `payment_failed`; backward compatibility order legacy (`order_group_id IS NULL`).
  4. **Playwright E2E Mock Seam:**
     - `e2e/store/multi-branch-checkout-mock.spec.ts` — alur end-to-end `/cart` → `/checkout` (campuran Pickup + Delivery, 1 alamat bersama, kupon gabungan) → Midtrans mock → `/checkout/result` → `/account?tab=orders` → `/account/orders/[id]`.
     - `e2e/admin/admin-order-group-mock.spec.ts` — verifikasi `all_branches` melihat tautan `Transaksi Gabungan` sementara `own_branch` tidak melihat data cabang lain.
- **Prior art di codebase:** `apps/store/src/lib/versioned-pricing.test.ts`, `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts`, `apps/store/src/lib/order-finalize.test.ts`, `e2e/store/storefront-catalog-phase1-mock.spec.ts`.

---

## 8. Acceptance Criteria (AC)

| ID | Kriteria Penerimaan (Observable & Terverifikasi) |
|---|---|
| **AC-01** | Di `/cart`, customer dapat memilih item dari ≥2 cabang sekaligus (termasuk via *"Pilih semua"*), melihat jumlah barang & cabang di ringkasan, dan melanjutkan ke `/checkout`. Bila ada cabang nonaktif/stok kurang saat validasi, customer ditahan di `/cart` dengan ringkasan penyesuaian dikelompokkan per cabang. |
| **AC-02** | Di `/checkout` Step 1, customer dapat memilih *Pickup* pada satu cabang dan *Delivery* pada cabang lain dalam 1 transaksi; bila ≥2 cabang memilih *Delivery*, seluruhnya memakai 1 alamat tujuan bersama di atas kartu cabang, dengan pilihan kurir independen per cabang; mengubah alamat otomatis me-refresh ongkir semua cabang *Delivery*. |
| **AC-03** | Kupon publik / kode promo manual berlaku di level `Order Group` (maks 1 `Redemption` / 1 kuota): `minSubtotal` dihitung dari total gabungan, diskon barang & subsidi ongkir dialokasikan proporsional (cabang *Pickup* menerima subsidi ongkir `0`), dan `SUM(Branch Order.total) === Order Group.total === Midtrans gross_amount`. |
| **AC-04** | Saat `Bayar Sekarang`, sistem membuat $N$ Sales Order Jubelio terpisah (1 per cabang) dan hanya membuat 1 sesi Midtrans Snap (`order_id = orderGroup.id`) setelah seluruh $N$ SO terkonfirmasi. Bila 1 cabang `rejected` saat create SO, sistem membatalkan SO cabang lain yang sudah terbuat dan tidak membuat sesi Midtrans. |
| **AC-05** | Saat webhook/reconcile Midtrans menerima `settlement`, `order_group` dan seluruh child `orders` berpindah ke `paid` + `processing` secara atomik (dan `discount_redemption` → `consumed`), lalu settlement Jubelio 1:1:1 berjalan per cabang secara terisolasi (kegagalan 1 cabang hanya memblokir cabang tersebut, cabang lain tetap lanjut). |
| **AC-06** | Saat Midtrans `expire` (via webhook atau cron `sweep-reservations`), `order_group` dan seluruh child `orders` gagal bayar, seluruh SO Jubelio dibatalkan & hold lokal dilepas, `discount_redemption` dilepas (`released`), dan maksimal 1 email `payment_failed` dikirim ke customer. |
| **AC-07** | Di `/checkout/result` dan `/account?tab=orders`, transaksi multi-cabang tampil sebagai 1 transaksi gabungan (menampilkan status ringkas per cabang); klik membuka `/account/orders/[id]` yang menampilkan 1 ringkasan pembayaran/invoice + kartu pemenuhan independen per cabang (Kode Pickup atau Resi/Tracking/POD). |
| **AC-08** | Di Admin: `own_branch` hanya melihat `Branch Order` milik `Home Branch`-nya tanpa informasi cabang lain; `all_branches` melihat section *"Transaksi Gabungan"* beserta tautan ke cabang saudara di detail order; `Branch Analytics` per cabang tetap akurat tanpa double-counting. |
| **AC-09** | Seluruh checkout baru 1 cabang memakai jalur `order_group`, dan seluruh order historis lama (`order_group_id IS NULL`) tetap dapat dibaca, dibayar (bila pending), dan diproses tanpa regresi. |
| **AC-10** | Tidak ada regresi pada verification ladder (`verify:types:store`, `verify:types:admin`, `test:unit`, Playwright mock specs baru + terkait, serta UX review rendered browser desktop & mobile). |

---

## 9. Di Luar Scope (Out of Scope)

- Auto-routing cabang otomatis (optimasi pemilihan cabang berdasarkan stok/jarak/ongkir).
- Automated partial refund API Midtrans, tombol cancel order berbayar (customer/admin), dan restore kuota diskon pasca-refund.
- Refactor tabel `orders` menjadi Master Order + tabel `sub_orders` baru.
- Penggabungan multi-invoice Jubelio ke dalam 1 `POST /sales/payments/`.
- Multi-alamat tujuan berbeda dalam 1 transaksi checkout.
- Halaman/tab khusus "Transaksi Gabungan" terpisah di Admin Pusat.

---

## 10. Catatan Tambahan & Gerbang Persetujuan

- **Migrasi DB dev:** Spesifikasi ini menambah tabel `order_group` dan kolom baru pada beberapa tabel di `packages/db/src/schema/`. Sesuai aturan repo, `db:push` pada database development user **hanya dijalankan setelah izin eksplisit user** dengan penjelasan risiko sebelum eksekusi.
- **Disarankan slice multi-tiket (tracer-bullet):** Mengingat cakupannya menyentuh schema, pricing, checkout saga, Midtrans/Jubelio, dan 6 layar UI, setelah draft spec ini disetujui, disarankan memecahnya menjadi breakdown tiket vertikal (`to-tickets`) yang disetujui terpisah sebelum implementasi.
- **Opsional ADR:** `docs/adr/0002-order-group-wrapper-for-multi-branch-checkout.md` untuk mendokumentasikan keputusan mempertahankan `orders` sebagai `Branch Order` di bawah `order_group`.

### Approval
- **Status:** `Ready`
- **Scope yang disetujui:** Seluruh spesifikasi Fase 5 (`AC-01` s.d. `AC-10`), blueprint teknis & UX, test seams (§7), dan 3 default UX (§4.6).
- **Tanggal approval:** 2026-12-07 (oleh user: `"oke disetujui"`).
