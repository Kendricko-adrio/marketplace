# admin-ui-consistency

Navigasi artefak review, riset, penyelarasan, dan rencana standardisasi UI/UX pada `apps/admin`. Aturan layout dan lifecycle: [panduan](../README.md).
Status plan hanya dicatat di sini. Status ticket tetap di masing-masing ticket.

## Status plan

| Plan | Status | Kesepahaman / approval | Verifikasi / blocker |
|---|---|---|---|
| [Fase 1 — Fondasi App Shell, Bug Kritis (P0) & Standardisasi Bahasa Indonesia](plan/phase-1-shell-p0-language.md) | Done | Disetujui & diinstruksikan user untuk implementasi penuh (2026-11-27; melanjutkan A1, A2, G1–G2). | Selesai 2026-11-27: `verify:types:admin` + `verify:types:store` + `lint:admin` + `lint:store` PASS (0 errors); `npm run test:unit:docker` PASS (`212 passed, 4 skipped` / `2510 passed, 39 skipped`); `npm run verify:batch:e2e` 7 spec admin mock (`phase1-admin-ux-mock`, `slice3-ux-admin-mock`, `status-colors-mock`, `customers-pagination-mock`, `order-notifications-mock`, `delivery-follow-up-mock`, `shipment-booking-mock`) PASS (`41/41`). Catatan keterbatasan: legacy `npm run test:e2e` belum dijalankan (butuh otorisasi terpisah) dan `e2e/store/pickup-mock.spec.ts` gagal lebih awal di baris 490 (store SO `total_tax: 11000` vs `0`). |
| [Fase 2 — Standardisasi Halaman Daftar, Tabel, Filter, URL State & Warna Semantik](plan/phase-2-lists-tables-semantic-colors.md) | Done | Disetujui & diinstruksikan user untuk implementasi hingga selesai (2026-11-27; melanjutkan A1, A3, G3–G4). | Selesai 2026-11-27: `verify:types:admin` + `lint:admin` PASS (0 errors); `rg` audit warna hardcoded `apps/admin/src` = 0 temuan; `npm run verify:batch:e2e` 6 spec admin mock (`phase2-lists-consistency-mock`, `customers-pagination-mock`, `slice3-ux-admin-mock`, `delivery-follow-up-mock`, `status-colors-mock`, `order-notifications-mock`) PASS (`36/36` lintas eksekusi). Catatan keterbatasan: `discounts-admin-mock.spec.ts` & `price-change-mock.spec.ts` membutuhkan DB disposable `marketplace_discounts_test_*`, dan legacy `npm run test:e2e` belum dijalankan (butuh otorisasi terpisah). |
| [Fase 3 — Standardisasi Form, Editor CMS, Auth, Mobile Polish & Hygiene](plan/phase-3-forms-editors-auth-mobile.md) | Done | Disetujui & diinstruksikan user untuk implementasi hingga selesai (2026-11-27; melanjutkan A1, A4, G5–G6). | Selesai 2026-11-27: `verify:types:admin` + `lint:admin` PASS (0 errors); `rg "ProductForm" apps/admin/src` = 0 referensi; `npm run verify:batch:e2e` 5 spec (`phase3-forms-mobile-mock`, `branch-form-layout-mock`, `branch-origin-mock`, `homepage-form-layout-mock`, `form-field-contrast-mock`) PASS (`25/25`). Catatan keterbatasan: `discounts-admin-mock.spec.ts` & `shell-layout.spec.ts` (legacy `test:e2e`) membutuhkan DB disposable / otorisasi terpisah. |
| [Fase 4 — Penyederhanaan Halaman Kompleks (`orders/[id]`, `discounts/[id]` UsagePanel & `notifications`)](plan/phase-4-complex-workflows-ux.md) | Done | Disetujui & diinstruksikan user untuk implementasi hingga selesai (2026-11-27; melanjutkan A1, A5, G7–G9). | Selesai 2026-11-27: `verify:types:admin` + `lint:admin` PASS (0 errors); `rg` audit `<select` / `<input type="checkbox"` / `role="listbox"` di `apps/admin/src/` = 0; `npm run verify:batch:e2e` 5 spec (`phase4-complex-workflows-mock`, `order-notifications-mock`, `delivery-follow-up-mock`, `shipment-booking-mock`, `status-colors-mock`) PASS (`27/27`), plus `discounts-admin-mock` & `discounts-usage-mock` di `marketplace_discounts_test_e2e_shared` PASS (`10/10`). Catatan keterbatasan: legacy `npm run test:e2e` belum dijalankan (butuh otorisasi terpisah). |

## Artefak

### research

- [Review & Riset UI/UX Menyeluruh — `apps/admin`](research/admin-ui-ux-review.md) — audit forensik atas 96 file UI TSX di `apps/admin` beserta `@marketplace/ui`, matriks inkonsistensi lintas 15 modul/halaman, klasifikasi temuan P0/P1/P2, rekomendasi pola komponen bersama admin, usulan tahapan perbaikan, open items, dan rekomendasi jalur tindak lanjut.

### wayfinder

- [Log Keputusan Grilling](wayfinder/grilling-decisions.md) — rangkuman keputusan G1–G10 hasil sesi grilling atas Fase 1–4 (2026-11-26).

### plan

- [Fase 1 — Fondasi App Shell, Bug Kritis (P0) & Standardisasi Bahasa Indonesia](plan/phase-1-shell-p0-language.md) — spec lengkap + technical & UX blueprint untuk 4 grup sidebar, top bar kontekstual non-`<h1>`, seluruh bug P0, `admin-labels.ts`, dan 100% Bahasa Indonesia.
- [Fase 2 — Standardisasi Halaman Daftar, Tabel, Filter, URL State & Warna Semantik](plan/phase-2-lists-tables-semantic-colors.md) — spec lengkap + technical & UX blueprint + kontrak list/table untuk 5 komponen pola admin tipis, 2 pola aksi baris, klik nama produk, migrasi kontrol native di list, URL state, dan migrasi 17 file hardcoded colors.
- [Fase 3 — Standardisasi Form, Editor CMS, Auth, Mobile Polish & Hygiene](plan/phase-3-forms-editors-auth-mobile.md) — spec lengkap + technical & UX blueprint untuk `<Label required>`, `ReadOnlyInput`, `PasswordInput`, `AdminFormActions`, migrasi `BranchForm` ke `Select` shared, mobile `FooterForm`/`FooterLinkPicker`, `MarkdownEditor`, auth `<h1>`, dan hapus dead code `ProductForm.tsx`.
- [Fase 4 — Penyederhanaan Halaman Kompleks (`orders/[id]`, `discounts/[id]` UsagePanel & `notifications`)](plan/phase-4-complex-workflows-ux.md) — spec lengkap + technical & UX blueprint untuk dekomposisi & tab 2-lapis `orders/[id]`, migrasi `Select` `UsagePanel` diskon, dan alur `/admin/notifications` tanpa auto-`markAllRead` + `ConfirmDialog`.

## Referensi terkait

- [`.agents/skills/ux-design/SKILL.md`](../../.agents/skills/ux-design/SKILL.md) — pedoman wajib UX-first development dan konsistensi antar-page.
- [`docs/architecture/admin-app-shell.md`](../../docs/architecture/admin-app-shell.md) — kontrak layout & scroll shell admin.
- [`docs/architecture/ui-tokens.md`](../../docs/architecture/ui-tokens.md) — kontrak token warna, `--field`, `--placeholder`, `ReadOnlyInput`, dan penanda field wajib (`<Label required>`).
- [`docs/features/status-colors.md`](../../docs/features/status-colors.md) — kontrak warna status semantik store & admin.
- [`.scratch/codebase-ui-audit/index.md`](../codebase-ui-audit/index.md) — audit & perbaikan sebelumnya (Slice 1–4, termasuk Slice 3 UX Admin, Done 2026-11-25).
- [`.scratch/ux-design/index.md`](../ux-design/index.md) — riset UX dasar & spesifikasi warna status semantik.
