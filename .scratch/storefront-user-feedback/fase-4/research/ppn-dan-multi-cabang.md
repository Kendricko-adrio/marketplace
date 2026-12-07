# Fase 4 — PPN 0% Default & Penyembunyian Baris PPN di UI Customer (#2)

> **Status:** Spec siap review di [ppn-zero-dan-tampilan-harga-customer-spec.md](../../plan/ppn-zero-dan-tampilan-harga-customer-spec.md) (menunggu approval user).
> **Catatan pemisahan:** Poin #3 (*multi-cabang*) telah dipisahkan ke [Fase 5 — Multi-Cabang](../../fase-5/research/multi-cabang.md) atas keputusan user (2026-12-07).
> **Sumber triage asal:** [feedback-triage-2026-12-07.md](../../research/feedback-triage-2026-12-07.md).

## Cakupan Fase 4

### 1. Poin #2 — Harga barang sudah termasuk PPN (tax-inclusive)
- **Masukan user:** `Barang sudah termasuk ppn jadi pas checkout gausah tambah ppn lagi`
- **Temuan codebase:**
  - `packages/db/src/versioned-pricing.ts:178-182` dan `apps/store/src/lib/order-pricing.ts:78-85` memperlakukan harga barang sebagai *tax-exclusive* (`ppnAmount` dihitung di atas `netGoods` lalu ditambahkan ke `total`).
  - `apps/store/src/app/checkout/page.tsx:2288-2291` menampilkan baris `PPN (11%)` sebagai penambah total bayar.
  - `apps/store/src/features/checkout/prepare-checkout-tax-service.ts:75-129` memvalidasi pasangan `jubelio.salesTaxId` + `tax.ppnRatePercent` terhadap master `GET /taxes/` Jubelio untuk kontrak `provider3` pada Sales Order/invoice/payment.
- **Open items (wajib sebelum spec):**
  1. Konfirmasi apakah seluruh harga jual dari Jubelio sudah termasuk PPN 11% sehingga customer membayar `total = netGoods + shippingCost` tanpa tambahan PPN.
  2. Konfirmasi perlakuan akuntansi di Sales Order Jubelio: apakah DPP & PPN di-back-calculate (`DPP = netGoods / 1.11`, `PPN = netGoods - DPP`) atau dikirim tanpa PPN tambahan / flag tax-inclusive Jubelio.

### 2. Poin #3 — Checkout lintas cabang (multi-branch checkout)
- **Masukan user:** `masih gabisa checkout beda cabang`
- **Temuan codebase:**
  - Keranjang (`apps/store/src/app/cart/page.tsx:236-237,269-270`) sudah mengelompokkan barang per cabang, tetapi memblokir pemilihan lintas cabang (`"Tidak bisa checkout barang di branch yang berbeda."`).
  - Arsitektur saat ini: 1 `order` = 1 `branchId` = 1 `locationId` (Jubelio SO) = 1 origin ongkir (`apps/store/src/lib/delivery-quote-data.ts:138-143`) = 1 transaksi Midtrans.
- **Open items (wajib sebelum spec):**
  1. Apakah bisnis membutuhkan **multi-branch split checkout** (1 pembayaran untuk beberapa sub-order/SO/ongkir per cabang)?
  2. Atau tetap 1 cabang per transaksi dengan penyempurnaan UX di keranjang (mis. alur checkout per grup cabang yang lebih jelas)?
