# 09 — Payment Recovery, Repayment Atomik Order Group, & Filter Sweep Cron

Label: ready-for-agent
Type: task
Status: resolved
Assignee: pi-t26
Blocked by: 08
Parent: [Implementation map perbaikan](map-perbaikan.md)
Spec: [Spesifikasi Fase 5.1 — Perbaikan Bug Pasca-Implementasi Checkout Multi-Cabang](../plan/perbaikan-bug-multi-cabang-spec.md)
Acceptance IDs: AC-06, AC-07, AC-08
Owner authorization: approved by user 2026-12-08 (Herdr multi-agent Pi gpt-6.1-terra high)

## Perilaku yang dibangun

Customer yang membuka detail transaksi Order Group (`GET /api/orders/[id]`) menerima `paymentRecovery` yang dibaca langsung dari `order_group` dan `order_payment_session.order_group_id` sehingga status sesi pembayaran (`ready`, `paid`, `expired`, `dispatched_unknown`, `manual_review`) selalu akurat. Permintaan repayment (`POST /api/payments/midtrans/create`) tidak pernah membuat sesi Midtrans terpisah untuk child order milik suatu Order Group, dan inisialisasi sesi untuk Order Group selalu melewati klaim CAS atomik pada `order_payment_session` (zero double-POST). Selain itu, fallback sweep cron `listDuePendingPaymentOrders` tidak pernah mengembalikan child order ID milik Order Group.

**Demo path:** Buka `GET /api/orders/<orderGroupId>` saat sesi pembayaran di `order_payment_session` berstatus `dispatched_unknown` atau `manual_review` → `paymentRecovery.state` mencerminkan state sesi grup (bukan fallback `ready` dari `orders.snapRedirectUrl`). Kirim `POST /api/payments/midtrans/create` dengan child `orderId` → diarahkan/ditangani melalui Order Group (tidak pernah membuat sesi Midtrans 1 cabang); kirim 2 request paralel untuk `orderGroupId` tanpa redirect → maksimal 1 panggilan `createCheckoutPayment` berkat klaim atomik.

## Acceptance criteria

- [x] **AC-06:** `GET /api/orders/[id]` untuk Order Group memanggil `readOwnedOrderGroupPaymentRecovery` yang membaca `order_group` + `order_payment_session.order_group_id`, sehingga state sesi di `order_payment_session` tercermin akurat pada `data.paymentRecovery` — gagal di commit awal karena route memanggil `readOwnedOrderPaymentRecovery({ orderId: firstBranch.orderId })` yang men-join `order_payment_session.order_id` (`NULL` untuk grup).
- [x] **AC-07:** `POST /api/payments/midtrans/create`:
  1. Ketika dipanggil dengan `orderId` milik child order yang memiliki `orderGroupId`, tidak mengeksekusi jalur single-order (menghindari pembuatan sesi Midtrans 1 cabang), melainkan me-resolve ke `orderGroupId` induknya (atau menolak dengan kode aman jika tidak memenuhi syarat).
  2. Inisialisasi sesi untuk `orderGroupId` ketika `redirectUrl` belum ada menggunakan klaim CAS atomik (`claimOrderGroupPaymentInitialization`) pada `order_payment_session`, sehingga request paralel tidak pernah melakukan double-POST ke Midtrans — gagal di commit awal karena `loadRepaymentOrderContext` langsung cocok ke child order dan jalur `orderGroupId` memanggil `createCheckoutPayment` tanpa klaim/lock.
- [x] **AC-08:** `listDuePendingPaymentOrders` menyertakan `isNull(orders.orderGroupId)` pada klausa `WHERE`, sehingga fallback sweep cron tidak pernah mengembalikan child order milik Order Group — gagal di commit awal karena `listDuePendingPaymentOrders` hanya memfilter `status = 'pending_payment'` dan `expiresAt < now`.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/features/payments/order-payment-repository.ts` | modify | Tambah `readOwnedOrderGroupPaymentRecovery` (`order_group` + `order_payment_session.order_group_id`), tambah `claimOrderGroupPaymentInitialization` (CAS atomik `intent → dispatched_unknown` untuk `orderGroupId`), dan sertakan `orderGroupId` pada `loadRepaymentOrderContext` agar child order tidak masuk jalur single-order. | `-repository.ts` | `apps/store/src/features/payments/initialize-order-payment-service.db.test.ts` |
| `apps/store/src/app/api/orders/[id]/route.ts` | modify | Ganti pemanggilan `readOwnedOrderPaymentRecovery({ orderId: firstBranch.orderId })` di cabang `groupRow` menjadi `readOwnedOrderGroupPaymentRecovery({ orderGroupId: groupRow.id, clientId, now })`. | `route.ts` | `apps/store/src/app/api/orders/[id]/route.test.ts` |
| `apps/store/src/app/api/payments/midtrans/create/route.ts` | modify | Resolve child `orderId` yang memiliki `orderGroupId` ke jalur Order Group, dan gunakan `claimOrderGroupPaymentInitialization` + rekaman evidence sebelum memanggil `createCheckoutPayment` untuk `orderGroupId`. | `route.ts` | `apps/store/src/app/api/payments/midtrans/create/route.test.ts` |
| `apps/store/src/features/orders/transaction-recovery-repository.ts` | modify | Tambah filter `isNull(orders.orderGroupId)` pada `listDuePendingPaymentOrders`. | `-repository.ts` | `apps/store/src/app/api/cron/sweep-reservations/route.test.ts` |

Kontrak export:
- `apps/store/src/features/payments/order-payment-repository.ts`:
  - `readOwnedOrderGroupPaymentRecovery(input: { orderGroupId: string; clientId: string; now: Date }, database?: Pick<typeof db, "select">): Promise<OrderPaymentRecoveryView | null>` — proyeksi owner-scoped status pemulihan pembayaran Order Group.
  - `claimOrderGroupPaymentInitialization(input: { orderGroupId: string; clientId: string; now: Date }, database?: OrderPaymentWriteDatabase): Promise<OrderPaymentClaim>` — CAS atomik at-most-once dispatch untuk Order Group.

## Seam dan test pertama

- **Seam publik yang diuji:** `readOwnedOrderGroupPaymentRecovery`, `claimOrderGroupPaymentInitialization`, HTTP `POST /api/payments/midtrans/create`, HTTP `GET /api/orders/[id]`, dan `listDuePendingPaymentOrders`.
- **Test RED pertama:**
  1. `apps/store/src/app/api/orders/[id]/route.test.ts` — `GET /api/orders/<groupId>` saat `order_payment_session` grup berstatus `manual_review` mengembalikan `paymentRecovery.state === "manual_review"` (bukan `"ready"`).
  2. `apps/store/src/app/api/payments/midtrans/create/route.test.ts` — `POST` dengan child `orderId` milik `orderGroupId` tidak memanggil `initializeOrderPayment` untuk child order, melainkan me-resolve ke `orderGroupId`; dan saat klaim grup mengembalikan `already_claimed`, mengembalikan `202 PAYMENT_INITIALIZATION_UNKNOWN` tanpa memanggil `createCheckoutPayment`.
  3. `apps/store/src/app/api/cron/sweep-reservations/route.test.ts` — memastikan `listDuePendingPaymentOrders` tidak menyertakan order dengan `orderGroupId != null`.
- **Prior art:** `apps/store/src/features/payments/initialize-order-payment-service.db.test.ts` dan `apps/store/src/app/api/cron/sweep-reservations/route.test.ts`.

## Batas keputusan

- Jangan memutus jalur repayment order legacy (`orderGroupId = null`).
- Jangan melanggar aturan TX-02: tidak boleh ada re-POST ke Midtrans bila `order_payment_session` sudah `dispatched_unknown`, `ready`, `paid`, `expired`, atau `manual_review`.
- Jangan mencatat token Snap, PII, atau teks error mentah provider ke dalam log.
- Rujukan otoritas: [perbaikan-bug-multi-cabang-spec.md](../plan/perbaikan-bug-multi-cabang-spec.md) §Implementation Decisions.

## Verifikasi

- L0: `npm run verify:types:store` dan `npm run lint:store`.
- L1: `npm run verify:unit:slice -- apps/store/src/app/api/orders/[id]/route.test.ts apps/store/src/app/api/payments/midtrans/create/route.test.ts apps/store/src/app/api/cron/sweep-reservations/route.test.ts` + DB test `initialize-order-payment-service.db.test.ts`.

## Batas dan handoff

- Late-paid review & promo detail admin/store ditangani di Tiket 10.
- Tidak termasuk commit, push, atau perubahan DB development.

## Deviation log

- Memperbarui mock `@/features/payments/order-payment-repository` pada test existing `apps/store/src/app/api/orders/route.test.ts` (menambah `readOwnedOrderGroupPaymentRecovery`) yang tertangkap saat full `npm run test:unit`.
- Verifikasi (2026-12-08): `verify:types:store` 0 errors; ESLint 0 errors; `orders/[id]/route.test.ts` + `payments/midtrans/create/route.test.ts` + `cron/sweep-reservations/route.test.ts` 10/10 passed; `orders/route.test.ts` 4/4 passed; `initialize-order-payment-service.db.test.ts` 8/8 passed pada disposable PostgreSQL (`marketplace_discounts_test_fase51`, dibersihkan setelah run).
