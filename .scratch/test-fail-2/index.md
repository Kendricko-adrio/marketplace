# Tindak lanjut isolasi port dan regresi E2E standar (`test-fail-2`)

## Tujuan

Mencatat penutupan isolasi port Playwright standar serta melacak sisa kegagalan dan tes flaky pada suite E2E standar (`npm run test:e2e`) pasca penutupan administratif Fase 5A pada 2026-12-13, tanpa mengubah arsip investigasi lama di [`.scratch/test-fail`](../test-fail/index.md).

## Artefak

- **Ticket regresi E2E standar:** [01 — Regresi E2E standar (3 fail, 1 flaky, 7 tidak jalan)](ticket/01-regresi-e2e-standar.md)
- **Referensi investigasi lama (tidak diubah):** [`.scratch/test-fail/index.md`](../test-fail/index.md)
- **Bukti verifikasi Fase 5A terkait:** [`.scratch/feedback-new/fase-5/ticket/verifikasi-export-pesanan.md`](../feedback-new/fase-5/ticket/verifikasi-export-pesanan.md)

## Status pekerjaan

| Item | Status | Tanggal & bukti |
|---|---|---|
| Isolasi port Playwright standar | **Done** | **2026-12-13** — `test:playwright-artifacts` lulus `12/12`. Port standar berjalan di `3200–3202` dengan lock `.next/standard`, terisolasi dari server dev (`3000`/`3001`) dan server mock (`3110–3112`). |
| Penyelidikan & perbaikan regresi E2E standar | Lihat tiket | Dilacak pada [ticket/01-regresi-e2e-standar.md](ticket/01-regresi-e2e-standar.md). Belum ada owner authorization; perbaikan belum dimulai. |

## Ringkasan hasil run E2E standar

Run dijalankan dengan `npm run test:e2e`, `CI=true`, database disposable, dan provider loopback:

- **Run sebelumnya:** `160` pass, `3` fail, `2` flaky, `2` skip, `7` tidak jalan (`6.8m`).
- **Run sesudah:** `161` pass, `3` fail, `1` flaky, `2` skip, `7` tidak jalan (`7m`).
- **Sisa kasus aktif (3 fail konsisten + 1 flaky):**
  1. `e2e/store/checkout.spec.ts:422` (fail)
  2. `e2e/admin/orders-presentation.spec.ts:40` (fail)
  3. `e2e/admin/rbac-security.spec.ts:601` (fail)
  4. `e2e/store/provisional-stock.spec.ts:14` (flaky)
- **Catatan tambahan:** `7` tes tidak jalan (`did not run`) dan `2` tes `skip` juga perlu diaudit penyebabnya saat tiket diotorisasi.
