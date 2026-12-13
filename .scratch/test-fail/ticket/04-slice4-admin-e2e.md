# Ticket 04 — Slice 4: Penyelarasan Spec Admin Default (D10–D19, D21, D22)

- **Status:** Reviewed — awaiting final verification (worker `t3t` closed)
- **AC:** AC-07, AC-08
- **Plan:** [`../plan/perbaikan-kegagalan-e2e.md`](../plan/perbaikan-kegagalan-e2e.md)
- **Research:** [`../research/kegagalan-e2e-2026-12-13.md`](../research/kegagalan-e2e-2026-12-13.md)

## Scope Tulis (HANYA 9 file ini)

1. `e2e/admin/cms.spec.ts`
2. `e2e/admin/delivery-actions.spec.ts`
3. `e2e/admin/delivery-queues.spec.ts`
4. `e2e/admin/notifications.spec.ts`
5. `e2e/admin/orders-presentation.spec.ts`
6. `e2e/admin/orders.spec.ts`
7. `e2e/admin/products.spec.ts`
8. `e2e/admin/rbac-security.spec.ts`
9. `e2e/admin/users.spec.ts`

Jangan mengubah file lain di luar daftar di atas (jangan ubah kode aplikasi di `apps/`).

## Skill Wajib Dibaca Sebelum Edit

- `.agents/skills/ux-design/SKILL.md` (catat N/A untuk visual review karena test-only)
- `.agents/skills/tdd/SKILL.md`

## Tugas & Acceptance Criteria

Verifikasi kontrak UI/kode aktual di `apps/admin/` sebelum mengubah setiap assertion:

1. **D10 (`e2e/admin/cms.spec.ts`):** Persempit locator cell judul halaman menjadi `getByRole("cell", { name: PAGE_TITLE, exact: true })` (cek juga jika ada locator lain yang ambigu pada baris terkait).
2. **D11 & D13 (`e2e/admin/delivery-actions.spec.ts`):**
   - **D11:** Sesuai keputusan G7 (`Aktivitas pengiriman` pindah ke tab `Diagnostik & Riwayat`), klik tab `"Diagnostik & Riwayat"` sebelum mengecek region `"Aktivitas pengiriman"`, lalu kembali ke tab `"Pemenuhan & Ringkasan"` untuk klik `"Catat serah terima"`. Verifikasi nama tab aktual di `apps/admin/`.
   - **D13:** Gunakan `getByRole("radio", { name: "Barang rusak", exact: true })` dan selaraskan assertion copy konsekuensi dengan komponen dialog aktual di `apps/admin/`.
3. **D15 (`e2e/admin/delivery-queues.spec.ts`):** Ganti `getByRole("button", { name: "Kembali ke Pesanan" })` menjadi `getByRole("link", { name: "Kembali ke Pesanan" })` (verifikasi di kode halaman admin terkait).
4. **D14 (`e2e/admin/notifications.spec.ts`):** Sesuai keputusan G8 (`grilling-decisions.md` — hapus auto-`markAllRead()`), klik tombol `"Tandai Semua Dibaca"` secara eksplisit di `/admin/notifications` sebelum memverifikasi `"Tidak ada notifikasi baru"`.
5. **D12 & D18 (`e2e/admin/orders-presentation.spec.ts`):**
   - **D12:** Perbarui ekspektasi header kolom terakhir `"Detail"` → `"Aksi"`.
   - **D18:** Ganti `nav.getByRole("button", { name: "Pesanan", exact: true })` → `nav.getByRole("link", { name: "Pesanan", exact: true })`.
6. **D16 (`e2e/admin/orders.spec.ts`):** Scope pencarian badge status ke kolom `Status` (`td:nth-child(5)` atau kolom aktual sesuai `apps/admin/src/app/admin/orders/page.tsx`) agar tidak terhitung ganda dengan kolom `Pembayaran` (`Menunggu Pembayaran`).
7. **D17 & D19 (`e2e/admin/products.spec.ts`):**
   - **D17:** Persempit locator `AirRunner Pro Running Shoes` ke cell nama (`exact: true`) agar tidak bentrok dengan tombol di kolom `Aksi`.
   - **D19:** Cocokkan Home Branch `hqmanager` ke `"HQ"` sesuai `packages/db/src/seed.ts` (verifikasi tampilan sidebar di `apps/admin/`).
8. **D21 (`e2e/admin/rbac-security.spec.ts`):** Inspeksi query pemilihan `sbyBranchId` dan endpoint `verify-pickup`. Pastikan `sbyBranchId` memilih cabang Surabaya (bukan `Jakarta Pusat` dan bukan cabang `HQ` milik `hqmanager`), serta pastikan verifikasi HTTP 404 untuk cross-branch maupun aktor tanpa Home Branch (`branch_id = NULL`) tetap kuat tanpa melonggarkan kontrak keamanan `verify-pickup`.
9. **D22 (`e2e/admin/users.spec.ts`):** Verifikasi aria-label tombol menu aksi di halaman `/admin/users` dan perbarui locator menjadi `row.getByRole("button", { name: "Aksi untuk Reset E2E Target" })`.

## Batasan Keras

- **Edit-only implementer.** DILARANG menjalankan unit test, E2E test, build, lint, typecheck, atau perintah validasi apa pun (orchestrator yang akan menjalankan semua verifikasi setelah seluruh worker selesai).
- Jangan spawn subagent/worker lain, jangan commit/push.
- Setelah selesai atau terhambat, laporkan ke terminal orchestrator `t3k` via:
  `hc send t3k "[Slice 4] DONE/BLOCKED; ringkasan; file yang diubah; catatan review/risiko"`
- Setelah melapor, tunggu; jangan menutup sesi sendiri.
