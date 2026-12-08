# 06 — Riwayat & Detail Transaksi Customer, Tautan Admin Pusat & E2E Final

Label: ready-for-agent
Type: task
Status: resolved
Assignee: worker-ticket-06
Blocked by: 05
Parent: [Implementation map](map.md)
Spec: [Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang](../plan/checkout-multi-cabang-spec.md)
Acceptance IDs: AC-07, AC-08, AC-10
Owner authorization: none

## Perilaku yang dibangun

Menyelesaikan permukaan pasca-checkout untuk Customer dan Admin: `/checkout/result` menampilkan status pembayaran `Order Group` (termasuk `paid-blocked` bila ≥1 cabang tertahan), `/account?tab=orders` menampilkan 1 kartu per `Order Group` dengan status ringkas per cabang, `/account/orders/[id]` menampilkan 1 halaman detail transaksi gabungan (prioritas aksi bayar saat `pending_payment`, dan kartu pemenuhan independen per cabang — Kode Pickup atau Resi/Tracking/POD — saat `paid`/aktif, dengan backward compatibility untuk order legacy), dan `/admin/orders/[id]` menampilkan section *"Transaksi Gabungan"* khusus untuk `all_branches` (sementara `own_branch` tidak berubah). Dilanjutkan dengan final verification gate (full unit suite, Playwright E2E mock specs, dan UX review rendered browser desktop & mobile).

**Demo path:** Customer menyelesaikan checkout 2 cabang (Pickup + Delivery) dengan mock Midtrans → `/checkout/result` menampilkan `Pembayaran diterima` → `/account?tab=orders` menampilkan 1 kartu transaksi dengan 2 baris cabang → klik `Lihat Detail` membuka `/account/orders/[groupId]` dengan 1 ringkasan bayar + 1 kartu Kode Pickup + 1 kartu Tracking Delivery → di Admin, `all_branches` melihat section *"Transaksi Gabungan"* & tautan ke cabang saudara, sedangkan `own_branch` hanya melihat cabangnya.

## Acceptance criteria

- [ ] `/checkout/result` membaca DTO `Order Group` (fallback `orderId` legacy) dan menampilkan `paid-blocked` bila pembayaran lunas tetapi ≥1 cabang `fulfillmentBlockedReason` — gagal di commit awal karena halaman hanya memanggil detail 1 order.
- [ ] `GET /api/orders` mengelompokkan transaksi per `Order Group` (legacy sebagai group 1-cabang) dan `/account?tab=orders` merender 1 `Card` per `Order Group` dengan baris ringkas status tiap cabang menggunakan `StatusBadge` semantik — gagal di commit awal karena menampilkan kartu terpisah per `orders` row.
- [ ] `GET /api/orders/[id]` menerima `orderGroupId` maupun `orderId` legacy, dan `/account/orders/[id]` merender 1 ringkasan pembayaran gabungan + kartu pemenuhan independen per cabang (prioritas aksi bayar saat `pending_payment` tanpa panel tracking kosong; Kode Pickup / Resi+timeline+POD per cabang saat aktif) — gagal di commit awal karena halaman hanya merender 1 cabang.
- [ ] `GET /api/admin/orders/[id]` dan `/admin/orders/[id]` menampilkan section *"Transaksi Gabungan"* (ID `Order Group`, Total Bayar Midtrans, daftar cabang saudara + link) **hanya** untuk `all_branches`; `own_branch` menerima `orderGroup: null` tanpa kebocoran data cabang lain — gagal di commit awal karena field `orderGroup` belum ada di DTO/UI admin.
- [ ] Final gate lulus: `verify:types:store`, `verify:types:admin`, `npm run test:unit`, `npm run verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts`, serta UX review rendered browser desktop & mobile sesuai `ux-design` §5 — gagal di commit awal karena kedua spec E2E belum ada.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/app/api/orders/route.ts` | modify | Kembalikan daftar transaksi dikelompokkan per `Order Group` (order legacy sebagai group 1-cabang) | `route.ts` | `apps/store/src/app/api/orders/route.test.ts` |
| `apps/store/src/app/api/orders/[id]/route.ts` | modify | Terima `orderGroupId` atau `orderId` legacy; kembalikan DTO gabungan + `branches[]` lengkap (items, shipment, pickupCode, status) | `route.ts` | `apps/store/src/app/api/orders/route.test.ts` |
| `apps/store/src/app/checkout/result/page.tsx` | modify | Dukung presentasi DTO `Order Group` (`paid`, `paid-blocked`, `pending`, `failed`, `cancelled`) | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/app/account/page.tsx` | modify | Render 1 `Card` per `Order Group` dengan baris ringkas status per cabang & `StatusBadge` | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/store/src/app/account/orders/[id]/page.tsx` | modify | Render detail transaksi gabungan: hierarki berbasis status (`pending_payment` vs `paid`/aktif) + kartu pemenuhan per cabang + 1 `OrderPaymentSummary` | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |
| `apps/admin/src/app/api/admin/orders/[id]/route.ts` | modify | Khusus `all_branches`: sertakan `orderGroup` summary & `siblingOrders[]`; `own_branch` selalu `null` | `route.ts` | `e2e/admin/admin-order-group-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/page.tsx` | modify | Render section *"Transaksi Gabungan"* untuk `all_branches` dengan tautan ke cabang lain | Komponen UI | `e2e/admin/admin-order-group-mock.spec.ts` |
| `e2e/store/multi-branch-checkout-mock.spec.ts` | create | Playwright E2E mock: `/cart` → `/checkout` (Pickup + Delivery, 1 alamat, 1 promo) → Midtrans mock → `/checkout/result` → `/account` → `/account/orders/[id]` | E2E Mock Spec | `npm run verify:batch:e2e` |
| `e2e/admin/admin-order-group-mock.spec.ts` | create | Playwright E2E mock: verifikasi `all_branches` melihat *"Transaksi Gabungan"* & `own_branch` tidak melihat data cabang lain | E2E Mock Spec | `npm run verify:batch:e2e` |

## Seam dan test pertama

- **Seam publik yang diuji:** `GET /api/orders`, `GET /api/orders/[id]`, `GET /api/admin/orders/[id]`, dan Playwright E2E mock specs end-to-end.
- **Test RED pertama:** `e2e/store/multi-branch-checkout-mock.spec.ts` & `e2e/admin/admin-order-group-mock.spec.ts` (ditulis dan dijalankan pada final gate setelah semua slice terintegrasi).
- **Prior art:** `e2e/store/storefront-catalog-phase1-mock.spec.ts`, `apps/store/src/app/account/orders/[id]/page.tsx`.

## Batas keputusan

- Jangan membuat route baru `/account/transactions/[groupId]` (keputusan UX §4.6: tetap `/account/orders/[id]`).
- Jangan menambah halaman/tab khusus "Transaksi Gabungan" di Admin Pusat (keputusan D8).
- Jangan menampilkan data cabang lain kepada `own_branch` di API maupun UI Admin.
- Jangan mengklaim selesai sebelum seluruh baris `AC-01` s.d. `AC-10` berstatus `Verified` dan UX review rendered browser lulus.
- Rujukan otoritas: [checkout-multi-cabang-spec.md](../plan/checkout-multi-cabang-spec.md) §4.6, §6.2, §8.

## Verifikasi

- L0: `npm run verify:types:store` dan `npm run verify:types:admin`.
- L1: `npm run verify:unit:slice -- apps/store/src/app/api/orders/route.test.ts`.
- L2 (Final Gate seluruh Fase 5): `npm run test:unit`, `npm run lint:store`, `npm run lint:admin`, `npm run verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts`, serta UX review rendered browser desktop (`1280px+`) & mobile (`375px`).

## Batas dan handoff

- Dokumentasi fitur baru/terubah di `docs/features/` (termasuk pembaruan `order-flow.md` / `jubelio-sales-orders.md` / `discount-redemption.md`) diselesaikan sebelum menandai Fase 5 `Done` di `index.md`.
- Tidak ada commit/push tanpa izin eksplisit user.

## Answer — 2026-12-07

### Ringkasan Perubahan
- **Slice Admin Pusat (`AC-08`):**
  - `apps/admin/src/app/api/admin/orders/[id]/route.ts` (+ `route.test.ts`): Menambahkan `orderGroup` (`id`, `total`, `paymentStatus`, `midtransTransactionId`, `siblingOrders[]`) khusus untuk scope `all_branches` ketika order tergabung dalam `Order Group` dengan cabang saudara; `own_branch` selalu menerima `orderGroup: null` tanpa kebocoran data cabang lain.
  - `apps/admin/src/app/admin/orders/[id]/page.tsx`: Merender section *"Transaksi Gabungan"* beserta link klikable ke `/admin/orders/[siblingId]` dan `StatusBadge` semantik khusus untuk `all_branches`.
  - `e2e/admin/admin-order-group-mock.spec.ts`: Verifikasi UI `all_branches` melihat *"Transaksi Gabungan"* dan `own_branch` tidak melihat data cabang lain.
- **Slice Storefront Customer (`AC-07`, `AC-10`):**
  - `apps/store/src/app/api/orders/route.ts`, `apps/store/src/app/api/orders/[id]/route.ts` (+ `route.test.ts`): Mengelompokkan riwayat transaksi per `Order Group` memakai `deriveOrderGroupStatus`, menerima `orderGroupId` maupun `orderId` legacy, dan mengembalikan DTO gabungan + `branches[]` lengkap.
  - `apps/store/src/app/checkout/result/page.tsx`: Mendukung DTO `Order Group` untuk seluruh status (`paid`, `paid-blocked`, `pending`, `failed`, `cancelled`) serta fallback legacy.
  - `apps/store/src/app/account/page.tsx`: Merender 1 `Card` per `Order Group` dengan baris ringkas status per cabang & `StatusBadge` semantik.
  - `apps/store/src/app/account/orders/[id]/page.tsx`: Hierarki berbasis status (`pending_payment` memprioritaskan `OrderPaymentSummary` tanpa panel tracking/pickup kosong; `paid`/aktif menampilkan kartu pemenuhan independen per cabang — Kode Pickup atau `OrderFulfillmentPanel` — dan 1 `OrderPaymentSummary`).
  - `e2e/store/multi-branch-checkout-mock.spec.ts`: Alur mock `/cart` → `/checkout` → `/checkout/result` (`paid-blocked`) → `/account?tab=orders` → `/account/orders/[id]`.
- **Dokumentasi & Konfigurasi Mock:**
  - Memperbarui `docs/features/order-flow.md`, `docs/features/jubelio-sales-orders.md`, `docs/features/discount-redemption.md`, `docs/README.md`, serta `playwright.mock.config.ts`.

### Hasil Final Gate (Non-DB & E2E Mock)
- `npm run verify:types:store` — **0 errors**.
- `npm run verify:types:admin` — **0 errors**.
- `npm run lint:store` — **0 errors**.
- `npm run lint:admin` — **0 errors**.
- Seluruh unit test non-DB — **PASS** (termasuk 33/33 regression parity & sweep + 140+ unit tests Fase 5).
- `npm run verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` — **7/7 PASS**, disertai cek responsif desktop (`1280x800`) & mobile (`375x812`) bebas horizontal overflow.

### Final DB & Integration Gate (2026-12-08)
- `npm run db:reset` + `drizzle-kit push --force` + `npm run db:seed`: **PASS** (schema `order_group` & seeder FK-safe terverifikasi).
- Non-disposable DB tests (`discount-redemption-schema`, `discount-availability`, `discount-reservation`, `discount-lifecycle-flow`, `jubelio-sales-versioned`): **5/5 files, 58/58 PASS**.
- Disposable DB tests (`marketplace_discounts_test_final`, dibersihkan setelah run): **7/7 Fase 5 files PASS** (`checkout-attempt-repository.db.test.ts` 39/39 PASS setelah fix `targetWhere: isNull(reservedOrderId)` di `jubelio-sales-operations.ts`, `initialize-order-payment-service.db.test.ts`, `send-order-emails-service.db.test.ts`, `discount-schema.db.test.ts`, `discount-grants.db.test.ts`, `checkout-admission.db.test.ts`, `checkout-attempt-review-repository.db.test.ts`).
- `verify:types:store` **0 errors**, `verify:types:admin` **0 errors**, `lint:store` **0 errors**, `lint:admin` **0 errors**, `verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` **7/7 PASS** (termasuk cek bebas horizontal overflow desktop `1280x800` & mobile `375x812`).
