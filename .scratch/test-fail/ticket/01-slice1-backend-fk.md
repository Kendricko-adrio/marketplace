# Ticket 01 — Slice 1: Perbaikan Bug Backend D9 + Unit Test & Cleanup FK (D9/D20)

- **Status:** Reviewed — awaiting final verification (worker `t3q` closed after FK cleanup review fix)
- **AC:** AC-01, AC-06
- **Plan:** [`../plan/perbaikan-kegagalan-e2e.md`](../plan/perbaikan-kegagalan-e2e.md)
- **Research:** [`../research/kegagalan-e2e-2026-12-13.md`](../research/kegagalan-e2e-2026-12-13.md)

## Scope Tulis (HANYA 4 file ini)

1. `apps/store/src/lib/jubelio-sales-settlement.ts`
2. `apps/store/src/lib/jubelio-sales-settlement.test.ts`
3. `e2e/store/sales-recovery.spec.ts`
4. `e2e/admin/sales-review-queue.spec.ts`

Jangan mengubah file lain di luar daftar di atas.

## Skill Wajib Dibaca Sebelum Edit

- `.agents/skills/ux-design/SKILL.md` (catat bahwa visual review N/A karena backend/test-only)
- `.agents/skills/maintainable-code/SKILL.md`
- `.agents/skills/tdd/SKILL.md`

## Tugas & Acceptance Criteria

1. **D9 Backend (`apps/store/src/lib/jubelio-sales-settlement.ts`):**
   - Ubah pemanggilan `getDefaultJubelioSalesGateway()` di `reconcileJubelioSalesOperations()` menjadi lazy (variabel lokal `let gateway: JubelioSalesGateway | null = null` dengan helper `resolveGateway()`), hanya dipanggil saat benar-benar memproses cabang `cancel` yang membutuhkan GET ke gateway.
   - Pertahankan signature export publik `reconcileJubelioSalesOperations(limit?: number, options?: { staleCutoffMs?: number })` dan return type sama persis.
   - Saat `JUBELIO_SALES_TEST_ACCOUNT_ENABLED=false`, sweep tetap menandai operasi `create` yang `dispatched_unknown` + stale ke `manual_review` (`marked >= 1`).
2. **Unit Test (`apps/store/src/lib/jubelio-sales-settlement.test.ts`):**
   - Tulis unit test di public seam (ikuti `tdd`) yang membuktikan `reconcileJubelioSalesOperations()` menandai operasi `create` yang `dispatched_unknown` + stale ke `manual_review` tanpa memanggil/me-resolve gateway (bahkan saat `getDefaultJubelioSalesGateway` melempar error / tidak tersedia).
3. **Cleanup FK D9 & D20 (`e2e/store/sales-recovery.spec.ts` & `e2e/admin/sales-review-queue.spec.ts`):**
   - Inspeksi relasi FK terkait di `packages/db/src/schema/` (`orders`, `jubelio_sales_operation`, dan tabel anak lain bila ada).
   - Perbaiki urutan `DELETE` cleanup di `beforeAll` maupun `afterAll` menjadi anak-dulu sebelum parent (`jubelio_sales_operation` → tabel anak order bila ada → `orders` → `"client"`) tanpa error `orders_user_id_client_id_fk`.
   - Jangan ubah schema DB.

## Batasan Keras

- **Edit-only implementer.** DILARANG menjalankan unit test, E2E test, build, lint, typecheck, atau perintah validasi apa pun (orchestrator yang akan menjalankan semua verifikasi setelah seluruh worker selesai).
- Jangan spawn subagent/worker lain, jangan commit/push.
- Setelah selesai atau terhambat, laporkan ke terminal orchestrator `t3k` via:
  `hc send t3k "[Slice 1] DONE/BLOCKED; ringkasan; file yang diubah; catatan review/risiko"`
- Setelah melapor, tunggu; jangan menutup sesi sendiri.
