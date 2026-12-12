# Fase 3 — Pemilihan cabang dan ketersediaan size (#1, #10)

[Indeks feedback Alex](../../index.md) · [Feedback asli](../README.md) · [Batas pekerjaan Fase 2](../../fase-2/plan/grid-katalog-dan-pencarian.md)

## Masalah dan tujuan

Customer belum bisa membandingkan ketersediaan size dari katalog. Setelah membuka detail, customer harus memilih cabang sebelum menambah barang ke keranjang, bahkan jika hanya ada satu cabang. Mengganti warna atau size mengosongkan pilihan itu lagi.

Solusi: tampilkan status setiap size di kartu katalog dan hasil pencarian. Di detail, pilih cabang secara otomatis tanpa menghilangkan pilihan manual. Filter cabang adalah preferensi **saat masuk**, bukan batas permanen pada detail.

## Kebutuhan customer

1. Sebagai customer tanpa filter, saya ingin mengetahui size yang tersedia di setidaknya satu cabang agar tidak perlu membuka tiap produk.
2. Sebagai customer yang memilih Jakarta, saya ingin membedakan size yang tersedia di Jakarta dari size yang hanya tersedia di cabang lain.
3. Sebagai customer, saya ingin setiap size ditampilkan sekali walaupun tersedia dalam beberapa warna.
4. Sebagai customer, saya ingin langsung menambah varian yang tersedia ke keranjang, tetapi tetap bisa mengganti cabang.
5. Sebagai customer yang mengganti varian, saya ingin mengetahui cabang dan batas jumlah yang berlaku sebelum menekan “Masukkan Keranjang”.

## Keputusan yang sudah dikonfirmasi

### #10 — Status size di kartu

- Berlaku pada `/products` dan hasil pencarian, baik halaman awal maupun hasil scroll berikutnya. Size bersifat informatif: bukan tombol, tidak memilih varian, tidak menambah barang ke keranjang.
- Tanpa filter, gabungkan semua warna dan seluruh cabang yang memenuhi aturan stok. **Cukup satu** kombinasi warna dan cabang yang bisa dijual agar size tersedia. Tidak harus tersedia di setiap cabang.
- Dengan `branch`, hitung ketersediaan hanya di cabang tersebut, tetap lintas warna. Size yang ada pada produk tetapi tidak tersedia di cabang itu tetap terlihat, dicoret. Jangan membuat size yang tidak dimiliki produk.
- Tampilkan satu entri per size. Size tersedia menggunakan teks normal; size habis dicoret dan diredupkan dengan kontras yang tetap terbaca. Kartu tidak menampilkan angka stok atau daftar cabang.
- Jangan memunculkan kembali produk yang seluruh variannya habis dalam cakupan filter. **Size habis pada produk yang tersedia** berbeda dari **produk habis**.

Contoh data untuk satu produk; angka adalah stok yang bisa dijual, bukan jumlah fisik gudang:

| Size dan warna | Bandung | Jakarta | Kartu tanpa filter | Kartu Jakarta |
|---|---:|---:|---|---|
| S hitam | 0 | 3 | S | S |
| M hitam / putih | 0 / 5 | 0 / 0 | M sekali | ~~M~~ sekali |
| L hitam | 2 | 1 | L | L |
| XL hitam | 0 | 0 | ~~XL~~ | ~~XL~~ |

### #1 — Urutan keputusan di detail produk

| Pemicu | Hasil yang diharapkan |
|---|---|
| Masuk langsung atau tanpa filter | Gunakan varian awal seperti sekarang. Pilih cabang pertama yang tersedia untuk varian itu, mengikuti urutan nama cabang di layar. |
| Masuk dari katalog berfilter | Prioritaskan cabang dari filter saat pertama membuka detail. Cabang lain tetap bisa dipilih. |
| Customer memilih cabang manual | Pilihan manual berlaku untuk varian saat ini. Kembalikan jumlah ke 1 dan gunakan batas stok cabang baru. |
| Customer **mengganti** size atau warna | Pilih kembali cabang pertama yang tersedia untuk varian baru, walaupun cabang manual atau cabang dari filter masih tersedia. Reset jumlah ke 1. Jangan menerapkan ulang filter pada perubahan varian. |
| Tidak ada stok yang bisa dijual | Tidak ada cabang terpilih. Tampilkan “Stok habis” dan nonaktifkan “Masukkan Keranjang”. |
| Menambah ke keranjang | Kirim `variantId`, `branchId` yang terlihat terpilih dan `quantity`. Tidak ada penambahan otomatis. Validasi server tetap berlaku. |

**Contoh penting:** Bandung dan Jakarta sama-sama memiliki M dan L. Masuk dari filter Jakarta → Jakarta terpilih untuk M → ganti ke L → Bandung terpilih karena tampil pertama → pilih Jakarta secara manual → tambah ke keranjang → item tercatat untuk Jakarta.

## Usulan kasus tepi untuk review

Kasus tepi berikut termasuk dalam persetujuan spec lengkap.

1. **Cabang filter tidak punya varian default.** Contoh: M default hanya di Bandung, L tersedia di Jakarta. Saat masuk dari filter Jakarta, pilih L dan Jakarta. Jika beberapa varian cocok, utamakan default yang cocok, lalu varian pertama yang cocok dalam urutan detail. Sinkronkan foto, harga, warna, size, dan stok. Jangan sekadar memasangkan Jakarta ke varian M yang tidak tersedia.
2. **Cabang dari URL tidak dapat dipakai.** Jika ID tidak valid, berulang, cabang tidak aktif, atau stok cabang habis sejak kartu dimuat, abaikan preferensi tersebut. Gunakan pemilihan tanpa filter dan perlihatkan cabang aktual; jika semua habis, gunakan keadaan habis. Jangan mempercayai parameter URL sebagai bukti stok.
3. **Size kosong atau banyak.** Abaikan label kosong setelah trim, jangan menampilkan baris kosong bila produk tidak memiliki size. Dedup berdasarkan label setelah trim, pertahankan bentuk lain apa adanya, urutkan memakai `sortSizes`. Bungkus ke baris berikutnya tanpa memotong daftar. Hanya varian produk yang terhubung ke item Jubelio menjadi sumber label; status habis tidak boleh disimpulkan dari data varian yang tidak terhubung.
4. **Pilihan tidak berubah.** Klik ulang size atau warna yang sama, perubahan jumlah, dan render ulang bukan pergantian varian. Jangan menimpa pilihan manual. Saat varian betul-betul berubah, perbarui indikator cabang dan umumkan “Cabang terpilih: {nama}” untuk pembaca layar tanpa memindahkan fokus.

## Blueprint teknis

### Kondisi saat ini dan kontrak data

- `apps/store/src/app/api/products/route.ts:248–254` membatasi varian per halaman dengan `sellableVariantSql(branchId)`. Daftar ini benar untuk harga, tetapi tidak cukup untuk mengetahui size habis. **Jangan melonggarkan filter harga atau query penentu produk.**
- `apps/store/src/lib/storefront-stock.ts:6–18` mensyaratkan cabang aktif, mapping lokasi dan item Jubelio, serta `COALESCE(availableStock, 0) - pendingRemoteStock > 0`. Gunakan aturan yang sama; stok null, nol, atau seluruhnya tertahan tidak tersedia. Bukan panggilan live baru ke Jubelio.
- `apps/store/src/features/products/get-product-detail.ts:213–241` sudah mengurutkan cabang tersedia menurut nama. `apps/store/src/app/products/[id]/ProductDetailClient.tsx:28–70` saat ini memulai dan mereset cabang ke `null`. Gunakan daftar detail yang ada; jangan memasukkan varian habis ke opsi pembelian.
- `GET /api/products` menambah `data[].sizeAvailability: Array<{ size: string; available: boolean }>`; selalu array, `[]` jika tidak ada label. `hasStock`, harga efektif, harga coret, diskon, gambar, jumlah hasil, dan pagination tidak berubah. Ambil daftar label lintas warna secara batch untuk ID produk **setelah** pagination. Gabungkan dengan ketersediaan varian menurut cabang. Tidak ada query baru per kartu atau per size; lewati batch kosong.
- Tautan foto dan nama menggunakan `/products/{slug}?branch={id}` hanya jika ada filter cabang, dengan nilai di-encode. Tanpa filter, pertahankan URL lama. Jangan membawa parameter pencarian lain, menyimpan preferensi global, atau mengubah metadata produk. Resolusi preferensi saat membuka detail dilakukan dari data produk dan URL, bukan dari cache data produk yang dimodifikasi per customer.

### Peta file dan tanggung jawab

Semua path relatif terhadap root repo. Nama kontrak baru di bawah merupakan usulan teknis untuk review, tanpa implementasi.

| File dan tindakan | Layer dan tanggung jawab | Kontrak / titik uji |
|---|---|---|
| `apps/store/src/features/products/product-size-availability-repository.ts` — baru | Repository: satu pembacaan batch label varian terhubung dan status sesuai aturan stok, tanpa membatasi daftar label ke stok positif. | `readProductSizeRows(productIds: readonly string[], branchId: string \| null): Promise<Array<{ productId: string; size: string \| null; available: boolean }>>`; buktikan melalui endpoint dengan data terkontrol. |
| `apps/store/src/features/products/list-product-size-availability-service.ts` — baru | Service: kelompokkan per produk dan label, gabungkan dengan logika “minimal satu”, urutkan dan tangani array kosong. Gunakan `apps/store/src/lib/size-sort.ts` dan logger store sesuai pola repo. | `listProductSizeAvailability(productIds: readonly string[], branchId: string \| null): Promise<Map<string, Array<{ size: string; available: boolean }>>>`; uji kombinasi lintas warna. |
| `apps/store/src/app/api/products/route.ts` — ubah | Route: panggil service satu kali per halaman, gabungkan field baru, pertahankan logging sukses/gagal. Jangan tambahkan SQL di route atau refactor query lama di luar scope. | `GET(request)` dengan kontrak respons di atas; cek API dan pagination. |
| `apps/store/src/components/InfiniteProductGrid.tsx` — ubah | UI katalog: tambahkan field pada `Product`, teruskan status size dan branch aktif untuk setiap kartu SSR maupun hasil scroll. | `Product.sizeAvailability` sesuai API; uji filter dan link foto/nama. |
| `packages/ui/src/components/store/ProductCard.tsx` — ubah | UI bersama: render daftar informatif dan gunakan tujuan detail yang sama untuk kedua tautan serta `data-href`. Pertahankan preview dan kartu tanpa navigasi. | `ProductCardProps` menambah `sizeAvailability?: readonly { size: string; available: boolean }[]` dan `branchId?: string`; tanpa props baru, tampilan dan URL lama tetap berlaku. |
| `apps/store/src/app/products/[id]/page.tsx` — ubah | Server page: baca hanya parameter `branch` tunggal dan teruskan preferensi awal. Jangan mengubah `generateMetadata` atau cache produk. | `ProductDetailPage({ params, searchParams })`, tambahan `searchParams: Promise<{ branch?: string \| string[] }>`; uji URL langsung dan navigasi dari katalog. |
| `apps/store/src/features/products/resolve-product-selection.ts` — baru | Logika murni pemilihan pasangan varian dan cabang awal. Pisahkan preferensi awal dari pemilihan ulang saat varian berubah agar aturan tidak saling menimpa. | `resolveProductSelection(variants: readonly ProductVariantDto[], preferredBranchId: string \| null): { variantId: string \| null; branchId: string \| null }`; `firstAvailableBranchId(variant: ProductVariantDto): string \| null`. |
| `apps/store/src/app/products/[id]/ProductDetailClient.tsx` — ubah | UI detail: gunakan hasil pemilihan saat masuk, lalu tangani perubahan varian, pilihan manual, stok, jumlah dan aksesibilitas sebagai satu alur. | `ProductDetailClient({ product, preferredBranchId })`, tambahan `preferredBranchId?: string \| null`; bukti dari UI dan item keranjang. |
| `apps/store/src/features/products/list-product-size-availability-service.test.ts` dan `apps/store/src/features/products/resolve-product-selection.test.ts` — baru | Unit: uji keluaran publik menggunakan matriks stok dan transisi pada spec ini, bukan salinan kalkulasi produksi. | Tes batas stok, label ganda, pemilihan awal dan fallback. |
| `e2e/store/stock-visibility-mock.spec.ts` — ubah | Browser dan HTTP: perluas fixture serta skenario katalog → detail → keranjang. Ganti ekspektasi lama tombol disabled saat ada stok di baris 169 dan 183; pertahankan proteksi habis di baris 190. | Bukti AC1–AC8. Periksa juga regresi `e2e/store/products.spec.ts` dan `e2e/store/product-detail.spec.ts`. |
| `docs/features/ketersediaan-size-dan-cabang.md` — baru; `docs/README.md` — ubah saat implementasi | Dokumentasi perilaku filter, kontrak API, dan prioritas cabang. | Cocokkan contoh terhadap respons dan alur yang telah diuji. |

Tidak ada perubahan schema, seed permanen, deployment, endpoint cart, atau sinkronisasi Jubelio. Pemisahan repository/service hanya untuk operasi baru, bukan penulisan ulang katalog. Verifikasi API library yang akan dipakai dan catat checkpoint Context7 saat implementasi; penyusunan dokumen ini tidak mengubah kode.

### Kontrak katalog yang dipertahankan

Referensi: `apps/store/src/app/products/page.tsx`, `apps/store/src/components/ProductFilters.tsx`, `apps/store/src/lib/product-filters.ts`, `apps/store/src/lib/infinite-products.ts`, dan `apps/store/src/app/api/products/route.ts`. Pencarian server pada nama/deskripsi seluruh produk yang memenuhi filter, bukan subset kartu yang sudah dimuat. Pertahankan parameter `search`, `category`, `brand`, `branch`, `minPrice`, `maxPrice`, `hasDiscount`, `sortBy`, `sortOrder`, `page` dan perilaku status saat ini. Urutan default waktu dibuat menurun atau harga sesuai pilihan. Jangan mengurutkan ulang produk berdasarkan size. Query sekarang tidak memiliki pembeda tambahan untuk nilai sort sama; jangan mengubah urutan tersebut dalam fase ini.

Tetap 20 produk per halaman, total dari backend, infinite scroll dan reset ke halaman pertama saat filter berubah. Ganti filter harus mengganti daftar dan status size sekaligus; jangan gabungkan hasil lama ke filter baru. Hasil pertama dan lanjutan memakai kontrak size yang sama.

## Blueprint UX

- **Kartu:** gunakan `packages/ui/src/components/store/ProductCard.tsx` dan token yang ada. Usulan posisi size setelah nama dan metadata, sebelum harga. Foto dan nama tetap tautan utama. Gunakan daftar semantik dengan nama “Ketersediaan ukuran”, teks aksesibel seperti “M, tersedia” atau “M, habis”. Tidak ada tab stop, hover wajib, maupun ikon aksi baru pada label.
- **Detail:** pertahankan tombol warna, size, dan cabang yang ada di `apps/store/src/app/products/[id]/ProductDetailClient.tsx`. Tunjukkan tepat satu cabang terpilih jika tersedia, melalui indikator visual dan status terprogram seperti `aria-pressed`. Fokus tetap pada kontrol yang dipakai, tombol dapat dipakai dengan keyboard. Aksi utama tetap “Masukkan Keranjang”.
- **Integrasi dengan Fase 2:** sesi lain memiliki jumlah kolom, jarak grid, dan skeleton. Jangan mengubahnya dalam Fase 3. Sebelum integrasi, periksa perubahan di `InfiniteProductGrid.tsx` dan `ProductCard.tsx` agar tidak tertimpa. Uji pada grid yang tersedia dan ulangi pemeriksaan kompatibilitas 3 kolom mobile / 5 desktop setelah hasil Fase 2 tersedia. Jika belum tersedia, catat bukti kompatibilitas sebagai tertunda.

| Keadaan | Teks dan perilaku |
|---|---|
| Katalog memuat / berhasil | Pertahankan “Memuat katalog produk”, “Semua Produk” atau “Hasil pencarian: …” dan penghitung. Size datang bersama kartu, tanpa loader terpisah. |
| Kartu tanpa size / ada size habis | Tanpa label valid: tidak ada baris size. Jika hanya sebagian habis, tampilkan semua label dengan penanda di atas. |
| Kosong / scroll / gagal memuat lanjutan | “Tidak ada produk yang ditemukan.” dan “Lihat Semua Produk”; “Memuat lebih banyak produk...”; “Gagal memuat produk berikutnya.” dan “Coba muat lagi”. Jangan tampilkan semua size sebagai habis saat request gagal. |
| Detail tersedia | “Pilih Cabang”, “Stok terakhir: {jumlah}”, jumlah awal 1. “Masukkan Keranjang” aktif bila syarat saat ini terpenuhi. |
| Habis / batas jumlah | “Stok habis”, tombol tambah ke keranjang nonaktif bila tidak tersedia. Nonaktifkan penambahan jumlah di batas stok cabang terpilih. |
| Submit / sukses / gagal | “Menambahkan...” selama request; “Produk berhasil ditambahkan ke keranjang!” saat sukses. Pertahankan penanganan login dan error cart yang ada, jangan mengalihkan ke cabang lain secara diam-diam saat submit gagal. |
| Izin / perubahan belum disimpan | Tidak ada izin atau form simpan baru. Preview admin dan kartu di luar katalog tidak menerima perilaku baru. |

Periksa 320×700, 375×812, 768×1024, dan 1280×800: size banyak termasuk angka pecahan, nama panjang, harga diskon, kontras coretan, fokus terlihat, tanpa overlap atau scroll horizontal. Tidak ada prototype yang diminta.

## Acceptance criteria dan rencana verifikasi

Kriteria ini adalah target, bukan hasil tes. Titik uji utama ialah `GET /api/products` dan perjalanan customer sampai `GET /api/cart`. Gunakan data deterministik dan stok terkontrol; jangan mengandalkan Jubelio live.

| ID | Bukti yang harus terlihat | Pengujian |
|---|---|---|
| AC1 | Tanpa filter, contoh menghasilkan S, M, L tersedia dan XL habis. M muncul sekali walau beda warna. Label kosong tidak muncul. | Unit agregasi + respons API + kartu. |
| AC2 | Filter Jakarta membuat M dan XL dicoret, S dan L tersedia. Produk tanpa stok Jakarta tidak muncul. Cabang tidak aktif, stok null, mapping tidak valid dan stok tertahan tidak menghasilkan status tersedia. | Fixture HTTP, filter UI, lalu hapus filter dan cek pemulihan M. |
| AC3 | Size tersusun sesuai urutan katalog, bukan tombol; tanpa size tidak ada ruang kosong. Foto dan nama membawa cabang yang sama. Harga, diskon, total, dan urutan produk tidak berubah akibat varian habis yang lebih murah. | Browser dan respons API termasuk produk pada halaman kedua, pencarian, perubahan filter dan reset halaman. |
| AC4 | Detail tanpa filter memilih cabang pertama yang memiliki stok, termasuk saat hanya ada satu. Bisa langsung menambah tanpa klik cabang. | Unit resolusi + browser + periksa `branchId` dan `variantId` item keranjang. |
| AC5 | Dari filter Jakarta, Jakarta terpilih meski Bandung urutan pertama. Uji juga default tidak tersedia di Jakarta dan parameter tidak valid sesuai keputusan kasus tepi. | Navigasi via foto dan nama, URL langsung, cek foto, harga dan varian aktual. |
| AC6 | Ganti size dan ganti warna masing-masing memilih ulang cabang pertama, **termasuk saat Jakarta masih tersedia**. Jumlah kembali 1; batas jumlah mengikuti cabang baru. Pilihan manual berikutnya tidak tertimpa saat mengubah jumlah. | Browser dengan dua cabang sama-sama tersedia; cek item yang benar-benar masuk keranjang. |
| AC7 | Detail tanpa stok tidak memilih cabang dan tidak bisa menambah. Stok berubah saat submit tetap tunduk pada validasi server, tanpa pemindahan otomatis. | Pertahankan kasus negatif mock dan uji penolakan cart. |
| AC8 | Status size dan cabang dapat dipahami tanpa warna saja; keyboard dapat memilih cabang. Tampilan tidak bertumpuk di viewport target dan layout Fase 2. Preview dan pemakaian kartu lain tidak berubah. | Review tampilan aktual, aksesibilitas, screenshot manual sesuai aturan repo dan uji regresi. |

Urutan implementasi setelah persetujuan: (1) detail langsung → cabang otomatis → keranjang; (2) katalog → status size → detail sesuai filter → keranjang. Tulis tes gagal dahulu pada tiap alur. Gunakan `npm run verify:unit:slice -- apps/store/src/features/products/resolve-product-selection.test.ts` atau file tes service untuk alur terkait, lalu `npm run verify:types:store`. Periksa juga `npm run verify:types:admin` bila komponen bersama berubah. Pada akhir integrasi: `npm run test:unit`, `npm run verify:batch:e2e -- e2e/store/stock-visibility-mock.spec.ts`, review UI aktual, dan `npm run test:e2e` hanya dengan izin terpisah. Catat hasil per AC dan tandai bukti yang belum tersedia sebagai Pending.

## Di luar cakupan

Perubahan jumlah kolom Fase 2, filter size atau gender Fase 4, size interaktif di kartu, perubahan beranda, perubahan algoritme harga, pilihan cabang berdasarkan jarak atau stok terbanyak, penghapusan teks konfirmasi stok, serta perubahan checkout, reservasi atau pengiriman.

## Persetujuan

Pengguna menyetujui spec lengkap #1 dan #10 setelah menerima draft (“sudah oke lanjutkan ke faae selanjutnya”). Arahan berikutnya adalah membahas Fase 4, bukan memulai implementasi atau menerbitkan tiket.
