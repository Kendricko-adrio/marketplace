# Implementation Map — Fase 5: Checkout Lintas Cabang / Multi-Cabang (#3)

Label: implementation:map
Spec: [Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang](../plan/checkout-multi-cabang-spec.md)
Index fitur: [storefront-user-feedback/index.md](../../index.md)

> **Aturan tracker:** Status masing-masing tiket hanya disimpan di dalam file tiketnya (`Status: open | claimed | resolved`), tidak diduplikasi di sini atau di `index.md`.

## Urutan & Dependensi Tiket

```mermaid
flowchart LR
  T01["01 Schema & Pricing"] --> T03["03 Checkout Step 1–2 & Preview"]
  T02["02 Keranjang Multi-Cabang"] --> T03
  T01 --> T04["04 Place Order Saga & Midtrans"]
  T03 --> T04
  T04 --> T05["05 Webhook, Settlement & Sweep"]
  T05 --> T06["06 Customer Account, Admin & E2E"]
```

## Daftar Tiket

1. [01 — Fondasi Schema `Order Group` & Pure Multi-Branch Pricing](01-schema-order-group-dan-multi-branch-pricing.md) — Schema wrapper `order_group`, relasi multi-SO/payment/redemption, seeder, `calculateMultiBranchPricing`, dan `deriveOrderGroupStatus`.
2. [02 — Keranjang Multi-Cabang (`/cart` & `validate-checkout`)](02-keranjang-multi-cabang.md) — Lepas blokir lintas cabang di `/cart`, *"Pilih semua"*, ringkasan barang & cabang, validasi multi-cabang & dialog penyesuaian per cabang.
3. [03 — Checkout Step 1–2 Multi-Cabang & Preview Harga](03-checkout-step-1-2-multi-cabang-dan-preview.md) — `SharedDeliveryAddressSection`, `BranchCourierSelector`, quote per cabang, `POST /api/checkout/preview`, dan `/checkout` Step 1–2 campuran Pickup + Delivery.
4. [04 — Place Order Saga Multi-SO Jubelio & 1× Midtrans Snap](04-place-order-saga-multi-so-dan-midtrans.md) — `place-checkout-service`, `place-order-service`, `checkout-attempt-repository`, compensating cancel saga, 1× Midtrans Snap (`orderGroupId`), dan recovery.
5. [05 — Webhook Midtrans, Settlement Jubelio Terisolasi, Sweep & Email](05-webhook-settlement-terisolasi-sweep-dan-email.md) — `claimPaidOrderGroup`, settlement Jubelio 1:1:1 independen per cabang, `claimAndFailOrderGroup`, repayment, sweep cron, dan konsolidasi email `payment_failed`.
6. [06 — Riwayat & Detail Transaksi Customer, Tautan Admin Pusat & E2E Final](06-riwayat-detail-customer-admin-pusat-dan-e2e.md) — `/checkout/result`, `/account?tab=orders`, `/account/orders/[id]`, `/admin/orders/[id]` (`all_branches`), Playwright E2E mock specs, dan UX review rendered browser.
