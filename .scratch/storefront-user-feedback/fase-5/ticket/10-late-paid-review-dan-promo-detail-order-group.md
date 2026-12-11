# 10 — Late-Paid Review Order Group & Tampilan Promo Detail Order Admin/Store

Label: ready-for-agent
Type: task
Status: resolved
Assignee: pi-t27
Blocked by: 08
Parent: [Implementation map perbaikan](map-perbaikan.md)
Spec: [Spesifikasi Fase 5.1 — Perbaikan Bug Pasca-Implementasi Checkout Multi-Cabang](../plan/perbaikan-bug-multi-cabang-spec.md)
Acceptance IDs: AC-09, AC-10
Owner authorization: approved by user 2026-12-08 (Herdr multi-agent Pi gpt-6.1-terra high)

## Perilaku yang dibangun

Ketika pembayaran late-paid tiba pada suatu Order Group setelah redemption promo berstatus `released`, sistem mencatat event `late_paid_review` pada `discount_redemption_event` milik `order_group_id` dan memblokir fulfillment seluruh cabang (`fulfillmentBlockedReason` terisi). Di sisi tampilan detail, baik Admin Order Detail (`GET /api/admin/orders/[id]`) maupun Store direct child order lookup (`GET /api/orders/[id]`) menampilkan informasi `promo` yang dipakai transaksi tersebut meskipun `discount_redemption` ditautkan pada `order_group_id`.

**Demo path:** Simulasikan `claimPaidOrderGroup` / `processLateGroupSettlement` pada Order Group dengan redemption promo berstatus `released` → baris `discount_redemption_event` dengan `kind = 'late_paid_review'` tercatat dan seluruh child `orders` mendapat `fulfillmentBlockedReason`. Buka `GET /api/admin/orders/<childOrderId>` dan `GET /api/orders/<childOrderId>` untuk order baru yang memakai promo → response menyertakan objek `promo` (nama promo, nominal benefit, kode/masked code, status redemption).

## Acceptance criteria

- [x] **AC-09:** `recordLatePaidReview` menerima target `{ orderGroupId }` selain `{ orderId }`; saat `claimPaidOrderGroup` atau `processLateGroupSettlement` mendeteksi redemption tidak lagi `reserved` (sudah `released`), event `late_paid_review` tercatat pada `discount_redemption_event` dan di `claimPaidOrderGroup` seluruh child `orders` diblokir (`fulfillmentBlockedReason` terisi) — gagal di commit awal karena `order-finalize.ts` memanggil `recordLatePaidReview({ orderId: childOrderIds[0] })` yang selalu mengembalikan `false` untuk redemption ber-`orderGroupId`.
- [x] **AC-10:** `GET /api/admin/orders/[id]` dan `GET /api/orders/[id]` (jalur fallback child order) membaca `discountRedemptions` menggunakan `orderGroupId` bila order memiliki `orderGroupId` (dengan fallback `orderId` untuk order legacy), sehingga `data.promo` tampil lengkap untuk semua order baru — gagal di commit awal karena keduanya memfilter `eq(discountRedemptions.orderId, order.id)` saja.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/lib/discount-lifecycle.ts` | modify | Perluas `recordLatePaidReview` agar menerima `{ orderId }` atau `{ orderGroupId }` dan memfilter `discountRedemptions.orderGroupId` bila `orderGroupId` diberikan. | domain lib | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/store/src/lib/order-finalize.ts` | modify | Ubah pemanggilan `recordLatePaidReview` di `claimPaidOrderGroup` dan `processLateGroupSettlement` agar meneruskan `{ orderGroupId }`. | domain lib | `apps/store/src/lib/order-finalize.test.ts` |
| `apps/admin/src/app/api/admin/orders/[id]/route.ts` | modify | Baca `discountRedemptions` dengan `persistedOrder.orderGroupId ? eq(discountRedemptions.orderGroupId, persistedOrder.orderGroupId) : eq(discountRedemptions.orderId, persistedOrder.id)` (jaga masking kode sesuai RBAC `discounts:view+edit`). | `route.ts` | `apps/admin/src/app/api/admin/orders/[id]/route.test.ts` |
| `apps/store/src/app/api/orders/[id]/route.ts` | modify | Pada jalur fallback child order (baris 370), panggil `readPromoForTarget({ orderGroupId: orderData.orderGroupId ?? null, orderId: orderData.id })`. | `route.ts` | `apps/store/src/app/api/orders/[id]/route.test.ts` |

Kontrak export:
- `apps/store/src/lib/discount-lifecycle.ts`: `recordLatePaidReview(tx: RedemptionTx, input: ({ orderId: string; orderGroupId?: never } | { orderGroupId: string; orderId?: never }) & { correlation?: string | null; reason: string; source?: string }): Promise<boolean>` — kompatibel penuh dengan pemanggil `{ orderId }` existing dan menambah dukungan `{ orderGroupId }`.

## Seam dan test pertama

- **Seam publik yang diuji:** `claimPaidOrderGroup` / `processLateGroupSettlement`, HTTP `GET /api/admin/orders/[id]`, dan HTTP `GET /api/orders/[id]` (fallback child lookup).
- **Test RED pertama:**
  1. `apps/store/src/lib/order-finalize.test.ts` — skenario `claimPaidOrderGroup` saat `consumeReservedRedemption` mengembalikan `false` memverifikasi `recordLatePaidReview` dipanggil dengan `{ orderGroupId }` (bukan `childOrderIds[0]`) dan `fulfillmentBlockedReason` di-update.
  2. `apps/admin/src/app/api/admin/orders/[id]/route.test.ts` — order baru yang punya `orderGroupId` dan redemption di `order_group_id` mengembalikan `data.promo` non-null dengan masking kode yang tepat (baik untuk `own_branch` maupun `all_branches`).
- **Prior art:** `apps/store/src/lib/order-finalize.test.ts` dan `apps/admin/src/app/api/admin/orders/[id]/route.test.ts`.

## Batas keputusan

- Jangan membocorkan data sibling order atau cabang lain kepada admin `own_branch` (batas RBAC `orderGroup: null` untuk `own_branch` tetap dipertahankan; `promo` tetap boleh tampil karena promo berlaku pada order tersebut).
- Jangan mengubah aturan masking kode promo (`canViewCodeLiteral` tetap mensyaratkan `discounts:view` + `discounts:edit`).
- Rujukan otoritas: [perbaikan-bug-multi-cabang-spec.md](../plan/perbaikan-bug-multi-cabang-spec.md) §Implementation Decisions & §Rancangan UX.

## Verifikasi

- L0: `npm run verify:types:store`, `npm run verify:types:admin`, `npm run lint:store`, `npm run lint:admin`.
- L1: `npm run verify:unit:slice -- apps/store/src/lib/order-finalize.test.ts apps/admin/src/app/api/admin/orders/[id]/route.test.ts apps/store/src/app/api/orders/[id]/route.test.ts`.
- L2 (final gate gabungan setelah tiket 07–10 terintegrasi): `npm run test:unit`, DB tests terdampak, `npm run verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts`, dan rendered UX check.

## Batas dan handoff

- Tidak termasuk perubahan skema DB, commit, atau push.

## Deviation log

- Tidak ada deviasi.
- Verifikasi (2026-12-08): `verify:types:store` & `verify:types:admin` 0 errors; ESLint 0 errors; `order-finalize.test.ts` + `admin/orders/[id]/route.test.ts` + `store/orders/[id]/route.test.ts` 33/33 passed; full `npm run test:unit` non-DB 206 file (2.395 tests) passed; E2E mock 8/8 passed.
