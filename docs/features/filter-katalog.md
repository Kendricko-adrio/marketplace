# Menu dan filter katalog ADFSport

Di halaman yang memakai header storefront, buka **Jelajahi Produk** dari kiri logo. Panel menampilkan kategori, brand, size, cabang, diskon, filter harga dan urutan. Kategori, brand dan cabang masing-masing menerima satu pilihan. Size dapat dipilih lebih dari satu tanpa memilih kategori dahulu.

## Draft dan hasil

- Di `/products`, panel menyalin filter URL termasuk kata kunci. Di halaman lain panel mulai kosong. Pencarian baru dari header membuka hasil baru.
- Perubahan di panel tidak memuat ulang katalog. **Reset** hanya membersihkan draft; menutup panel membuang draft. **Lihat Produk** memvalidasi rentang harga lalu membuka halaman pertama hasil.
- Chip di atas hasil menghapus satu nilai, termasuk satu size. **Reset Filter** langsung membuka `/products`. Chip tetap bisa digunakan ketika hasil kosong. Reload dan riwayat browser membaca kembali URL.
- Contoh: `/products?brand=adidas&size=A%2FL&size=42+1%2F2&hasDiscount=true&page=1`. Label `A/L` dan `42 1/2` dipertahankan. Jangan kirim CSV. SSR dan [infinite scroll](infinite-scroll.md) meneruskan semua nilai melalui `apps/store/src/lib/product-filters.ts`.

## Opsi size publik

`GET /api/products/sizes?category=apparel&brand=adidas&branch=ID` menerima tiga parameter opsional tunggal. Gunakan slug untuk kategori dan brand serta ID untuk cabang. Contoh sukses: `{"success":true,"data":["M","L"]}`. Cakupan tanpa kecocokan memberi `200` dengan `data: []`; parameter berulang atau tidak valid memberi `400`; kegagalan internal memberi `500` tanpa rincian database.

Daftar berasal dari seluruh varian produk aktif yang bisa dijual dalam cakupan tersebut. Cabang harus aktif, cabang dan varian terhubung ke Jubelio, dan stok tersedia setelah dikurangi stok tertahan lokal harus positif. Tanpa cabang pilihan cukup satu cabang memenuhi syarat. Hanya label unik tidak kosong yang dikirim, diurutkan dengan `sortSizes`. Harga, pencarian produk, diskon dan size terpilih tidak membatasi opsi.

Panel meminta opsi saat dibuka dan ketika kategori, brand atau cabang berubah. Pencarian serta centang size berjalan lokal. Hanya respons sukses terbaru yang boleh menghapus pilihan tidak tersedia. Panel mengumumkan label yang dihapus dan memberi tahu jika batasan size hilang. Kegagalan mempertahankan pilihan; gunakan **Coba lagi** atau **Hapus semua size** sebelum menerapkan pilihan yang belum tervalidasi. Membuka tautan dengan size yang sudah habis tidak otomatis memperluas hasil.

## Harga, stok dan diskon

`GET /api/products` mempertahankan respons `{ success, data, pagination }`. Gunakan `size=M&size=L` untuk M **atau** L. Jenis filter lain berlaku bersama-sama. `hasDiscount=true` mensyaratkan Markdown efektif pada varian yang sama, bukan voucher. Produk tanpa size tetap dapat muncul jika size tidak difilter.

Repository memilih satu varian termurah yang memenuhi stok, cabang, size dan syarat diskon. ID varian menentukan pemenang jika harga sama. Rentang harga inklusif diterapkan **setelah** pemilihan. Total dan pagination menghitung produk, bukan varian. Pengurutan harga dan waktu menggunakan ID produk sebagai pembeda stabil.

Contoh: M normal Rp200.000 dan L turun dari Rp300.000 ke Rp250.000. Memilih keduanya menampilkan M tanpa badge; mengaktifkan hanya diskon menampilkan L dengan harga coret Rp300.000. Dengan hanya diskon dan batas maksimum Rp225.000 produk tidak muncul. Status size di kartu tetap mencakup seluruh size relevan di cabang tersebut. Tautan detail membawa preferensi cabang, bukan instruksi untuk memilih varian harga kartu.

## Titik verifikasi

- Unit: `apps/store/src/lib/{product-filters,infinite-products}.test.ts` dan `apps/store/src/features/products/{list-product-sizes-service,list-catalog-products-service}.test.ts`.
- Browser dan HTTP: `e2e/store/storefront-catalog-phase1-mock.spec.ts`, `e2e/store/stock-visibility-mock.spec.ts` dan `e2e/store/products.spec.ts`. Gunakan [database uji terpisah](../testing/README.md).
