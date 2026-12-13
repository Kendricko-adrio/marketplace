# Ticket 02 — Slice 2: Perbaikan Hydration M1 di `/account` + Mock & Fixture SSR (M1/M2)

- **Status:** Reviewed — awaiting final verification (worker `t3r` closed)
- **AC:** AC-02, AC-03
- **Plan:** [`../plan/perbaikan-kegagalan-e2e.md`](../plan/perbaikan-kegagalan-e2e.md)
- **Research:** [`../research/kegagalan-e2e-2026-12-13.md`](../research/kegagalan-e2e-2026-12-13.md)

## Scope Tulis (HANYA 2 file ini)

1. `apps/store/src/app/account/page.tsx`
2. `e2e/store/slice2-ux-store-mock.spec.ts`

Jangan mengubah file lain di luar daftar di atas.

## Skill Wajib Dibaca Sebelum Edit

- `.agents/skills/ux-design/SKILL.md`
- `.agents/skills/tdd/SKILL.md`

## Tugas & Acceptance Criteria

1. **M1 UI (`apps/store/src/app/account/page.tsx`):**
   - Tambah guard `mounted` (`useState(false)` + `useEffect(() => setMounted(true), [])`) untuk `displayUser` / `initials` di `AccountContent` agar render SSR dan pass hydration pertama di client identik:
     - SSR / Pre-hydration (`!mounted`): Avatar menampilkan `??`, nama menampilkan `"Memuat..."`, email kosong `""`.
     - Mounted + Session siap: Avatar menampilkan inisial nama (mis. `"JD"`), nama menampilkan `user.name`, email menampilkan `user.email`.
   - Tidak ada perubahan layout, warna, typography, atau copy lain. Pastikan nol React hydration mismatch.
2. **M1 Mock Test (`e2e/store/slice2-ux-store-mock.spec.ts`):**
   - Pada AC-1, ganti counter rapuh `ordersCalls === 1` menjadi flag eksplisit `let shouldFail = true` yang tahan React Strict Mode (kembalikan 500 selama `shouldFail === true`).
   - Setelah memverifikasi `"Gagal memuat pesanan"`, ubah `shouldFail = false` sebelum klik `"Coba Lagi"`, lalu verifikasi pulih ke `"Belum ada pesanan"`.
3. **M2 Fixture SSR (`e2e/store/slice2-ux-store-mock.spec.ts`):**
   - Inspeksi `apps/store/src/features/products/get-product-detail.ts` dan pola fixture DB di spec E2E lain (`e2e/store/*.spec.ts`).
   - Siapkan fixture produk dengan varian `"All Size"` langsung di DB (beserta cleanup FK-safe di `beforeAll` dan `afterAll`) sehingga PDP SSR merender produk dan tombol `"All Size"` tanpa 404, serta tombol `"All Size"` lolos assertion tanpa terpotong (`scrollWidth <= clientWidth`).

## Batasan Keras

- **Edit-only implementer.** DILARANG menjalankan unit test, E2E test, build, lint, typecheck, atau perintah validasi apa pun (orchestrator yang akan menjalankan semua verifikasi setelah seluruh worker selesai).
- Jangan spawn subagent/worker lain, jangan commit/push.
- Setelah selesai atau terhambat, laporkan ke terminal orchestrator `t3k` via:
  `hc send t3k "[Slice 2] DONE/BLOCKED; ringkasan; file yang diubah; catatan review/risiko"`
- Setelah melapor, tunggu; jangan menutup sesi sendiri.
