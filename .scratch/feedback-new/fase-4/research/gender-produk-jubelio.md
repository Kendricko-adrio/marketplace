# Gender produk dari Jubelio — 13 Desember 2026

**Kesimpulan:** importer tidak memetakan gender. Di akun yang diperiksa, ada petunjuk dari nama dan hierarki kategori, tetapi tidak ditemukan field gender produk yang konsisten. Ini bukan bukti bahwa semua channel atau produk Jubelio tidak mendukung atribut tersebut.

## Bukti API langsung

Sumber: GET pada https://api2.jubelio.com setelah login yang diizinkan. Rujukan endpoint: [OpenAPI Jubelio](https://docs.jubelio.com/dist.yaml) (Context7 /websites/jubelio). Angka dan contoh berikut dari respons aktual, bukan contoh dokumentasi. Tidak menjalankan import atau mengubah stok.

- `/inventory/items/masters?q=sepatu&pageSize=200` melaporkan 14.652 hasil. Halaman 1, 10, 35, 60, 73 menghasilkan 1.000 grup unik; tidak ditemukan key yang mengandung gender, sex, atau kelamin, termasuk di varian.
- `/inventory/categories/item-categories/`: 1.636 kategori. Telusuri `item_category_id` → `category_id` → `parent_id` hingga akar. Pada 81 grup, ID kategori tidak cocok dengan daftar yang diterima.
- `/inventory/catalog/{itemGroupId}` dan `/inventory/items/{itemId}`: 10 grup pilihan dan satu SKU pertama per grup (IU6526, IG9156, GS-1044A081-700, IF4466, JI3182, JH5450, GW2418, IE8852, GY5460, 1204431D020). Tidak ada key gender eksplisit atau label gender yang terbaca dalam `attributes`. Ada array kosong, atribut garansi dan ID numerik tanpa label; makna semua ID belum dipastikan. Deskripsi JI3182 menyebut “Gender”, bukan field terpisah.

## Cakupan petunjuk, bukan akurasi

Hitung kecocokan kata utuh tanpa membedakan kapital pada `item_name` dan jalur kategori: men, mens, man, women, womens, woman, male, female, pria, wanita, unisex, boy(s), girl(s), ladies, laki, perempuan, wmns.

| Nama | Jalur kategori | Grup |
|---|---|---:|
| Ya | Ya | 150 |
| Ya | Tidak | 213 |
| Tidak | Ya | 294 |
| Tidak | Tidak | 343 |

Kategori yang tidak terpetakan dihitung tanpa petunjuk kategori. Sampel berdasarkan halaman, bukan estimasi seluruh katalog. Pada pemeriksaan ulang ditemukan empat benturan jelas antara nama (men/mens/pria vs women/womens/wanita) dan akar Sepatu Wanita/Pria.

| Contoh nama dari API | Jalur kategori | Implikasi |
|---|---|---|
| Sepatu Running Mens Adidas Cush-Walk IU6526 | Olahraga & Outdoor → Sepatu Olahraga → Sepatu Running | Hanya nama memberi petunjuk. |
| Sepatu Adidas Handball Spezial JH5450 | Sepatu Pria → Sneakers → Tanpa Tali | Hanya induk kategori memberi petunjuk. |
| Sepatu Tennis Anak Unisex Adidas Gel-Resolution X GS-1044A081-700 | Olahraga & Outdoor → Sepatu Olahraga → Sepatu Tennis | Unisex eksplisit; anak adalah kelompok usia. |
| Sepatu Sneakers Wanita Rivalry Low IF6255 | Sepatu Pria → Sneakers → Tanpa Tali | Konflik; perlu review. |

## Alur web dan tindak lanjut

- [Schema](../../../../packages/db/src/schema/products.ts#L55) sudah memiliki tabel gender dan FK nullable. [Import](../../../../packages/db/src/import-jubelio-service.ts#L248) memanggil [detail katalog dan SKU](../../../../packages/db/src/jubelio-sync.ts#L398). [Upsert](../../../../packages/db/src/jubelio-sync.ts#L817) menyimpan nama, deskripsi, brand dan relasi kategori langsung, bukan gender; update tidak menghapus gender yang sudah ada. [Webhook](../../../../packages/db/src/jubelio-sync.ts#L1081) memakai fungsi yang sama.
- [Detail store](../../../../apps/store/src/features/products/get-product-detail.ts#L181) membaca gender melalui FK, bukan menafsirkan teks. Selaras dengan [catatan sync](../../../../docs/features/jubelio-sync.md#L156) dan [temuan lokal Fase 4](../plan/menu-dan-filter-produk.md#L7).

## Keputusan setelah riset

Tidak ditemukan identifier khusus yang secara langsung dan konsisten membedakan produk Men dan Women pada sampel API. `item_category_id` adalah ID kategori, bukan ID gender. Misalnya, kategori Sepatu Running tidak menentukan apakah produk untuk pria atau wanita. Bahkan kategori berlabel gender dapat bertentangan dengan nama produk, dan arti seluruh ID atribut numerik belum terkonfirmasi.

Sesuai arahan pengguna, jangan menentukan gender dari nama barang. Riset ini hanya didokumentasikan; tidak ada perubahan importer atau filter. Jika kelak diperlukan, konfirmasi dahulu ke Jubelio apakah ada ID atribut gender baku beserta daftar nilainya.
