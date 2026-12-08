# Order Flow (End-to-End)

> **Fase 5 — Checkout Lintas Cabang / Multi-Cabang (`order_group`).** Seluruh
> checkout baru (baik 1 cabang maupun lintas cabang) kini memakai wrapper
> **`order_group`** di atas tabel `orders` (**Branch Order**), sementara order
> historis lama (`order_group_id IS NULL`) tetap terbaca dan diproses tanpa
> regresi. Lihat bagian [Arsitektur Multi-Cabang (`order_group`)](#arsitektur-multi-cabang-order_group)
> di bawah untuk rincian alur Fase 5.

> **Sales-Order cutover (2026-09-24):** checkout, the settlement pipeline and
> the sweep now run the Jubelio **Sales-Order** lifecycle (see
> [`jubelio-sales-orders.md`](jubelio-sales-orders.md)). The differences vs
> the original text: the paid claim (`pending_payment` → `processing`/`paid`)
> no longer touches stock and no longer grants pickup; `ready_for_pickup` +
> pickup code are granted only by `fulfillPaidOrder` AFTER the Sales-Order
> settlement (invoice → payment) is verified. A paid order whose settlement
> is ambiguous stays `processing`/`paid` with `fulfillmentBlockedReason` set
> and never exposes a pickup code.

> **Kontrak uang berversi (gate `discounts.contractVersion`).** Pada gate `1`,
> order baru menyimpan snapshot uang berversi (`pricing1/engine1/provider2`);
> repayment, detail order dan settlement membaca snapshot itu lewat decoder
> strict, bukan kolom/config terbaru, dan versi yang tidak dikenal fail closed.
> Service fee kontrak baru selalu `0` dan tidak ditagih sebagai baris charge.
> Alur di bawah yang menyebut baris `SERVICE_FEE` atau formula PPN atas
> barang+ongkir adalah **LEGACY gate `0`**. Detail:
> [versioned-checkout-pricing.md](versioned-checkout-pricing.md).

## Purpose

End-to-end lifecycle of a customer order: checkout → Midtrans Snap payment →
webhook finalization → pickup → completion, plus the failure path and the
sweep-cron interplay. Companion docs: **`docs/features/stock-reservation.md`** (the
reservation model), **`docs/features/notifications.md`** (the `order_paid` admin
notification), **`docs/api-reference.md`** (endpoint contracts).

## State machine

`orders.status` (schema: `packages/db/src/schema/orders.ts`):

```
pending_payment ──(settlement webhook / sweep re-verify)──▶ processing ──▶ ready_for_pickup ──(admin verify-pickup)──▶ completed
      │
      └──(expire webhook / sweep)──▶ failed_payment   (terminal)
```

| From | To | Trigger | Code |
|---|---|---|---|
| `pending_payment` / `pending` | `processing` / `paid` | settlement or capture+accept (webhook or sweep) | claim-guard in `claimAndFinalizePaidOrder` |
| `processing` / `paid` | `ready_for_pickup` + `pickupCode` | same transaction | `claimAndFinalizePaidOrder` |
| `ready_for_pickup` | `completed` | branch admin verifies pickup code | admin `verify-pickup` → store `/api/internal/order-complete` |
| `pending_payment` / `pending` | `failed_payment` / `failed` | expire (webhook) or sweep TTL | claim-guard in `claimAndFailOrder` |

- `paymentStatus`: `pending` → `paid` | `failed` (mirrors the terminal
  transitions above).
- **deny / cancel / pending / failure are NON-terminal** (see “Multiple payment
  attempts” below): the webhook returns 200 with no DB write and the order
  stays `pending_payment`.
- `cancelled` is declared in the schema comment (manual cancellation) but no
  current code path writes it.
- `paymentFailureReason` + `midtransFailureStatus` are set on terminal failure
  (`expire`/sweep) for human-readable + raw debugging.
- `paymentMethod` + `midtransTransactionId` are `NULL` at place-order and are
  persisted atomically with the finalization claim from the **authoritative**
  `GET /v2/{order_id}/status` response (`payment_type` / `transaction_id`),
  never from the raw webhook body. `paymentMethod` stores the raw Midtrans
  payment_type (`qris`, `gopay`, `credit_card`, `bank_transfer`, `echannel`,
  `bca_va`, …) verbatim; UI labels are mapped by
  `formatPaymentMethodLabel` (`apps/store/src/lib/payment-method-label.ts`).
  Note: GoPay paid via QR-scan on desktop is reported by Midtrans as
  `payment_type: "qris"`.
- `expiresAt` = payment anchor time (place-order) + `reservation.ttlMinutes`
  (default 15); drives the sweep cron and pairs with the Midtrans expiry —
  `expiry.start_time` is sent so async methods (VA/GoPay) cannot start their
  Midtrans countdown later than the reservation clock.

## Checkout UI

The desktop order summary keeps the selected pickup branch in a distinct,
accessible `Cabang pengambilan` region. Its card uses the surface background,
a subtle border, and a light shadow so it remains visually separate from the
tinted summary panel while retaining the branch name and city at a glance.

## Happy path

1. **Place order** — `POST /api/checkout/place-order`
   (`apps/store/src/app/api/checkout/place-order/route.ts`), client session
   required. Validates body (`phone`, `email`, `pickupDate`, `pickupTime`,
   `selectedItemIds`), loads the user's cart, filters the selected items,
   enforces **single-branch checkout**, checks branch `status = "aktif"` +
   pickup slot (`validatePickupSlot`), then reads the selected stock live from
   Jubelio. Missing/inconsistent/unreachable stock or insufficient `available`
   blocks checkout before a Sales Order is sent; the last-known local mirror
   is advisory. It reconciles that mirror without overwriting concurrent
   holds and applies authoritative pricing. PPN comes from
   `tax.ppnRatePercent` (11% fallback), is applied after discount, and is
   rounded upward to whole Rupiah. A short transaction inserts order/items,
   atomically holds `pending_remote_stock` against the just-read observation,
   and persists a durable Jubelio Sales Order create intent. After commit the
   SO POST and GET confirmation run outside the transaction. Midtrans Snap is
   created only after a confirmed SO. A second transaction persists
   `snapRedirectUrl` and deletes only the checked-out cart items. A rejected
   or ambiguous provider result blocks Midtrans and preserves the cart. Item
   details include the PPN snapshot and sum to the order gross total; names
   are shortened to 50 characters only in Midtrans payloads. Re-payment uses
   the stored snapshot. Midtrans initialization failure triggers SO cancel
   (or manual review if the provider outcome is ambiguous). Returns
   `{ success, orderId, redirectUrl,
   token }`; customer is redirected to the Snap page.
2. **Pay** — the customer picks a method (QRIS, GoPay, transfer bank/VA, or
   credit/debit card) on the hosted Midtrans Snap page and completes payment.
   Snap allows multiple failed attempts per order — the method is only known
   to us after the authoritative GET status.
3. **Webhook** — `POST /api/webhooks/midtrans`
   (`apps/store/src/app/api/webhooks/midtrans/route.ts`):
   - Signature verification: `SHA512(order_id + status_code + gross_amount +
     serverKey)` (`verifyMidtransSignature`); invalid → 401.
   - Early skip if already terminal (`paymentStatus = "paid"` or
     `status = "failed_payment"`).
   - **Authoritative re-verify** via `getMidtransTransactionStatus`
     (`GET /v2/{order_id}/status`) to defend against spoofed callbacks. There
     is no payload fallback; provider errors return retryable non-2xx without
     mutating the order.
   - `settlement` / `capture`+`fraud=accept` → `claimAndFinalizePaidOrder`;
     `expire` → `claimAndFailOrder` (reason via `describeFailureReason`);
     `pending` / `deny` / `cancel` / `failure` → **no DB write** (non-terminal
     attempt; the customer may retry with another method) — 200, order stays
     `pending_payment`. Classification lives in `resolvePaymentOutcome`
     (`apps/store/src/lib/order-finalize.ts`).
   - The authoritative `payment_type` + `transaction_id` from the GET status
     are passed into the finalizers and persisted in the claim-guard UPDATE.
   - Processing failures return non-2xx so Midtrans retries the notification.
4. **Finalize** — `claimAndFinalizePaidOrder`
   (`apps/store/src/lib/order-finalize.ts`): claim-guard UPDATE
   (`pending_payment`/`pending` → `processing`/`paid`; 0 rows → skip). Jubelio
   stock was already deducted before Midtrans, so finalization decreases only
   `reservedStock`, marks the reserve operation `committed`, and generates a
   collision-checked 6-char pickup code,
   `status → ready_for_pickup`, insert `order_paid` notification +
   `pg_notify('new_notification', …)` (see `docs/features/notifications.md`), send
   pickup-ready email (best-effort, outside the tx).
5. **Redirect to Snap** — the checkout page
   (`apps/store/src/app/checkout/page.tsx`) redirects the customer straight to
   the Midtrans Snap page (`window.location.href = data.redirectUrl`); no
   polling. After payment, Midtrans redirects back to the checkout result page
   (`apps/store/src/app/checkout/result/page.tsx`). That page now **verifies**
   the order instead of guessing: with `order_id` it issues one owner-scoped
   read-only `GET /api/orders/{id}` and derives the presentation from the DTO
   (`paid` → "Pembayaran diterima", `paid` + `fulfillmentBlockedReason` →
   "Pembayaran diterima, pesanan menunggu verifikasi", `pending` dengan order
   non-terminal → "Menunggu pembayaran", `failed` → "Pembayaran gagal",
   cancelled dengan pembayaran bukan paid/failed → "Pesanan dibatalkan",
   kombinasi asing/kontradiktif → "Status pembayaran belum dapat dipastikan").
   Snap's `transaction_status`/`status_code` query values are **ignored**: they
   are never treated as proof of settlement or failure. A verified `paid` stays
   paid even when the order is cancelled or blocked. Read failures stay honest:
   404 → "Pesanan tidak ditemukan" (no ownership disclosure), 401 → "Masuk untuk
   memeriksa pesanan" with a login-return callback that keeps `order_id`, 403 →
   "Akses pesanan belum tersedia", and network/5xx/invalid envelope or a DTO
   whose `id` does not match → "Status pembayaran belum dapat diperiksa" with a
   **Coba lagi** that re-reads the same order. Without an `order_id` the page
   shows "Pesanan belum dapat ditentukan" and never picks the latest order. No
   payment session, provider retry, or replacement order is ever created from
   this page.
6. **Order-status endpoint (not consumed by UI)** — `GET
   /api/checkout/order-status?orderId=…`
   (`apps/store/src/app/api/checkout/order-status/route.ts`) exists: read-only
   DB lookup of `status` + `paymentStatus`, ownership-checked. No UI calls it
   (no polling) — the webhook remains the source of truth; the endpoint is
   still useful for debugging / manual polling.
7. **Pickup** — customer shows the pickup code; branch admin verifies it via
   `POST /api/admin/orders/{id}/verify-pickup`
   (`apps/admin/src/app/api/admin/orders/[id]/verify-pickup/route.ts`):
   branch-admin only (`withPermission(…, "orders", "edit")` + `getBranchScope`
   mode `own`; HQ is read-only per spec), order must belong to the admin's
   branch, must be `ready_for_pickup`, constant-time code comparison
   (`crypto.timingSafeEqual`; mismatch → 409). On match, calls the store's
   internal endpoint with an HMAC secret.
8. **Complete** — `POST /api/internal/order-complete`
   (`apps/store/src/app/api/internal/order-complete/route.ts`): admin→store
   auth via `secret = HMAC-SHA256(BETTER_AUTH_SECRET, orderId)` (shared secret
   between the two apps; mismatch → 403). Requires `ready_for_pickup`, sets
   `status = "completed"`, then schedules the order-completed email with
   Next.js `after()` so SMTP latency does not block the response. The same
   `after()` boundary schedules the best-effort channel mirror
   reconciliation, which projects `Selesai` onto the Jubelio Status Channel
   from the committed `completed` state only (ticket #06) — a mirror failure
   is logged and never affects the completion or the response (the sweep's
   GET-only reconciliation covers any mirror gap). The
   admin route then writes an `audit_log` row (`VERIFY_PICKUP_CODE`).

## Failure path

- **Multiple payment attempts** — Snap lets the customer retry one order with
  different methods (denied card → GoPay → success). Every early
  `deny`/`cancel`/`pending` notification is a no-op: reservations are held
  until TTL (bounded by the 15-minute clock) so a later attempt can still
  succeed on the same order.
- **Webhook failure** — `expire` →
  `claimAndFailOrder`: claim-guard (`pending_payment` → `failed_payment`,
  `paymentStatus` → `failed`, reason + raw status stored), enqueue and attempt
  a positive Jubelio adjustment, and release local `reservedStock` only after
  Jubelio confirms the restore. Then send the payment-failed email.
- **Sweep cron** — `POST /api/cron/sweep-reservations`
  (`apps/store/src/app/api/cron/sweep-reservations/route.ts`), auth
  `X-Cron-Secret` = `CRON_SECRET`. Safety-net for stale `pending_payment`
  orders (`expiresAt < now`, batch 100): re-verifies Midtrans status outside
  any tx → settled → `claimAndFinalizePaidOrder` (missed success webhook);
  otherwise best-effort `expireMidtransTransaction` (only if `pending`) then
  `claimAndFailOrder`. Transient Midtrans error → skip to the next run. Always
  also reconciles ambiguous/durable Jubelio operations. The claim-guard makes
  webhook-vs-sweep races safe: first to flip
  the order off `pending_payment` wins. See `docs/features/stock-reservation.md` and
  `docs/deployment-docs/cron-sweep.md`.
- **Place-order failures** — local insufficient stock → 400; a definitive
  Jubelio rejection → 409; an ambiguous Jubelio result → 503. In both Jubelio
  cases Midtrans is not called. Midtrans creation failure → 502 after queuing
  a compensating positive Jubelio adjustment. Cart rows remain available.

## Re-payment

`POST /api/payments/midtrans/create`
(`apps/store/src/app/api/payments/midtrans/create/route.ts`): client session,
order ownership check, **only `pending_payment` orders with an `applied` or
`committed` Jubelio reserve operation** (`failed_payment` is final), and
**unexpired orders** (`expiresAt` in the past → 400; the sweep may have already
released the stock). If a `snapRedirectUrl` is already stored, it is returned
as-is — the customer may have already chosen a method on Snap (Midtrans marks
the order_id as used and refuses to re-create a token), so a fresh token would
fail. Otherwise a new Snap payment is created from the stored order items
(plus a `SERVICE_FEE` line item), with the expiry anchored to the remaining
reservation TTL; the new `snapRedirectUrl` is persisted and
`{ redirectUrl, token }` returned. The existing reservation stays in place — no
new reservation is made.

> **LEGACY gate `0`.** Baris `SERVICE_FEE` di atas tidak ada pada kontrak
> berversi. Pada gate `1`, repayment memanggil `readOrderPricing(order)`
> **sebelum** early return `snapRedirectUrl`, sehingga order dengan versi
> snapshot tidak dikenal tidak pernah mengembalikan redirect maupun membuat
> token baru. Item detail Midtrans dibangun dari snapshot tersimpan: line
> efektif, adjustment diskon (0 di baseline), `PPN`, dan `SHIPPING` hanya bila
> ongkir net nonzero — tanpa baris service fee — dan jumlah detailnya wajib
> tepat sama dengan `total`.

## Emails

All order emails are **best-effort** (sent outside the tx; failures are logged
and never fail the request). Templates: `apps/store/src/lib/email-templates-order.ts`;
transport: `apps/store/src/lib/email.ts` (nodemailer, Gmail SMTP).

| # | Email | Sent when | Subject |
|---|---|---|---|
| 1 | Pickup-ready | `claimAndFinalizePaidOrder` (payment success) | `Your Order is Ready for Pickup — #XXXXXXXX` (includes pickup code, items, branch address, pickup time) |
| 2 | Order completed | `/api/internal/order-complete` (pickup verified) | `Your Order has been Completed — #XXXXXXXX` |
| 3 | Payment failed | `claimAndFailOrder` | `Pembayaran Gagal — #XXXXXXXX` (includes failure reason) |

## Pickup code

- 6-char uppercase alphanumeric from `CODE_CHARS =
  "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"` (no ambiguous `O/I/0/1`), generated in
  `claimAndFinalizePaidOrder` and collision-checked (up to 10 attempts) against
  orders with status `ready_for_pickup` / `completed`.
- Delivered to the customer via Email #1; exposed on the order detail API only
  when `status` is `ready_for_pickup` or `completed` (see `docs/api-reference.md`).

## RBAC / branch scope (admin)

- `verify-pickup`: permission `orders` + `edit`; only branch admins
  (`getBranchScope` mode `own`) may verify — HQ is read-only per spec. The
  order's `branchId` must equal the admin's branch.
- Notifications (`order_paid`): branch admin sees only their branch; HQ sees
  all (see `docs/features/notifications.md`).

## Logging

`apps/store/src/lib/logger.ts` — structured JSON logs, one line per record:
`timestamp`, `level`, `requestId`, `message`, plus bound context. `requestId`
honors an upstream `x-request-id` header (cross-service tracing) or generates a
fresh id; `.child({ orderId })` binds order context while keeping the same
`requestId`; `withRequestId` stamps the response header so clients can
reference it. Modules: `place-order`, `midtrans-webhook`, `order-finalize`,
`order-complete`, `admin-orders` (verify-pickup). `LOG_LEVEL` env controls the
minimum level (default `info`). Checkout and the Jubelio stock saga additionally
log local holds, remote adjustment outcomes, local counter synchronization,
compensating release operations, and reconciliation summaries. Re-payment and
sweep responses also expose the request id in `x-request-id`.

## Env

| Var | Used by | Purpose |
|---|---|---|
| `MIDTRANS_SERVER_KEY` / `MIDTRANS_CLIENT_KEY` | store | Snap creation, signature verification, status re-verify |
| `MIDTRANS_IS_PRODUCTION` | store | `true` → `api.midtrans.com`, else sandbox |
| `BETTER_AUTH_SECRET` | store + admin | HMAC for `/api/internal/order-complete`; must be **identical** in both apps (mismatch → 403) |
| `STORE_INTERNAL_URL` | admin | Base URL for the internal order-complete call (compose: `http://store:3000`) |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | store | Order emails (Gmail App Password) |
| `CRON_SECRET` | store | Sweep cron auth (`X-Cron-Secret`) |
| `APP_ENV` / `JUBELIO_STOCK_WRITES_ENABLED` | store | Force mock outside production and explicitly enable live writes |
| `LOG_LEVEL` | store + admin | Minimum log level (`debug`/`info`/`warn`/`error`) |

## Invariants (do NOT violate)

- The Midtrans webhook is the **source of truth** for payment state;
  `order-status` is a read-only reflection of the DB.
- Only `pending_payment` orders can be claimed; the claim-guard UPDATE is the
  single arbiter of webhook-vs-sweep races — never bypass it with a plain
  read-modify-write. `paymentMethod`/`midtransTransactionId` ride the same
  claim UPDATE, sourced only from the authoritative GET status.
- `failed_payment` is terminal — no re-payment, no re-claim. Its trigger set is
  `expire` webhooks and the TTL sweep; `deny`/`cancel` are non-terminal
  attempts.
- Paid orders are terminal — later failure callbacks are ignored (no refund
  reversal handling).
- Emails and notifications are best-effort side effects, always outside the
  claim transaction.
- `order_item` rows snapshot `productName`/`variantInfo`/`price` at
  place-order — never re-read from the catalog.
- Pickup verification requires branch-admin role + matching `branchId` +
  `ready_for_pickup` + constant-time code comparison.

## Verification

- **Sandbox happy path**: register → add to cart → checkout → pay on the Snap
  page (QRIS / GoPay / VA / card) → webhook finalizes → order
  `ready_for_pickup` with `payment_method` + `midtrans_transaction_id`
  populated → pickup code → Email #1 arrives → admin verifies code → order
  `completed` + Email #2 + audit log row.
- **Deny-then-retry**: deny a sandbox card, then pay with GoPay on the same
  Snap order → the deny is a no-op and the order still finalizes exactly once.
- **Failure path**: place order, don't pay, wait past TTL → order
  `failed_payment` with reason, `reservedStock` released, Email #3 arrives
  (via `expire` webhook or the sweep).
- **Re-payment**: with a `pending_payment` order, call
  `/api/payments/midtrans/create` → new Snap URL; attempt on a
  `failed_payment` order → 400.
- **Sweep**: `curl -X POST -H "X-Cron-Secret: $CRON_SECRET"
  https://<store-host>/api/cron/sweep-reservations` →
  `{"success":true,"scanned":N,"finalized":N,"failed":N}`; wrong/missing
  secret → 401/503.
- **Webhook replay**: re-POST the same settlement payload → 200 with
  `"Order already processed"`, no duplicate deduction/email/notification.
- **RBAC**: HQ user calling verify-pickup → 403; branch admin on another
  branch's order → 403; wrong code → 409.
- **Logs**: every step above appears as JSON lines with a shared `requestId`
  (and `orderId` where bound).

---

## Arsitektur Multi-Cabang (`order_group`)

Mulai Fase 5, tabel `orders` dipertahankan sebagai **Branch Order** (1 cabang = 1 Sales Order Jubelio = 1 Invoice Jubelio = 1 Payment Jubelio = 1 `delivery_shipment` = 1 unit kerja Admin Cabang), sementara tabel induk **`order_group`** (`packages/db/src/schema/orders.ts`) menjadi pemilik transaksi gabungan dan satu sesi pembayaran Midtrans Snap.

### 1. Model Data & Kompatibilitas Legacy
- **`order_group`**: menyimpan identitas customer, kontak, `addressId` opsional, `paymentStatus` tunggal (`pending | paid | failed`), metadata Midtrans (`snapRedirectUrl`, `midtransTransactionId`, dll.), agregat uang Rupiah utuh, `pricingSnapshot`, dan `expiresAt`. Tidak ada kolom status fulfillment tersimpan; status ringkasan diturunkan secara deterministik oleh `deriveOrderGroupStatus` (`apps/store/src/lib/order-finalize.ts`) dari `paymentStatus`, daftar status `Branch Order`, dan `anyFulfillmentBlocked`.
- **Jalur tunggal untuk checkout baru:** seluruh checkout baru (1 cabang maupun ≥2 cabang pada `contractVersion === 1`) selalu membuat 1 `order_group` + $N$ `orders` (`order_group_id` terisi, `unique(order_group_id, branch_id)`). Order historis sebelum cutover (`order_group_id IS NULL`) tetap terbaca melalui fallback kompatibilitas.

### 2. Alur `/cart` & `/checkout` Step 1–2
- **`/cart` (`apps/store/src/app/cart/page.tsx`):** customer dapat memilih item lintas cabang (termasuk lewat **"Pilih semua"**). Validasi `POST /api/cart/validate-checkout` memeriksa seluruh cabang terpilih aktif, terhubung ke Jubelio, dan stok live per cabang paralel; bila ada penyesuaian/cabang nonaktif, dialog mengelompokkan item bermasalah per nama cabang.
- **`/checkout` Step 1 (`apps/store/src/app/checkout/page.tsx`):**
  - `SharedDeliveryAddressSection` muncul **di atas** daftar kartu cabang hanya bila ≥1 cabang memilih *Kirim ke alamat* (1 alamat tujuan bersama; mengubah alamat otomatis membersihkan kurir lama & me-refresh quote semua cabang *Delivery*).
  - Setiap kartu cabang memiliki toggle independen *Ambil di cabang* vs *Kirim ke alamat*, `StatusBadge` kesiapan (`Perlu pilih kurir` / `Perlu pilih jadwal` / `Siap`), serta jadwal pickup per cabang atau `BranchCourierSelector` (`POST /api/checkout/delivery-quote` per subset `itemIds` + `branchId`).
- **`/checkout` Step 2 & Preview (`POST /api/checkout/preview`):**
  - Menampilkan ringkasan per cabang (barang, metode/kurir/jadwal, subtotal cabang, ongkir cabang — tanpa memecah alokasi diskon di kartu customer), 1 `PromoSelector` di level `Order Group`, dan Total Bayar Gabungan.
  - `calculateMultiBranchPricing` (`apps/store/src/lib/multi-branch-pricing.ts`) mengevaluasi 1 promo terhadap subtotal gabungan dan mengalokasikan diskon barang (`fixed_goods`/`percentage_goods`) serta subsidi ongkir (`shipping`, otomatis `0` untuk *Pickup*) secara proporsional dengan remainder allocation deterministik dalam Rupiah utuh (`SUM(Branch Order.total) === Order Group.total`).

### 3. Place Order Saga Multi-SO & 1× Midtrans Snap
- `placeCheckoutOrder` (`apps/store/src/features/checkout/place-checkout-service.ts`) & `placeCheckout` (`apps/store/src/features/checkout/place-order-service.ts`) menahan stok lokal per cabang & 1 `discount_redemption` pada `checkout_attempt` (`lifecycleVersion = 3`, `snapshot.version = 2`).
- $N$ Sales Order Jubelio (`type = 'create'`, masing-masing dengan `reservedOrderId` unik pada `jubelio_sales_operation`) dikirim melalui `JubelioRequestScheduler`.
- **Midtrans Snap hanya dibuat bila seluruh $N$ SO berstatus `confirmed`**, memakai `buildPaymentItemDetails` (`branchId` unik lintas cabang) dengan `order_id = orderGroupId` dan `gross_amount = orderGroup.total`.
- Jika ≥1 cabang `rejected`, sistem menjalankan compensating `POST /sales/orders/cancel/` untuk seluruh cabang yang sudah `confirmed`, melepas hold lokal & promo, dan menandai attempt `rejected` (atau `manual_review` bila cancel gagal/ambigu) tanpa pernah membuat sesi Midtrans. Outcome `dispatched_unknown` tidak pernah di-re-POST buta.
- `promoteCheckoutAttempt` (`apps/store/src/features/checkout/checkout-attempt-repository.ts`) mempromosikan 1 `order_group` + $N$ `orders` + `order_item` + 1 `order_payment_session` (`orderGroupId`) + 1 `discount_redemption` (`orderGroupId`) + `order_discount_allocation` secara atomik.

### 4. Webhook Settlement, `expire`, Sweep Cron & Email
- Webhook Midtrans (`POST /api/webhooks/midtrans`), repayment (`POST /api/payments/midtrans/create`), dan sweep cron (`POST /api/cron/sweep-reservations`) me-resolve `order_id` terhadap `order_group.id` terlebih dahulu, lalu fallback ke `orders.id` legacy.
- Pada `settlement`: `claimPaidOrderGroup` menandai `order_group` dan seluruh child `orders` menjadi `paid` + `processing` serta mengonsumsi `discount_redemption` secara atomik; selanjutnya `settleJubelioSalesOrder` berjalan independen 1:1:1 per cabang (kegagalan/ambigu pada 1 cabang hanya memberi `fulfillmentBlockedReason` pada cabang tersebut tanpa memblokir cabang lain).
- Pada `expire`: `claimAndFailOrderGroup` menandai `order_group` dan seluruh child `orders` gagal bayar, menjalankan `failOrderWithEvidence` per cabang (cancel SO + lepas hold + `discount_redemption` → `released`), dan menerbitkan **1 event/email `payment_failed` per `orderGroupId`** pada `order_communication_event` & `order_email_job` (sedangkan email fulfillment tetap per `Branch Order`).

### 5. Tampilan Hasil, Riwayat, Detail & Admin
- **`/checkout/result`:** membaca `GET /api/orders/[id]` dan menampilkan status `paid`, `paid-blocked` (bila ≥1 cabang tertahan `fulfillmentBlockedReason` dengan pesan tidak perlu membayar ulang), `pending`, `failed`, atau `cancelled`.
- **`/account?tab=orders` & `/account/orders/[id]`:** menampilkan 1 kartu per `Order Group` di riwayat, dan 1 halaman detail transaksi gabungan dengan kartu pemenuhan independen per cabang (Kode Pickup atau Resi/Tracking/POD) serta 1 ringkasan pembayaran/invoice gabungan.
- **Admin (`/admin/orders/[id]`):** Admin Cabang (`own_branch`) tetap hanya melihat `Branch Order` milik `Home Branch`-nya; Admin Pusat (`all_branches`) melihat section **"Transaksi Gabungan"** beserta tautan ke `Branch Order` saudara dalam `Order Group` yang sama.
