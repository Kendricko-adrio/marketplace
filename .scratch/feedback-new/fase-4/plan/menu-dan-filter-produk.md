# Fase 4 — Menu dan filter produk (#3, #4)

[Indeks](../../index.md) · [Keputusan pengguna](../README.md) · [Grid Fase 2](../../fase-2/plan/grid-katalog-dan-pencarian.md) · [Status size Fase 3](../../fase-3/plan/pemilihan-cabang-dan-size.md)

## Masalah dan solusi

Alex ingin customer bisa memilih produk dari beranda tanpa mengetik kata kunci atau membuka katalog lebih dahulu. Saat ini menu mobile hanya berisi navigasi dan form filter berada di sidebar `/products`. Belum ada filter size. Gender dikeluarkan atas keputusan pengguna: seluruh 100 produk pada pemeriksaan lokal tidak memiliki gender, bukan bukti tentang data production.

Gunakan satu hamburger di kiri atas setiap halaman yang memakai header storefront, pada mobile dan desktop. Customer membuka **Jelajahi Produk** → memilih filter → menekan **Lihat Produk** → melihat hasil di `/products`. Hilangkan sidebar dan skeleton sidebar. Tampilkan filter aktif di atas grid agar customer bisa menghapus satu pilihan tanpa membuka menu lagi.

## Cerita pengguna

1. Dari beranda, saya ingin langsung melihat produk di cabang saya tanpa melakukan pencarian.
2. Saya ingin memilih beberapa size untuk melihat produk yang memiliki setidaknya satu ukuran yang cocok.
3. Saya ingin mencari label ukuran asli tanpa kehilangan perbedaan antara `A/L`, `AL`, dan `A/L AB`.
4. Saat mengganti cabang, saya ingin mengetahui size mana yang dihapus dan apakah hasil masih dibatasi ukuran.
5. Saya ingin harga dan diskon yang ditampilkan berlaku untuk varian yang bisa saya beli sesuai pilihan saya.
6. Saya ingin membagikan URL hasil, menelusuri halaman berikutnya, dan menghapus satu filter tanpa kehilangan pilihan lainnya.
7. Saya tetap ingin bisa membuka Beranda, Semua Produk, Cabang, pencarian, akun, dan keranjang dari header.

## Perilaku yang disepakati

### Menu dan katalog

- Satu hamburger di kiri logo menggantikan pemicu mobile lama di kanan. Gunakan panel dari kiri. Jangan menambahkan header ke halaman yang memang tidak memilikinya. Pertahankan search desktop dan mobile, akun, keranjang, serta navigasi lama.
- Form utama: **Kategori** (bisa dicari), **Brand**, **Size** (dropdown multi-select dengan pencarian), **Cabang**, **Hanya Produk Diskon**. Kategori, brand, dan cabang tetap pilihan tunggal. Tidak perlu memilih kategori sebelum memilih size.
- **Filter Lanjutan**: Harga Minimum, Harga Maksimum, Urutkan (Terbaru, Harga Termurah, Harga Termahal). Navigasi Beranda, Semua Produk, Cabang tetap di dalam panel. Footer **Reset** dan **Lihat Produk** selalu terjangkau ketika isi digulir.
- Pilihan dalam panel adalah draft. Jangan meminta daftar produk saat customer mengubah draft. Terapkan sekaligus melalui “Lihat Produk”. Di katalog, chip terpisah per size dan filter aktif bisa dihapus langsung. Pertahankan grid 3 kolom mobile dan 5 desktop beserta skeleton dari Fase 2.

### Size dinamis dan performa

- Berlaku untuk semua produk bersize. Ambil opsi saat panel pertama dibuka, bukan ketika header dimuat. Perbarui berdasarkan kombinasi **kategori, brand, cabang**. Tanpa cabang, cukup tersedia di satu cabang yang memenuhi syarat. Tidak memakai gender, kata kunci, size terpilih, harga, atau diskon sebagai pembatas daftar opsi; hasil akhir tetap memakai semua filter yang diterapkan.
- Ambil label unik tidak kosong dari seluruh varian yang bisa dijual dalam cakupan tersebut, bukan hanya 20 produk pertama. Gunakan urutan `sortSizes`. Pertahankan label sumber, termasuk pecahan, spasi internal, garis miring, dan tanda kutip. Pencarian teks lokal bukan penyamaan label. Memilih `A/L` tidak memilih `AL` atau `A/L AB`.
- Cari dan centang beberapa size di browser tanpa request tambahan. Satu perubahan kombinasi yang efektif memerlukan paling banyak satu request opsi, bukan satu per produk atau size. Gabungkan perubahan cepat, abaikan respons kedaluwarsa, dan jangan gunakan respons gagal sebagai daftar kosong.
- Setelah respons terbaru **berhasil**, pertahankan pilihan yang masih ada. Hapus yang tidak tersedia dan umumkan label yang dihapus sebelum penerapan. Contoh: M dan L → Jakarta hanya punya L → L tetap dipilih, M dihapus. Bila pilihan terakhir hilang, beri tahu bahwa hasil tidak lagi dibatasi size. Jangan otomatis berpindah halaman.
- Bukti awal, bukan target performa: query baca lokal untuk 100 produk, 619 varian, 2.426 baris stok menghasilkan 82 label tanpa filter (1,29–1,57 ms) dan 61 pada satu cabang (8,25 ms pertama, 0,54–0,58 ms berikutnya). Angka hanya waktu SQL, tidak mencakup kombinasi lengkap atau beban production. Saat implementasi, bandingkan rencana query tanpa filter dan dengan ketiga filter pada data uji representatif, serta hitung request browser. Jangan menambahkan indeks atau cache lintas customer tanpa bukti dan persetujuan terpisah.

### Kebenaran harga dan diskon

1. Terapkan pencarian, kategori, brand, dan status produk seperti katalog saat ini. Sebuah varian hanya lolos jika memenuhi aturan stok `apps/store/src/lib/storefront-stock.ts` pada cabang yang dipilih, atau minimal satu cabang aktif yang terhubung jika tanpa filter. Stok kosong, null, atau seluruhnya tertahan tidak lolos.
2. Jika ada size terpilih, gunakan **OR antar-size** dan **AND antarjenis filter**. Produk tanpa size tetap dapat muncul jika tidak memfilter size. Jangan menggabungkan stok size M dari satu varian dengan diskon size L dari varian lain.
3. Jika “Hanya Produk Diskon” aktif, batasi kandidat ke varian dengan Markdown efektif menurut `apps/store/src/lib/variant-price-projection.ts`. Voucher, harga coret semu, dan diskon yang tidak aktif tidak dihitung. Aturan ini juga berlaku tanpa filter size.
4. Pilih kandidat termurah per produk, dengan ID varian sebagai pembeda bila harga sama. Tanpa kandidat, produk tidak muncul. Harga kartu, harga coret, persentase diskon, rentang harga inklusif, dan urutan harga harus mengacu pada kandidat yang sama. Hitung total dan pagination setelah penyaringan. Jangan mengubah nilai harga tersimpan.

| Pilihan untuk produk dengan M Rp200.000 normal dan L Rp300.000 → Rp250.000 | Hasil |
|---|---|
| M dan L, tanpa syarat diskon | Rp200.000, tanpa badge diskon L |
| M dan L, hanya diskon | Rp250.000, harga coret Rp300.000 |
| M saja, hanya diskon | Produk tidak muncul |
| M dan L, hanya diskon, maksimum Rp225.000 | Produk tidak muncul |
| M dan L, hanya diskon, L habis di cabang pilihan | Produk tidak muncul |

**Perbedaan dari kode saat ini:** `apps/store/src/app/api/products/route.ts:77–108,130–134` menghitung harga minimum dan keberadaan diskon secara terpisah. Memakai `hasDiscount=true` saja belum menjamin harga kartu berasal dari varian diskon. Selaraskan kandidat untuk query daftar, count, dan proyeksi kartu. Periksa konsumen URL lama karena hasil `hasDiscount=true` bisa berubah.

## Rincian yang diusulkan untuk review

- Buka panel dari katalog dengan nilai URL saat ini; dari halaman lain mulai kosong. Tutup dengan ×, Escape atau klik di luar membuang draft. “Reset” mengosongkan draft dan mengembalikan Terbaru; baru berlaku ketika menekan “Lihat Produk”. “Reset Filter” di katalog langsung membuka `/products`. Tidak ada penyimpanan permanen.
- Pertahankan kata kunci dari katalog saat menerapkan filter; tampilkan sebagai chip yang bisa dihapus. Pencarian baru dari header mengikuti perilaku lama, memulai hasil baru. Jangan gunakan pencarian teks di dalam dropdown sebagai kata kunci produk.
- Jika tautan yang dibagikan berisi size yang sudah habis, tampilkan hasil sesuai URL, termasuk keadaan kosong. Saat membuka panel, validasi ulang pilihan terhadap opsi terbaru dan tampilkan pemberitahuan sebelum menerapkan perubahan. Jangan otomatis memperluas hasil URL karena stok berubah.
- Jika pembaruan opsi gagal, pertahankan pilihan. Bila masih ada size yang belum tervalidasi, sediakan “Coba lagi” atau “Hapus semua size” sebelum menerapkan. Jika tidak ada size dipilih, filter lain tetap dapat dipakai. Tautan navigasi selalu dapat digunakan.
- Kontrak Fase 3 tetap: seluruh size produk yang relevan ditampilkan sebagai informasi berdasarkan cabang, bukan hanya size terpilih. Pertahankan preferensi cabang pada tautan detail jika integrasi Fase 3 sudah ada. Filter size tidak otomatis memilih varian di detail dalam draft ini. Contoh: kartu menampilkan harga L diskon, detail bisa dibuka dengan M default. Perilaku ini perlu diperhatikan saat review; penyelarasan varian awal detail akan mengubah kontrak Fase 3.

## Blueprint UX

**Referensi:** `apps/store/src/components/Header.tsx` untuk identitas, navigasi, search dan panel; `apps/store/src/components/ProductFilters.tsx` untuk pilihan dan kategori yang bisa dicari; `apps/store/src/components/InfiniteProductGrid.tsx` untuk hasil, total dan scroll. Jangan menambahkan gaya atau palette baru. Tidak ada prototype terpisah yang diminta.

**Reuse:** gunakan `packages/ui/src/components/ui/sheet.tsx` untuk panel kiri, `packages/ui/src/components/ui/popover.tsx` dan `packages/ui/src/components/ui/command.tsx` untuk kategori dan size, `packages/ui/src/components/ui/checkbox.tsx` untuk diskon, `packages/ui/src/components/ui/input.tsx` untuk pencarian serta harga, `packages/ui/src/components/ui/button.tsx` untuk aksi utama, reset, dan penghapusan chip. Pertahankan kontrol pilihan tunggal yang ada. Hindari dua kontrol fokus untuk satu opsi size.

| Keadaan | Tampilan dan aksi |
|---|---|
| Panel tertutup / terbuka | Tombol bernama “Buka menu navigasi”; judul “Jelajahi Produk”; “Tutup menu”. Belum ada pilihan: “Semua kategori”, “Semua brand”, “Pilih size”, “Semua cabang”, “Terbaru”. |
| Draft berubah | Ringkasan size terpilih, “Reset” sekunder dan “Lihat Produk” primer; klik di luar tidak menerapkan perubahan. |
| Memuat opsi | “Memuat pilihan...” atau “Memuat size...”. Hanya kontrol terkait dinonaktifkan. Jangan menerapkan pilihan size lama saat menunggu validasi. |
| Pencarian size | “Cari size...”; saat tidak cocok: “Size tidak ditemukan.” Jika tidak ada opsi dari server: “Tidak ada size tersedia untuk filter ini.” |
| Pilihan dihapus | “Size M tidak tersedia untuk filter ini dan telah dihapus.” Jika seluruhnya terhapus tambahkan “Hasil tidak lagi dibatasi size.” Tampilkan di panel dan umumkan melalui status aksesibel. |
| Gagal mengambil opsi | “Gagal memuat size.” atau “Gagal memuat pilihan filter.” dan “Coba lagi”. Jangan menghapus pilihan akibat error. |
| Rentang tidak valid | “Harga tidak boleh negatif.” atau “Harga minimum tidak boleh melebihi harga maksimum.” Fokuskan field terkait dan jangan navigasi. |
| Menerapkan | “Memuat produk...” dan cegah submit ganda. Setelah berhasil tutup panel dan arahkan fokus ke judul hasil. |
| Hasil / kosong | “Semua Produk” atau “Hasil pencarian: …”, penghitung “Menampilkan {jumlah} dari {total} produk”, chip dan “Reset Filter”. Jika kosong: “Tidak ada produk yang ditemukan.” dan “Lihat Semua Produk”. Chip tetap bisa dihapus. |
| Scroll / gagal / akhir | Pertahankan “Memuat lebih banyak produk...”, “Gagal memuat produk berikutnya.”, “Coba muat lagi”, dan “Semua {jumlah} dari {total} produk telah ditampilkan”. |
| Hak akses | Filter publik tanpa login. Tidak mengubah izin, akun, atau navigasi keranjang. |

Uji 320×700, 375×812, 768×1024 dan 1280×800. Pastikan header tidak bertabrakan, panel bisa digulir tanpa menggulir halaman di belakang, footer tidak menutup opsi, daftar panjang dan chip membungkus, kontras dan fokus terlihat. Tab tetap dalam panel; Escape menutup dropdown terlebih dahulu lalu panel; kembalikan fokus ke pemicu saat membatalkan. Umumkan status pilihan dan beri nama aksi seperti “Hapus size M”. Jangan bergantung pada hover, warna, atau ikon saja.

## Blueprint teknis

### Peta perubahan dan alur data

Fase 4 memisahkan tiga hal: pilihan yang sedang diedit di panel, filter yang sudah diterapkan melalui URL, dan varian yang menentukan harga kartu. Perubahan di panel tidak boleh mengubah hasil sebelum customer menekan **Lihat Produk**. Setelah diterapkan, server menentukan produk dan harga yang cocok dari seluruh katalog, bukan dari kartu yang sudah dimuat di browser.

| Area | Kondisi saat peninjauan | Rancangan Fase 4 |
|---|---|---|
| Navigasi | `Header.tsx:255–260,289–330` membuka menu mobile dari kanan. `products/page.tsx:47–49` merender form terpisah di sidebar. | Satu panel kiri di header mobile dan desktop. Katalog tidak lagi merender form kedua atau skeleton sidebar. |
| Parameter | `product-filters.ts:49–68` menerima nilai tunggal; `infinite-products.ts:6–18` menyalin satu nilai per key. | Satu kontrak untuk panel, chip, SSR dan scroll, termasuk beberapa nilai `size`. |
| Opsi size | Informasi size per kartu sudah tersedia, tetapi hanya untuk produk pada halaman tersebut. | Endpoint opsi tersendiri membaca label unik dari seluruh cakupan kategori, brand dan cabang. |
| Daftar produk | Route menangani query, count, stok, pemilihan harga dan pembentukan respons. | Route menangani HTTP, service mengatur operasi katalog, repository mengambil data secara batch. |
| Harga | Harga minimum dan keberadaan Markdown dapat berasal dari varian berbeda. | Satu kandidat per produk menentukan kelolosan, harga kartu, diskon dan urutan harga. |

```text
Header → hamburger → Sheet kiri: Jelajahi Produk
  ├── ProductFilters (draft)
  │   ├── Kategori, Brand, ProductSizeFilter, Cabang, Hanya Produk Diskon
  │   └── Filter Lanjutan: harga minimum, harga maksimum, urutan
  ├── Navigasi: Beranda, Semua Produk, Cabang
  └── Footer: Reset | Lihat Produk
                         ↓ terapkan draft ke URL
/products → ProductsPage (SSR)
  ├── ActiveProductFilters → hapus chip → URL baru
  └── InfiniteProductGrid → ProductCard → detail produk
```

#### Siklus draft dan filter aktif (AC1, AC2, AC8)

`Header` mengatur buka/tutup panel. `ProductFilters` mengelola draft dan validasi. `ProductSizeFilter` menerima opsi serta pilihan dari form dan mengembalikan daftar pilihan baru; komponen ini tidak mengubah URL. `ActiveProductFilters` membaca filter yang sudah diterapkan, bukan draft. Berikut transisi yang diusulkan untuk review:

| Aksi | Draft | URL dan hasil |
|---|---|---|
| Buka panel dari `/products?brand=adidas` | Salin filter URL: brand Adidas. Di luar katalog, mulai dari nilai default. | Tetap. |
| Centang M dan L | `sizes = [M, L]` | Tetap; tidak meminta daftar produk. |
| Tutup tanpa menerapkan | Buang perubahan, termasuk reset yang belum diterapkan. | Tetap di hasil Adidas. |
| Tekan **Reset** di panel | Kosongkan pilihan dan kembalikan urutan Terbaru. | Tetap sampai submit. |
| Terapkan Adidas, M dan L | Validasi harga dan pilihan size, lalu susun URL. | `/products?brand=adidas&size=M&size=L&page=1` |
| Hapus chip M | Tidak perlu membuka panel. | `/products?brand=adidas&size=L&page=1` |
| Tekan **Reset Filter** di katalog | Saat panel dibuka lagi, baca URL baru. | `/products` tanpa filter. |

#### Kapan browser meminta data (AC3–AC6)

Pisahkan pemuatan referensi kategori, brand dan cabang dari permintaan opsi size dan permintaan hasil katalog. Tabel ini menghitung permintaan akibat interaksi filter, bukan pemuatan normal halaman atau navigasi lain.

| Pemicu | Opsi size | Daftar produk |
|---|---|---|
| Header dimuat, panel tertutup | Tidak | Tidak karena filter |
| Panel pertama kali dibuka | Ya, sesuai cakupan awal | Tidak |
| Kategori, brand atau cabang berubah, termasuk lewat Reset | Maksimal sekali untuk kombinasi efektif terbaru | Tidak |
| Cari atau centang size, ubah harga, diskon atau urutan | Tidak | Tidak |
| Tekan **Lihat Produk** dengan pilihan valid | Tidak perlu memuat ulang opsi | Muat hasil halaman 1 |
| Scroll ke halaman berikutnya | Tidak | Muat halaman berikut dengan filter yang sama |

**Usulan penanganan respons yang datang tidak berurutan:** bentuk identitas cakupan dari kategori, brand dan cabang. Gabungkan perubahan cepat sebelum mengirim request. Tandai setiap request dengan urutan pemuatan dan abaikan respons yang bukan milik request terbaru untuk draft aktif, termasuk error lama. Pembatalan request sebelumnya dapat mengurangi pekerjaan, tetapi bukan satu-satunya pengaman. Nomor urut membedakan request lama dan baru meskipun customer kembali memilih cabang yang sama.

Contoh: Jakarta → Bandung → Surabaya, tetapi respons tiba dalam urutan Surabaya → Jakarta → Bandung. Hanya Surabaya boleh mengubah opsi, pilihan, pesan dan status loading. Jika pilihan awal M dan L sedangkan Surabaya mengembalikan `[L, XL, XXL]`, pertahankan L dan umumkan penghapusan M. Respons sukses `[]` berarti tidak ada size tersedia; kegagalan jaringan tidak membuktikan hal itu. Pertahankan pilihan saat gagal dan ikuti aturan retry di blueprint UX.

### Kontrak URL, API, dan daftar

- Sumber kebenaran hasil adalah URL. Usulan: `/products?category=apparel&brand=adidas&branch=ID&size=M&size=L&hasDiscount=true&page=1`. Gunakan parameter `size` berulang, bukan CSV, dan encoding URL standar. Hilangkan duplikat dan label kosong, pertahankan nilai asli lain. Jangan menyamakan pencarian substring di dropdown dengan pencocokan label persis di server.
- `GET /api/products/sizes?category={slug}&brand={slug}&branch={id}` baru, ketiganya opsional. Respons 200 `{ success: true, data: string[] }`, termasuk `[]` jika tidak ada kombinasi. Slug/ID tak dikenal tidak boleh membuka seluruh katalog. Parameter tunggal berulang atau format tidak valid → 400; kegagalan internal → 500 dengan pesan aman. Hanya label, bukan stok per cabang. Gunakan endpoint kategori, brand dan cabang yang ada.
- `GET /api/products` mempertahankan bentuk respons, menerima `size` berulang dan `hasDiscount=true`. Pertahankan `search` nama/deskripsi di seluruh dataset melalui server, `category`, `brand`, `branch`, `minPrice`, `maxPrice`, `sortBy`, `sortOrder`, `page`, `limit`. Pertahankan default produk aktif. Default `createdAt` menurun, pilihan `price` naik/turun; usulkan ID produk menaik sebagai pembeda stabil untuk harga atau waktu sama.
- SSR dan infinite scroll memakai serialisasi filter yang sama, 20 produk per halaman. Perubahan filter, penghapusan chip dan perubahan urutan mulai dari halaman 1, mengganti hasil lama dan menghentikan respons lama agar tidak tercampur. Reload, Back/Forward dan tautan langsung memulihkan pilihan melalui URL. Gunakan nama tampilan untuk chip, bukan ID cabang. Jangan menambah request per kartu untuk label.

#### Contoh perjalanan parameter (AC4, AC8)

`parseProductFilters` membaca URL ke state. `buildProductsQuery` menyusun URL saat submit atau penghapusan chip. `buildProductsApiParams` meneruskan filter ke API saat SSR. `buildLoadMoreProductsUrl` memakai kontrak yang sama untuk scroll; hanya nomor halaman yang berubah. Bedakan tindakan mengganti filter (kembali ke halaman 1) dari membuka tautan langsung (baca halaman dari URL).

```text
URL     /products?brand=adidas&size=A%2FL&size=42+1%2F2&hasDiscount=true&page=1
State   brand = adidas; sizes = ["A/L", "42 1/2"]; hasDiscount = true
SSR     /api/products?brand=adidas&size=A%2FL&size=42+1%2F2&hasDiscount=true&page=1&limit=20
Scroll  /api/products?brand=adidas&size=A%2FL&size=42+1%2F2&hasDiscount=true&page=2&limit=20
```

Jika customer sudah memuat tiga halaman lalu menghapus `A/L`, ganti kumpulan hasil dengan halaman pertama untuk `42 1/2`, Adidas dan diskon. Jangan menambahkan respons halaman lama ke grid baru. Pertahankan mekanisme reset grid melalui `key` di `apps/store/src/app/products/page.tsx:53–59` dan uji respons yang terlambat.

### Alur backend dan strategi query

```text
GET /api/products/sizes
  → listProductSizes → readAvailableSizes → sortSizes → string[]

GET /api/products
  → listCatalogProducts → readCatalogPage → proyeksi kartu dan status size
  → { success, data, pagination }

ProductsPage → readFilterLabels → nama kategori, brand dan cabang untuk chip
```

#### Opsi size seluruh katalog (AC3, AC4, AC6)

Contoh: `GET /api/products/sizes?category=apparel&brand=adidas&branch=123` dapat mengembalikan `{ "success": true, "data": ["S", "M", "L", "XL"] }`. ID cabang pada contoh hanya ilustrasi. Repository menyaring produk aktif sesuai kategori dan brand, lalu mengambil varian yang lolos `sellableVariantSql(branchId)`. Buang label kosong atau null, ambil label unik tanpa pagination, lalu urutkan di service. Jangan mengambil opsi dari `sizeAvailability` pada kartu: size yang hanya ada pada produk ke-21 akan hilang.

Gunakan aturan `apps/store/src/lib/storefront-stock.ts:7–18` untuk opsi dan hasil: cabang aktif, `jubelioLocationId` cabang dan `jubelioItemId` varian terisi, serta `COALESCE(availableStock, 0) - pendingRemoteStock > 0` pada baris stok yang sama. Misalnya stok tersedia 2 dan tertahan 2 tidak lolos. Tanpa cabang pilihan, satu cabang yang memenuhi seluruh syarat sudah cukup. Jangan menghitung varian yang sama beberapa kali karena tersedia di beberapa cabang.

#### Satu kandidat harga per produk (AC7)

Saat ini `apps/store/src/app/api/products/route.ts:78–109,130–134` menguji harga minimum dan keberadaan Markdown secara terpisah. Bagian `:220–291` memilih ulang harga kartu dari varian yang bisa dijual. Akibatnya, L yang diskon dapat meloloskan produk tetapi M tanpa diskon menentukan harga kartu. Refactor harus menyelaraskan ketiga titik tersebut, bukan hanya menambah kondisi `size` di salah satu query.

| Tahap | Operasi dan hasil yang harus dijaga |
|---|---|
| 1. Saring produk | Terapkan status, pencarian nama/deskripsi, kategori dan brand. |
| 2. Bentuk kandidat varian | Terapkan stok dan cabang, lalu kecocokan persis dengan salah satu size jika dipilih. Hitung harga efektif dan status Markdown dari varian itu sendiri. Jika hanya diskon aktif, buang kandidat tanpa Markdown efektif **sebelum** memilih harga termurah. |
| 3. Pilih satu varian | Per produk, urutkan kandidat berdasarkan harga efektif naik lalu ID varian naik. Ambil kandidat pertama beserta ID, harga sumber, harga efektif dan informasi Markdown. Produk tanpa kandidat gugur. |
| 4. Saring harga dan hitung total | Terapkan batas minimum dan maksimum inklusif pada harga pemenang. Hitung produk, bukan jumlah varian atau baris stok. Gunakan himpunan yang sama untuk count dan daftar. |
| 5. Urutkan dan ambil halaman | Urutkan produk sesuai pilihan, dengan usulan ID produk sebagai pembeda stabil. Terapkan pagination setelah penyaringan. |
| 6. Bentuk kartu | Gunakan kandidat dari tahap 3 untuk harga, harga coret dan badge. Jangan mencari ulang harga termurah dari semua varian. Ambil data pelengkap seperti gambar dan status size secara batch untuk produk pada halaman tersebut. |

**Contoh batas minimum:** M Rp200.000 dan L Rp250.000 sama-sama lolos stok dan size. Tanpa syarat diskon, M menang. Jika minimum Rp225.000, produk tidak muncul; jangan membuang M lebih awal lalu menggantinya dengan L. Jika hanya L memiliki Markdown dan customer memilih hanya diskon, L menang sebelum batas harga diperiksa. Contoh ini melengkapi tabel harga di atas.

**Strategi SQL yang diusulkan, bukan keputusan final:** beri peringkat kandidat di dalam setiap produk berdasarkan harga efektif dan ID varian, lalu ambil peringkat pertama. Bandingkan rencana eksekusi pada data uji sebelum mengunci bentuk SQL. Apa pun bentuknya, gunakan kriteria yang sama untuk daftar, count dan kartu. Jumlah query pelengkap tidak boleh tumbuh satu per produk, per size atau per chip. Ukur query database dan jumlah request browser secara terpisah.

#### Batas integrasi Fase 3 (AC9)

Pada saat peninjauan, `apps/store/src/app/api/products/route.ts:26,342,393` sudah memanggil `listProductSizeAvailability` dan mengembalikan `sizeAvailability`. Pertahankan jalur ini saat memindahkan orkestrasi ke service. Filter size menentukan produk yang lolos dan kandidat harga, bukan daftar informasi size pada kartu.

Contoh: customer memilih L di Jakarta. Jika M dan L tersedia sedangkan S dan XL habis, kartu tetap menampilkan status keempat size sesuai kontrak Fase 3, tetapi harga berasal dari L. Detail bisa terbuka dengan M sebagai default. **Untuk review:** draft mempertahankan perilaku detail tersebut; memilih otomatis varian sumber harga kartu memerlukan keputusan terpisah. Uji juga preferensi cabang pada tautan detail, bukan hanya payload API.

### File dan kontrak yang diusulkan

Inventaris rancangan: **25 file** (10 baru, 15 diubah). Modul existing yang hanya digunakan kembali tidak dihitung sebagai perubahan.

| Kelompok | Baru | Diubah |
|---|---:|---:|
| Komponen dan halaman storefront | 2 | 5 |
| Route, service dan repository | 5 | 1 |
| Utilitas URL dan infinite scroll | 0 | 2 |
| Unit test | 2 | 2 |
| Playwright E2E | 0 | 3 |
| Dokumentasi | 1 | 2 |

Path relatif terhadap root. Kontrak perubahan berupa tanda tangan atau tipe, bukan implementasi. Periksa perubahan dari sesi Fase 3 sebelum menyentuh file bersama.

| File / tindakan | Layer dan tanggung jawab | Kontrak dan titik uji |
|---|---|---|
| `apps/store/src/components/Header.tsx` — ubah | UI: satu pemicu kiri dan panel lintas halaman. Muat form saat diperlukan, pertahankan navigasi lama dan perilaku header lain. | `Header()` tetap; uji beranda, katalog, dan detail di dua ukuran layar. |
| `apps/store/src/components/ProductFilters.tsx` — ubah | UI: pindahkan form yang ada ke panel, pisahkan nilai draft dari URL, validasi harga, orkestrasi pemuatan opsi, diskon, reset, navigasi dan footer. | `ProductFilters({ onApplied }: { onApplied: () => void })`; uji tanpa query produk sebelum submit. |
| `apps/store/src/components/ProductSizeFilter.tsx` — baru | UI: dropdown multi-select dengan pencarian lokal, label asli dan status aksesibel. | `ProductSizeFilter({ options, selected, onChange, disabled })`, dua array `string[]`, `onChange(next: string[]): void`, `disabled: boolean`; uji keyboard dan pencarian. |
| `apps/store/src/components/ActiveProductFilters.tsx` — baru | UI: chip dari URL di atas grid, termasuk hasil kosong, hapus satu atau reset semua. | `ActiveProductFilters({ filters, labels })`, `filters: ProductFilterState`, `labels: Partial<Record<'category' \| 'brand' \| 'branch', string>>`; uji URL dan Back. |
| `apps/store/src/app/products/page.tsx` — ubah | Server page: hilangkan sidebar, teruskan parameter berulang tanpa merusak filter lain; sediakan label pilihan dari data referensi. | `ProductsPage({ searchParams: Promise<ProductQuery> })` secara konseptual; input props memuat `searchParams`. Uji SSR URL langsung dan label chip. |
| `apps/store/src/app/products/loading.tsx` — ubah | UI: hapus sidebar skeleton, pertahankan grid Fase 2. | `ProductsLoading()` tetap; bandingkan dengan hasil aktual. |
| `apps/store/src/components/InfiniteProductGrid.tsx` — ubah | UI: terima parameter multi-value, pertahankan kontrak kartu Fase 2/3 dan status pagination. | `InfiniteProductGridProps.searchParams: ProductQuery`; uji halaman kedua dan reset. |
| `apps/store/src/lib/product-filters.ts` — ubah | Kontrak URL bersama; hindari parser berbeda antara SSR, panel, chip, dan scroll. | `ProductQuery = Record<string, string \| string[] \| undefined>`; `ProductFilterState` tambah `sizes: string[]` dan `hasDiscount: boolean`; `parseProductFilters(params: ProductQuery): ProductFilterState`, `buildProductsQuery(filters: ProductFilterState): string`, `buildProductsApiParams(params: ProductQuery, limit: number): URLSearchParams`. |
| `apps/store/src/lib/infinite-products.ts` — ubah | Bangun URL lanjutan dari kontrak yang sama, pertahankan seluruh size. | `buildLoadMoreProductsUrl(params: ProductQuery, page: number, limit: number): string`; uji round-trip. |
| `apps/store/src/app/api/products/sizes/route.ts` — baru | Route publik tipis: validasi parameter, panggil service, respons aman, logging. | `GET(request: NextRequest)` sesuai kontrak opsi; uji 200/400/500. |
| `apps/store/src/features/products/list-product-sizes-service.ts` — baru | Service: orkestrasi daftar opsi dan urutan `apps/store/src/lib/size-sort.ts`. | `listProductSizes(scope: SizeScope): Promise<string[]>`; `SizeScope` berisi `category?`, `brand?`, `branch?` bertipe string. |
| `apps/store/src/features/products/product-filter-repository.ts` — baru | Repository: query distinct size dan resolusi batch label chip aktif. Gunakan data referensi langsung dari server, bukan HTTP per chip. | `readAvailableSizes(scope: SizeScope): Promise<string[]>`, `readFilterLabels(scope: SizeScope): Promise<Partial<Record<keyof SizeScope, string>>>`; uji API dan halaman. |
| `apps/store/src/app/api/products/route.ts` — ubah | Route: baca parameter baru, delegasikan operasi daftar, pertahankan respons dan logging. Jangan menambah query di route. | `GET(request)` tetap; uji data, total, harga, diskon. |
| `apps/store/src/features/products/list-catalog-products-service.ts` — baru | Service daftar katalog: pindahkan orkestrasi yang terdampak dari route, bentuk harga kartu dan pertahankan integrasi status size jika sudah ada. | `listCatalogProducts(params: URLSearchParams): Promise<CatalogListResult>`; `CatalogListResult` mengikuti payload sukses `{ success: true, data, pagination }` saat ini. |
| `apps/store/src/features/products/catalog-products-repository.ts` — baru | Repository daftar: pindahkan query katalog terkait dari route. Satukan kriteria kandidat varian untuk count, daftar dan harga, tanpa query baru per produk. | `readCatalogPage(params: URLSearchParams): Promise<CatalogPageRows>`; `CatalogPageRows` mencakup baris produk, kandidat varian, stok, gambar dan total untuk proyeksi service. Uji melalui API. |
| `apps/store/src/lib/product-filters.test.ts`, `apps/store/src/lib/infinite-products.test.ts` — ubah | Unit URL SSR, multi-size, diskon, reset dan halaman lanjutan. | Fungsi publik serialisasi dan parsing. |
| `apps/store/src/features/products/list-product-sizes-service.test.ts`, `apps/store/src/features/products/list-catalog-products-service.test.ts` — baru | Unit opsi dan hasil dengan fixture harga/varian independen. | Dua operasi publik; bukti kondisi SQL tetap melalui HTTP dengan DB uji. |
| `e2e/store/storefront-catalog-phase1-mock.spec.ts`, `e2e/store/stock-visibility-mock.spec.ts`, `e2e/store/products.spec.ts` — ubah | Playwright: pindahkan interaksi sidebar ke menu, pertahankan bukti lama dan perluas flow harga, filter, navigasi, stok dan aksesibilitas. | Browser + API. Dua spec mock pertama sudah terdaftar di `playwright.mock.config.ts`. |
| `docs/features/infinite-scroll.md`, `docs/README.md` — ubah; `docs/features/filter-katalog.md` — baru saat implementasi | Dokumentasikan kontrak menu, URL, opsi, diskon, dan pagination. | Cocokkan contoh dengan perilaku yang diuji. |

Pisahkan operasi opsi dari daftar produk agar membuka menu tidak menghitung harga dan pagination seluruh katalog. Gunakan pola `route → service → repository`, logger module-scope `apps/store/src/lib/logger.ts`, `info` saat sukses dan `error` dengan konteks aman saat gagal. Jangan log kata kunci atau isi URL mentah. Tidak ada perubahan schema, seeder, env, atau layanan baru. Endpoint publik mengikuti routing store saat ini; periksa deployment untuk aturan path khusus sebelum implementasi. Context7 tidak diperlukan untuk dokumen ini; catat pemeriksaan API eksternal sebelum coding.

## Kriteria penerimaan dan bukti yang diperlukan

| ID | Hasil yang harus bisa diamati | Bukti saat implementasi |
|---|---|---|
| AC1 | Hamburger kiri pada mobile dan desktop membuka satu panel dari beranda tanpa search. Tautan lama, akun, pencarian dan keranjang tetap berfungsi. | Browser beranda, katalog dan detail; uji keyboard. |
| AC2 | Form tanpa gender menampilkan kontrol yang disepakati, panel dapat dibatalkan, dan “Lihat Produk” membuka `/products` dengan pilihan yang benar. Sidebar dan skeleton lama hilang. | Playwright + review empat viewport. |
| AC3 | Opsi mencakup size produk di luar halaman pertama, hanya stok yang bisa dijual. Cabang nonaktif, mapping tidak valid, nol dan stok tertahan tidak lolos. Produk tanpa size tetap terlihat tanpa filter size. | HTTP opsi dan daftar dengan fixture lebih dari 20 produk. |
| AC4 | `A/L`, `AL`, `A/L AB` tetap berbeda. Pencarian lokal, multi-select OR, dan kombinasi AND dengan kategori/brand/cabang bekerja, termasuk label dengan spasi, slash dan pecahan. | Unit round-trip, browser, dan respons API. |
| AC5 | M dan L → hanya L tersedia: M dihapus dan diumumkan. Semua hilang: peringatan eksplisit sebelum submit. Kegagalan dan respons lama tidak menghapus pilihan. | Browser dengan respons tertunda, dibalik dan gagal lalu retry. |
| AC6 | Tidak ada request opsi size sebelum menu dibuka, tidak ada request tambahan saat mengetik/centang size, dan tidak ada pemuatan hasil karena draft. Perubahan cakupan hanya meminta opsi terbaru sekali per kombinasi efektif. | Hitung request browser; tinjau rencana query dengan data uji. |
| AC7 | Kelima contoh harga di atas benar; diskon voucher saja tidak lolos. Harga kartu, coretan, badge, filter harga, sorting dan total konsisten sampai halaman kedua. | HTTP dan kartu dengan fixture M/L, harga sama, cabang berbeda dan batas harga inklusif. |
| AC8 | Chip menghapus satu nilai, reset membersihkan pilihan, URL memulihkan state setelah reload/Back/Forward. Scroll mempertahankan semua parameter; perubahan filter kembali ke halaman 1 tanpa hasil lama. | Unit URL dan browser, termasuk hasil kosong. |
| AC9 | Grid 3/5 kolom, fokus, tampilan label panjang, loading, error, retry dan menu tidak bertabrakan. Tidak ada regresi informasi size atau preferensi cabang jika Fase 3 sudah terintegrasi. | Review UI aktual dan regresi lintas halaman. Catat khusus jika integrasi Fase 3 belum dapat diuji. |

## Urutan pengerjaan dan verifikasi

Setelah persetujuan, kerjakan per alur utuh: (1) beranda → menu → filter existing → katalog dan chip; (2) opsi size → multi-select → hasil dan scroll; (3) diskon → harga sesuai kandidat → regresi navigasi dan aksesibilitas. Ini bukan publikasi tiket.

Gunakan TDD pada kontrak publik di tabel. Per slice jalankan `npm run verify:types:store` dan `npm run verify:unit:slice -- <path tes unit terkait>` dengan path eksplisit. Akhir integrasi: `npm run test:unit`, `npm run verify:batch:e2e -- e2e/store/storefront-catalog-phase1-mock.spec.ts e2e/store/stock-visibility-mock.spec.ts`, review tampilan aktual dan `npm run test:e2e` dengan izin terpisah. Catat hasil tiap AC; jangan menganggap angka pengukuran lokal sebagai bukti implementasi.

### Catatan integrasi

**Deviasi teknis:** selain 25 file rancangan, `packages/ui/src/components/ui/popover.tsx` menerima opsi `portalled` (default tetap true). Saat memakai portal ke body, fokus pencarian kembali ke pemicu karena Sheet dan Popover memakai versi FocusScope berbeda. Hanya dropdown kategori dan size memilih render di dalam Sheet. Browser menguji pencarian dan Escape. Tidak ada perubahan perilaku yang diminta untuk pemakai lain.

- Context7 checkpoint: `/vercel/next.js` — tipe Promise untuk searchParams dengan parameter berulang; `/reactjs/react.dev` — cleanup effect mengabaikan respons lama; `/drizzle-team/drizzle-orm-docs` dan deklarasi lokal `node_modules/drizzle-orm/pg-core/db.d.ts` — kontrak selectDistinctOn dan orderBy. React dan Drizzle menggunakan dokumentasi terkini karena versi persis tidak terindeks. Tes memakai API existing repo.
- Context7 checkpoint: `/radix-ui/primitives` — fokus layer Popover di dalam Dialog; tipe lokal `@radix-ui/react-popover` mengonfirmasi `modal?: boolean`.
- Worker Herdr AGY Gemini 4 Neon Medium dengan izin normal: panel, grid dan chip, opsi size, daftar katalog. Orchestrator menangani kontrak URL, integrasi, review dan validasi. Pengguna mengizinkan suite E2E penuh pada database uji, tanpa reset, seed atau perubahan schema dev.

### Bukti integrasi 2026-12-13

Empat worker menyerahkan perubahan dan berhenti mengedit: `t3f` panel, `t3g` daftar katalog, `t3h` opsi size, `t3j` SSR/chip/grid. Orchestrator meninjau diff, memperbaiki validasi ID cabang dengan titik dua, alias ID revisi harga, fokus dropdown dan lebar header tamu pada 320 px. Database uji: `marketplace_discounts_test_e2e_shared`. Tidak ada perubahan schema atau reset database.

| AC | Status | Bukti |
|---|---|---|
| AC1 | Verified | Mock beranda dan panel empat viewport lulus. Pemeriksaan Chromium 320×700 pada beranda dan detail: Enter membuka panel, 16 Tab tetap di panel, Escape kembali ke tombol. Tautan keranjang dan login terlihat, search mobile membuka hasil sneakers. |
| AC2 | Verified | Mock panel, pembatalan, harga tidak valid, fokus dan penerapan lulus; `e2e/store/products.spec.ts` menguji kategori, brand, cabang, loading, pencarian. Review grid tanpa sidebar dan skeleton di kode. |
| AC3 | Verified | `stock-visibility-mock.spec.ts` menguji produk di luar 20 pertama, opsi cabang, produk tanpa size, stok nol/null/tertahan dan mapping. Opsi dan daftar memakai `sellableVariantSql` yang sama. |
| AC4 | Verified | Unit URL dan mock browser/HTTP membedakan A/L, AL, A/L AB serta pecahan. GET tambahan dengan kategori, brand dan cabang menghasilkan 41–44; pilihan 41 atau 42 mengembalikan 3 produk pada data uji. |
| AC5 | Verified | Mock respons tertunda, error, retry, M dihapus dan L bertahan, kemudian semua hilang; membatalkan panel mempertahankan URL. |
| AC6 | Verified | Mock menghitung nol request sebelum buka, satu saat buka, tidak bertambah selama pencarian, pilihan dan diskon. EXPLAIN ANALYZE SQL ekuivalen opsi pada 50 produk, 103 varian, 300 stok: tanpa filter Aggregate/Hash Join 5 label 0,397 ms; tiga filter Unique/Sort 4 label 0,396 ms. Pengukuran lokal tunggal, bukan SLA production. |
| AC7 | Verified | Fixture HTTP M/L di `stock-visibility-mock.spec.ts`: kelima contoh, batas inklusif, syarat diskon tanpa size, harga kartu Rp250.000 dari Rp300.000 dan badge 17%, harga sama pada dua halaman. Review predicate `markdownActiveSql` hanya membaca harga sumber dan revisi Markdown, tidak membaca voucher. |
| AC8 | Verified | Unit URL dan scroll, mock chip, reset, reload, Back/Forward, halaman berikut dan reset per cabang lulus. |
| AC9 | Verified | Review render grid dan panel pada 320×700, 375×812, 768×1024, 1280×800; cek ulang header tamu dan pesan harga pada 320 px. Tes grid 3/5 kolom, error/retry scroll, status size dan preferensi cabang ke detail lulus. Bukti visual lokal di `playwright/mcp/catalog-fase4/`. |
| Discovery default dan mock | Verified | Sebelum perbaikan, 9 guard menghentikan discovery default. Setelah pemisahan, `playwright test --list --reporter=list` pada masing-masing konfigurasi mencakup 33 spec reguler + setup (171 tes) dan 56 spec mock (342 tes), tanpa file hilang atau duplikat antar-suite. |
| Gate E2E seluruh repo | Pending | Setelah perbaikan discovery, `npm run test:e2e -- --reporter=line` pada DB uji dengan provider live dinonaktifkan: 131 lulus, 22 gagal (9 store dan 13 admin), 2 dilewati, 16 tidak berjalan. Lihat `playwright/reports/phase4-discovery-default.log`. Tidak ada kegagalan pada spec katalog storefront. |

**Tindak lanjut gate E2E — 13 Desember 2026.** Kegagalan lintas fitur di atas ditangani terpisah di [`.scratch/test-fail`](../../../test-fail/index.md): 24 kasus dibagi ke 18 file spec/implementasi, dan perbaikannya sudah diterapkan di worktree. Run default terakhir menyisakan 2 tes store di luar katalog (`e2e/store/checkout.spec.ts` harga coret di keranjang dan `e2e/store/provisional-stock.spec.ts` duplikasi DOM) beserta 3 tes yang lulus di retry. Karena AC1–AC9 Fase 4 sudah Verified dan tidak ada kegagalan pada spec katalog storefront, Fase 4 ditutup **Done** di [indeks](../../index.md); sisa kegagalan tetap menjadi pekerjaan `.scratch/test-fail`, bukan scope filter katalog.

Verifikasi oleh orchestrator:

- `npm run verify:types:store`, `npm run verify:types:admin`, ESLint file store terkait dan `git diff --check` lulus.
- `npm run test:unit` paralel: 5 kegagalan pada 4 file DB admin. Keempat file lulus 81/81 secara serial. Sesuai [panduan isolasi DB](../../../../docs/testing/README.md), `npm run test:unit -- --no-file-parallelism --reporter=dot` lulus 2.662, 39 dilewati, 0 gagal.
- `npm run verify:batch:e2e -- e2e/store/storefront-catalog-phase1-mock.spec.ts e2e/store/stock-visibility-mock.spec.ts`: 19/19 lulus. `npm run test:e2e -- --reporter=line e2e/store/products.spec.ts e2e/store/product-detail.spec.ts --workers=1`: 23/23 lulus termasuk dua setup. Keduanya bukan pengganti gate seluruh repo.
- Uji ulang setelah perbaikan discovery: dua spec mock katalog tetap lulus 19/19. Empat tes `slice2-ux-store-mock.spec.ts` kini ditemukan: header mobile dan scroll lulus; pesan gagal memuat pesanan dan tombol All Size tidak ditemukan. Total 21 lulus, 2 gagal pada tiga spec yang dijalankan. Lihat `playwright/reports/phase4-discovery-mock.log`.
- Perbaikan discovery disetujui terpisah. Context7 checkpoint: `/microsoft/playwright` 1.62.1 — `testIgnore` menerima regex path; `testMatch` konfigurasi mock diwariskan oleh project. `slice2-ux-store-mock.spec.ts` sebelumnya tidak terdaftar dan kini masuk allowlist. Lihat [panduan discovery](../../../../docs/testing/README.md#pemisahan-discovery-playwright).
- Log lokal: `playwright/reports/phase4-serial-unit.log`, `playwright/reports/e2e-fase4-layout.log`, `playwright/reports/phase4-products-final.log`, `playwright/reports/phase4-legacy.log`.

## Di luar cakupan dan persetujuan

Tidak ada filter gender atau warna, normalisasi padanan size, pencarian SKU/barcode, perubahan sync Jubelio, perubahan nilai harga, aturan voucher baru, atau perubahan checkout. Tidak mengimplementasikan Fase 3 sebagai bagian Fase 4.

Pada 2026-12-13 pengguna menyetujui draft lengkap, termasuk blueprint teknis yang diperluas, rincian usulan dan AC1–AC9, serta meminta implementasi melalui worker AGY di Herdr. Orchestrator bertanggung jawab atas review, integrasi dan seluruh validasi. Tidak ada tiket yang diterbitkan.
