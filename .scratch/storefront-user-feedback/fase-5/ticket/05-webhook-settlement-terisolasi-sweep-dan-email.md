# 05 — Webhook Midtrans, Settlement Jubelio Terisolasi, Sweep & Email

Label: ready-for-agent
Type: task
Status: resolved
Assignee: worker-ticket-05
Blocked by: 04
Parent: [Implementation map](map.md)
Spec: [Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang](../plan/checkout-multi-cabang-spec.md)
Acceptance IDs: AC-05, AC-06, AC-09
Owner authorization: none

## Perilaku yang dibangun

Webhook Midtrans (`POST /api/webhooks/midtrans`), repayment (`POST /api/payments/midtrans/create`), dan cron `sweep-reservations` mendukung transaksi berbasis `Order Group` (sambil tetap kompatibel dengan order legacy `order_group_id IS NULL`). Saat `settlement`, `order_group` dan seluruh child `orders` berpindah ke `paid` + `processing` secara atomik (dan `discount_redemption` → `consumed`), lalu settlement Jubelio 1:1:1 berjalan secara independen untuk setiap cabang. Saat `expire`, seluruh SO Jubelio dibatalkan, hold & promo dilepas, dan customer hanya menerima maksimal 1 email `payment_failed`.

**Demo path:** Kirim webhook `settlement` untuk `orderGroupId` berisi 2 cabang → keduanya `paid`, cabang A sukses settle (`ready_for_pickup` / `processing`), sementara bila cabang B gagal settle hanya cabang B yang mendapat `fulfillmentBlockedReason`; kirim webhook/sweep `expire` → kedua SO dibatalkan, kuota promo dilepas, dan hanya 1 `order_communication_event` (`payment_failed`) terbuat untuk `orderGroupId`.

## Acceptance criteria

- [ ] `POST /api/webhooks/midtrans` me-resolve `order_id` ke `order_group.id` terlebih dahulu (fallback ke `orders.id` legacy), memverifikasi `gross_amount === orderGroup.total`, dan pada `settlement` memanggil `claimPaidOrderGroup` lalu menjalankan `settleJubelioSalesOrder(child.id)` secara terisolasi untuk tiap cabang — gagal di commit awal karena webhook hanya lookup `orders.id`.
- [ ] Jika settlement Jubelio pada 1 cabang gagal/timeout setelah Midtrans `paid`, cabang lain dalam `Order Group` yang sama tetap selesai settlement (`ready_for_pickup`/`processing`) dan hanya cabang bermasalah yang diberi `fulfillmentBlockedReason` — gagal di commit awal karena belum ada orkestrasi multi-cabang di webhook/settlement.
- [ ] Pada `expire` (webhook maupun `sweep-reservations`), `claimAndFailOrderGroup` menandai `order_group` gagal bayar, menjalankan `failOrderWithEvidence` untuk setiap child `orders` (cancel SO + lepas hold), melepas `discount_redemption`, dan mencatat tepat **1** event/email `payment_failed` untuk `orderGroupId` — gagal di commit awal karena `fail-order-service` memproduksi 1 event per `orderId`.
- [ ] `POST /api/payments/midtrans/create` dan `POST /api/cron/sweep-reservations` mendukung repayment & reconcile `pending_payment` untuk `order_group` maupun order legacy (`order_group_id IS NULL`) — gagal di commit awal karena keduanya hanya membaca `orders`.
- [ ] Format `note` pada `POST /sales/payments/` Jubelio tetap `SO_PAYMENT:<orderId>:<uuid>` (tidak diubah) — terverifikasi melalui test settlement.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/lib/order-finalize.ts` | modify | Tambah `claimPaidOrderGroup`, `claimAndFailOrderGroup`, `processLateGroupSettlement` (atomik pada `order_group` + child `orders` + 1 `discount_redemption` + 1 event `payment_failed`) | `-service.ts` | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/store/src/app/api/webhooks/midtrans/route.ts` | modify | Resolve `order_id` ke `order_group` (fallback `orders` legacy) + orkestrasi `claimPaidOrderGroup` → `settleJubelioSalesOrder` per child atau `claimAndFailOrderGroup` | `route.ts` | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/store/src/app/api/payments/midtrans/create/route.ts` | modify | Dukung repayment berbasis `orderGroupId` (fallback `orderId` legacy) melalui `order_payment_session` | `route.ts` | `apps/store/src/features/payments/initialize-order-payment-service.db.test.ts` |
| `apps/store/src/app/api/cron/sweep-reservations/route.ts` | modify | Scan & reconcile `pending_payment` untuk `order_group` jatuh tempo selain legacy `orders` | `route.ts` | `apps/store/src/features/payments/reconcile-pending-payment-service.test.ts` |
| `apps/store/src/features/order-communications/send-order-emails-service.ts` | modify | Dukung pengiriman email `payment_failed` berbasis `orderGroupId` (1 email mencantumkan ringkasan transaksi gabungan) | `-service.ts` | `apps/store/src/features/order-communications/send-order-emails-service.db.test.ts` |

Kontrak export:
- `apps/store/src/lib/order-finalize.ts`: `claimPaidOrderGroup(orderGroupId, paymentAttributes?)`, `claimAndFailOrderGroup(orderGroupId, reason, midtransStatus, paymentAttributes?)`, `processLateGroupSettlement(orderGroupId, paymentAttributes?)`.

## Seam dan test pertama

- **Seam publik yang diuji:** `claimPaidOrderGroup`, `claimAndFailOrderGroup`, `reconcilePendingPayment`, dan `sendOrderEmails`.
- **Test RED pertama:** `apps/store/src/lib/order-finalize.test.ts` — `claimPaidOrderGroup` mengklaim `order_group` + 2 child `orders` secara atomik (replay kedua return `claimed: false`), dan `claimAndFailOrderGroup` menghasilkan tepat 1 event `payment_failed` untuk 2 cabang.
- **Prior art:** `apps/store/src/lib/order-finalize.test.ts`, `apps/store/src/features/payments/reconcile-pending-payment-service.test.ts`, `apps/store/src/features/order-communications/send-order-emails-service.db.test.ts`.

## Batas keputusan

- Jangan menggabungkan beberapa invoice Jubelio ke dalam 1 `POST /sales/payments/` (tetap 1:1:1 per `Branch Order`).
- Jangan mengubah format `note` Jubelio Payment (`SO_PAYMENT:<orderId>:<uuid>`).
- Jangan membangun automated Midtrans partial refund atau tombol cancel order berbayar (keputusan D6).
- Rujukan otoritas: [checkout-multi-cabang-spec.md](../plan/checkout-multi-cabang-spec.md) §4.2, §4.3, §4.5.

## Verifikasi

- L0: `npm run verify:types:store`.
- L1: `npm run verify:unit:slice -- apps/store/src/lib/order-finalize.test.ts apps/store/src/features/payments/reconcile-pending-payment-service.test.ts apps/store/src/features/payments/initialize-order-payment-service.db.test.ts apps/store/src/features/order-communications/send-order-emails-service.db.test.ts`.

## Batas dan handoff

- Seluruh tampilan hasil pembayaran, riwayat/detail customer, tampilan Admin Pusat, dan E2E final gate diserahkan ke tiket 06.

## Answer — 2026-12-07

### Ringkasan Perubahan
- **Finalisasi & Konsolidasi `Order Group` (`apps/store/src/lib/order-finalize.ts`):**
  - Menambahkan `claimPaidOrderGroup` (atomik pada `order_group` + seluruh child `orders` + `discount_redemption` → `consumed`).
  - Menambahkan `claimAndFailOrderGroup` (atomik pada `order_group` + child `orders` → `failed_payment`, pelepasan `discount_redemption` → `released`, penulisan cancel intent per child yang punya `jubelioSalesOrderId`, pencatatan tepat **1** event `payment_failed` pada `orderGroupId`, lalu dispatch `dispatchJubelioSalesCancel` per child + `projectOrderCommunications`).
  - Menambahkan `processLateGroupSettlement` untuk late settlement `Order Group` (menghormati cabang yang sudah memulai cancel vs yang masih aman disettle).
- **Webhook Midtrans (`apps/store/src/app/api/webhooks/midtrans/route.ts`):**
  - Me-resolve `order_id` terhadap `order_group.id` terlebih dahulu (fallback ke `orders.id` legacy), memverifikasi `gross_amount === orderGroup.total`, dan pada `settlement` menjalankan `claimPaidOrderGroup` lalu `settleJubelioSalesOrder(child.id)` secara terisolasi (`Promise.allSettled`) sehingga kegagalan 1 cabang tidak memblokir cabang lain; pada `expire` menjalankan `claimAndFailOrderGroup`. Format `note` Jubelio Payment (`SO_PAYMENT:<orderId>:<uuid>`) tidak diubah.
- **Repayment (`apps/store/src/app/api/payments/midtrans/create/route.ts`):**
  - Mendukung `orderGroupId` (maupun `orderId`) dengan replay `order_payment_session`/`snapRedirectUrl` atau inisialisasi Midtrans Snap memakai `buildPaymentItemDetails` lintas cabang, sambil menjaga fallback `orders` legacy.
- **Sweep Cron & Rekonsiliasi (`apps/store/src/app/api/cron/sweep-reservations/route.ts`, `apps/store/src/features/payments/reconcile-pending-payment-service.ts`):**
  - Memindai `order_group` `pending` yang melewati `expires_at` selain `orders` legacy; `reconcilePendingPayment` mendukung `orderGroupId` untuk `claimPaidOrderGroup` dan `claimAndFailOrderGroup`.
- **Order Communications & Email `payment_failed` (`packages/db/src/order-communications/order-communication-repository.ts`, `apps/store/src/features/order-communications/send-order-emails-service.ts`):**
  - Memperbaiki type error `orderId` nullable dan mendukung `orderGroupId` pada `recordOrderCommunicationEvent`, `readOrderCommunicationState`, `listProjectableOrderCommunications`, `materializeOrderCommunicationEffects`, dan `claimDueOrderEmailJobs`.
  - `sendDueOrderEmails` mengirim tepat 1 email `payment_failed` untuk `orderGroupId` dengan ringkasan seluruh item lintas cabang.
- **Catatan `ux-design`:** Pekerjaan backend-only tanpa dampak UI langsung; visual gate tidak berlaku (N/A).

### Daftar File
- `apps/store/src/lib/order-finalize.ts` (modified)
- `apps/store/src/lib/order-finalize.test.ts` (modified)
- `apps/store/src/app/api/webhooks/midtrans/route.ts` (modified)
- `apps/store/src/app/api/payments/midtrans/create/route.ts` (modified)
- `apps/store/src/app/api/cron/sweep-reservations/route.ts` (modified)
- `apps/store/src/features/payments/reconcile-pending-payment-service.ts` (modified)
- `apps/store/src/features/payments/reconcile-pending-payment-service.test.ts` (modified)
- `packages/db/src/order-communications/order-communication-repository.ts` (modified, slice sebelumnya)
- `apps/store/src/features/order-communications/send-order-emails-service.ts` (modified, slice sebelumnya)
- `apps/store/src/features/order-communications/send-order-emails-service.test.ts` (created, slice sebelumnya)
- `.scratch/storefront-user-feedback/fase-5/ticket/05-webhook-settlement-terisolasi-sweep-dan-email.md` (modified)

### Context7 Checkpoint
- `/drizzle-team/drizzle-orm-docs` — konfirmasi `inArray`, `and`, `eq`, dan `for("update")` pada transaksi Drizzle ORM.

### Hasil Verifikasi
- `npm run verify:unit:slice -- apps/store/src/lib/order-finalize.test.ts apps/store/src/features/payments/reconcile-pending-payment-service.test.ts` — **LULUS** (29/29 passed; TDD RED → GREEN).
- `npm run lint:store` — **LULUS** (0 errors, 6 warnings).
- Test DB (`initialize-order-payment-service.db.test.ts`, `send-order-emails-service.db.test.ts`) & `verify:types:store` — **Pending** final integration gate bersama Tiket 04.

### Final DB & Integration Gate (2026-12-08)
- `npm run db:reset` + `drizzle-kit push --force` + `npm run db:seed`: **PASS** (schema `order_group` & seeder FK-safe terverifikasi).
- Non-disposable DB tests (`discount-redemption-schema`, `discount-availability`, `discount-reservation`, `discount-lifecycle-flow`, `jubelio-sales-versioned`): **5/5 files, 58/58 PASS**.
- Disposable DB tests (`marketplace_discounts_test_final`, dibersihkan setelah run): **7/7 Fase 5 files PASS** (`checkout-attempt-repository.db.test.ts` 39/39 PASS setelah fix `targetWhere: isNull(reservedOrderId)` di `jubelio-sales-operations.ts`, `initialize-order-payment-service.db.test.ts`, `send-order-emails-service.db.test.ts`, `discount-schema.db.test.ts`, `discount-grants.db.test.ts`, `checkout-admission.db.test.ts`, `checkout-attempt-review-repository.db.test.ts`).
- `verify:types:store` **0 errors**, `verify:types:admin` **0 errors**, `lint:store` **0 errors**, `lint:admin` **0 errors**, `verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` **7/7 PASS** (termasuk cek bebas horizontal overflow desktop `1280x800` & mobile `375x812`).
