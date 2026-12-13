# Mengapa E2E yang sebelumnya lulus sekarang gagal?

[Indeks](../index.md) · Investigasi 13 Desember 2026, WIB · Basis Git `9956e6d` ditambah perubahan lokal Fase 4 dan konfigurasi Playwright yang belum di-commit saat pengujian.

## Kesimpulan untuk sesi berikutnya

**Run yang dibandingkan tidak menguji hal yang sama.** Pukul 03:36, dua spec katalog dan detail beserta setup lulus 23/23 dengan satu worker. Pukul 03:44, suite default menemukan 171 tes dan memakai empat worker. Semua 23 nama tes dari run pertama muncul lagi dan tidak tercatat gagal. Tidak ditemukan bukti bahwa seluruh 171 tes pernah lulus pada pagi yang sama.

Ada dua masalah berbeda:

1. **Discovery sebelumnya gagal sebelum tes berjalan.** Sembilan guard menghentikan import spec mock di konfigurasi default. Masalah ini sudah diperbaiki. Jangan membuka kembali guard atau menyembunyikan spec yang gagal.
2. **Setelah discovery diperbaiki, tes benar-benar berjalan dan mengungkap kegagalan lintas fitur.** Beberapa assertion mengharapkan alur atau copy lama. Ada pula asumsi stok yang tidak sesuai data uji, locator yang cocok dengan dua elemen, mock browser yang tidak menjangkau pengambilan data server, dan cleanup yang ditolak foreign key. Sebagian penyebab masih perlu reproduksi.

Temuan ini **bukan bukti bahwa Fase 4 menyebabkan seluruh kegagalan**, dan juga belum membuktikan semua kegagalan sudah ada sebelumnya. Belum dilakukan perbandingan dua versi aplikasi dengan konfigurasi, jumlah worker, dan kondisi awal database identik. Pisahkan pekerjaan ini dari filter katalog; jangan mengubah aplikasi hanya agar assertion lama lulus.

## Bukti run

| Run | Cakupan | Hasil |
|---|---|---|
| 12 Des, Fase 2 | `e2e/store/products.spec.ts` dan setup | 19/19 lulus; [catatan Fase 2](../../feedback-new/fase-2/plan/grid-katalog-dan-pencarian.md#L131) |
| 12 Des, Fase 3 | `products.spec.ts`, `product-detail.spec.ts` dan setup, satu worker | 23/23 lulus; [catatan Fase 3](../../feedback-new/fase-3/ticket/verifikasi-cabang-dan-size.md#L34) menyebut suite penuh tidak dijalankan |
| 13 Des, 03:36 | Dua spec yang sama dan setup, satu worker | 23/23 lulus; [log katalog](../../../playwright/reports/phase4-products-final.log) |
| 13 Des, sebelum perbaikan discovery | Konfigurasi default, `--list` | 9 error saat import, 0 tes terkumpul; [log awal](../../../playwright/reports/phase4-list-before.log) |
| 13 Des, 03:44 | Default, 33 spec reguler + setup, empat worker | 171 total: 131 lulus, **22 gagal**, 2 dilewati, 16 tidak berjalan; [log default](../../../playwright/reports/phase4-discovery-default.log#L1137) |
| 13 Des, 03:48 | Mock terisolasi, **hanya tiga spec**, satu worker | 23 total: 21 lulus, **2 gagal**. Dua spec katalog tetap 19/19; [log mock](../../../playwright/reports/phase4-discovery-mock.log#L246) |

Total **24 kasus gagal** berasal dari dua run berbeda, bukan 24 dari 171. Sebanyak 16 tes yang tidak berjalan bukan tes gagal atau lulus. Periksa kembali setelah kegagalan yang mendahului atau menghalanginya diatasi. Suite mock lengkap belum dijalankan.

**Lingkungan:** database lokal `marketplace_discounts_test_e2e_shared`, bukan `storefront`. Pada run default, `JUBELIO_SALES_TEST_ACCOUNT_ENABLED=false`, kredensial fixture dan URL provider diarahkan ke loopback. Jangan mengandalkan nilai `.env` untuk menjamin isolasi. [Catatan Fase 3](../../feedback-new/fase-3/ticket/verifikasi-cabang-dan-size.md#L26) mencatat reset dan seed demo sebelumnya. Tidak ada snapshot sebelum seed untuk memastikan kapan data berubah.

**Artefak lokal:** log di `playwright/reports/` dan `error-context.md` di `playwright/results/{default,mock}/` diabaikan Git dan dapat tertimpa. Simpan ringkasan temuan sebelum mengulang run. Diagnosis kegagalan memakai Markdown, bukan screenshot. Jangan menyalin secret atau data pelanggan ke laporan.

## Perubahan discovery yang sudah diverifikasi

- [Konfigurasi default](../../../playwright.config.ts#L20) memakai `testIgnore: /-mock\.spec\.ts$/` agar file mock tidak diimpor.
- [Konfigurasi mock](../../../playwright.mock.config.ts#L107) memakai satu allowlist `testMatch` yang diwariskan project. `slice2-ux-store-mock.spec.ts` sebelumnya tidak terdaftar. Setelah didaftarkan, dua dari empat tesnya gagal; header mobile dan infinite scroll lulus.
- Pencocokan nama file terhadap `e2e/store/` dan `e2e/admin/` menemukan 33 spec reguler dan 56 mock tanpa overlap atau file hilang. [Daftar default](../../../playwright/reports/phase4-list-default.log) memuat 171 tes termasuk setup, [daftar mock](../../../playwright/reports/phase4-list-mock.log) 342 tes. Angka discovery bukan jumlah tes yang lulus.
- Panduan: [pemisahan discovery dan prasyarat testing](../../../docs/testing/README.md#pemisahan-discovery-playwright). Context7 sebelumnya: `/microsoft/playwright` 1.62.1, [filter testIgnore dan testMatch](https://github.com/microsoft/playwright/blob/v1.62.1/docs/src/test-configuration-js.md).

## Inventaris kegagalan

Nomor D mengikuti urutan pada log default, M pada log mock. Lokasi mengacu pada saat run. **Teramati** berarti ada bukti langsung di log, kode atau database. **Perlu diuji** berarti gejalanya diketahui tetapi penyebabnya belum terisolasi.

### Store default — 9 kasus

| ID | Spec dan baris | Bukti dan tindak lanjut |
|---|---|---|
| D1 | [checkout-stock-adjustment:89](../../../e2e/store/checkout-stock-adjustment.spec.ts#L89) | **Teramati:** assertion baris 95 mencari `tetap di keranjang Anda`. [Dialog cart](../../../apps/store/src/app/cart/page.tsx#L494) menyebut barang dikeluarkan dari pilihan checkout. Copy berubah pada `c5a2c41` (8 Des). Verifikasi barang tetap ada dan tidak terpilih, bukan hanya teks. |
| D2, D3, D4, D5, D8 | [checkout-stock-adjustment:113, 127, 143, 151, 161](../../../e2e/store/checkout-stock-adjustment.spec.ts#L113) | **Teramati:** lima timeout pada `Nomor Telepon *`. [Helper](../../../e2e/store/checkout-stock-adjustment.spec.ts#L59) menekan Lanjut sebelum mengisi kontak. [Checkout](../../../apps/store/src/app/checkout/page.tsx#L2440) menempatkan kontak di tahap sebelumnya; tahap review menampilkan ringkasan. Empat laporan menemukan input tersembunyi, satu tidak menemukannya. Periksa pickup dan delivery terpisah sebelum mengubah helper. |
| D6 | [checkout:326](../../../e2e/store/checkout.spec.ts#L326) | **Teramati:** test mengasumsikan `classic-leather-oxford-formal` tanpa snapshot stok, sehingga tombol harus disabled. Pemeriksaan read-only menemukan **4 baris stok layak jual** untuk produk itu. [Fase 3](../../../e2e/store/stock-visibility-mock.spec.ts#L480) mengharapkan tombol aktif bila tersedia. Gunakan fixture yang benar-benar tanpa snapshot untuk menguji proteksi stok. |
| D7 | [onboarding:81](../../../e2e/store/onboarding.spec.ts#L81) | **Teramati:** sesudah login, test membuka `/account` dan mencari Riwayat Pesanan. [Halaman akun](../../../apps/store/src/app/account/page.tsx#L44) membuka Profil secara default sejak `d807d9b` (25 Nov); pesanan ada di `/account?tab=orders`. Pisahkan pembuktian lolos onboarding dari pemilihan tab. |
| D9 | [sales-recovery:41](../../../e2e/store/sales-recovery.spec.ts#L41) | **Dua masalah:** sweep mengharapkan minimal satu operasi, menerima 0; penyebabnya belum diketahui. Cleanup juga gagal menghapus client karena masih direferensikan order. Satu order milik fixture `e2e-jso-recovery-client` masih ada saat pemeriksaan. Periksa syarat sweep terpisah dari cleanup. |

### Admin default — 13 kasus

| ID | Spec dan baris | Bukti dan tindak lanjut |
|---|---|---|
| D10 | [cms:90](../../../e2e/admin/cms.spec.ts#L90) | **Teramati:** locator cell judul halaman cocok dengan dua elemen. Periksa nama aksesibel dan kolom target, bukan langsung memilih elemen pertama. |
| D11, D13 | [delivery-actions:81 dan 71](../../../e2e/admin/delivery-actions.spec.ts#L71) | **Perlu diuji:** teks waktu pada Aktivitas pengiriman tidak sesuai dan opsi Barang rusak tidak ditemukan. Periksa state fixture dan label untuk masing-masing aksi. |
| D12 | [orders-presentation:4](../../../e2e/admin/orders-presentation.spec.ts#L4) | **Teramati:** assertion baris 38 mengharapkan kolom `Detail`. [Tabel pesanan](../../../apps/admin/src/app/admin/orders/page.tsx#L442) memakai `Aksi` sejak `5098255` (7 Des). |
| D14 | [notifications:40](../../../e2e/admin/notifications.spec.ts#L40) | **Perlu diuji:** `Tidak ada notifikasi baru` tidak muncul. Bandingkan respons mark-as-read, kondisi awal akun dan tampilan akhir. |
| D15 | [delivery-queues:3](../../../e2e/admin/delivery-queues.spec.ts#L3) | **Perlu diuji:** tombol `Kembali ke Pesanan` tidak ditemukan. Periksa jalur navigasi dan pemulihan URL daftar. |
| D16 | [orders:135](../../../e2e/admin/orders.spec.ts#L135) | **Perlu diuji:** jumlah badge `Menunggu Pembayaran` tidak sesuai. Periksa cabang, filter default dan data order. |
| D17 | [products:238](../../../e2e/admin/products.spec.ts#L238) | **Teramati:** locator `AirRunner Pro Running Shoes` cocok dengan cell nama dan cell aksi yang memuat nama produk. Query read-only menemukan satu produk, bukan dua. Batasi locator ke kolom yang dimaksud. |
| D18 | [orders-presentation:47](../../../e2e/admin/orders-presentation.spec.ts#L47) | **Perlu diuji:** tombol navigasi Pesanan tidak ditemukan. Periksa role, nama aksesibel dan tujuan redirect. |
| D19 | [products:316](../../../e2e/admin/products.spec.ts#L316) | **Perlu diuji:** sidebar tidak menampilkan `Cabang Jakarta Pusat`. Cocokkan Home Branch akun HQ dengan kontrak UI. |
| D20 | [sales-review-queue:102](../../../e2e/admin/sales-review-queue.spec.ts#L102) | **Teramati:** penghapusan client ditolak FK `orders_user_id_client_id_fk`. Periksa setup dan cleanup di baris 23 dan 64. Jangan simpulkan alur pickup gagal hanya dari error fixture. |
| D21 | [rbac-security:523](../../../e2e/admin/rbac-security.spec.ts#L523) | **Perlu diuji:** verifikasi pickup tanpa Home Branch mengharapkan HTTP 404 tetapi menerima 400. Periksa validitas payload dan urutan validasi/otorisasi. Jangan melonggarkan assertion keamanan tanpa kontrak. |
| D22 | [users:41](../../../e2e/admin/users.spec.ts#L41) | **Perlu diuji:** baris user target reset password tidak ditemukan. Periksa pembuatan fixture, pencarian dan pagination sebelum mengevaluasi reset. |

### Mock tambahan — 2 kasus

| ID | Spec dan baris | Bukti dan tindak lanjut |
|---|---|---|
| M1 | [slice2-ux-store-mock:41](../../../e2e/store/slice2-ux-store-mock.spec.ts#L41) | **Perlu diuji:** mock `/api/orders` mengembalikan 500 hanya pada request pertama, kemudian sukses kosong. Snapshot menampilkan `Belum ada pesanan`, bukan `Gagal memuat pesanan`. [Effect akun](../../../apps/store/src/app/account/page.tsx#L143) mengabaikan respons yang sudah dibatalkan. Rekam urutan request, pembatalan dan klik retry; request ganda masih hipotesis. |
| M2 | [slice2-ux-store-mock:203](../../../e2e/store/slice2-ux-store-mock.spec.ts#L203) | **Teramati:** test menyiapkan mock browser untuk `sepatu-all-size`, tetapi [halaman detail](../../../apps/store/src/app/products/[id]/page.tsx#L42) membaca [data di server](../../../apps/store/src/features/products/get-product-detail.ts#L143). Database uji tidak punya ID/slug tersebut. Snapshot menunjukkan halaman 404 sebelum tombol `All Size` bisa diperiksa. Gunakan fixture yang tersedia di sisi server. |

## Urutan investigasi yang disarankan

1. **Amankan baseline.** Catat commit, diff lokal, konfigurasi, kondisi seed, waktu dan jumlah worker. Jangan checkout paksa atau menimpa perubahan pengguna. Untuk membandingkan dengan `9956e6d`, gunakan lingkungan terpisah dan konfigurasi discovery identik atau path spec eksplisit. Tanpa itu, checkout lama bisa gagal saat import dan hasilnya tidak sebanding.
2. **Periksa fixture sebelum rerun.** D9 dan D20 menghapus client sementara [FK order](../../../packages/db/src/schema/orders.ts#L328) memakai `onDelete: "restrict"`. Inventarisasi dependensi fixture secara read-only. Jangan hapus data bisnis, mengubah FK, melakukan reset atau seed tanpa persetujuan. Cleanup yang gagal dapat mengubah hasil run berikutnya.
3. **Reproduksi terisolasi.** Setelah izin dan prasyarat terpenuhi, jalankan satu file terkait dengan satu worker. Pertahankan urutan tes yang bergantung pada setup dalam file, terutama onboarding. Bandingkan dengan empat worker hanya bila diperlukan untuk menguji dugaan konflik. Jangan asumsikan semua timeout disebabkan paralelisme.
4. **Cocokkan dengan kontrak produk.** Bedakan test usang, fixture tidak valid, masalah timing, dan regresi aplikasi. Untuk selisih izin, stok dan transaksi, pastikan aturan bisnis sebelum menyentuh assertion. Jangan sekadar menaikkan timeout, menambahkan skip, atau mengganti status HTTP agar hijau.
5. **Catat hasil per ID.** Sertakan perintah, bukti sebelum/sesudah dan penyebab yang sudah terbukti. Setelah perbaikan disetujui dan terintegrasi, jalankan gate yang relevan serta periksa 16 tes yang sebelumnya tidak berjalan.

## Contoh perintah untuk sesi berikutnya

Jalankan dari root. Ini referensi, **bukan izin eksekusi**. Pastikan `DATABASE_URL` hanya menunjuk database tes disposable lokal, provider terisolasi, tidak memakai server dev yang sudah berjalan, dan ikuti [aturan testing](../../../docs/testing/README.md). Suite legacy `npm run test:e2e` memerlukan izin terpisah; jangan mengaktifkan transaksi provider live. Tidak ada credential yang disimpan dalam dokumen ini.

```bash
# Cek discovery saja
npx playwright test --config=playwright.config.ts --list --reporter=list
npx playwright test --config=playwright.mock.config.ts --list --reporter=list

# Contoh reproduksi default setelah izin dan isolasi lingkungan dikonfirmasi
npm run test:e2e -- e2e/store/checkout-stock-adjustment.spec.ts --workers=1 --reporter=line
npm run test:e2e -- e2e/admin/orders-presentation.spec.ts --workers=1 --reporter=line

# Reproduksi dua kasus mock tambahan
npm run verify:batch:e2e -- e2e/store/slice2-ux-store-mock.spec.ts
```

Dokumen ini merupakan handoff riset. Belum ada keputusan untuk mengubah aplikasi, memperbaiki test, membersihkan fixture, atau menerbitkan tiket.
