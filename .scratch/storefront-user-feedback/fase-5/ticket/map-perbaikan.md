# Implementation Map — Fase 5.1: Perbaikan Bug Checkout Multi-Cabang

Label: implementation:map
Status: approved
Spec: [Spesifikasi Fase 5.1 — Perbaikan Bug Pasca-Implementasi Checkout Multi-Cabang](../plan/perbaikan-bug-multi-cabang-spec.md)
Index fitur: [storefront-user-feedback/index.md](../../index.md)

> **Aturan tracker:** Status masing-masing tiket hanya disimpan di dalam file tiketnya (`Status: open | claimed | resolved`), tidak diduplikasi di sini atau di `index.md`. Spec dan breakdown tiket telah disetujui eksplisit oleh user pada 2026-12-08.

## Urutan & Dependensi Tiket

```mermaid
flowchart LR
  T07["07 Cart, Promo Picker & Stock Reset"]
  T08["08 Promosi Attempt v2 & Recovery Cron"] --> T09["09 Payment Recovery, Repayment & Sweep"]
  T08 --> T10["10 Late-Paid Review & Promo Detail"]
```

- **Tiket 07** dan **Tiket 08** bersifat independen dan langsung menyelesaikan seluruh bug **Kritis** (#1, #2, #3) beserta #4 dan #8.
- **Tiket 09** dan **Tiket 10** bergantung pada **Tiket 08** (karena promosi Order Group yang sehat menjadi prasyarat pengujian DB nyata untuk repayment, sweep, late-paid review, dan detail promo).

## Daftar Tiket

1. [07 — Cart Multi-Cabang Varian Sama, Promo Picker, & Reset Kurir Stock Adjustment](07-cart-dan-promo-picker-multi-cabang.md) — AC-01, AC-02, AC-03 (Bug #2, #3, #8).
2. [08 — Promosi Checkout Attempt v2 (Hapus Triple-Insert Payment Session) & Recovery Cron](08-promosi-checkout-attempt-dan-recovery-v2.md) — AC-04, AC-05 (Bug #1, #4).
3. [09 — Payment Recovery, Repayment Atomik Order Group, & Filter Sweep Cron](09-repayment-payment-recovery-dan-sweep-order-group.md) — AC-06, AC-07, AC-08 (Bug #7, #9).
4. [10 — Late-Paid Review Order Group & Tampilan Promo Detail Order Admin/Store](10-late-paid-review-dan-promo-detail-order-group.md) — AC-09, AC-10 (Bug #5, #6).
