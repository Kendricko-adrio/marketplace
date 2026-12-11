# storefront-user-feedback

Navigasi artefak triage dan tindak lanjut masukan pengguna dari pengujian website storefront (`apps/store`). Aturan layout dan lifecycle: [panduan](../README.md).
Status plan hanya dicatat di sini. Status ticket tetap di masing-masing ticket.

## Status plan

| Plan / Fase | Status | Kesepahaman / approval | Verifikasi / blocker |
|---|---|---|---|
| [Fase 1 — Katalog & Urutan Size (#5, #8)](fase-1/research/katalog-dan-size.md) | Done (2026-12-07) | Disetujui user secara eksplisit ("tolong jalankan nomor 5 dan 8 terlebih dahulu", 2026-12-07; scope kecil single-session). | AC-1 s.d. AC-5 Verified: `verify:types:store` PASS; `lint:store` 0 errors; unit slice 16/16 PASS (`size-sort`, `list-storefront-filters`, `brands/route`, `categories/route`, `get-product-detail`); full `test:unit` 167 file (1.970 tests) non-DB PASS; E2E mock 3/3 PASS (`storefront-catalog-phase1-mock.spec.ts` 2/2 + `logging-mock.spec.ts` 1/1). Tanpa perubahan schema DB, tanpa commit/push. |
| [Fase 2 — Operasional, Ongkir & Cabang (#1, #4, #7)](fase-2/research/operasional-dan-cabang.md) | Done (2026-12-07) | Ditutup user tanpa perubahan kode ("tidak ada yang perlu di follow up karena memang seperti itu adanya", 2026-12-07). | Non-code / operasional sesuai kondisi environment testing; tidak ada tindak lanjut kode atau UX. |
| [Fase 3 — Onboarding `birthDate` (#6)](fase-3/research/onboarding-client.md) | Skipped / Ditutup (2026-12-07) | Ditutup user tanpa perubahan kode ("skip dan tutup saja", 2026-12-07). | Google OAuth default tidak mengirim `birthDate` (butuh *Sensitive Scope* & approval Google, dan tidak selalu tersedia); form `/onboarding` dipertahankan seperti saat ini. |
| [Fase 4 — PPN 0% & Tampilan Harga Customer (#2)](plan/ppn-zero-dan-tampilan-harga-customer-spec.md) | Done (2026-12-07) | Disetujui user, dikerjakan oleh agent AGY `t1v` (Gemini 4 Hydrogen Medium), dan direview koordinator `t1s` (2026-12-07). | AC-1 s.d. AC-6 Verified: `verify:types:store` PASS; `lint:store` 0 errors; unit slice 36/36 PASS (`seed-system-config` 7/7 + `order-pricing` 29/29); `test:unit` 197 file (2.333 tests) non-DB PASS; `verify:batch:e2e -- e2e/store/ppn-zero-display-mock.spec.ts` 3/3 PASS. Tanpa perubahan schema DB, tanpa commit/push. |
| [Fase 5 — Checkout Multi-Cabang (#3)](fase-5/plan/checkout-multi-cabang-spec.md) | Done (2026-12-08) | Spec disetujui user (2026-12-07), breakdown 6 tiket disetujui di `fase-5/ticket/` ([map](fase-5/ticket/map.md)), seluruh tiket 01–06 `resolved`. | AC-01 s.d. AC-10 Verified: `db:reset` + `drizzle-kit push --force` + `db:seed` PASS; non-disposable DB tests 5/5 files (58/58 PASS); disposable DB tests (`marketplace_discounts_test_final`, dibersihkan setelah run) 7/7 Fase 5 files PASS (termasuk `checkout-attempt-repository.db.test.ts` 39/39 PASS); `verify:types:store` & `verify:types:admin` 0 errors; `lint:store` & `lint:admin` 0 errors; seluruh unit test non-DB PASS; `verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` 7/7 PASS + cek bebas horizontal overflow desktop (`1280x800`) & mobile (`375x812`). Tanpa commit/push. |
| [Fase 5.1 — Perbaikan Bug Checkout Multi-Cabang](fase-5/plan/perbaikan-bug-multi-cabang-spec.md) | Done (2026-12-08) | Disetujui eksplisit oleh user 2026-12-08; dikerjakan via Herdr multi-agent (`t1k` orchestrator + Pi `gpt-6.1-terra` high workers) untuk seluruh 4 tiket 07–10 ([map-perbaikan](fase-5/ticket/map-perbaikan.md)), seluruh tiket `resolved`. | AC-01 s.d. AC-10 Verified: `verify:types:store` & `verify:types:admin` 0 errors; ESLint file terdampak 0 errors; seluruh 206 file unit test non-DB (2.395 tests) PASS (setelah update mock `orders/route.test.ts`); 3 file DB test PostgreSQL nyata (`checkout-attempt-repository.db.test.ts` 41/41 + `initialize-order-payment-service.db.test.ts` 8/8 + `discount-availability.db.test.ts` 12/12 = 61 passed pada disposable DB `marketplace_discounts_test_fase51`, dibersihkan setelah run); `verify:batch:e2e -- e2e/store/multi-branch-checkout-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts` 8/8 PASS (termasuk varian sama lintas cabang, promo picker multi-cabang, reset radio kurir + `stockResetVersion` saat `CHECKOUT_STOCK_ADJUSTED`, dan cek bebas horizontal overflow). Tanpa perubahan schema DB, tanpa commit/push. |

## Artefak

### Triage awal

- [Triage Feedback Pengguna Storefront (2026-12-07)](research/feedback-triage-2026-12-07.md) — catatan awal verbatim seluruh 8 masukan pengguna dan ringkasan triage.

### Per fase

- **fase-1/** — [Katalog & Ukuran Produk (#5, #8)](fase-1/research/katalog-dan-size.md) (kesulitan rendah; Done 2026-12-07).
- **fase-2/** — [Operasional, Pengiriman & Cabang (#1, #4, #7)](fase-2/research/operasional-dan-cabang.md) (Done / ditutup tanpa perubahan kode 2026-12-07).
- **fase-3/** — [Onboarding Customer (#6)](fase-3/research/onboarding-client.md) (Skipped / ditutup tanpa perubahan kode 2026-12-07).
- **fase-4/** — [PPN 0% & Tampilan Harga Customer (#2)](fase-4/research/ppn-dan-multi-cabang.md) (spec di `plan/`).
- **fase-5/** — [Research Arsitektur (#3)](fase-5/research/multi-cabang.md), [Research UI/UX](fase-5/research/ui-multi-cabang.md), [Spesifikasi Fase 5](fase-5/plan/checkout-multi-cabang-spec.md) (Done 2026-12-08), [Implementation Map (6 Tiket)](fase-5/ticket/map.md), [Spesifikasi Fase 5.1 — Perbaikan Bug](fase-5/plan/perbaikan-bug-multi-cabang-spec.md) (Draft 2026-12-08), dan [Implementation Map Perbaikan (4 Tiket: 07–10)](fase-5/ticket/map-perbaikan.md).

### plan

- [Spesifikasi Fase 4 — PPN 0% Default & Penyembunyian Baris PPN di UI Customer (#2)](plan/ppn-zero-dan-tampilan-harga-customer-spec.md) — In Progress.

## Referensi terkait

- [docs/features/jubelio-sync.md](../../docs/features/jubelio-sync.md) — dokumentasi sync master data Jubelio dan parameter `JUBELIO_SYNC_MAX_PRODUCTS`.
- [docs/jubelio-api/shipment-v1.8.md](../../docs/jubelio-api/shipment-v1.8.md) — kontrak API Jubelio Shipment dan catatan host/kredensial sandbox.
- [jubelio-sales-api-switching index](../jubelio-sales-api-switching/index.md) — konteks kontrak pajak PPN checkout (`provider3`) terhadap Sales Order Jubelio.
- [pengiriman-ke-rumah-jubelio index](../pengiriman-ke-rumah-jubelio/index.md) — konteks fitur pengiriman & quote ongkir.
- [branch-shipping-regions index](../branch-shipping-regions/index.md) — konteks konfigurasi wilayah asal kirim per cabang.
- [checkout-simplification index](../checkout-simplification/index.md) — konteks alur checkout storefront.
