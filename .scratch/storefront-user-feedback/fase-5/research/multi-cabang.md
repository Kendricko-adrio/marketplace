# Fase 5 — Research Arsitektur Checkout Lintas Cabang / Multi-Cabang (#3)

> **Status:** Research Selesai (2026-12-07) — belum ada alignment/spec/implementasi.
> **Tingkat kesulitan:** Tinggi (menyentuh alur checkout, quote ongkir multi-origin, pembayaran Midtrans, promo/voucher, checkout attempt recovery, dan Sales Order Jubelio per cabang).
> **Sumber triage asal:** [feedback-triage-2026-12-07.md](../../research/feedback-triage-2026-12-07.md).

---

## 1. Latar Belakang & Pertanyaan Utama

- **Masukan user:** `masih gabisa checkout beda cabang`
- **Pertanyaan desain utama:**
  1. Apakah konsep **Parent-Child Order (Master Order + Sub-order)** dengan 1× pembayaran Midtrans cocok dengan arsitektur codebase saat ini?
  2. Karena tabel `orders` saat ini sudah dibangun dengan asumsi **1 transaksi = 1 cabang**, bagaimana cara mendukung checkout multi-cabang dengan **perubahan seminimal mungkin** tanpa overengineering?

---

## 2. Temuan Terverifikasi dari Codebase Saat Ini

Seluruh temuan di bawah diverifikasi langsung dari source code:

### 2.1. Keranjang (`cart` & `cart_item`) — Sudah Mendukung Multi-Cabang
- Schema `cart_item` (`packages/db/src/schema/cart.ts:22-39`) **sudah menyimpan `branchId` per baris** dengan unique index `(cartId, variantId, branchId)`. Customer sudah bisa memasukkan barang dari berbagai cabang ke keranjang yang sama.
- Pemblokiran lintas cabang saat ini dilakukan secara eksplisit di 4 titik:
  1. UI keranjang: `apps/store/src/app/cart/page.tsx:236-237,269-270` (`"Tidak bisa checkout barang di branch yang berbeda."`).
  2. Validasi pre-checkout: `apps/store/src/app/api/cart/validate-checkout/route.ts:125-134`.
  3. Loader quote pengiriman: `apps/store/src/lib/delivery-quote-data.ts:138-143`.
  4. Service place-order: `apps/store/src/features/checkout/place-checkout-service.ts:180-189`.

### 2.2. Tabel `orders` & Subsistem Turunannya — Terikat 1:1 ke Cabang
Tabel `orders` (`packages/db/src/schema/orders.ts:225-538`) saat ini **sudah bertindak layaknya Sub-order per cabang**:
- Memegang `branchId`, `fulfillmentMethod` (`pickup` | `delivery`), `pickupCode` (unique), `deliverySnapshot` (JSONB 1 origin + 1 kurir + 1 paket), `pricingSnapshot` (JSONB versi 1 dengan `providerContractVersion` 2/3), `jubelioSalesOrderId`, `jubelioInvoiceId`, `jubelioPaymentId`, `fulfillmentBlockedReason`, `deliveryFailureCode`, `deliveryManualReason`.
- **Payment status dan fulfillment status sudah dipisah**: `paymentStatus` (`pending | paid | failed`) terpisah dari `status` (`pending_payment | processing | ready_for_pickup | completed | cancelled | failed_payment`).
- Seluruh tabel operasional berelasi langsung ke `orders.id`:
  - `order_item` (`packages/db/src/schema/orders.ts:541-605`) — FK ke `orders.id`.
  - `delivery_shipment` (`packages/db/src/schema/orders.ts:693-768`) — **1:1** dengan `orders.id` (`orderId.unique()`, `ref_no = orderId`), plus `delivery_tracking_event` per shipment.
  - `jubelio_sales_operation` (`packages/db/src/schema/jubelio-sales.ts:183-276`) — unique per `(orderId, type)` untuk `create | cancel | invoice | payment`. Setiap `POST /sales/orders/` ke Jubelio wajib mengirim tepat satu `locationId` (`apps/store/src/features/checkout/place-order-jubelio-request.ts:23`).
  - `order_communication_event` & `order_email_job` (`packages/db/src/schema/order-communications.ts:64-147`) — unique per `(orderId, kind)`.

### 2.3. Checkout Lifecycle, Pembayaran Midtrans & Recovery — Saat Ini 1:1 ke `orders.id`
- Alur checkout v2 (`apps/store/src/features/checkout/place-order-service.ts:54-184`, `packages/db/src/schema/checkout.ts:44-103`):
  `reserveCheckoutAttempt` → `dispatchJubelioSalesCreate` (harus `confirmed`) → `createCheckoutPayment` (Midtrans Snap) → `promoteCheckoutAttempt` (barulah row `orders` dibuat).
- `checkout_attempt` saat ini menyimpan `branchId NOT NULL`, 1 `reservedOrderId`, dan 1 `createRequest` (Jubelio SO) di dalam JSONB `snapshot`.
- `order_payment_session` (`packages/db/src/schema/payment-sessions.ts:57-154`) berelasi **1:1** dengan `orders.id` (`uniqueIndex(orderId)`, `providerReference = orderId`).
- Midtrans Snap (`apps/store/src/lib/midtrans.ts`) menggunakan hosted redirect page yang secara bawaan sudah mendukung multi-attempt pembayaran (status `deny`/`cancel` di-`defer` oleh `resolvePaymentOutcome` di `apps/store/src/lib/order-finalize.ts:114-124` sehingga customer bisa coba metode lain di sesi yang sama sampai `settlement` atau `expire`).
- Webhook Midtrans (`apps/store/src/app/api/webhooks/midtrans/route.ts:65-214`) dan cron sweep (`apps/store/src/app/api/cron/sweep-reservations/route.ts:175-185`) mencari 1 row `orders` berdasarkan `order_id` dari Midtrans, mencocokkan `gross_amount === order.total`, lalu menjalankan `claimPaidOrder` → `settleJubelioSalesOrder` atau `claimAndFailOrder`.

### 2.4. Diskon / Promo — Redemption 1:1 ke `orders.id`, Alokasi Sudah Per Item
- `discount_redemption` (`packages/db/src/schema/discounts.ts:563-701`) memiliki `uniqueIndex(orderId)` dan `uniqueIndex(checkoutAttemptId)` serta composite FK `(orderId, clientId) -> orders(id, userId)`.
- Namun `order_discount_allocation` (`packages/db/src/schema/discounts.ts:770-800`) **sudah menyimpan alokasi per baris item** (`orderId`, `orderItemId`, `component: 'markdown' | 'offer_goods' | 'offer_shipping'`, `amount`).

### 2.5. Admin, RBAC Cabang, Analytics & Refund
- RBAC admin (`packages/db/src/schema/rbac.ts:99-112`) sudah memiliki branch scoping (`own_branch` vs `all_branches`) untuk `orders`, `analytics`, `notifications`, `audit_log`.
- List order admin (`apps/admin/src/app/api/admin/orders/route.ts:99-103`) dan detail order admin (`apps/admin/src/app/api/admin/orders/[id]/route.ts`) memfilter langsung pada `orders.branchId`.
- Analytics revenue & jumlah order per cabang (`apps/admin/src/app/api/admin/analytics/route.ts:91-142`) langsung mengagregasi tabel `orders` berdasarkan `orders.branchId`.
- **Pembatalan order berbayar & refund otomatis belum ada di codebase:**
  - Tidak ada endpoint cancel order berbayar di store maupun admin (`apps/admin/src/app/api/admin/orders/[id]/route.ts` hanya `GET`; mutasi admin hanya `verify-pickup`, alur `delivery/*`, dan `stock-review`).
  - Tidak ada integrasi refund API Midtrans; `packages/db/src/schema/discounts.ts:705-706`, `apps/store/src/lib/jubelio-sales-settlement.ts:36`, dan `apps/admin/src/lib/delivery-follow-up.ts:28` secara eksplisit menyatakan tidak ada jalur automated refund (refund dilakukan manual di luar sistem).

---

## 3. Cara Membuat Multi-Cabang Minim Perubahan (Perbandingan Arsitektur)

Kebingungan utama: *"tabel `orders` sudah terlanjur dibuat 1 transaksi = 1 cabang, bagaimana supaya multi-cabang minim perubahan?"*

Jawabannya adalah **membalik cara pandang Parent-Child terhadap skema yang sudah ada**:

### Opsi A — Wrapper `order_group` di ATAS `orders` (Direkomendasikan jika butuh 1× bayar lintas cabang)
**Prinsip:** **Pertahankan tabel `orders` sebagai Sub-order (Order per Cabang)**, dan tambahkan **1 tabel induk tipis** di atasnya (mis. `order_group` / `checkout_group`) yang mewakili *1 sesi transaksi & pembayaran customer*.

```text
order_group (BARU — tipis: transaksi gabungan & pembayaran Midtrans)
  ├── id, userId, status/paymentStatus, paymentMethod, midtransTransactionId, snapRedirectUrl
  ├── totalSubtotal, totalShippingCost, totalDiscount, totalPpnAmount, grandTotal
  └── expiresAt, createdAt
        │
        ├── 1:N ──▶ orders (TETAP ADA — cukup tambah kolom nullable `order_group_id`)
        │             ├── 1:N ──▶ order_item          (TIDAK BERUBAH FK)
        │             ├── 1:1 ──▶ delivery_shipment   (TIDAK BERUBAH FK)
        │             ├── 1:N ──▶ jubelio_sales_operation (TIDAK BERUBAH FK)
        │             └── 1:N ──▶ order_communication_event (TIDAK BERUBAH FK)
        │
        └── 1:1 ──▶ order_payment_session (mendukung payment untuk `order_group_id`)
```

**Mengapa Opsi A paling minim perubahan:**
1. **Admin Cabang, Fulfillment, Delivery, Pickup, Tracking, RBAC `own_branch`, & Analytics Per Cabang hampir 0 perubahan:**
   - Setiap cabang tetap melihat dan memproses `orders` miliknya (1 row = 1 cabang = 1 Jubelio SO = 1 `delivery_shipment` = 1 `pickupCode`).
   - Admin pusat (`all_branches`) tetap melihat semua `orders`, opsional menampilkan badge/link `orderGroupId` untuk melihat saudara sub-order dalam 1 transaksi yang sama.
   - Laporan penjualan/analytics per cabang di `apps/admin/src/app/api/admin/analytics/route.ts` **otomatis akurat tanpa ubah query** karena diskon sudah dialokasikan proporsional ke tiap `orders` row.
2. **Backward compatible 100%:**
   - Order lama (`order_group_id IS NULL`) dan checkout 1 cabang tetap jalan tanpa migrasi/backfill data historis.
3. **Satu pembayaran Midtrans, eksekusi Jubelio tetap per cabang:**
   - `providerReference` Midtrans untuk checkout multi-cabang menggunakan `orderGroup.id` dengan `gross_amount = orderGroup.grandTotal = SUM(childOrders.total)`.
   - Saat webhook Midtrans `settlement`: 1 transaksi DB menandai `order_group` dan seluruh child `orders` menjadi `paid` + `processing`, lalu menjalankan `settleJubelioSalesOrder(child.id)` secara independen per cabang.
   - Saat webhook/sweep `expire`: menandai `order_group` gagal dan membatalkan SO Jubelio untuk seluruh child `orders`.
4. **Customer melihat 1 transaksi gabungan:**
   - Di `/account` (riwayat pesanan) dan `/account/orders/[id]` (atau `/account/transactions/[groupId]`), `orders` yang berbagi `orderGroupId` ditampilkan sebagai **1 transaksi / 1 invoice gabungan**, dengan rincian status pengiriman, nomor resi, atau kode pickup yang dikelompokkan per cabang.

### Opsi B — Refactor `orders` menjadi Master Order + Buat Tabel `sub_orders` Baru (Tidak Direkomendasikan)
- Memaksa migrasi FK pada `order_item`, `delivery_shipment`, `jubelio_sales_operation`, `jubelio_stock_operation`, `order_discount_allocation`, `order_communication_event`, `order_email_job`.
- Memaksa penulisan ulang seluruh halaman & API Admin (`/admin/orders/*`, delivery workflow, pickup verification, RBAC `own_branch`, analytics).
- Risiko regresi sangat besar dan overhead jauh lebih tinggi dibandingkan Opsi A padahal hasil fungsional bagi user sama.

### Opsi C — Tetap 1 Cabang per Transaksi + Perbaikan UX Keranjang (Paling Ringan, 0 Perubahan Schema)
- Jika bisnis menilai 1× pembayaran lintas cabang belum prioritas (mis. mayoritas transaksi 1 cabang), maka cukup tingkatkan UX `/cart`:
  - Tombol **"Checkout Cabang Ini"** langsung di setiap kartu grup cabang, atau
  - Pilihan pindah seleksi cabang otomatis dengan pesan yang lebih ramah alih-alih sekadar toast error.
- Nol perubahan schema DB, Midtrans, Jubelio, promo, maupun recovery.

---

## 4. Evaluasi Poin Konsiderasi Terhadap Codebase (Anti-Overengineering)

| Poin Konsiderasi | Kondisi Saat Ini | Evaluasi & Rekomendasi |
|---|---|---|
| **Parent-Child (Master + Sub-order)** | `orders` = 1 cabang | Terapkan lewat **Opsi A** (`order_group` di atas `orders`) agar minim perubahan. |
| **Ongkir independen per cabang** | `delivery-quote-data.ts` hanya 1 origin | **Wajib diubah** bila pilih Opsi A: panggil quote Jubelio Shipment per cabang (paralel), customer memilih kurir per cabang. |
| **Pembayaran di level Master + 1× bayar Midtrans** | 1:1 ke `orders.id` | **Wajib diubah** bila pilih Opsi A: `order_payment_session` & Midtrans webhook/repayment mendukung `order_group_id`. |
| **Multi payment attempt, maks 1 sukses** | Midtrans Snap sudah men-`defer` `deny`/`cancel` | **Sudah terpenuhi** oleh Snap + `order_payment_session`. Tidak perlu tabel attempt pembayaran baru. |
| **Payment status vs fulfillment status terpisah** | Sudah terpisah di `orders` | **Sudah ada.** Status fulfillment `order_group` cukup **diturunkan (derived)** saat read dari status child `orders`, jangan disimpan sebagai kolom redundan yang rawan tidak sinkron. |
| **Pembatalan 1 Sub-order tidak membatalkan lainnya** | Belum ada fitur cancel order berbayar | **Terisolasi otomatis** di Opsi A karena tiap cabang punya `orders` row, SO Jubelio, dan `delivery_shipment` sendiri. Tidak perlu bangun fitur self-cancel baru di Fase 5 kecuali diminta. |
| **Partial refund Midtrans** | Belum ada sistem refund otomatis; Midtrans juga membatasi API refund pada metode tertentu (mis. VA/QRIS tertentu) | **Hindari overengineering:** Jangan bangun automated Midtrans partial refund di Fase 5. Cukup pastikan setiap child `orders` menyimpan `total` bersih (setelah alokasi diskon proporsional + ongkir cabang) sebagai acuan audit & manual refund. |
| **Alokasi diskon proporsional ke Sub-order** | `discount_redemption` 1:1 ke `orders.id`; `order_discount_allocation` sudah per item | **Wajib dirancang hati-hati:** 1 redemption untuk 1 `order_group` (hitung 1 kuota), lalu nominal diskon dibagi proporsional ke setiap `order_item` lintas cabang dengan remainder allocation deterministik sehingga `SUM(childOrders.total) === orderGroup.grandTotal`. |
| **Reservasi & pengurangan stok per cabang** | Sudah per `(branchId, variantId)` + Jubelio SO per `locationId` | **Sudah sesuai**, tetapi butuh kompensasi saat partial SO failure (lihat §5.1). |
| **Invoice asli dipertahankan untuk audit** | `pricingSnapshot` & `deliverySnapshot` sudah immutable | **Sudah aman.** Pertahankan immutable di child `orders` dan snapshot ringkasan di `order_group`. |
| **Laporan penjualan per cabang** | `apps/admin/src/app/api/admin/analytics/route.ts` agregasi `orders` | **Otomatis jalan** di Opsi A tanpa perubahan query analytics. |
| **Auto-routing cabang (optimasi stok/ongkir/jarak)** | Customer memilih cabang secara eksplisit saat add-to-cart | **Di luar scope (non-goal):** Jangan dibangun di Fase 5 karena mengubah seluruh paradigma katalog & cart yang sudah mapan. |

---

## 5. Deep-Dive Integrasi Jubelio (3 Cabang = 3 Transaksi Jubelio)

### 5.1. Mengapa di Jubelio WAJIB 3 Transaksi Terpisah (1 SO → 1 Invoice → 1 Payment per Cabang)

Hasil verifikasi kontrak OpenAPI Jubelio (`docs/jubelio-api/dist.yaml`) dan implementasi gateway (`apps/store/src/lib/jubelio-sales-client.ts`, `apps/store/src/lib/jubelio-sales-settlement.ts`) membuktikan bahwa pembelian dari 3 cabang **memang harus menjadi 3 transaksi Sales Order terpisah di Jubelio**:

1. **`location_id` wajib di level header Sales Order (`docs/jubelio-api/dist.yaml:24904,24967`):** `saveSalesOrderRequest` mewajibkan 1 `location_id` di header SO. Alur WMS/packlist Jubelio (`ready-to-pick`, `finish-pick`, `create-invoice`, `mark-as-complete`) mengoperasikan 1 SO pada 1 gudang asal.
2. **Ongkir & pengiriman terikat 1 origin per SO (`dist.yaml:24991`, `packages/db/src/schema/orders.ts:693-768`):** `shipping_cost` dan `original_shipment_cost` berada di header SO, dan Jubelio Shipment (`delivery_shipment`) memiliki tepat 1 `origin` (1 cabang) dan 1 `ref_no = orderId`. Tiga cabang berarti tiga paket, tiga ongkir, dan tiga AWB independen.
3. **Channel Status Mirror (`channel_status`) berada di level header SO (`dist.yaml:24987`, `docs/features/jubelio-sales-orders.md:130-245`):** Jika Cabang A sudah `Selesai` sementara Cabang B masih `Siap Proses`, 1 SO tunggal tidak bisa merepresentasikan status fulfillment yang berbeda per cabang.
4. **Cancel SO bersifat per `salesorder_id`:** Pembatalan pre-invoice (`POST /sales/orders/cancel/`) membatalkan keseluruhan SO — memisahkan per cabang menjaga isolasi operasional.
5. **Invoice (`POST /sales/packlists/create-invoice`) adalah 1:1 terhadap SO (`dist.yaml:26987-26995`):** Request hanya menerima `{ salesorder_id }`, sehingga 3 SO pasti menghasilkan 3 Sales Invoice di Jubelio.
6. **Payment (`POST /sales/payments/`): tetap 3 Payment (1:1:1), bukan 1 Payment gabungan:**
   - Meskipun secara schema OpenAPI `saveSalesPaymentRequest` (`dist.yaml:27161-27229`) memiliki array `items: [{ invoice_id, payment_amount }]`, seluruh pipeline settlement, verifikasi GET, dan idempotency di codebase (`jubelio-sales-settlement.ts`, `jubelio-sales-lifecycle.ts`, `jubelio_sales_operation`) dibangun dengan kontrak **1 SO → 1 Invoice → 1 Payment (`1:1:1`) per `orderId`**.
   - Mempertahankan **3 Payment Jubelio (1 per child `orders`)** berarti:
     - **0 perubahan kontrak** pada `jubelio-sales-client.ts`, `jubelio-sales-settlement.ts`, `jubelio-sales-expected.ts`, dan `jubelio-channel-mirror.ts`.
     - **Isolasi kegagalan:** bila settlement Cabang C timeout/ambiguous, Cabang A dan B **tetap bisa settle & lanjut fulfillment** tanpa tersandera menunggu 1 payment gabungan.
     - **Balance 100% di pembukuan:** `Payment(A) + Payment(B) + Payment(C) = Invoice(A) + Invoice(B) + Invoice(C) = expectedProviderPayable(A+B+C) = Midtrans gross_amount`.

### 5.2. Alur Siklus Hidup 3 Transaksi Jubelio dengan Wrapper `order_group`

| Tahap | Di Midtrans / `order_group` | Di Jubelio (3 Cabang: A, B, C) | Catatan Teknis & Schema |
|---|---|---|---|
| **1. Place Order (Pre-Payment)** | 1 `checkout_attempt` membuat 1 sesi Midtrans Snap (`order_id = orderGroup.id`, `gross_amount = Total A+B+C`) **hanya setelah** ketiga SO terkonfirmasi. | 3× `POST /sales/orders/` + 3× `GET /sales/orders/{id}` (melalui `JubelioRequestScheduler`: default `maxConcurrent = 10`, `maxRequestsPerMinute = 450` di `jubelio-sales-client.ts:1424-1433`). | **Temuan schema penting:** `jubelio_sales_operation` saat ini punya `uniqueIndex(checkoutAttemptId, type)` (`packages/db/src/schema/jubelio-sales.ts:233`) yang membatasi 1 attempt = 1 SO. Perlu diperluas (mis. per `reservedOrderId` / child attempt) agar 1 attempt bisa memegang $N$ operasi `create`/`cancel`. |
| **2. Partial Failure saat Create SO** | **Jangan buat sesi Midtrans.** Attempt masuk `compensating` → `rejected` (atau `manual_review`). | Jika SO A & B `confirmed` lalu SO C `rejected` (stok habis): jalankan compensating `POST /sales/orders/cancel/` untuk SO A & B → verifikasi GET `is_canceled` → lepas `pending_remote_stock`. Jika SO C `dispatched_unknown` (timeout): masuk `manual_review` (jangan re-POST buta). | Recovery ditangani cron `recoverCheckoutAttempts` di `sweep-reservations`. |
| **3. Midtrans `settlement` (Paid)** | 1 webhook/sweep menandai `order_group` + 3 child `orders` menjadi `paid` + `processing` (dan `discount_redemption` → `consumed`) secara atomik dalam 1 transaksi DB. | Jalankan `settleJubelioSalesOrder(child.id)` untuk A, B, C (masing-masing Path 1: `create-invoice` → GET verify → `POST /sales/payments/` → GET verify → `ready_for_pickup` / `processing` + mirror `Siap Proses`). | 3 cabang = 12 HTTP call (~2–4 detik paralel lewat scheduler). Bila 1 cabang gagal/timeout di tengah jalan, cabang lain tetap lanjut; cabang bermasalah otomatis di-reconcile oleh `reconcileSettlements` di `sweep-reservations`. |
| **4. Midtrans `expire` (Gagal Bayar)** | 1 webhook/sweep menandai `order_group` gagal bayar. | Jalankan `failOrderWithEvidence` untuk masing-masing child `orders` (3× `POST /sales/orders/cancel/` → GET verify → lepas hold lokal). | Tetap pakai jalur `fail-order-service.ts` existing per `orderId` (idempoten & aman terhadap partial recovery). |
| **5. Rekonsiliasi Finance** | 1 transaksi masuk di Midtrans (`orderGroup.midtransTransactionId`, nominal `A+B+C`). | 3 Sales Payment di akun kas/Midtrans yang sama di Jubelio (total `A+B+C`). | `note` payment saat ini `SO_PAYMENT:<orderId>:<uuid>` (`jubelio-sales-lifecycle.ts:1431-1439`). Korelasi 1 Midtrans ↔ 3 Jubelio Payment tercatat di DB lokal (`order_group.id` → `orders.jubelioPaymentId`), dan opsional bisa mencantumkan referensi `orderGroup.id` di `note` atau halaman detail Admin Pusat untuk memudahkan tim finance. |

---

## 6. Potensi Edge Cases Kritis (Opsi A)

1. **Partial Failure saat Create Sales Order Jubelio (Kompensasi Saga):**
   - Lihat §5.2 tahap 2. `checkout_attempt` perlu diperluas agar dapat menampung daftar child drafts & status SO per cabang, dan unique index `jubelio_sales_operation_attempt_type_unique` perlu mendukung banyak cabang per attempt.
2. **Partial Failure saat Settlement Jubelio setelah Midtrans Paid:**
   - Lihat §5.2 tahap 3. Cabang yang sukses tetap lanjut fulfillment; hanya cabang gagal yang ditahan (`fulfillmentBlockedReason`) untuk retry sweep cron / review admin.
3. **Promo / Kupon Lintas Cabang & Subsidi Ongkir:**
   - `discount_redemption` saat ini unique per `orderId` dengan FK ke `orders(id, userId)`. Untuk multi-cabang, redemption perlu bisa dimiliki oleh `order_group` (dan `checkout_attempt`), sementara `order_discount_allocation` tetap menunjuk `(orderId, orderItemId)` di masing-masing child `orders`.
   - Khusus kupon **subsidi ongkir** (`kind = 'shipping'`): perlu aturan jelas apakah cap subsidi berlaku atas *total ongkir gabungan* (dibagi proporsional ke tiap cabang) atau hanya berlaku untuk 1 cabang.
   - Pembulatan Rupiah utuh (integer IDR): pastikan `SUM(childOrders.total) === orderGroup.grandTotal === Midtrans gross_amount` (zero drift) agar verifikasi `expectedProviderPayable` di Jubelio juga pas hingga Rp1.
4. **Campuran Fulfillment Method (Pickup + Delivery) dalam 1 Checkout:**
   - Jika diizinkan (Cabang A *Pickup*, Cabang B *Delivery*), UI checkout harus menampung jadwal pickup per cabang sekaligus alamat & kurir pengiriman. Jika dibatasi (semua *Delivery* atau semua *Pickup*), alur UI dan validasi jauh lebih sederhana.
5. **Notifikasi & Email Duplikat pada Event Pembayaran:**
   - Jika 1 sesi Midtrans `expire` untuk 3 cabang sekaligus, jangan mengirim 3 email `payment_failed` terpisah ke customer. Event level pembayaran (`payment_failed`) perlu dikonsolidasi per `order_group`, sedangkan event fulfillment (`pickup_ready`, `delivery_in_transit`, `delivery_delivered`) tetap per cabang (`orders.id`).
6. **Latency & Batas Cabang per Checkout:**
   - Setiap cabang menambah 1 round-trip live stock check, 1 quote Jubelio Shipment, dan 2 request create+verify SO Jubelio. Dengan scheduler default (`maxConcurrent = 10`, `maxRequestsPerMinute = 450`), 3–5 cabang masih sangat wajar, namun pembatasan maksimum cabang per checkout (mis. opsional atau tetap terbuka) perlu dipertimbangkan.

---

## 7. Keputusan Hasil Sesi `/grill-with-docs` (2026-12-07)

Seluruh frontier keputusan telah diselesaikan dalam 2 putaran (belum merupakan approval spec atau izin implementasi):

| # | Topik | Keputusan Disepakati |
|---|---|---|
| D1 | **Arsitektur Parent-Child** | Wrapper **Order Group** (`order_group`) di atas tabel `orders` (**Branch Order**). Semua checkout baru (1 cabang maupun multi-cabang) masuk lewat 1 jalur `order_group`; order lama tetap kompatibel via `order_group_id IS NULL`. |
| D2 | **Integrasi Jubelio** | $N$ cabang = $N$ transaksi Jubelio 1:1:1 independen (SO → Invoice → Payment per Branch Order). |
| D3 | **Fulfillment per cabang** | Customer boleh memilih metode fulfillment **per cabang** dalam 1 checkout (mis. Cabang A = *Pickup* + jadwal, Cabang B = *Delivery* + kurir). |
| D4 | **Alamat pengiriman** | Jika >1 cabang memilih *Delivery* dalam 1 checkout, seluruhnya menggunakan **1 alamat tujuan yang sama**; kurir/layanan dipilih independen per cabang. |
| D5 | **Kupon / Promo lintas cabang** | Berlaku gabungan di level `order_group` (maks 1 `Redemption` / 1 kuota): `minSubtotal` dicek dari total gabungan; diskon barang & subsidi ongkir dialokasikan proporsional ke tiap item/cabang (`SUM(Branch Order.total) === Order Group.grandTotal === Midtrans gross_amount`). Pada campuran Pickup + Delivery, cabang Pickup memiliki ongkir 0 sehingga subsidi ongkir otomatis teralokasi hanya ke cabang Delivery. |
| D6 | **Pembatalan & Refund berbayar** | Tetap **manual eksternal** di Fase 5 (tidak ada tombol cancel order berbayar maupun automated Midtrans partial refund). Setiap Branch Order menyimpan `total` bersih sebagai dasar audit & nominal refund manual. |
| D7 | **Tampilan Customer (`/account`)** | Riwayat menampilkan 1 kartu per `Order Group`, dan saat diklik membuka **1 halaman detail transaksi gabungan** (1 ringkasan pembayaran/invoice + rincian item, status, resi/tracking, atau kode pickup dikelompokkan per cabang). |
| D8 | **Tampilan Admin & Finance Jubelio** | Admin cabang (`own_branch`) tidak berubah (tetap per `Branch Order`). List Admin Pusat (`all_branches`) tetap per `Branch Order`, namun di halaman detail order menampilkan **badge & daftar cabang lain** dalam `Order Group` yang sama. Format `note` Jubelio Payment tetap `SO_PAYMENT:<orderId>:<uuid>` (korelasi 1 Midtrans ↔ $N$ Payment Jubelio melalui DB/Admin). |
| D9 | **Batas cabang & validasi `/cart`** | **Tanpa batas keras** jumlah cabang per checkout (dieksekusi paralel via `JubelioRequestScheduler`). Bila 1 cabang nonaktif atau stok berubah saat klik Checkout di `/cart`, tahan di `/cart` dengan ringkasan penyesuaian per cabang agar customer konfirmasi ulang sebelum masuk `/checkout`. |

### Di luar scope (Non-goals Fase 5)
- **Auto-routing cabang otomatis** (optimasi pemilihan cabang berdasarkan stok/jarak/ongkir).
- **Automated partial refund API Midtrans**, tombol cancel order berbayar, dan restore kuota diskon pasca-refund.
- **Refactor tabel `orders` menjadi Master + `sub_orders` baru**.
- **Penggabungan multi-invoice Jubelio ke dalam 1 `POST /sales/payments/`**.
- **Multi-alamat tujuan** dalam 1 checkout yang sama.
- **Halaman/tab khusus "Transaksi Gabungan" terpisah** di Admin Pusat.

### Ketidakpastian tersisa
- Verifikasi detail batas teknis `item_details` Midtrans Snap untuk checkout dengan banyak cabang/item (dicek via Context7/dokumen Midtrans sebelum menulis blueprint teknis di tahap spec).

---

## 8. Rekomendasi Jalur Berikutnya

- **Rekomendasi:** Konfirmasi rangkuman keputusan di §7 sebagai dasar penyusunan **spesifikasi formal (`to-spec`)** lengkap dengan technical blueprint & UX blueprint.
- **Opsional (ADR):** Karena keputusan mempertahankan `orders` sebagai Branch Order di bawah wrapper `order_group` (ditambah pola 1:1:1 Jubelio) bersifat *hard to reverse* dan bisa mengejutkan pembaca baru tanpa konteks, disarankan mencatat 1 ADR singkat di `docs/adr/0002-order-group-wrapper-for-multi-branch-checkout.md` bila user menyetujui.
