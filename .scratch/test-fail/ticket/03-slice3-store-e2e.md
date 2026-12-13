# Ticket 03 — Slice 3: Penyelarasan Spec Store Default (D1–D8)

- **Status:** Reviewed — awaiting final verification (worker `t3s` closed)
- **AC:** AC-04, AC-05
- **Plan:** [`../plan/perbaikan-kegagalan-e2e.md`](../plan/perbaikan-kegagalan-e2e.md)
- **Research:** [`../research/kegagalan-e2e-2026-12-13.md`](../research/kegagalan-e2e-2026-12-13.md)

## Scope Tulis (HANYA 3 file ini)

1. `e2e/store/checkout-stock-adjustment.spec.ts`
2. `e2e/store/checkout.spec.ts`
3. `e2e/store/onboarding.spec.ts`

Jangan mengubah file lain di luar daftar di atas (jangan ubah kode aplikasi di `apps/`).

## Skill Wajib Dibaca Sebelum Edit

- `.agents/skills/ux-design/SKILL.md` (catat N/A untuk visual review karena test-only)
- `.agents/skills/tdd/SKILL.md`

## Tugas & Acceptance Criteria

1. **D1–D5, D8 (`e2e/store/checkout-stock-adjustment.spec.ts`):**
   - **D1:** Inspeksi copy dialog stok terbaru di `apps/store/src/app/cart/page.tsx` (sekitar baris 494). Selaraskan assertion copy dialog stok di test D1 (baris ~89–95) ke copy aktual, sekaligus pastikan test memverifikasi item tetap berada di keranjang dan tidak terpilih untuk checkout.
   - **D2–D5, D8:** Inspeksi alur checkout 2 tahap di `apps/store/src/app/checkout/page.tsx` (sekitar baris 2440) untuk pickup dan delivery. Perbarui helper `reviewContact()` agar mengisi kontak (telepon & email) di tahap 1 SEBELUM klik tombol `Lanjut` menuju tahap review/pembayaran. Pastikan seluruh 8 tes di file ini selaras dengan alur 2 tahap tanpa melonggarkan assertion.
2. **D6 (`e2e/store/checkout.spec.ts`):**
   - Test baris ~326 sebelumnya mengandalkan produk seed `classic-leather-oxford-formal` yang sekarang sudah memiliki 4 baris stok layak jual.
   - Siapkan fixture produk/varian khusus di DB (dengan cleanup FK-safe di `beforeAll` & `afterAll`) yang benar-benar TANPA `provider_stock_synced_at` (`NULL`) sehingga proteksi tombol `Masukkan Keranjang` disabled teruji deterministik dan 8 tes serial sesudahnya tidak terblokir.
3. **D7 (`e2e/store/onboarding.spec.ts`):**
   - Inspeksi `apps/store/src/app/account/page.tsx` (tab default `Profil`).
   - Pada test baris ~81, pisahkan pembuktian user lolos onboarding di `/account` (memverifikasi elemen tab default `Profil`, mis. tombol `"Simpan Perubahan"`) dan/atau akses tab `Pesanan` (`/account?tab=orders`) secara eksplisit.

## Batasan Keras

- **Edit-only implementer.** DILARANG menjalankan unit test, E2E test, build, lint, typecheck, atau perintah validasi apa pun (orchestrator yang akan menjalankan semua verifikasi setelah seluruh worker selesai).
- Jangan spawn subagent/worker lain, jangan commit/push.
- Setelah selesai atau terhambat, laporkan ke terminal orchestrator `t3k` via:
  `hc send t3k "[Slice 3] DONE/BLOCKED; ringkasan; file yang diubah; catatan review/risiko"`
- Setelah melapor, tunggu; jangan menutup sesi sendiri.
