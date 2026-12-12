# Verifikasi cabang dan size — 12 Desember 2026

[Spec yang disetujui](../plan/pemilihan-cabang-dan-size.md). Pengguna meminta AGY Gemini 4 Neon Medium menulis implementasi dan orchestrator memverifikasi. Basis `47be35c` dengan perubahan lokal Fase 2 (grid 3/5 kolom dan kartu). Tidak ada izin menjalankan suite legacy penuh.

Context7 checkpoint: `/vitest-dev/vitest` — factory `vi.mock`; `/vercel/next.js` — `await searchParams`, termasuk array untuk key berulang (diperiksa juga di `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/page.md`); `/reactjs/react.dev` — reset state via key; `/drizzle-team/drizzle-orm-docs` — `inArray(column, values)`; `/microsoft/playwright` — `getByRole` berdasarkan nama aksesibel. React dan Drizzle memakai docs terkini karena versi patch tidak diindeks.

## Bukti

- RED detail: `npm run verify:unit:slice -- apps/store/src/features/products/resolve-product-selection.test.ts` gagal saat import karena resolver belum ada; belum ada assertion berjalan.

- GREEN detail: 16/16. RED katalog: import repository belum ada. GREEN: `npm run verify:unit:slice -- apps/store/src/features/products/list-product-size-availability-service.test.ts` 6/6. Typecheck `npm run verify:types:store` dan `npm run verify:types:admin` lulus. Perubahan grid Fase 2 masuk di `97a08c1` selama sesi; dipertahankan.
- Mock pertama: 16/20. Reproduksi lewat `.toSQL()`: proyeksi satu tabel menghilangkan qualifier sehingga predikat stok membandingkan ID varian dengan ID cabang. Setelah membungkus ekspresi SQL, korelasi kembali ke `product_variant.id`. Perbaikan lain: wrapping detail tablet, assertion dua link, URL preview admin diarahkan ke server mock.
- Mock akhir di `marketplace_discounts_test_e2e_shared`: `NEXT_PUBLIC_STORE_URL=http://localhost:3110 F3_REVIEW=1 npm run verify:batch:e2e -- e2e/store/stock-visibility-mock.spec.ts e2e/store/storefront-catalog-phase1-mock.spec.ts e2e/admin/homepage-carousel-manual-mock.spec.ts` → 20/20. Delapan capture manual dari run lulus di `playwright/mcp/fase-3/` diperiksa.

| AC | Status | Bukti |
|---|---|---|
| AC1 | Verified | Unit agregasi + stock-visibility mock: S/M/L tersedia, XL habis, M satu kali, label kosong dan tidak terhubung tidak muncul. |
| AC2 | Verified | Mock API dan UI: M/XL dicoret, filter dihapus memulihkan M; kasus stok null, tertahan, cabang nonaktif dan mapping tidak sah. |
| AC3 | Verified | Mock 22 produk, scroll 20→22, filter → 2, reset → 20; dua tautan, harga tanpa XL murah. Regresi katalog lulus pada DB demo. |
| AC4 | Verified | Resolver dan mock detail langsung: cabang pertama aktif, item GET cart sesuai; satu cabang juga terpilih. |
| AC5 | Verified | Mock link foto dan nama; fallback varian, harga dan gambar; ID asing dan parameter berulang. |
| AC6 | Verified | Mock ganti size/warna, jumlah, fokus, pilih manual via keyboard dan GET cart. |
| AC7 | Verified | Mock stok habis dan penolakan HTTP 400 saat stok berubah tanpa pindah cabang. |
| AC8 | Verified | Mock preview admin, beranda, fokus, keyboard, live region; review 320×700, 375×812, 768×1024, 1280×800: daftar pecahan membungkus, grid 3/5 kolom, CTA dan cabang tanpa overflow. |

## Verifikasi integrasi akhir — 12 Desember 2026

Semua pemeriksaan berikut memakai `DATABASE_URL` lokal ke `marketplace_discounts_test_e2e_shared`, bukan `storefront`. Pengguna menyetujui sinkronisasi, seed demo, lalu reset schema tes saat push pertama berhenti di dependensi FK `order_item_order_id_unique` (2BP01). Tidak ada koneksi lain saat reset. Schema `public` dibuat ulang, `npm run db:push` dan `SEED_MODE=demo npm run db:seed` berhasil. Context7 checkpoint: `/websites/orm_drizzle_team` — introspeksi dan konfirmasi push (docs terkini); perilaku prompt diperiksa pada CLI lokal.

- Unit serial awal: 261 gagal sebelum sinkronisasi; 2 gagal sesudahnya. Seed mengatur PPN 0%, dua simulasi diskon mengasumsikan 11%. Perluasan scope tes disetujui: `apps/admin/src/lib/discounts-administration.db.test.ts` mengisolasi 11% selama dua simulasi dan memulihkan konfigurasi dalam finally. Focused 19/19; nilai DB kembali 0% setelah focused, full dan E2E.
- `npm run test:unit -- --no-file-parallelism`: 2.649 lulus, 0 gagal, 39 dilewati (230 file lulus, 4 dilewati). Typecheck admin lulus setelah perubahan fixture; typecheck store lulus pada kode final.
- Mock: 17/20 setelah seed baru karena DOM streaming memuat duplikat sementara. Setelah locator dibatasi ke main, perintah mock tiga spec di atas lulus 20/20.
- Regresi harga awal 21/22 pada DB demo. Koreksi yang disetujui pada `e2e/store/product-detail.spec.ts`: OX-BLK-41 Rp1.400.000 tanpa diskon, SS-BLK-41 Rp750.000 dari Rp900.000 dengan coretan dan Hemat 17%. Setelah koreksi, 22/23: footer katalog juga terkena duplikasi DOM. Pengguna menyetujui pembatasan locator di `e2e/store/products.spec.ts` ke main.
- `E2E_PROVIDER_MOCKS=true npm run test:e2e -- e2e/store/products.spec.ts e2e/store/product-detail.spec.ts --workers=1 --reporter=line`: 23/23 termasuk setup. Hanya dua spec yang diizinkan, tanpa suite legacy penuh. Tidak ada perubahan aturan harga, pajak, schema sumber atau seeder.
