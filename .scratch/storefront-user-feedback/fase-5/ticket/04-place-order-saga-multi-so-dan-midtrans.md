# 04 — Place Order Saga Multi-SO Jubelio & 1× Midtrans Snap

Label: ready-for-agent
Type: task
Status: resolved
Assignee: none
Blocked by: 01, 03
Parent: [Implementation map](map.md)
Spec: [Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang](../plan/checkout-multi-cabang-spec.md)
Acceptance IDs: AC-04, AC-09
Owner authorization: none

## Perilaku yang dibangun

Saat customer menekan `Bayar Sekarang` di `/checkout` (baik untuk 1 cabang maupun lintas cabang), `POST /api/checkout/place-order` menjalankan Saga multi-cabang secara durable: menahan stok lokal & promo (`checkout_attempt` snapshot v2), membuat $N$ Sales Order Jubelio terpisah (1 per cabang), menjalankan compensating cancel bila ada cabang yang ditolak (`rejected`) sebelum sesi Midtrans dibuat, membuat tepat 1 sesi Midtrans Snap (`order_id = orderGroupId`, `gross_amount = SUM(child.total)`), lalu mempromosikan 1 `order_group` + $N$ `orders` + `order_item` + 1 `order_payment_session` + 1 `discount_redemption` + `order_discount_allocation` secara atomik.

**Demo path:** Klik `Bayar Sekarang` pada checkout 2 cabang (Pickup + Delivery) dengan mock provider → 2 SO Jubelio `confirmed` → 1 sesi Midtrans Snap terbuat dengan `order_id = orderGroupId` & `gross_amount === total gabungan` → DB mencatat 1 `order_group` + 2 `orders` dengan `order_group_id` yang sama; skenario cabang ke-2 `rejected` otomatis membatalkan SO cabang ke-1 dan mengembalikan error tanpa membuat sesi Midtrans.

## Acceptance criteria

- [ ] `POST /api/checkout/place-order` menerima payload multi-cabang (`branches[]` + `addressId?`), memvalidasi `reviewToken` gabungan, stok live per cabang, dan quote per cabang — gagal di commit awal karena `place-checkout-service.ts` menolak `branchIds.size > 1`.
- [ ] `placeCheckout` membuat $N$ operasi `jubelio_sales_operation` (`type = 'create'`, masing-masing dengan `reservedOrderId` unik) melalui `JubelioRequestScheduler` dan hanya memanggil `initializePayment` (Midtrans Snap) bila seluruh $N$ SO `confirmed` — gagal di commit awal karena `place-order-service.ts` hanya men-dispatch 1 SO.
- [ ] Bila ≥1 cabang `rejected` saat create SO, `placeCheckout` & `recoverCheckoutAttempts` men-dispatch compensating `POST /sales/orders/cancel/` untuk seluruh cabang yang sudah `confirmed`, melepas hold lokal & promo, menandai attempt `rejected` (atau `manual_review` bila cancel gagal/ambigu), dan tidak pernah membuat sesi Midtrans — gagal di commit awal karena kompensasi multi-SO belum ada.
- [ ] `promoteCheckoutAttempt` membuat 1 `order_group`, $N$ `orders` (dengan `order_group_id`), `order_item`, 1 `order_payment_session` (`orderGroupId`), 1 `discount_redemption` (`orderGroupId`), dan `order_discount_allocation` secara atomik; semua checkout baru 1 cabang juga melalui jalur `order_group` — gagal di commit awal karena promotion hanya menulis 1 row `orders` tanpa `order_group`.
- [ ] `buildPaymentItemDetails` menyusun `item_details` unik lintas cabang sehingga `SUM(price * quantity) === orderGroup.total` — gagal di commit awal karena `id` memakai `variantId` yang bisa duplikat antar cabang.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/features/checkout/place-order-input.ts` | modify | Schema Zod input multi-cabang (`branches[]`, `addressId?`, kontak tunggal, `promoSelection`, `reviewToken`, `requestKey`) | `-service.ts` / Input | `apps/store/src/features/checkout/place-order-input.test.ts` |
| `apps/store/src/lib/payment-item-details.ts` | modify | Pastikan `item_details` unik lintas cabang & invariant total gabungan terjaga | Pure Helper | `apps/store/src/lib/payment-item-details.test.ts` |
| `apps/store/src/features/checkout/place-checkout-service.ts` | modify | Validasi semua cabang, live stock & quote per cabang, `calculateMultiBranchPricing`, verifikasi `reviewToken`, bangun snapshot v2 | `-service.ts` | `apps/store/src/features/checkout/place-checkout-service.test.ts` |
| `apps/store/src/features/checkout/place-order-service.ts` | modify | Orkestrasi Saga create $N$ SO → compensating cancel bila ada `rejected` → 1 Midtrans Snap → promote | `-service.ts` | `apps/store/src/features/checkout/checkout-attempt.test.ts` |
| `apps/store/src/features/checkout/checkout-attempt-repository.ts` | modify | Reserve, claim payment (`orderGroupId`), dan promote atomik 1 `order_group` + $N$ `orders` + `order_payment_session` + `discount_redemption` | `-repository.ts` | `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` |
| `apps/store/src/features/checkout/recover-checkout-service.ts` | modify | Recovery & compensating cancel multi-SO untuk `checkout_attempt` snapshot v2 (tetap kompatibel dengan v1) | `-service.ts` | `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` |

Kontrak export:
- `placeCheckout` & `replayCheckoutAttempt`: tetap mengembalikan `PlaceCheckoutResult` dengan `orderId` berisi `orderGroupId` (identitas transaksi customer) pada `state === "promoted"`.

## Seam dan test pertama

- **Seam publik yang diuji:** `placeCheckout`, `replayCheckoutAttempt`, `recoverCheckoutAttempts`, dan `checkout-attempt-repository`.
- **Test RED pertama:** `apps/store/src/features/checkout/checkout-attempt.test.ts` — (1) 2 cabang `confirmed` → 1 panggilan `initializePayment` dengan `grossAmount === total gabungan` → `promoted`; (2) cabang 1 `confirmed` + cabang 2 `rejected` → `cancelSalesOrder` dipanggil untuk cabang 1 + 0 panggilan `initializePayment` → `rejected`.
- **Prior art:** `apps/store/src/features/checkout/checkout-attempt.test.ts`, `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts`.

## Batas keputusan

- Jangan membuat sesi Midtrans Snap sebelum seluruh $N$ SO Jubelio berstatus `confirmed`.
- Jangan melakukan re-POST buta saat SO berstatus `dispatched_unknown` (masuk `manual_review`).
- Jangan memisahkan jalur checkout baru 1 cabang dari `order_group` (keputusan D1).
- Rujukan otoritas: [checkout-multi-cabang-spec.md](../plan/checkout-multi-cabang-spec.md) §4.2, §4.3.

## Verifikasi

- L0: `npm run verify:types:store`.
- L1: `npm run verify:unit:slice -- apps/store/src/features/checkout/place-order-input.test.ts apps/store/src/lib/payment-item-details.test.ts apps/store/src/features/checkout/place-checkout-service.test.ts apps/store/src/features/checkout/checkout-attempt.test.ts apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts`.
- Cek `Context7` untuk batas `item_details` Midtrans Snap sebelum finalisasi `payment-item-details.ts`.

## Batas dan handoff

- Webhook `settlement`/`expire`, settlement Jubelio pasca-paid, repayment, dan sweep cron diserahkan ke tiket 05.

## Answer — Worker Agent (2026-12-07)

### Ringkasan Perubahan
1. **Input Schema Multi-Cabang (`apps/store/src/features/checkout/place-order-input.ts` & `place-order-input.test.ts`):**
   - Menambahkan `multiBranchPlaceOrderItemSchema`, `multiBranchPlaceOrderSchema`, `MultiBranchPlaceOrderData`, dan `isMultiBranchPlaceOrderData`.
   - `parsePlaceOrderBody` mendeteksi payload `branches[]` secara strict (validasi `addressId` bila ada Delivery, unik `branchId`, unik `selectedItemIds` maks 50).
2. **Place Checkout Orchestration (`apps/store/src/features/checkout/place-checkout-service.ts`):**
   - Menambahkan `placeMultiBranchCheckoutOrder` yang memvalidasi seluruh cabang, stok live per cabang (`verifyAndAdjustCheckoutStock`), quote per cabang Delivery, `calculateMultiBranchPricing`, 1 slot promo gabungan, `buildMultiBranchCheckoutReviewContextFingerprint`, dan `verifyCheckoutReviewToken`.
   - Seluruh checkout baru `contractVersion === 1` (baik 1 cabang maupun multi-cabang) masuk jalur `order_group` (`lifecycleVersion: 3`, `snapshot.version: 2`, Keputusan D1 & AC-09); jalur legacy `contractVersion === 0` tetap ke `placeOrderLegacy`.
3. **Saga Multi-SO & Kompensasi (`apps/store/src/features/checkout/place-order-service.ts` & `checkout-attempt.test.ts`):**
   - Menambahkan `continueMultiBranchPlacement` & `compensateConfirmedBranchSalesOrders` menggunakan `getSharedJubelioRequestScheduler` (`maxConcurrent: 10`, `maxRequestsPerMinute: 450`).
   - `initializePayment` (Midtrans Snap) hanya dipanggil jika seluruh $N$ SO `confirmed`, memakai `buildPaymentItemDetails` dengan `branchId` unik per cabang dan `grossAmount === group.total`.
   - Bila ≥1 cabang `rejected`, sistem men-dispatch `cancelSalesOrder` untuk seluruh cabang yang sempat `confirmed`, melepas hold & promo (`finalizeRejectedCheckoutAttempt`), dan tidak pernah memanggil `initializePayment`. Outcome `dispatched_unknown` / `manual_review` tidak pernah di-re-POST buta.
4. **Repository, Recovery & Payment Session (`checkout-attempt.ts`, `checkout-attempt-repository.ts`, `recover-checkout-service.ts`, `order-payment-repository.ts`):**
   - Mendukung `ReserveCheckoutAttemptInput` v3 (`snapshot.version === 2`, `stockObservedAtByBranch`), `accountConfirmedAttemptBranchCreateHold`, `claimCheckoutPayment` multi-SO, `finalizeRejectedCheckoutAttempt`, `accountConfirmedAttemptCancelHold`, `finalizeExpiredCheckoutAttempt`, dan `promoteCheckoutAttempt` atomik (1 `order_group` + $N$ `orders` + `order_item` + 1 `order_payment_session` `orderGroupId` + 1 `discount_redemption` `orderGroupId` + `order_discount_allocation`).
   - Memperbarui `recover-checkout-service.ts` untuk snapshot v2 dan `order-payment-repository.ts` untuk `orderId` nullable / `orderGroupId`.

### Daftar File
- `apps/store/src/features/checkout/place-order-input.ts` (modify)
- `apps/store/src/features/checkout/place-order-input.test.ts` (modify)
- `apps/store/src/features/checkout/place-checkout-service.ts` (modify)
- `apps/store/src/features/checkout/checkout-attempt.ts` (modify)
- `apps/store/src/features/checkout/checkout-attempt-repository.ts` (modify)
- `apps/store/src/features/checkout/recover-checkout-service.ts` (modify)
- `apps/store/src/features/checkout/place-order-service.ts` (modify)
- `apps/store/src/features/checkout/checkout-attempt.test.ts` (modify)
- `apps/store/src/features/payments/order-payment-repository.ts` (modify)

### Context7 Checkpoint & UX Gate
- **Context7 checkpoint:** Tidak ada API library eksternal baru yang ditambahkan (`drizzle-orm` sudah terverifikasi di Tiket 01; `payment-item-details.ts` dikerjakan oleh Worker `t20`).
- **UX Gate (`ux-design`):** `N/A` — tiket ini adalah implementasi backend Saga & persistence tanpa perubahan UI.

### Hasil Verifikasi
- **L1 (`npm run verify:unit:slice -- apps/store/src/features/checkout/place-order-input.test.ts apps/store/src/features/checkout/place-checkout-service.test.ts apps/store/src/features/checkout/checkout-attempt.test.ts`):** **PASS** (3 test files, 47 tests passed).
- **L0 (`npm run verify:types:store`):** **PASS** (0 errors di seluruh `apps/store` dan `packages/db/src/order-communications`).
- **Lint (`npm run lint:store`):** **PASS** (0 errors, 5 pre-existing warnings).
- **Belum dijalankan (sesuai batas tiket):** DB integration test (`checkout-attempt-repository.db.test.ts`), `db:push`, dan E2E (tiket 06).

### Final DB & Integration Gate (2026-12-08)
- `npm run db:reset` + `drizzle-kit push --force` + `npm run db:seed`: **PASS** (schema `order_group` & seeder FK-safe terverifikasi).
- Non-disposable DB tests (`discount-redemption-schema`, `discount-availability`, `discount-reservation`, `discount-lifecycle-flow`, `jubelio-sales-versioned`): **5/5 files, 58/58 PASS**.
- Disposable DB tests (`marketplace_discounts_test_final`, dibersihkan setelah run): **7/7 Fase 5 files PASS** (`checkout-attempt-repository.db.test.ts` 39/39 PASS setelah fix `targetWhere: isNull(reservedOrderId)` di `jubelio-sales-operations.ts`, `initialize-order-payment-service.db.test.ts`, `send-order-emails-service.db.test.ts`, `discount-schema.db.test.ts`, `discount-grants.db.test.ts`, `checkout-admission.db.test.ts`, `checkout-attempt-review-repository.db.test.ts`).
- `verify:types:store` **0 errors**, `verify:types:admin` **0 errors**, `lint:store` **0 errors**, `lint:admin` **0 errors**, `verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` **7/7 PASS** (termasuk cek bebas horizontal overflow desktop `1280x800` & mobile `375x812`).
