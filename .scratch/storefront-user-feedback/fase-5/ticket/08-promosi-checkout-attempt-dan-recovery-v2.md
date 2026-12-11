# 08 — Promosi Checkout Attempt v2 (Hapus Triple-Insert Payment Session) & Recovery Cron

Label: ready-for-agent
Type: task
Status: resolved
Assignee: pi-t25
Blocked by: none
Parent: [Implementation map perbaikan](map-perbaikan.md)
Spec: [Spesifikasi Fase 5.1 — Perbaikan Bug Pasca-Implementasi Checkout Multi-Cabang](../plan/perbaikan-bug-multi-cabang-spec.md)
Acceptance IDs: AC-04, AC-05
Owner authorization: approved by user 2026-12-08 (Herdr multi-agent Pi gpt-6.1-terra high)

## Perilaku yang dibangun

Checkout v1 (baik single-branch maupun multi-branch yang menggunakan `snapshot.version === 2` / `lifecycleVersion === 3`) dapat dipromosikan ke PostgreSQL menjadi `order_group`, child `orders`, dan tepat satu `order_payment_session` tanpa gagal `23505` unique constraint violation. Selain itu, cron recovery (`recoverCheckoutAttempts`) dapat melanjutkan dispatch Sales Order Jubelio yang masih berstatus `intent` (never-sent) untuk attempt v2 per cabang dengan `reservedOrderId` yang tepat dan hold accounting v2.

**Demo path:** Jalankan promosi checkout attempt v2 (1 cabang dan 2 cabang) terhadap database PostgreSQL nyata → transaksi commit bersih, tepat 1 baris `order_payment_session` tercipta untuk `order_group_id`, seluruh child `orders` dan `order_item` tercipta, dan status attempt menjadi `promoted`. Jalankan `recoverCheckoutAttempts` pada attempt v2 dengan 2 SO `intent` never-sent → kedua operasi di-dispatch per `reservedOrderId` dan hold dicatat lewat `accountConfirmedAttemptBranchCreateHold`.

## Acceptance criteria

- [x] **AC-04:** `promoteCheckoutAttempt` untuk `snapshot.version === 2` (1 cabang maupun ≥2 cabang) menyisipkan tepat **1** baris `order_payment_session` (dengan `orderGroupId = attempt.reservedOrderId` dan `providerReference = attempt.reservedOrderId`) dan sukses commit pada database PostgreSQL nyata tanpa `23505` — gagal di commit awal karena `promoteCheckoutAttempt` memiliki 3 statement `tx.insert(orderPaymentSessions)` identik pada baris 860, 904, dan 931.
- [x] **AC-05:** `recoverCheckoutAttempts` untuk attempt `snapshot.version === 2` yang memiliki operasi `create` berstatus `intent` (never-sent) men-dispatch masing-masing operasi berdasarkan `op.id` / `(checkoutAttemptId, reservedOrderId)` dan mencatat hold cabang via `accountConfirmedAttemptBranchCreateHold` tanpa error — gagal di commit awal karena `dispatchNeverSentCreate` memanggil `dispatchJubelioSalesCreate` tanpa `reservedOrderId` lalu memanggil `accountConfirmedAttemptCreateHold` yang menolak `snapshot.version !== 1`.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/features/checkout/checkout-attempt-repository.ts` | modify | Hapus 2 duplikasi `tx.insert(orderPaymentSessions)` di blok `attempt.snapshot.version === 2` dalam `promoteCheckoutAttempt` sehingga tersisa tepat 1 insert setelah `insert(orderGroups)`. | `-repository.ts` | `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` |
| `apps/store/src/features/checkout/recover-checkout-service.ts` | modify | Perbaiki jalur recovery never-sent SO untuk `snapshot.version === 2` agar mengklaim & men-dispatch per operasi `jubelioSalesOperations` (`reservedOrderId`) menggunakan `claimJubelioSalesOperationForDispatch`, `gateway.createSalesOrder`, `markJubelioSalesOperationConfirmed` / `RejectedAfterClaim` / `ManualReview`, dan `accountConfirmedAttemptBranchCreateHold`. | `-service.ts` | `apps/store/src/features/checkout/recover-checkout-service.test.ts` |

Kontrak export:
- Tidak ada perubahan signature export pada `promoteCheckoutAttempt` maupun `recoverCheckoutAttempts` (hanya perbaikan perilaku internal agar sesuai invariant DB & kontrak v2).

## Seam dan test pertama

- **Seam publik yang diuji:** `promoteCheckoutAttempt` (terhadap PostgreSQL nyata dengan unique constraint `order_payment_session_order_group_unique` & `order_payment_session_reference_unique`) dan `recoverCheckoutAttempts` (unit test dengan mock gateway/scheduler).
- **Test RED pertama:**
  1. `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` — test promosi attempt `snapshot.version === 2` (single-branch & multi-branch) ke PostgreSQL nyata memverifikasi `state === "promoted"`, `orderGroups` + `orders` terbuat, dan jumlah baris `order_payment_session` untuk `orderGroupId` tepat `1`.
  2. `apps/store/src/features/checkout/recover-checkout-service.test.ts` — test `recoverCheckoutAttempts` pada attempt `snapshot.version === 2` dengan 2 cabang berstatus `intent` memverifikasi keduanya di-dispatch dengan `createRequest` cabang masing-masing dan hold accounting cabang dipanggil (bukan `accountConfirmedAttemptCreateHold`).
- **Prior art:** `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` dan `apps/store/src/features/checkout/checkout-attempt.test.ts`.

## Batas keputusan

- Jangan mengubah unique index `order_payment_session_order_group_unique` atau `order_payment_session_reference_unique` di skema DB.
- Jangan men-dispatch ulang operasi yang sudah berstatus `dispatched_unknown` / `confirmed` / `manual_review` / `rejected` (tetap patuh invariant at-most-once POST).
- Jangan menghapus jalur `snapshot.version === 1` untuk kompatibilitas attempt lama.
- Rujukan otoritas: [perbaikan-bug-multi-cabang-spec.md](../plan/perbaikan-bug-multi-cabang-spec.md) §Implementation Decisions.

## Verifikasi

- L0: `npm run verify:types:store` dan `npm run lint:store`.
- L1:
  - `npm run verify:unit:slice -- apps/store/src/features/checkout/recover-checkout-service.test.ts apps/store/src/features/checkout/checkout-attempt.test.ts`
  - DB test PostgreSQL nyata untuk `apps/store/src/features/checkout/checkout-attempt-repository.db.test.ts` (mengikuti pola disposable DB atau DB test repo yang aman tanpa merusak DB dev user).

## Batas dan handoff

- Pembayaran ulang (`POST /api/payments/midtrans/create`), payment recovery di `GET /api/orders/[id]`, dan sweep fallback diserahkan ke Tiket 09.
- Late-paid review & promo detail order diserahkan ke Tiket 10.
- Tidak termasuk commit, push, atau perubahan DB development.

## Deviation log

- Tidak ada deviasi.
- Verifikasi (2026-12-08): `verify:types:store` 0 errors; ESLint 0 errors; `recover-checkout-service.test.ts` + `checkout-attempt.test.ts` 21/21 passed; `checkout-attempt-repository.db.test.ts` 41/41 passed pada disposable PostgreSQL (`marketplace_discounts_test_fase51`, dibersihkan setelah run).
