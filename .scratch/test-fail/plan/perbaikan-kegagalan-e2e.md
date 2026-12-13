# Plan: Perbaikan 24 Kegagalan E2E dan 16 Tes Terblokir

> Status plan secara keseluruhan dicatat di [`../index.md`](../index.md).
> Dokumen ini menyintesis temuan [`kegagalan-e2e-2026-12-13.md`](../research/kegagalan-e2e-2026-12-13.md), verifikasi kode/log/snapshot `error-context.md`, serta keputusan produk yang sudah dikunci sebelumnya (termasuk [`grilling-decisions.md`](../../admin-ui-consistency/wayfinder/grilling-decisions.md)).

## Tujuan / Motivasi

Setelah pemisahan discovery Playwright (default vs mock) diperbaiki, eksekusi penuh suite default (171 tes) dan 3 spec mock tambahan (23 tes) mengungkap **24 kasus gagal** (D1–D22, M1–M2) serta **16 tes tidak berjalan** akibat blok `mode: "serial"` berhenti setelah kegagalan lebih awal.

Investigasi membuktikan tidak ada kegagalan yang disebabkan oleh Fase 4 (filter katalog). Seluruh kegagalan terbagi menjadi 3 akar masalah utama:

1. **Bug aplikasi nyata (2 kasus):**
   - **D9:** `reconcileJubelioSalesOperations()` memanggil `getDefaultJubelioSalesGateway()` secara eager sebelum loop, sehingga triage DB-only untuk operasi `create` yang stale gagal ketika gateway Jubelio tidak aktif (`JUBELIO_SALES_TEST_ACCOUNT_ENABLED=false`).
   - **M1:** Hydration mismatch di `apps/store/src/app/account/page.tsx` (`AvatarFallback` merender `??` di SSR vs `JD` di client), yang bersama React Strict Mode memicu fetch ganda `/api/orders` saat mount dan menggagalkan pengujian error state.
2. **Test / assertion usang terhadap perubahan UI/alur yang sudah disengaja (15 kasus):** D1–D5, D7, D8, D10–D18, D22 — termasuk D14 yang sudah diputuskan di **G8** (`grilling-decisions.md`: hapus auto-`markAllRead()` di `/admin/notifications`), D11 di **G7** (`Aktivitas pengiriman` pindah ke tab `Diagnostik & Riwayat`), dan D17 di **G3** (ikon `ExternalLink` pindah ke kolom `Aksi`).
3. **Bug fixture / cleanup test & asumsi seed (7 kasus):** D6, D9 *(cleanup)*, D19, D20, D21, M2 — termasuk FK `orders_user_id_client_id_fk` (`onDelete: "restrict"`), pemilihan `sbyBranchId` di `rbac-security.spec.ts` yang tidak sengaja mengambil cabang `HQ`, serta mock browser untuk halaman PDP SSR.

Plan ini menyelesaikan seluruh kelompok tersebut secara terisolasi tanpa mengubah perilaku bisnis/UI yang sudah disetujui dan tanpa melemahkan assertion keamanan.

## Scope & Acceptance Criteria

Plan ini mencakup 4 kelompok perbaikan yang dapat diverifikasi secara independen:

| AC | ID Kasus | Kriteria Penerimaan yang Dapat Diamati |
|---|---|---|
| **AC-01** | **D9** *(backend)* | `reconcileJubelioSalesOperations()` hanya me-resolve `getDefaultJubelioSalesGateway()` saat benar-benar memproses cabang `cancel` (lazy). Saat `JUBELIO_SALES_TEST_ACCOUNT_ENABLED=false`, sweep tetap menandai operasi `create` yang `dispatched_unknown` + stale ke `manual_review` (`marked >= 1`) dan lulus unit test baru di `jubelio-sales-settlement.test.ts` serta E2E `e2e/store/sales-recovery.spec.ts`. |
| **AC-02** | **M1** *(app + mock test)* | Halaman `/account` dan `/account?tab=orders` tidak lagi menghasilkan React hydration mismatch pada `AvatarFallback` / identitas user di log browser. `e2e/store/slice2-ux-store-mock.spec.ts` AC-1 memakai flag kegagalan eksplisit (tahan Strict Mode), menampilkan `"Gagal memuat pesanan"`, lalu pulih ke `"Belum ada pesanan"` setelah klik `"Coba Lagi"`. |
| **AC-03** | **M2** *(mock test)* | `e2e/store/slice2-ux-store-mock.spec.ts` AC-4/AC-5/AC-6 menyiapkan fixture produk dengan varian `"All Size"` di DB (atau memakai fixture yang tersedia di sisi server) beserta cleanup, sehingga PDP SSR merender tombol `"All Size"` tanpa terpotong (`scrollWidth <= clientWidth`), bukan 404. |
| **AC-04** | **D1–D5, D8** | `e2e/store/checkout-stock-adjustment.spec.ts` seluruh 8 tes lulus: D1 mencocokkan copy dialog stok terbaru (`cart/page.tsx`) sekaligus memverifikasi item tetap di keranjang & tidak terpilih; helper `reviewContact()` mengikuti alur checkout 2 tahap (mengisi telepon & email sebelum klik `Lanjut` ke `Pembayaran`). |
| **AC-05** | **D6, D7** | `e2e/store/checkout.spec.ts` (D6) menyiapkan fixture produk/varian yang benar-benar tanpa `provider_stock_synced_at` beserta cleanup sehingga proteksi tombol `Masukkan Keranjang` disabled teruji deterministik dan 8 tes serial sesudahnya tidak terblokir. `e2e/store/onboarding.spec.ts` (D7) memverifikasi user lolos onboarding di `/account` (tab default `Profil`) serta akses tab `Pesanan` secara terpisah. |
| **AC-06** | **D9** *(cleanup)*, **D20** | `e2e/store/sales-recovery.spec.ts` dan `e2e/admin/sales-review-queue.spec.ts` menghapus fixture dalam urutan FK (`jubelio_sales_operation` → `orders` → `"client"`) di `beforeAll` maupun `afterAll` tanpa error `orders_user_id_client_id_fk`. |
| **AC-07** | **D10–D18, D22** | Seluruh spec admin yang terdampak perubahan UI/UX `5098255` & `47be35c` diselaraskan ke kontrak UI terbaru (D10 `exact: true`, D11 klik tab `Diagnostik & Riwayat`, D12 kolom `Aksi`, D13 `role="radio"` & copy konsekuensi, D14 klik eksplisit `"Tandai Semua Dibaca"` sesuai G8, D15 `role="link"` `"Kembali ke Pesanan"`, D16 scope badge ke kolom `Status`, D17 `exact: true` / kolom nama, D18 `role="link"` `"Pesanan"`, D22 `aria-label="Aksi untuk Reset E2E Target"`), dan seluruh tes serial sesudahnya di `cms.spec.ts`, `notifications.spec.ts`, dan `orders.spec.ts` ikut berjalan dan lulus. |
| **AC-08** | **D19, D21** | `e2e/admin/products.spec.ts` (D19) mencocokkan Home Branch `hqmanager` sesuai seed (`"HQ"`). `e2e/admin/rbac-security.spec.ts` (D21) memastikan `sbyBranchId` memilih cabang Surabaya (bukan `Jakarta Pusat` dan bukan cabang `HQ` milik `hqmanager`), dan menguji penolakan 404 untuk cross-branch maupun aktor tanpa Home Branch (`branch_id = NULL`) tanpa melonggarkan kontrak keamanan `verify-pickup`. |
| **AC-09** | **Verifikasi akhir** | Typecheck (`verify:types:store`, `verify:types:admin`), unit test (`npm run test:unit`), `verify:batch:e2e` untuk `slice2-ux-store-mock.spec.ts`, serta verifikasi E2E default untuk seluruh 14 spec yang diperbaiki (membutuhkan izin eksplisit untuk eksekusi suite default) lulus tanpa kegagalan maupun tes terblokir. |

## Approval

- Kesepahaman bersama dikonfirmasi user: `Approved` (2026-12-13)
- Complete scope dan acceptance/verify criteria disetujui user: `Approved` (2026-12-13, termasuk delegasi Herdr multi-agent dengan worker `pi` model `opencode-go/glm-5.3` thinking `high`)
- Izin eksekusi E2E default (`npm run test:e2e -- <spec>`) pada DB tes disposable lokal: `Approved` (bagian dari AC-09 plan yang disetujui)

Jangan menandai plan atau fitur ini `Ready` selama approval masih pending. Approval plan tidak menyetujui subagent, commit, remote access, atau deployment.

## Non-scope

- Mengubah kebijakan keamanan `verify-pickup`, skema database, atau aturan `onDelete: "restrict"` pada `orders`.
- Mengubah perilaku UI/UX yang sudah disepakati di `admin-ui-consistency` (G3, G7, G8) atau alur checkout 2 tahap.
- Menjalankan penuh 56 spec mock (`playwright.mock.config.ts`) di luar `slice2-ux-store-mock.spec.ts` dan spec katalog terkait.
- Mengaktifkan transaksi provider live (`JUBELIO_SALES_TEST_ACCOUNT_ENABLED=true`) atau mengubah data produksi/staging.
- Membersihkan warning non-blocking Next.js (`Image width/height`, `metadataBase`, `tiptap` warning) kecuali terkait langsung dengan kegagalan di atas.

## Rancangan teknis

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/lib/jubelio-sales-settlement.ts` | modify | Ubah pemanggilan `getDefaultJubelioSalesGateway()` di `reconcileJubelioSalesOperations()` menjadi lazy (hanya dipanggil di cabang `cancel` yang membutuhkan GET ke gateway), agar triage DB-only `create` stale tetap berjalan saat gateway nonaktif. | service / lib | `apps/store/src/lib/jubelio-sales-settlement.test.ts` & `e2e/store/sales-recovery.spec.ts` |
| `apps/store/src/lib/jubelio-sales-settlement.test.ts` | modify | Tambah unit test yang membuktikan `reconcileJubelioSalesOperations()` menandai operasi `create` stale tanpa memanggil/me-resolve gateway (bahkan saat default gateway melempar error). | unit test | `npm run verify:unit:slice -- apps/store/src/lib/jubelio-sales-settlement.test.ts` |
| `apps/store/src/app/account/page.tsx` | modify | Tambah guard `mounted` untuk `displayUser`/`initials` di `AccountContent` agar render SSR dan pass hydration pertama di client identik (menghilangkan hydration mismatch `??` vs `JD`). | UI component | `e2e/store/slice2-ux-store-mock.spec.ts` |
| `e2e/store/slice2-ux-store-mock.spec.ts` | modify | M1: ganti counter `ordersCalls === 1` menjadi flag eksplisit `shouldFail` yang tahan Strict Mode. M2: buat fixture produk `"All Size"` di DB (dengan cleanup) agar PDP SSR merender varian tersebut tanpa 404. | E2E mock test | `npm run verify:batch:e2e -- e2e/store/slice2-ux-store-mock.spec.ts` |
| `e2e/store/checkout-stock-adjustment.spec.ts` | modify | D1: selaraskan assertion copy dialog stok ke `cart/page.tsx`. D2–D5, D8: perbarui helper `reviewContact()` ke alur checkout 2 tahap (isi kontak sebelum klik `Lanjut`). | E2E test | `e2e/store/checkout-stock-adjustment.spec.ts` |
| `e2e/store/checkout.spec.ts` | modify | D6: buat fixture produk/varian tanpa `provider_stock_synced_at` di DB (dengan cleanup) alih-alih mengandalkan `classic-leather-oxford-formal` dari seed. | E2E test | `e2e/store/checkout.spec.ts` |
| `e2e/store/onboarding.spec.ts` | modify | D7: verifikasi lolos onboarding di `/account` (tab default `Profil`, mis. tombol `"Simpan Perubahan"`) dan/atau cek `/account?tab=orders` secara eksplisit. | E2E test | `e2e/store/onboarding.spec.ts` |
| `e2e/store/sales-recovery.spec.ts` | modify | D9: perbaiki urutan cleanup di `beforeAll` & `afterAll` menjadi `jubelio_sales_operation` → `orders` → `"client"`. | E2E test | `e2e/store/sales-recovery.spec.ts` |
| `e2e/admin/sales-review-queue.spec.ts` | modify | D20: perbaiki urutan cleanup di `beforeAll` & `afterAll` menjadi `jubelio_sales_operation` → `orders` → `"client"`. | E2E test | `e2e/admin/sales-review-queue.spec.ts` |
| `e2e/admin/cms.spec.ts` | modify | D10: persempit locator cell judul menjadi `getByRole("cell", { name: PAGE_TITLE, exact: true })`. | E2E test | `e2e/admin/cms.spec.ts` |
| `e2e/admin/delivery-actions.spec.ts` | modify | D11: klik tab `"Diagnostik & Riwayat"` sebelum mengecek region `"Aktivitas pengiriman"`, lalu kembali ke `"Pemenuhan & Ringkasan"` untuk klik `"Catat serah terima"`. D13: gunakan `getByRole("radio", { name: "Barang rusak", exact: true })` dan selaraskan assertion copy konsekuensi. | E2E test | `e2e/admin/delivery-actions.spec.ts` |
| `e2e/admin/delivery-queues.spec.ts` | modify | D15: ganti `getByRole("button", { name: "Kembali ke Pesanan" })` menjadi `getByRole("link", { name: "Kembali ke Pesanan" })`. | E2E test | `e2e/admin/delivery-queues.spec.ts` |
| `e2e/admin/notifications.spec.ts` | modify | D14: sesuai keputusan G8 (`grilling-decisions.md`), klik tombol `"Tandai Semua Dibaca"` secara eksplisit di halaman `/admin/notifications` sebelum memverifikasi `"Tidak ada notifikasi baru"`. | E2E test | `e2e/admin/notifications.spec.ts` |
| `e2e/admin/orders-presentation.spec.ts` | modify | D12: perbarui ekspektasi header kolom terakhir `"Detail"` → `"Aksi"`. D18: ganti `nav.getByRole("button", { name: "Pesanan", exact: true })` → `nav.getByRole("link", { name: "Pesanan", exact: true })`. | E2E test | `e2e/admin/orders-presentation.spec.ts` |
| `e2e/admin/orders.spec.ts` | modify | D16: scope pencarian badge status ke kolom `Status` (`td:nth-child(5)`) agar tidak terhitung ganda dengan kolom `Pembayaran` (`Menunggu Pembayaran`). | E2E test | `e2e/admin/orders.spec.ts` |
| `e2e/admin/products.spec.ts` | modify | D17: persempit locator `AirRunner Pro Running Shoes` ke cell nama (`exact: true`). D19: cocokkan Home Branch `hqmanager` ke `"HQ"` (sesuai `seed.ts`). | E2E test | `e2e/admin/products.spec.ts` |
| `e2e/admin/rbac-security.spec.ts` | modify | D21: pastikan `sbyBranchId` memilih cabang Surabaya (bukan `Jakarta Pusat` dan bukan `HQ` milik `hqmanager`), dan tambahkan/pastikan verifikasi 404 untuk aktor tanpa Home Branch (`branch_id = NULL`) maupun cross-branch. | E2E test | `e2e/admin/rbac-security.spec.ts` |
| `e2e/admin/users.spec.ts` | modify | D22: perbarui locator tombol menu aksi menjadi `row.getByRole("button", { name: "Aksi untuk Reset E2E Target" })`. | E2E test | `e2e/admin/users.spec.ts` |

Kontrak export:
- Tidak ada perubahan signature export publik. `reconcileJubelioSalesOperations(limit?: number, options?: { staleCutoffMs?: number })` mempertahankan signature dan return type yang sama persis.

Keputusan struktur:
- **Keputusan:** Lazy-load `gateway` di dalam `reconcileJubelioSalesOperations()` (variabel lokal `let gateway: JubelioSalesGateway | null = null` dengan helper `resolveGateway()`). · **Alasan:** Meminimalkan perubahan, tidak menambah dependensi baru, dan memastikan operasi DB-only (`create` stale → `manual_review`) tetap resilien saat gateway nonaktif atau belum dikonfigurasi. · **Ditolak:** Mengaktifkan `JUBELIO_SALES_TEST_ACCOUNT_ENABLED=true` di E2E default (berisiko menyentuh jaringan/konfigurasi provider di luar scope).
- **Keputusan:** Menghapus fixture anak sebelum parent di `sales-recovery.spec.ts` dan `sales-review-queue.spec.ts`. · **Alasan:** Menghormati invariant domain `onDelete: "restrict"` pada `orders.user_id`. · **Ditolak:** Mengubah FK menjadi `CASCADE` (melanggar proteksi riwayat transaksi).

Discovery:
- Tidak ada path unknown yang tersisa. Seluruh 18 file sudah diinspeksi langsung.

## Rancangan UX

- **Cakupan UI:** Satu-satunya perubahan kode UI adalah perbaikan hydration mismatch pada `apps/store/src/app/account/page.tsx`. Tidak ada perubahan layout, warna, typography, atau copy baru.
- **Halaman referensi:** `apps/store/src/app/account/page.tsx` (tetap mempertahankan tampilan & komponen existing `Avatar`, `Card`, `Button`).
- **Component reuse map:** Seluruh komponen existing di `apps/store/src/components/ui/*` tetap dipakai tanpa komponen baru.
- **State matrix (hanya area terdampak — kartu identitas sidebar `/account`):**
  - **SSR / Pre-hydration:** Avatar menampilkan `??`, nama menampilkan `"Memuat..."`, email kosong `""`.
  - **Mounted + Session siap:** Avatar menampilkan inisial nama (mis. `"JD"`), nama menampilkan `user.name`, email menampilkan `user.email`.
  - **Error daftar pesanan (`?tab=orders`):** Menampilkan `"Gagal memuat pesanan"` + tombol `"Coba Lagi"` (tanpa tertutup fetch ganda).
  - **Empty daftar pesanan:** Menampilkan `"Belum ada pesanan"` + tombol `"Mulai Belanja"`.
- **Viewport & Accessibility:** Diverifikasi ulang pada `slice2-ux-store-mock.spec.ts` (desktop 1280×800 & mobile 390×844), nol console error hydration mismatch, dan nol overflow/clipping pada tombol `"All Size"`.

## Fitur (Urutan Implementasi)

| # | Fitur | Status | verify: | Catatan |
|---|---|---|---|---|
| 1 | Perbaikan bug backend D9 (lazy gateway di `reconcileJubelioSalesOperations`) + unit test & cleanup FK D9/D20 | Draft | `npm run verify:unit:slice -- apps/store/src/lib/jubelio-sales-settlement.test.ts` + `sales-recovery.spec.ts` + `sales-review-queue.spec.ts` | Slice 1: TDD RED→GREEN untuk unit test lazy gateway, lalu perbaiki cleanup FK. |
| 2 | Perbaikan bug hydration M1 di `/account` + perbaikan mock & fixture SSR M1/M2 | Draft | `npm run verify:types:store` + `npm run verify:batch:e2e -- e2e/store/slice2-ux-store-mock.spec.ts` | Slice 2: selesaikan 2 kegagalan di suite mock. |
| 3 | Penyelarasan spec Store default (D1–D8): `checkout-stock-adjustment`, `checkout`, `onboarding` | Draft | `e2e/store/checkout-stock-adjustment.spec.ts`, `e2e/store/checkout.spec.ts`, `e2e/store/onboarding.spec.ts` (`--workers=1`) | Slice 3: membuka kembali 8 tes serial di `checkout.spec.ts`. |
| 4 | Penyelarasan spec Admin default (D10–D19, D21, D22): UI/UX admin & fixture `rbac-security` | Draft | 9 spec admin terdampak (`--workers=1`) | Slice 4: membuka kembali 8 tes serial di `cms`, `notifications`, `orders`. |
| 5 | Final verification gate (typecheck, full unit, mock batch, dan re-run spec E2E terdampak) | Draft | `verify:types:store`, `verify:types:admin`, `npm run test:unit`, `verify:batch:e2e`, dan re-run default E2E sesuai izin | Slice 5: audit seluruh AC-01 s.d. AC-09 sebelum klaim selesai. |

## Implementation notes

- Jalankan implementasi secara berurutan dari Slice 1 ke Slice 5 (mulai dari bug aplikasi nyata agar test tidak pernah mengakali bug).
- **Context7 checkpoint sebelum Slice 1–2:** tidak ada API eksternal baru yang ditambahkan (hanya refactor lazy call lokal di `jubelio-sales-settlement.ts` dan `useEffect` `mounted` standar React di `account/page.tsx`); bila menyentuh API Playwright/Drizzle baru saat menulis fixture DB, lakukan lookup Context7 terlebih dahulu.
- Sebelum menjalankan spec E2E default (`npm run test:e2e`), pastikan `DATABASE_URL` menunjuk DB tes lokal disposable, tidak memakai server dev yang sedang aktif, dan izin eksekusi suite default telah diberikan oleh user.
- Perhatikan pembersihan sisa fixture dari run sebelumnya (`e2e-jso-recovery-client`, `e2e-review-queue-client`) akan otomatis tertangani oleh urutan `DELETE` FK di `beforeAll` begitu Slice 1 diterapkan — tidak perlu reset DB manual.

## Deviation log

| Ticket / slice | Rencana (path/kontrak) | Aktual | Alasan | Dampak |
|---|---|---|---|---|
| — | — | — | — | — |

## Open questions

- Tidak ada pertanyaan produk terbuka (keputusan D14 sudah dikunci di **G8** [`grilling-decisions.md`](../../admin-ui-consistency/wayfinder/grilling-decisions.md#L18); D11 di **G7**; D17 di **G3**). Jika Anda ingin mengubah keputusan G8 (mengembalikan auto-`markAllRead()` di `/admin/notifications`), sebutkan saat review plan ini.

## Retirement checklist (saat plan mencapai Done)

- [ ] Semua fitur lulus `verify:` (unit test, typecheck, mock E2E, dan default E2E sesuai izin).
- [ ] Seluruh 24 kasus gagal (D1–D22, M1–M2) dan 16 tes yang sebelumnya tidak berjalan terverifikasi lulus (atau tercatat jelas bila `skipped` karena `sandboxEnabled`/`STAGING_SMOKE`).
- [ ] File plan tetap disimpan di `.scratch/test-fail/plan/perbaikan-kegagalan-e2e.md` bersama research dan evidence.
- [ ] Entri `.scratch/test-fail/index.md` diperbarui ke **Done** dengan tanggal dan ringkasan hasil verifikasi.
