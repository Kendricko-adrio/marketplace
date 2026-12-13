# Verifikasi Target Voucher Brand dan Produk (Fase 6) — 13 Desember 2026

[Spec yang disetujui](../plan/target-voucher-brand-dan-produk.md) · [Riset & grilling](../research/target-voucher.md) · [Indeks feedback](../../index.md) · [Administrasi diskon](../../../../docs/features/discount-administration.md) · [Redemption diskon](../../../../docs/features/discount-redemption.md) · [API reference](../../../../docs/api-reference.md)

> **Status penutupan:** **Done (2026-12-13)** — seluruh **AC1–AC12 Verified** oleh orchestrator pada database disposable `marketplace_discounts_test_f6_t4x` (PostgreSQL `16.14`, `db:push` + seed demo) dengan provider lokal loopback.
>
> **Batas operasional & deployment:** **DB development lokal TIDAK diubah** dalam verifikasi ini. Jika aplikasi baru membaca kolom `discount_offer_revision.goods_target` sebelum migrasi `0060_curved_lockheed.sql` diterapkan pada DB target, query akan gagal. Rollout dan sinkronisasi DB dilakukan terpisah (urutan wajib: schema → semua reader → publish; jangan rollback ke reader lama selama promo bertarget aktif). Tidak ada konfigurasi deployment baru.

## Ringkasan bukti gate verifikasi (2026-12-13)

| Gate / Pemeriksaan | Hasil | Perintah & bukti aktual orchestrator |
|---|---|---|
| Typecheck admin & store (`L0`) | **PASS** | `npm run verify:types:admin` dan `npm run verify:types:store` lulus tanpa error tipe. |
| DB disposable uji | **READY** | Database baru `marketplace_discounts_test_f6_t4x` (PostgreSQL `16.14`) disiapkan dengan `db:push` + seed demo. |
| Unit & DB integration suite (`L2`) | **PASS** | `npm run test:unit -- --no-file-parallelism --reporter=dot` (konfigurasi PPN `0%`, `jubelio.salesTaxId = 1`): **244 file lulus, 4 skip; 2.830 passed, 39 skipped, 0 failed** — mencakup unit domain target/pricing/eligibility serta integrasi PostgreSQL target, locking, dan concurrency. |
| Mock E2E batch (`L2`) | **PASS** | `npm run verify:batch:e2e -- e2e/admin/discounts-admin-mock.spec.ts e2e/store/discounts-coupon-mock.spec.ts e2e/store/multi-branch-checkout-mock.spec.ts` pada DB disposable (PPN `11%`, `jubelio.salesTaxId = -2`): **33/33 passed**. |
| Non-mock E2E deterministik (`L2`) | **PASS** | `npm run test:e2e -- e2e/store/target-voucher.spec.ts --reporter=line` pada DB disposable (PPN `11%`, `jubelio.salesTaxId = -2`, provider lokal loopback): **4/4 passed** (termasuk 2 setup + skenario AC6/AC10/AC4 lintas cabang alokasi `15.000/25.000/0`, snapshot pasca ganti brand saat replay AC4 lulus, kuota habis, dan skenario AC9 review basi total sama + invalidasi browser `"Lanjut tanpa promo"`). |
| Review manual UX aktual (3 viewport) | **PASS** | Review manual orchestrator atas 9 screenshot dari run sukses `playwright/results/mock/*viewport*/ux-{360,768,1280}.png` (`360×800`, `768×1024`, `1280×800`): editor + picker target, checkout minimum kurang, dan state invalidasi promo; daftar scroll tanpa overflow, CTA terjangkau, alasan terlihat, tombol bayar terkunci saat promo gugur, konsisten dengan dialog editor dan checkout existing. |

### Catatan observasi UI/browser non-blocking

- **Toast draft admin:** toast `"Draft tersimpan"` sementara menimpa sebagian judul halaman admin (bukan CTA atau kontrol tindakan).
- **Warning konsol browser:** tercatat warning aspect ratio logo dan `Select` uncontrolled/controlled yang merupakan observasi minor existing, tidak memengaruhi kontrak fungsional maupun aksesibilitas target voucher.

## Cakupan Acceptance Criteria (AC1–AC12)

| AC | Status | Bukti terverifikasi (2026-12-13) |
|---|---|---|
| AC1 | **Verified** | Mode tunggal (`all`/`brands`/`products`), larangan daftar kosong/campuran/ongkir, serta guard `401` anon & `403` viewer pada `GET /api/admin/discounts/target-options` dan `PUT /api/admin/discounts/[id]/draft` lulus pada `npm run test:unit` (`discount-target.test.ts`, `discount-draft.test.ts`, `discount-configuration.db.test.ts` — bagian dari `2.830 passed`), `discounts-admin-mock.spec.ts` (bagian dari `33/33`), dan `target-voucher.spec.ts` (`4/4`). |
| AC2 | **Verified** | Pencarian nama/SKU unik per produk induk (`EXISTS` pada `product_variant` + `matchedSkus`), filter brand, pagination 20/halaman lintas halaman 1 ↔ 2, batal Escape, dan retry error picker tanpa menggandakan produk atau menghilangkan pilihan lulus pada `discount-configuration.db.test.ts` (`2.830 passed`) dan `discounts-admin-mock.spec.ts` (`33/33`). |
| AC3 | **Verified** | Simpan & buka ulang draft v2, simulasi dengan varian katalog nyata (`simulate-discount-configuration-service.ts`), review diff + fingerprint target, publish atomik (`schema_version = 2`, `goods_target` immutable), penolakan review basi (`409 STALE_REVISION`), revisi lama tidak berubah, dan histori revisi lulus pada `discount-configuration.db.test.ts` (`2.830 passed`), `discounts-admin-mock.spec.ts` (`33/33`), dan `target-voucher.spec.ts` (`4/4`). |
| AC4 | **Verified** | Varian baru pada produk induk, perubahan brand produk di katalog, produk tanpa brand, kecocokan ID produk tetap, serta order yang sudah diterima tidak berubah lulus pada `discount-target.test.ts`, `target-promo.db.test.ts` (`2.830 passed`), dan dibuktikan end-to-end pada `target-voucher.spec.ts` (`4/4`: ubah brand produk Adidas AC6 menjadi non-target pasca order diterima → replay `200` orderGroupId sama, `pricing_snapshot` & `order_discount_allocation` tetap `15.000/25.000/0` dan `1` redemption). |
| AC5 | **Verified** | Minimum belanja dan potongan hanya menghitung subtotal barang target setelah Markdown × Qty (nominal dibatasi subtotal target, persentase + plafon, sisa pembulatan deterministik) sesuai tabel contoh acuan spec lulus pada `discount-target.test.ts`, `discount-pricing.test.ts`, `discount-eligibility.test.ts`, `multi-branch-pricing.test.ts`, dan `target-promo.db.test.ts` (`2.830 passed`). |
| AC6 | **Verified** | Lintas cabang (`150.000` + `250.000` target + `100.000` non-target, min `400.000`, `10%` → diskon grup `40.000`, alokasi `15.000 / 25.000 / 0`, net barang grup `460.000`, `0` baris alokasi untuk non-target, `1` `discount_redemption`, `discount_offer_usage` & `discount_client_usage` sesuai nilai aktual, serta `disc_amount` provider lokal identik) lulus pada `multi-branch-pricing.test.ts`, `target-promo.db.test.ts` (`2.830 passed`), dan alur nyata `target-voucher.spec.ts` (`4/4`). |
| AC7 | **Verified** | Penyaringan promo publik tanpa kecocokan sebelum ranking/pagination >10 promo (tanpa duplikat/halaman kosong), promo minimum kurang tampil nonaktif dengan selisih tepat basis barang target, dan tombol **Lihat target** tetap aktif membuka daftar nama target tanpa meninggalkan checkout lulus pada `promo-ranking.test.ts`, `target-promo.db.test.ts` (`2.830 passed`), dan `discounts-coupon-mock.spec.ts` (`33/33`). |
| AC8 | **Verified** | Kode manual valid tunduk pada aturan target yang sama, penolakan aman + tombol **Lihat target**, tidak bocor di daftar publik/log, dan tidak menghapus promo valid yang sedang aktif lulus pada `target-promo.db.test.ts` (`2.830 passed`) dan `discounts-coupon-mock.spec.ts` (`33/33`). |
| AC9 | **Verified** | Perubahan katalog/keranjang yang menggugurkan promo menahan pembayaran (`Bayar Sekarang` nonaktif) hingga pemilihan promo baru atau konfirmasi eksplisit **Lanjut tanpa promo** (+ re-review), dan review basi ditolak `409 CHECKOUT_REVIEW_REQUIRED` walau nominal total sama saat penerima alokasi berpindah lulus pada `checkout-review.test.ts`, `target-promo.db.test.ts` (`2.830 passed`), `discounts-coupon-mock.spec.ts` (`33/33`), dan `target-voucher.spec.ts` (`4/4`). |
| AC10 | **Verified** | Preview/simulasi tidak mengonsumsi kuota; retry idempoten (`200`, `orderGroupId` sama) tidak membuat redemption atau SO kedua; batas kuota `1` menolak pemakaian berikutnya (`409 PROMO_CAPACITY_UNAVAILABLE`) dan uji locking/concurrency DB lulus pada `target-promo.db.test.ts` (`2.830 passed`) serta `target-voucher.spec.ts` (`4/4`). |
| AC11 | **Verified** | Kompatibilitas voucher legacy (`schema_version = 1`, `goods_target = NULL`), semua produk, subsidi ongkir, pickup/delivery, Markdown, satu slot promo, serta penolakan fail-closed untuk target rusak/asing lulus pada regresi penuh `npm run test:unit` (`2.830 passed`), `verify:batch:e2e` (`33/33`), dan `target-voucher.spec.ts` (`4/4`). |
| AC12 | **Verified** | Konsistensi editor admin dan checkout (loading, gagal/retry, empty, viewer read-only, keyboard/fokus, dan 3 viewport `360×800`, `768×1024`, `1280×800`) lulus pada `verify:batch:e2e` (`33/33`) dan dikonfirmasi melalui review manual orchestrator atas 9 screenshot (`playwright/results/mock/*viewport*/ux-{360,768,1280}.png`). |

## Context7 checkpoint (tercatat dari orchestrator)

| Library ID | API / perilaku yang diverifikasi | Penggunaan di Fase 6 |
|---|---|---|
| `/drizzle-team/drizzle-orm-docs` | `jsonb().$type<T>()` bersifat compile-time typing saja (runtime wajib divalidasi strict) dan `check(name, sql)` pada table constraints | `packages/db/src/schema/discounts.ts` (`goodsTarget`, `draftConfiguration`, CHECK `discount_offer_revision_goods_target_shape` & `versions_supported`) |
| `/vitest-dev/vitest` | `test.each` untuk pengujian matriks skenario deterministik | Unit tests domain target, pricing, dan eligibility |
| `/vercel/next.js` | `NextRequest.nextUrl.searchParams` dan `NextResponse.json` pada App Router route handlers | `apps/admin/src/app/api/admin/discounts/target-options/route.ts` dan route checkout/diskon terkait |
| `/reactjs/react.dev` | `useEffect` cleanup flag untuk mengabaikan respons fetch yang basi (`ignore`) | `apps/admin/src/app/admin/discounts/[id]/discount-target-picker.tsx` |
| `/microsoft/playwright` | `getByRole("checkbox", ...)` dengan `.check()` dan `expect(...).toBeChecked()` | `e2e/admin/discounts-admin-mock.spec.ts`, `e2e/store/discounts-coupon-mock.spec.ts`, dan `e2e/store/target-voucher.spec.ts` |

## Deviasi dari spec

1. **Copy alert promo gugur pada checkout (`apps/store/src/components/checkout/PromoSelector.tsx#L55`):**
   - **Spec:** mengusulkan judul alert `"Promo tidak lagi berlaku."` pada tabel state UX.
   - **Implementasi aktual:** mempertahankan heading alert existing `"Promo sebelumnya tidak lagi berlaku"` agar konsisten dengan perilaku dan test regresi existing; alasan aman, selisih total comparable, pemblokiran tombol `"Bayar Sekarang"`, serta tombol `"Pilih promo lain"` dan `"Lanjut tanpa promo"` tetap ditampilkan.
2. **Script backfill draft (`packages/db/src/backfill-discount-drafts.ts#L52-L91`):**
   - **Implementasi aktual:** `configurationFromLegacy` hanya membentuk input legacy `draftSchemaVersion: 1` (yang oleh `parseDiscountDraftConfiguration` dinormalisasi menjadi `draftSchemaVersion: 2` dengan `goodsTarget: { mode: "all" }`). Script ini tidak memetakan target terbatas dan tidak dijalankan otomatis.

## Catatan rollout & risiko operasional

- **DB development lokal tidak diubah:** migrasi `packages/db/drizzle/0060_curved_lockheed.sql` hanya diterapkan pada DB disposable `marketplace_discounts_test_f6_t4x`. Menjalankan aplikasi baru terhadap DB yang belum menerapkan migrasi akan gagal ketika membaca kolom `discount_offer_revision.goods_target`.
- **Urutan rollout wajib (terpisah dari penutupan implementasi ini):**
  1. Terapkan migrasi schema `packages/db/drizzle/0060_curved_lockheed.sql` terlebih dahulu.
  2. Deploy seluruh reader (`apps/store` dan `apps/admin`) agar seluruh jalur mengenali `schema_version = 2` dan menolak data target rusak secara fail-closed.
  3. Baru aktifkan/publish voucher bertarget brand/produk setelah seluruh reader aktif.
- **Larangan rollback:** jangan rollback ke reader lama selama masih ada promo bertarget aktif (`schema_version = 2`), karena reader lama tidak membaca `goods_target` dan dapat keliru mendiskon seluruh isi keranjang.
- **Deployment config:** tidak ada env var, port, cron, webhook, atau perubahan konfigurasi di bawah `deployment/`.

## Checklist penutupan spec

- [x] AC1–AC12 memiliki bukti terverifikasi termasuk UI aktual dan integrasi checkout (2026-12-13).
- [x] Perbarui `docs/features/discount-administration.md`, `docs/features/discount-redemption.md`, `docs/api-reference.md`, `docs/README.md` (tidak ada perubahan konfigurasi deployment baru; rollout & sinkronisasi DB lokal tetap terpisah).
- [x] Simpan spec dan bukti verifikasi; perbarui `../../index.md` dengan tanggal serta hasil akhir (`Done — 2026-12-13`, baris Fase 6 saja).
