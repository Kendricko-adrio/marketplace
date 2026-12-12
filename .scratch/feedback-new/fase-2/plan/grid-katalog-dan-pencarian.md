# Fase 2 — Grid katalog dan hasil pencarian (#9)

[Indeks feedback Alex](../../index.md) · [Ringkasan fase](../README.md)

## Masalah dan solusi

Alex ingin melihat lebih banyak produk tanpa banyak menggulir. Saat ini grid dan skeleton memakai 1, 2, lalu 3 kolom menurut lebar layar. Pilihan pengguna: tampilkan **3 kartu per baris di mobile dan 5 di desktop** pada katalog dan hasil pencarian, termasuk skeleton awal. Targetnya kapasitas per baris, bukan jumlah baris atau produk per layar.

## Kebutuhan customer

1. Sebagai customer, saya ingin membandingkan beberapa produk sekaligus saat membuka katalog atau mencari produk.
2. Sebagai customer, saya ingin membaca nama dan harga, mengenali diskon, serta membuka detail dari foto atau nama meski kartu lebih kecil.
3. Sebagai customer, saya ingin susunan kartu tetap konsisten ketika hasil muncul dan ketika saya menggulir ke halaman berikutnya.
4. Sebagai customer dengan layar kecil, saya ingin melihat nominal lengkap, termasuk saat harga lama dan diskon ditampilkan bersama.
5. Sebagai customer, saya ingin melihat produk berikutnya tanpa duplikasi dan bisa mencoba lagi jika pemuatan gagal.
6. Sebagai customer yang membuka beranda, saya ingin carousel tetap tampil dan dapat digunakan seperti sebelumnya.
7. Sebagai admin, saya ingin preview carousel tetap mewakili beranda, bukan tampilan katalog yang lebih padat.

## Keputusan teknis dan UX

Referensi: katalog yang ada di `apps/store/src/app/products/page.tsx`. Pertahankan urutan filter, judul dan jumlah produk, grid, lalu status pemuatan. Aksi utama tetap membuka detail produk. Jangan membuat versi pencarian terpisah karena kedua tampilan menggunakan grid yang sama.

### Layout hasil dan skeleton

| Lebar viewport | Kolom | Gap usulan | Filter |
|---|---:|---:|---|
| Di bawah 640px | 3 | 8px | Di atas hasil |
| 640–767px | 3 | 12px | Di atas hasil |
| 768–1023px | 3 | 12px | Sidebar 256px |
| Mulai 1024px (`lg`) | 5 | 16px | Sidebar 256px |

Gunakan aturan yang sama untuk grid hasil dan skeleton: `grid grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3 lg:gap-4`. Jika hasil hanya dua, tempatkan keduanya di awal baris dengan lebar normal, tanpa placeholder. Gunakan **15 skeleton** saat loading awal (5 baris mobile, 3 desktop); ini tidak mengubah jumlah produk per request. Samakan posisi sidebar, lebar kolom, bingkai foto persegi, padding teks, serta susunan judul dan counter dengan hasil. Jangan memberi padding konten pada keseluruhan foto skeleton.

Pada 320px, estimasi lebar kartu adalah `(320 − 32 − 2 × 8) / 3 ≈ 91px`. Pada 1024px dengan sidebar, estimasinya `(1024 − 32 − 256 − 32 − 4 × 16) / 5 = 128px`. Angka ini panduan, bukan hasil pengukuran browser. Periksa juga judul pencarian panjang dan counter; izinkan judul membungkus dan container hasil menyusut tanpa menyembunyikan overflow seluruh halaman.

### Isolasi kartu katalog

`apps/store/tsconfig.json` mengarahkan `@/components/ProductCard` ke komponen bersama. Tambahkan **satu prop opsional** pada `ProductCardProps`: `variant?: "default" | "compact"`. Ekspor default `ProductCard` tetap sama. Tanpa prop atau dengan `default`, tampilan, ukuran gambar, link, dan perilaku `preview` tetap seperti sebelumnya. Hanya `InfiniteProductGrid` yang mengirim `variant="compact"`. Hindari CSS global, selector yang bergantung pada struktur anak kartu, atau salinan komponen khusus pencarian.

- **Foto:** tetap persegi, pertahankan alt, fallback gambar kosong, dan link berdasarkan slug. Khusus `compact`, sesuaikan `sizes` dengan lebar slot pada masing-masing breakpoint, termasuk ruang sidebar dan batas container. Jangan gunakan asumsi lama satu foto selebar viewport mobile. Verifikasi lewat AC11.
- **Konten:** gunakan token desain yang ada. Mulai dari padding 4–8px di mobile dan 12px di desktop; kurangi jarak sebelum mengecilkan teks. Target awal nama 12–14px maksimal dua baris dan harga jual tebal 12–16px. Validasi keterbacaan pada lebar kartu aktual, bukan lebar layar saja.
- **Harga:** tampilkan nominal utuh tanpa ellipsis atau pemotongan digit. Bila perlu, pisahkan `Rp` dan nominal ke dua baris. Harga lama tetap dicoret hanya untuk Markdown aktif dengan harga sumber varian yang sama lebih tinggi. Jangan mengubah perhitungan diskon.
- **Badge:** pertahankan gender dan collection; izinkan teks panjang membungkus. Diskon tetap di kanan atas foto. Jika status stok dan diskon muncul bersamaan, tempatkan status stok di area konten compact agar tidak bertabrakan. Pertahankan teks dan aturan navigasi stok yang ada.
- **Aksesibilitas:** pertahankan urutan fokus sesuai urutan produk. Fokus pada foto dan nama harus terlihat meski bingkai memotong konten. Jangan menyembunyikan informasi penting di balik hover.

### Peta file dan batas perubahan

| File | Tindakan dan tanggung jawab | Verifikasi |
|---|---|---|
| `apps/store/src/components/InfiniteProductGrid.tsx` | UI client: terapkan grid responsif dan kirim variant compact. Pertahankan props, pemetaan harga/stok, observer dan footer. | Posisi kartu, counter, navigasi dan append. |
| `apps/store/src/app/products/loading.tsx` | UI loading: ubah enam placeholder menjadi 15 dan samakan layout dengan hasil. | Bandingkan loading dan hasil pada viewport yang sama. |
| `apps/store/src/app/products/page.tsx` | UI server: pertahankan query dan key reset; tambahkan `min-w-0` pada kolom `flex-1` hanya jika perlu. | Katalog dan pencarian dengan sidebar. |
| `packages/ui/src/components/store/ProductCard.tsx` | UI bersama: tambahkan prop opsional di atas; batasi penyesuaian visual dan `sizes` pada compact. | Katalog, carousel beranda dan preview admin. |
| `e2e/store/products.spec.ts` | E2E store: perluas skenario katalog dan pencarian, termasuk regresi pagination. | Ukur posisi dan isi kartu yang dirender, bukan nama class CSS. |
| `e2e/store/storefront-catalog-phase1-mock.spec.ts` | E2E mock store: tambahkan pembanding beranda dengan carousel berisi produk stabil. | Kartu default dan navigasi beranda. |
| `e2e/admin/homepage-carousel-manual-mock.spec.ts` | E2E mock admin: perluas pemeriksaan preview carousel. | Kartu default dalam mode preview tanpa navigasi. |

### Kontrak data yang dipertahankan

Tidak ada perubahan API, schema, konfigurasi, deployment, atau ekspor baru. Satu-satunya perluasan kontrak UI adalah `variant` opsional. `apps/store/src/lib/product-filters.ts` meneruskan `search`, `category`, `brand`, `branch`, `minPrice`, `maxPrice`, `hasDiscount`, `sortBy`, `sortOrder` dan `page` ke `apps/store/src/app/api/products/route.ts`. Pertahankan pencarian sisi server atas seluruh hasil yang memenuhi filter, bukan hanya kartu yang sudah dimuat. Jangan ubah urutan hasil atau default sorting.

Halaman awal dirender server, **20 produk per halaman**. Pertahankan `apps/store/src/lib/infinite-products.ts` untuk URL lanjutan, counter aktual dan total, serta reset daftar saat parameter berganti. Perubahan filter atau sorting kembali ke halaman pertama. Jangan mengubah batas pemuatan hanya karena jumlah kolom berubah.

### Keadaan tampilan

| Keadaan | Perilaku dan teks |
|---|---|
| Awal | Skeleton responsif dengan label “Memuat katalog produk”. |
| Ada hasil | “Semua Produk” atau “Hasil pencarian: \"{kata kunci}\"”, lalu “Menampilkan {jumlah} dari {total} produk”. |
| Kosong | “Tidak ada produk yang ditemukan.” Aksi “Lihat Semua Produk” menuju `/products`. |
| Memuat lanjutan | “Memuat lebih banyak produk...” di bawah kartu lama. |
| Gagal memuat lanjutan | “Gagal memuat produk berikutnya.” Aksi “Coba muat lagi” mengulang halaman yang gagal tanpa menghapus kartu lama. |
| Akhir | “Semua {jumlah} dari {total} produk telah ditampilkan”. |
| Error awal, izin, disabled, perubahan belum disimpan | Pertahankan penanganan error awal yang ada; tidak ada kontrol, izin, atau formulir baru. |

## Risiko regresi dan mitigasi

Temuan berikut berasal dari penelusuran kode, bukan hasil pengujian perubahan di browser.

| Area | Risiko | Mitigasi dan bukti |
|---|---|---|
| Beranda dan admin | `packages/ui/src/components/homepage/CarouselProductSection.tsx` memakai kartu yang sama melalui `apps/store/src/app/page.tsx` dan `apps/admin/src/components/admin/homepage/CarouselProductSectionForm.tsx`. Perubahan default dapat merambat ke keduanya. | Jangan ubah pemanggil carousel. Bandingkan sebelum dan sesudah dengan data dan viewport yang sama (AC6–AC7). |
| Layar sempit dan sidebar | Padding lama 16px per sisi menyisakan sekitar 57px untuk teks pada layar 320px. Harga, badge, nama dan collection bisa terpotong. | Uji ukuran aktual, termasuk 1024px ketika lima kolom mulai berlaku (AC2–AC3, AC8–AC9, AC12). |
| Infinite scroll | Dua puluh produk menjadi 7 baris mobile atau 4 desktop. Dengan `rootMargin` 300px, halaman berikutnya bisa diminta lebih awal. | Pertahankan observer. Uji urutan request dan hasil, bukan asumsi bahwa request kedua selalu menunggu scroll manual (AC5, AC10). |
| Test lama | `e2e/store/products.spec.ts` menghitung `div.rounded-lg.border` dan mengharapkan tepat 20 kartu saat awal. Selector bisa menghitung elemen lain atau pengamatan terlambat. | Tahan respons halaman kedua, hitung satu kartu per produk dalam grid, lalu lepaskan respons. Jangan melonggarkan kontrak 20 produk (AC10). |
| Gambar | Store memakai `images.unoptimized: true`, sehingga `sizes` tidak menghasilkan kandidat unduhan. | Pastikan gambar termuat dan mengikuti slot di browser (AC11); jangan mengubah konfigurasi. |

## Kriteria penerimaan dan pengujian

Gunakan data stabil minimal enam hasil pada `/products` dan `/products?search=...`, termasuk produk yang bisa dibuka. Siapkan juga kasus 0, 2, dan lebih dari 40 produk, gambar kosong, harga panjang, diskon, label panjang dan kombinasi status stok. Jika kombinasi tertentu tidak dapat muncul dari server, gunakan respons lanjutan terkontrol di browser; jangan mengubah aturan produksi demi fixture.

Viewport: **320×700, 375×812, 390×844, 768×1024, 1024×768, 1280×800, 1440×900**. Periksa kedua URL, termasuk transisi loading → hasil. Simpan bukti saat implementasi.

| ID | Kriteria | Bukti yang diperlukan |
|---|---|---|
| AC1 | Di katalog dan pencarian desktop, kartu 1–5 sejajar dan kartu 6 memulai baris kedua. | Playwright pada `/products` dan `/products?search=...`. |
| AC2 | Di kedua tampilan mobile, kartu 1–3 sejajar dan kartu 4 memulai baris kedua. Tidak ada scroll horizontal. | Ukur posisi dan lebar halaman pada ketiga lebar mobile. |
| AC3 | Skeleton sesuai jumlah kolom hasil; nama, harga, diskon, dan foto tidak bertumpuk. | Review visual loading dan hasil, termasuk harga panjang, gambar kosong, tablet, dan sidebar. |
| AC4 | Foto dan nama produk yang dapat dipilih tetap membuka detail yang benar; fokus keyboard terlihat dan kontras terbaca. | Navigasi dengan klik, Tab, dan Enter pada kedua tampilan. |
| AC5 | Filter, pencarian, pemuatan lanjutan, hasil sedikit dan kosong tetap berfungsi. | Uji perubahan URL, reset hasil, scroll melewati 20 produk, dan pencarian tanpa hasil. |
| AC6 | Kartu carousel beranda tidak berubah. | Bandingkan ukuran, foto, harga, badge dan tujuan link pada mobile dan desktop dengan baseline. |
| AC7 | Preview carousel admin tetap memakai tampilan default dan tidak membuka detail. | Bandingkan preview manual dan berbasis filter dengan baseline; periksa foto dan nama tanpa link aktif. |
| AC8 | Harga jual hingga Rp 12.999.000 terbaca utuh, termasuk saat ada harga lama. | Periksa teks dan batas visual pada 320px dan 1024px; tidak ada digit terpotong, ellipsis atau tumpang tindih. |
| AC9 | Diskon dan status stok dapat dibaca bersamaan. | Tampilkan keduanya pada kartu sempit, periksa batas badge dan pastikan produk `outOfStock` tetap tanpa link aktif. |
| AC10 | Pemuatan beberapa halaman tidak melewatkan atau menggandakan produk. | Buktikan 20 kartu awal, lalu 40 dan sisa halaman ketiga. Periksa urutan slug, satu request per halaman sukses, berhenti di akhir, serta retry setelah kegagalan terkontrol. |
| AC11 | Foto compact termuat, persegi dan mengisi lebar bagian dalam kartu tanpa mengubah gambar default. | Pada katalog dan pencarian mobile serta desktop, periksa `naturalWidth > 0`, lebar dan tinggi foto terhadap kartu. Optimasi unduhan di luar cakupan. |
| AC12 | Nama dan collection panjang tidak merusak layout. | Uji nama lebih dari dua baris, label tanpa spasi, dan kata kunci panjang. Nama dibatasi dua baris, label membungkus, harga dan counter terbaca, tanpa scroll horizontal. |

## Urutan implementasi dan verifikasi

1. Rekam baseline katalog, hasil pencarian, beranda dan preview admin dengan data yang sama. Catat ukuran kartu dan perilaku navigasi sebelum perubahan.
2. Tulis skenario regresi pada suite di atas sebelum mengubah UI. Gunakan posisi kartu, teks, link dan request yang terlihat dari browser. Jangan menguji nama variant atau class sebagai bukti perilaku.
3. Terapkan variant compact bersama grid katalog dan hasil pencarian dalam satu alur yang dapat diuji. Jangan mengubah default carousel.
4. Sinkronkan skeleton dan batas lebar kolom hasil. Periksa judul panjang, sidebar, hasil sedikit dan kosong.
5. Periksa harga, stok, filter, sorting, pencarian, reset URL, scroll dan retry. Cari produk yang sebelumnya berada di luar 20 hasil pertama.
6. Jalankan typecheck store dan admin. Pada verifikasi akhir, jalankan suite mock terkait melalui `npm run verify:batch:e2e -- e2e/store/storefront-catalog-phase1-mock.spec.ts e2e/admin/homepage-carousel-manual-mock.spec.ts`. Suite standar yang memuat `e2e/store/products.spec.ts` memerlukan izin terpisah untuk `npm run test:e2e`; tanpa bukti tersebut tandai AC terkait Pending. Jalankan `npm run test:unit` bila ada perubahan logika.
7. Review hasil render dan interaksi pada viewport target, termasuk perbandingan beranda dan admin. Simpan artefak browser di `playwright/` dan catat bukti per AC di indeks fitur. Jangan menyimpulkan bebas regresi dari typecheck atau jumlah test saja.

## Di luar cakupan

Perubahan desain beranda dan preview admin (keduanya hanya diperiksa untuk regresi), detail produk, keranjang, checkout, pengaturan cabang, informasi size baru (#10), dan perubahan aturan stok. Tidak ada perubahan untuk #2, #5, atau #11.

## Persetujuan

Pengguna menyetujui implementasi Fase 2 (#9) dengan AC1–AC12, termasuk variant `compact` dan kedua label gender serta collection di mobile. Implementasi melalui worker AGY (`gemini-4-neon-medium`) di Herdr, dengan review dan verifikasi oleh agent utama. Pengguna mengizinkan E2E standar pada database tes terpisah yang sudah di-seed dan menyetujui revisi AC11 untuk tampilan saja, tanpa optimasi unduhan. Status plan mengikuti [indeks fitur](../../index.md).

## Bukti review — 12 Desember 2026

Worker AGY mengerjakan UI dan E2E. Reviewer memeriksa diff, menghapus penulisan fixture beranda yang tidak diperlukan, memperbaiki fokus foto, kontras badge dan selector pengujian. Uji pada database tes terpisah yang sudah berisi 50 produk, tanpa reset atau seed.

- **Katalog:** `npm run test:e2e -- e2e/store/products.spec.ts --reporter=line --workers=1` → 19/19 termasuk dua setup.
- **Mock:** `npm run verify:batch:e2e -- e2e/store/storefront-catalog-phase1-mock.spec.ts e2e/admin/homepage-carousel-manual-mock.spec.ts` → 8/8.
- **Tipe:** `npm run verify:types:store` dan `npm run verify:types:admin` lulus; setelah penyesuaian UI, `npx tsc --noEmit` di masing-masing app juga lulus. Tidak ada perubahan logika bisnis. Bukti visual lokal: `playwright/mcp/grid9/` (gitignored).
- **Context7:** `/microsoft/playwright` — respons terkontrol dengan `route.fulfill`; `/vercel/next.js` — hubungan `fill`, `sizes` dan `srcset`; `/tailwindlabs/tailwindcss.com` — grid responsif. Breakpoint diperiksa terhadap Tailwind 3 lokal. Konfigurasi gambar aktual tidak menghasilkan `srcset`, sesuai revisi AC11.

| AC | Status | Bukti |
|---|---|---|
| AC1 | Verified | Katalog dan pencarian: 5 kolom, kartu 6 memulai baris kedua pada 1024, 1280, 1440px. |
| AC2 | Verified | Katalog dan pencarian: 3 kolom di 320, 375, 390 dan 768px tanpa overflow horizontal. |
| AC3 | Verified | Render komponen loading dan hasil dengan CSS store di Chromium: jumlah kolom sama pada tujuh viewport. Review visual skeleton, hasil dan sidebar; fixture tanpa foto di test stres. |
| AC4 | Verified | Klik foto, Tab dan Enter nama pada kedua URL. Ring fokus foto terlihat; sampel kontras teks kartu diskon 5,2:1–17,7:1. |
| AC5 | Verified | Filter, pencarian di luar halaman pertama, dua hasil, kosong dan reset lulus. Review browser: sort harga naik mempertahankan search, page=1, lalu 40 produk. |
| AC6 | Verified | Mock beranda: 200px di mobile dan 260px di desktop, foto, harga, badge dan link. Lebar foto sama dengan baseline. |
| AC7 | Verified | Mock admin: preview manual dan otomatis 260px, foto 258px, harga 18px, tanpa link. |
| AC8 | Verified | Test stres 320 dan 1024px: Rp 12.999.000 dan harga lama utuh tanpa overflow. |
| AC9 | Verified | Test stres: diskon dan stok terpisah, kartu stok kosong tanpa link. |
| AC10 | Verified | Append aktual 20 → 40; respons terkontrol 20 → 40 → gagal → retry → 43, urutan dan jumlah request sesuai. |
| AC11 | Verified | Kedua URL: foto termuat, persegi dan selebar bagian dalam kartu pada tujuh viewport. Tidak mengklaim penghematan download. |
| AC12 | Verified | Test stres nama, collection tanpa spasi dan judul pencarian panjang; review kartu mobile. |
