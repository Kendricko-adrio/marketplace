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

## 5. Potensi Edge Cases Kritis (Jika Memilih Opsi A)

1. **Partial Failure saat Create Sales Order Jubelio (Kompensasi Saga):**
   - Di alur v2 (`place-order-service.ts`), SO Jubelio dibuat *sebelum* Midtrans Snap.
   - Jika checkout melibatkan cabang A, B, C lalu SO A & B `confirmed` tetapi SO C `rejected` (stok habis) atau `dispatched_unknown` (timeout): sistem **wajib membatalkan SO A & B** (compensating cancel) dan **tidak** membuat sesi Midtrans. Jika cancel gagal/ambigu, masuk `manual_review`.
   - `checkout_attempt` perlu diperluas agar dapat menampung daftar child drafts & status SO per cabang (mis. snapshot v2 atau tabel `checkout_attempt_branch`).
2. **Partial Failure saat Settlement Jubelio setelah Midtrans Paid:**
   - Customer sudah membayar lunas 1× di Midtrans. Saat `settleJubelioSalesOrder` berjalan untuk A, B, C, jika cabang C gagal/timeout, **cabang A & B tetap harus lanjut** ke `ready_for_pickup` / `processing`; hanya cabang C yang diberi `fulfillmentBlockedReason` untuk retry sweep cron / review admin.
3. **Promo / Kupon Lintas Cabang & Subsidi Ongkir:**
   - `discount_redemption` saat ini unique per `orderId` dengan FK ke `orders(id, userId)`. Untuk multi-cabang, redemption perlu bisa dimiliki oleh `order_group` (dan `checkout_attempt`), sementara `order_discount_allocation` tetap menunjuk `(orderId, orderItemId)` di masing-masing child `orders`.
   - Khusus kupon **subsidi ongkir** (`kind = 'shipping'`): perlu aturan jelas apakah cap subsidi berlaku atas *total ongkir gabungan* (dibagi proporsional ke tiap cabang) atau hanya berlaku untuk 1 cabang.
   - Pembulatan Rupiah utuh (integer IDR): pastikan `SUM(childOrders.total) === orderGroup.grandTotal === Midtrans gross_amount` (zero drift).
4. **Campuran Fulfillment Method (Pickup + Delivery) dalam 1 Checkout:**
   - Jika diizinkan (Cabang A *Pickup*, Cabang B *Delivery*), UI checkout harus menampung jadwal pickup per cabang sekaligus alamat & kurir pengiriman. Jika dibatasi (semua *Delivery* atau semua *Pickup*), alur UI dan validasi jauh lebih sederhana.
5. **Notifikasi & Email Duplikat pada Event Pembayaran:**
   - Jika 1 sesi Midtrans `expire` untuk 3 cabang sekaligus, jangan mengirim 3 email `payment_failed` terpisah ke customer. Event level pembayaran (`payment_failed`) perlu dikonsolidasi per `order_group`, sedangkan event fulfillment (`pickup_ready`, `delivery_in_transit`, `delivery_delivered`) tetap per cabang (`orders.id`).
6. **Latency & Batas Cabang per Checkout:**
   - Setiap cabang menambah 1 round-trip live stock check, 1 quote Jubelio Shipment, dan 1 `POST /sales/orders/`. Eksekusi paralel (dengan scheduler Jubelio existing) dan/atau batas wajar jumlah cabang per checkout perlu dipertimbangkan.

---

## 6. Klasifikasi Open Items (Transisi Research → Alignment)

### A. Fakta belum diketahui
- **Tidak ada** blocker fakta codebase untuk keputusan arsitektur tingkat tinggi saat ini. *(Catatan: jika nantinya memilih Opsi A dan masuk tahap spec, perlu verifikasi detail batas payload/item count Midtrans Snap serta kuota rate-limit paralel Jubelio Sales Order API.)*

### B. Keputusan user diperlukan
1. **Arah fitur (Keputusan Utama):**
   - **Opsi A (Direkomendasikan bila multi-cabang wajib):** Multi-branch split checkout dengan pola **Wrapper `order_group` di atas `orders`** (1× bayar Midtrans, minim perubahan ke Admin/Jubelio/Shipment/Analytics).
   - **Opsi C (Paling ringan):** Tetap 1 cabang per transaksi, tetapi perbaiki UX keranjang (tombol *"Checkout Cabang Ini"* per grup cabang).
2. *(Jika memilih Opsi A)* **Kombinasi metode fulfillment dalam 1 checkout multi-cabang:**
   - Apakah boleh campur (*Pickup* di Cabang A + *Delivery* di Cabang B), atau harus seragam (semua *Delivery* / semua *Pickup*), atau multi-cabang khusus *Delivery* saja?
3. *(Jika memilih Opsi A)* **Aturan kupon subsidi ongkir pada multi-cabang:**
   - Apakah cap subsidi ongkir berlaku untuk *total ongkir gabungan* (dialokasikan proporsional ke tiap cabang), atau hanya berlaku jika 1 cabang / dihitung per cabang?
4. *(Jika memilih Opsi A)* **Cakupan pembatalan & refund di Fase 5:**
   - Konfirmasi apakah pembatalan order berbayar & refund tetap **manual eksternal** (tidak membangun automated Midtrans partial refund di Fase 5) agar menghindari overengineering.

### C. Di luar scope (Non-goals Fase 5)
- **Auto-routing cabang otomatis** (optimasi pemilihan cabang berdasarkan stok/jarak/ongkir saat add-to-cart/checkout).
- **Automated partial refund API Midtrans** dan ledger restore kuota diskon pasca-refund.
- **Refactor tabel `orders` menjadi Master + `sub_orders` baru** (Opsi B).

---

## 7. Rekomendasi Jalur Berikutnya

- **Rekomendasi:** **Klarifikasi langsung** (4 keputusan di §6B di atas) atau **`grill-with-docs`** bila Anda ingin memperdalam detail edge case (terutama aturan promo lintas cabang, UX checkout multi-cabang, dan tampilan riwayat/invoice customer) sebelum menyusun spesifikasi formal (`to-spec`).
- **Alasan:** Keputusan utamanya sedikit namun berdampak arsitektural besar (Opsi A vs Opsi C). Begitu arah utama dan 3 batasan ruang lingkup (fulfillment campuran, subsidi ongkir, non-goal refund otomatis) disepakati, kita bisa langsung lanjut ke alignment dan penyusunan spec + blueprint teknis/UX tanpa perlu `wayfinder` lintas sesi.
