# Fase 5A — Export Excel pesanan untuk HQ (#7)

[Indeks dan status](../../index.md) · [Kesepakatan pengguna](../research/export-dan-monitoring-pesanan.md#kesepakatan-pengguna--format-dan-cakupan-export) · [Konteks Fase 5](../README.md)

## Masalah dan solusi

HQ memerlukan data mentah untuk menelusuri pembayaran sampai ke produk dan cabang, termasuk harga sebelum potongan, voucher dan ongkir. Menyalin total pembayaran ke setiap item membuat penjumlahan ganda. Satu pembayaran juga bisa membiayai beberapa order cabang.

Di `/admin/orders`, pengguna berizin memilih tab dan filter seperti biasa lalu menekan **Export Excel**. Unduhan berisi **satu sheet Pesanan**, satu baris per item order, dari seluruh halaman hasil filter yang terbukti pernah lunas. HQ membuat rekap dan perhitungan pembagian keuntungan sendiri. Tidak ada prototype, form periode kedua, sheet ringkasan atau rumus pembagian keuntungan.

**Pembagian kerja yang disepakati:** server memvalidasi izin dan menyiapkan baris final secara bertahap. Browser membuat file XLSX di Web Worker lalu memulai download lokal. Server tidak membuat, menyimpan, atau menampung buffer workbook. Tujuannya mengurangi beban server saat beberapa staf export bersamaan, bukan menghilangkan kebutuhan RAM: browser tetap menampung workbook dan hasil kompresi.

## Cerita pengguna

1. Sebagai staf HQ, saya ingin mengunduh seluruh hasil yang relevan tanpa membuka setiap halaman daftar.
2. Sebagai staf HQ, saya ingin melihat nomor order, waktu, cabang dan nilai bayar sebelum menggulir ke rincian barang.
3. Sebagai pemeriksa pembayaran, saya ingin membedakan transaksi grup, order cabang dan item agar tidak menjumlahkan uang yang sama dua kali.
4. Sebagai pemeriksa promo, saya ingin menelusuri Markdown, voucher barang dan subsidi ongkir secara terpisah, termasuk identitas voucher yang diizinkan.
5. Sebagai pemeriksa order, saya ingin pembatalan setelah lunas tetap dapat ditelusuri dan nilai historis yang hilang tidak disajikan sebagai nol.
6. Sebagai pengelola akses, saya ingin izin melihat daftar pesanan tidak otomatis memberi izin mengunduh transaksi lintas cabang.
7. Sebagai staf HQ, saya ingin melihat progres, tetap bisa menggunakan daftar, dan membatalkan export tanpa menerima file yang belum lengkap.

## Aturan yang disepakati

### Cakupan transaksi

- Ambil tab **Pengiriman**, **Ambil di Toko**, atau **Semua** beserta filter yang berlaku saat klik. Gunakan hasil pencarian backend, bukan baris yang sudah dimuat browser. Abaikan `page` dan `limit`. Halaman Tindak lanjut yang terpisah tidak mendapat tombol baru.
- Pertahankan arti pencarian, cabang, status, kendala, antrean/tahap delivery, tanggal order dan tanggal pickup sesuai tab. Periode order mengikuti `orders.createdAt`, bukan waktu bayar. Gunakan predikat tanggal dan zona waktu daftar terkait; jangan secara terpisah mengubah batas tanggal. Uji batas tengah malam dan laporkan jika daftar sendiri tidak konsisten.
- Export adalah **irisan** hasil tersebut dengan bukti pernah lunas, bukan override filter status. Dibuat 13 Desember pukul 23.50, dibayar 14 Desember pukul 00.10 → setelah lunas masuk periode 13 Desember. Order dibatalkan setelah lunas ikut bila lolos filter. Status aktual tetap terlihat, bukan diganti menjadi “Lunas”. Tidak menyatakan bahwa uang belum dikembalikan.
- Gunakan satu keadaan data konsisten untuk keanggotaan, rincian dan total ketika export berjalan. Jika ada 43 order yang cocok tetapi hanya 31 pernah lunas, ekspor seluruh item dari 31 order itu, meski pengguna berada di halaman 2. Tidak memotong file diam-diam.

### Level nilai dan urutan baris

- Satu `order_item` menjadi satu baris. Dua unit kaus dalam satu item berarti Qty 2. Jangan menggabungkan dua item berbeda walaupun SKU sama. Hindari perkalian baris akibat join voucher, sesi pembayaran atau pengiriman.
- Urutkan grup menurut waktu order terbaru yang masuk hasil, menurun. Gunakan ID grup atau ID order tunggal sebagai pembeda stabil; dalam grup urutkan order menurut waktu menurun lalu ID, dalam order menurut waktu item lalu ID. Order tanpa grup tetap muncul tanpa ID grup fiktif.
- Ulangi nomor order, tanggal, cabang, identitas grup, status, metode, identitas promo dan atribut deskriptif pada baris terkait. Nilai item muncul pada itemnya. Nilai order hanya pada baris pertama order. Total grup hanya pada baris pertama yang **ikut export** dalam grup. Sel pengulangan nominal dibiarkan kosong, bukan nol.
- Bila hanya sebagian anggota grup lolos filter, pertahankan total grup penuh untuk referensi HQ, tandai “Sebagian order grup masuk filter” pada seluruh baris grup, jangan sisipkan item yang tersaring. Jangan menjumlahkan Total Order dengan Total Grup. Jika pengguna menyaring lagi langsung di Excel, baris yang memuat nominal bisa tersembunyi; dokumentasikan bahwa penjumlahan setelah filter item tidak mewakili total semua order terkait.
- Data yang tidak terekam dibiarkan kosong, dengan Catatan spesifik seperti “Harga normal tidak terekam”. Nol numerik berarti diketahui nol. Bedakan tidak berlaku (misalnya layanan kurir saat pickup), nominal pengulangan, dan data hilang. Jangan mengganti nilai historis dengan katalog, tarif, atau promo hari ini.

### Contoh penerimaan

Grup G1 memiliki Jakarta Rp300.000 (kaus Qty 2 dan celana Qty 1) serta Bandung Rp200.000 (sepatu Qty 1). Jakarta muncul lebih dulu dalam contoh. Tanda — berarti sel kosong, bukan teks dalam file.

| Order | Cabang | Total Order | Total Grup | Produk | Qty |
|---|---|---:|---:|---|---:|
| A | Jakarta | 300.000 | 500.000 | Kaus | 2 |
| A | Jakarta | — | — | Celana | 1 |
| B | Bandung | 200.000 | — | Sepatu | 1 |

Kedua kolom total masing-masing berjumlah Rp500.000. Jika hanya Bandung yang dipilih, satu baris memuat Total Order Rp200.000, Total Grup Rp500.000 dan penanda grup parsial. Total Grup **bukan** pendapatan Bandung.

## Kontrak 39 kolom yang disepakati

Urutan A–AM dipertahankan, dengan informasi grup sebelum produk. Level **order** dan **grup** pada kolom uang berarti sekali, bukan diulang di setiap item. Nilai uang dalam rupiah.

| Kolom | Judul sesuai urutan | Level dan arti |
|---|---|---|
| A–E | Nomor Order · Tanggal Order · Cabang · Total Bayar Order · Status Pembayaran | Gunakan ID order lengkap seperti identitas pada admin, tanggal dibuat dan nama cabang. D = total order cabang, bukan nominal grup. |
| F–I | ID Grup · Total Bayar Grup · Cakupan Grup · Status Pesanan | G = total grup asli, kosong pada order tanpa grup. H = “Lengkap”, “Sebagian order grup masuk filter” atau kosong jika tanpa grup. |
| J–M | Produk · Varian · Qty · Harga Normal Satuan | Nama dan varian dari transaksi; `variantInfo` dipertahankan utuh agar size/warna tidak ditebak. Harga normal dari `sourceUnitPrice`. |
| N–R | Markdown Item · Harga Satuan Setelah Markdown · Subtotal Item · Alokasi Voucher Barang Item · Nilai Bersih Item | Nilai potongan **seluruh baris** dan alokasi sesuai snapshot, bukan potongan satuan. Subtotal item = harga efektif satuan × Qty sebelum voucher; nilai bersih sesudah alokasi. |
| S–V | Voucher Barang · ID Kode Barang · Voucher Ongkir · ID Kode Ongkir | Label/kode tersamar dan ID bila ada; promo publik tanpa kode diberi label “Promo publik” dan referensi promo di Catatan bila tersedia. Ulangi identitas yang berlaku, bukan nominalnya. |
| W–AA | Harga Normal Barang Order · Markdown Order · Subtotal Order · Diskon Voucher Barang Order · Barang Bersih Order | Nominal order sebelum Markdown, potongan Markdown, subtotal setelah Markdown, diskon barang, nilai akhir barang. Jangan mengurangi alokasi voucher item lagi. |
| AB–AG | Pemenuhan · Kurir · Layanan · Ongkir Asli · Subsidi Ongkir · Ongkir Dibayar | Pickup/delivery dan layanan dari transaksi; tiga nominal order dari `shippingBeforeSubsidy`, `shippingSubsidy`, `shippingCost`. Jangan memakai tagihan kurir sebagai ongkir customer. |
| AH–AM | PPN · Biaya Layanan · Metode Pembayaran · Tanggal Pembayaran · ID Item · Catatan | PPN dan biaya order sesuai nilai yang tersimpan. Waktu pembayaran hanya bila bukti valid. ID item untuk membedakan baris. Catatan tanpa data pribadi. |

Contoh kontrol harga tanpa PPN/biaya: harga asli Rp120.000 + Rp80.000, Markdown Rp20.000, voucher barang Rp20.000, ongkir Rp15.000 disubsidi Rp5.000 → subtotal Rp180.000, barang bersih Rp160.000, ongkir dibayar Rp10.000, total Rp170.000. Gunakan total transaksi tersimpan; jangan memaksakan rumus contoh pada kontrak pajak lain.

**Keterbatasan yang memengaruhi kolom:** `packages/db/src/schema/orders.ts:647–667` menyimpan nama produk, informasi varian, ID varian dan nilai transaksi, bukan kolom historis terpisah untuk SKU, brand, size dan warna. Draft tidak mengambil atribut katalog saat ini sebagai fakta historis. Bila diperlukan, usulkan perubahan kolom dengan sumber yang terverifikasi sebelum coding. Besaran pembiayaan merchant dan biaya internal provider bukan pembagian keuntungan dan tidak dicampur dengan harga customer.

## Sumber kebenaran, izin dan privasi

- **Pembayaran:** periksa `packages/db/src/schema/orders.ts:257–295,325–352,368–415` dan `packages/db/src/schema/payment-sessions.ts:58–85`. Bukti awal yang diusulkan: status pembayaran `paid` pada order atau pembayaran grup yang sah untuk order tersebut, atau sesi lokal otoritatif `paid` yang terhubung ke order/grup yang benar. Jangan menyimpulkan lunas dari status pengiriman, ID transaksi saja, atau status batal. Verifikasi jalur pembatalan, kegagalan dan percobaan ulang dengan fixture sebelum mengandalkan bukti alternatif; jika riwayat ambigu, jangan mengarang pembayaran. `lastVerifiedAt`, `updatedAt` dan `paymentStartedAt` bukan tanggal pembayaran pertama. Jangan memanggil provider per transaksi.
- **Harga:** gunakan nilai tersimpan order, grup dan item, serta decoder snapshot yang diwajibkan di `packages/db/src/schema/orders.ts:103–181,389–410,647–667`. Periksa satuan Markdown baris terhadap kontrak penulis. Pisahkan alokasi `packages/db/src/schema/discounts.ts:782–800` dari nilai order. Data legacy opsional tidak boleh menghapus transaksi lunas. Konflik yang membuat total utama tidak dapat dipercaya harus menggagalkan unduhan secara eksplisit, bukan menghasilkan angka palsu.
- **Voucher:** telusuri redemption order/grup dan alokasi cabang melalui `packages/db/src/schema/discounts.ts:563–591,782–800`. Jangan menyalin voucher grup ke cabang yang tidak mendapat manfaat. Gunakan aturan [privasi kode](../../../../docs/features/discount-redemption.md#L407): export hanya berisi label tersamar dan `codeId`, termasuk untuk editor promo. Jangan memakai `voucherId` sebagai kode literal. Tidak ada nama, alamat, kontak customer, kode pickup, token, URL pembayaran atau payload provider dalam file, metadata maupun log.
- **Akses disepakati (menggantikan batas HQ saja pada riset awal):** HQ atau role custom seperti Finance dengan hak baca pesanan seluruh cabang **dan** izin export khusus. Cek di server setiap request, bukan dari `branchId`, tombol atau nama tampilan role. Izin baca saja, hak cabang sendiri, atau izin export tanpa hak baca semua cabang tidak cukup.
- **Pemetaan RBAC:** usulan modul global `order_exports:view`, label “Export Excel Pesanan”, bukan aksi baru di semua modul. Pertahankan hak bawaan System Owner sesuai `packages/db/src/rbac/policy.ts:76–98`. System Owner mengaktifkan izin secara manual per role HQ atau custom yang memiliki `orders:view:all_branches`. Grant berlaku untuk seluruh anggota role, bukan per orang. Tolak kombinasi grant yang tidak sah di editor dan API. Role sistem admin cabang tidak memenuhi syarat. Jangan berikan akses otomatis melalui migrasi atau seed. Sesuaikan constraint modul `packages/db/src/schema/rbac.ts:83–109`.

## Blueprint UX

Referensi utama `apps/admin/src/app/admin/orders/page.tsx:167–243,321–444` untuk tab, filter, loading dan hasil; `apps/admin/src/app/admin/products/harga/price-change-client.tsx` untuk pola download Excel. Gunakan varian tombol, ikon, fokus dan feedback admin existing. Tombol di area aksi daftar, bukan pada setiap order. Tidak mengubah query URL, filter, urutan tabel, posisi scroll atau halaman setelah download. Gunakan query yang sudah diterapkan, bukan teks pencarian yang masih menunggu. Jangan memulai export saat hasil dan filter belum sinkron.

| Keadaan | Tampilan dan tindakan |
|---|---|
| Tanpa izin / izin belum diketahui | Tombol tidak ditampilkan. Endpoint tetap menolak akses langsung. |
| Siap | “Export Excel”. Keterangan: “Semua halaman sesuai filter, hanya pesanan yang pernah lunas.” |
| Daftar memuat / gagal / kosong | Tombol nonaktif. Pertahankan feedback dan retry daftar existing. |
| Menyiapkan | “Menyiapkan data pesanan...” Cegah klik ganda. Filter saat klik mengikat file meski pengguna mengubah daftar. |
| Menerima data | “Mengambil data pesanan... 12.000 item”. Tampilkan “12.000 / 50.000 item” dan persentase hanya jika total item diketahui dari snapshot yang sama. |
| Membuat workbook | “Membuat file Excel...” Halaman tetap responsif. |
| Membatalkan | Sediakan “Batalkan” sejak persiapan hingga sebelum download. Hentikan request dan worker, buang data sementara, tampilkan “Export dibatalkan.” Pulihkan tombol sesuai kondisi daftar. |
| Berhasil | “File Excel siap diunduh.” Unduh `pesanan-YYYYMMDD-HHmm.xlsx`. Jangan mengklaim file tersimpan di perangkat. |
| Tidak ada transaksi yang memenuhi syarat | “Tidak ada pesanan yang pernah lunas untuk filter ini.” Tanpa file kosong. |
| Izin berubah | “Anda tidak memiliki izin export pesanan.” Perbarui status akses, jangan unduh data. |
| Filter tidak valid / kapasitas terlampaui | “Periksa filter pesanan.” / “Data terlalu banyak untuk satu sheet. Persempit filter lalu coba lagi.” Jangan memotong hasil. |
| Gagal lainnya | “Excel gagal dibuat. Coba lagi.” Termasuk koneksi terputus, data tidak lengkap atau worker gagal. Tanpa file parsial; retry memulai export baru sesuai filter aktif. |

Uji 360×800, 768×1024 dan 1280×800. Tombol boleh turun baris tanpa menutup tab atau filter. Nama tombol terbaca, dapat digunakan dengan keyboard, fokus terlihat, status diumumkan melalui area hidup, dan pesan tidak hanya mengandalkan warna.

**Workbook:** satu header unik di baris 1, auto-filter seluruh rentang, bekukan header dan kolom identitas A–C, format tanggal berzona konsisten dengan admin dan dokumentasikan zona di header tanggal, angka tetap numerik dengan pemisah ribuan dan presisi tersimpan. ID dan kode sebagai teks agar nol awal tidak hilang. Tanpa merged cells, formula, macro, external link atau sheet tersembunyi. Tulis input teks termasuk awalan `=`, `+`, `-`, `@` sebagai teks literal. Atur lebar dan bungkus catatan; pembeda grup tetap terbaca tanpa warna.

## Blueprint teknis yang diusulkan

### Endpoint dan konsistensi

`GET /api/admin/orders/export` menggunakan kontrak filter `GET /api/admin/orders` tanpa pagination. Gunakan pemetaan `fulfillment=delivery|pickup` atau absen untuk Semua, `queue`, `stage`, `issues`, `branchId`, `search`, `from`, `to`, `pickupFrom`, `pickupTo`, `status` sesuai mode yang memang didukung daftar. Jangan memperluas hasil bila filter gagal dipahami. Validasi nilai, transaksi baca konsisten dan otorisasi sebelum mengambil data. Respons privat `Cache-Control: private, no-store`. Endpoint mengirim data, **bukan** attachment XLSX. Tidak ada endpoint download kedua.

**Usulan protokol:** satu request, respons `200 application/x-ndjson` (satu objek JSON per baris). Sebelum stream dimulai: `204` tanpa data, `400` filter salah, `401/403` akses ditolak, `422` kapasitas terlampaui, `500` kegagalan internal. Lakukan pemeriksaan awal sebelum mengirim header sukses.

1. `meta`: versi kontrak, waktu acuan nama file dan total item bila tersedia. Jangan mengirim query mentah atau data pengguna.
2. `row`: satu item per record bernomor urut, hanya field yang diizinkan untuk 39 kolom. Server menentukan urutan, nilai, masking dan Catatan. ID berupa teks, nominal desimal tanpa pembulatan, nol berbeda dari `null` (sel kosong). Tidak mengirim record DB mentah, payload provider, PII atau kode literal ke browser.
3. `end`: jumlah item dan order yang benar-benar dikirim, hanya setelah pembacaan sukses. Worker wajib memeriksa versi, urutan, jumlah dan akhir stream normal sebelum menyelesaikan file. Contoh: 998 baris diterima, koneksi terputus tanpa `end` → tidak ada download meski HTTP 200.
4. Setelah header terkirim, jangan mencoba mengganti status HTTP. Jika memungkinkan kirim `error` terminal dengan kategori aman (misalnya kapasitas), tanpa `end`. Stream terpotong, format salah, jumlah tidak cocok, atau data setelah penanda akhir juga menggagalkan export. Data yang sudah dikirim tidak bisa ditarik kembali; otorisasi dan sanitasi harus mendahului pengiriman.

### Batch, konsistensi dan penggunaan memory

- Gunakan seleksi sebelum pagination yang sama dengan daftar. Jangan mengulang query daftar per halaman. `apps/admin/src/lib/delivery-work-list.ts:31–69` memuat kandidat sebelum proyeksi tahap dan pagination. Evaluasi kandidat bertahap tanpa mengubah arti antrean, tahap atau kendala. Jangan menampung semua ID, detail atau satu string JSON besar di aplikasi.
- Pertahankan satu snapshot baca untuk seleksi, bukti lunas, anggota grup lengkap, rincian dan total. Baca batch dalam urutan stabil sesuai aturan grup, dengan metadata grup yang cukup untuk menentukan cakupan. Pertahankan penanda order/grup terakhir lintas batch. Bila item A1 mengakhiri batch dan A2 memulai batch berikutnya, A2 tidak mengulang nominal order maupun grup.
- Batasi antrean pengiriman mengikuti kecepatan pembaca. Saat koneksi putus atau dibatalkan, hentikan pembacaan berikutnya dan lepaskan transaksi serta koneksi. Ukur durasi snapshot dan dampak pembaca lambat terhadap pool DB. Ukuran batch bukan batas jumlah hasil.
- Muat worker dan generator XLSX hanya saat export. Worker membaca stream langsung, memproses record lengkap meski batas potongan jaringan berbeda dari batas baris, lalu menulis workbook tanpa menyalin seluruh dataset ke UI. Kirim hanya progres, hasil binary yang dipindahkan kepemilikannya, atau kegagalan aman. UI memulai download, membersihkan URL sementara dan worker, serta mengabaikan pesan proses yang sudah dibatalkan. Jangan jatuh kembali ke generate di server atau main thread.
- Log server melalui logger module-scope: aktor internal, hasil pengiriman (termasuk kosong atau dibatalkan), jumlah dan durasi. Gunakan `info` untuk hasil normal, `error` dengan konteks aman saat gagal. Jangan log kata kunci, baris, PII atau kode promo. Stream sukses bukan bukti workbook sukses atau file tersimpan.

**discovery:** ukur peak memory server dan browser, CPU, ukuran transfer, waktu hingga baris pertama dan file siap, ekspor bersamaan serta pembatalan. Periksa buffering proxy, timeout, dukungan worker dan generator XLSX browser. Jangan memakai batas import harga atau menganggap streaming saja menjamin penggunaan RAM rendah. Tetapkan kapasitas aman lewat benchmark; bila perlu batas produk baru, perubahan deployment atau job asinkron, minta keputusan terpisah. Jangan memotong hasil.

### Peta file dan titik uji

Path dari root. Nama kontrak baru merupakan usulan. Pertahankan endpoint dan perilaku lama kecuali yang disebutkan.

| Path | Layer, tanggung jawab dan kontrak | Titik uji |
|---|---|---|
| `apps/admin/src/app/admin/orders/page.tsx` | UI: integrasikan `OrderExportButton` dengan izin dan filter yang benar-benar diterapkan. | Browser tiga tab dan filter aktif. |
| `apps/admin/src/app/admin/orders/order-export-button.tsx` (baru) | UI: `OrderExportButton({ filters, disabled })`; tombol, request, unduhan dan pesan. Gunakan `packages/ui/src/components/ui/button.tsx`. | Browser keyboard, download dan error. |
| `apps/admin/src/app/api/admin/orders/export/route.ts` (baru) | Route tipis `GET(request)`: guard, validasi, delegasi, log, status awal, stream NDJSON dan propagasi pembatalan. | HTTP langsung, putus koneksi dan error setelah 200. |
| `apps/admin/src/app/api/admin/orders/route.ts` dan `apps/admin/src/features/orders/order-list-filters.ts` (baru untuk helper) | Input bersama: `parseOrderListFilters(params: URLSearchParams): OrderListFilters`; pagination daftar tetap terpisah. | Paritas filter daftar dan export. |
| `apps/admin/src/features/orders/list-orders-repository.ts` dan `apps/admin/src/lib/delivery-work-list.ts` | Data daftar: keluarkan seleksi kandidat `selectMatchingOrderIds` dan `selectMatchingDeliveryIds` sebelum pagination dengan otorisasi dan DB transaksi yang sama. | Bandingkan seluruh halaman termasuk kendala dan tahap delivery. |
| `apps/admin/src/features/orders/export-orders-service.ts` (baru) | Service `exportOrders(input: AuthorizedOrderExport, signal: AbortSignal): Promise<OrderExportResult>` mengatur seleksi, bukti lunas, urutan, kapasitas dan hasil kosong atau stream. | HTTP, pembatalan dan fixture service. |
| `apps/admin/src/features/orders/order-export-repository.ts` (baru) | Repository `readOrderExportBatches(input: AuthorizedOrderExport, signal: AbortSignal): AsyncIterable<OrderExportBatch>` membaca fakta historis, grup lengkap, pembayaran dan alokasi tanpa duplikasi atau N+1. | DB multi-cabang, promo, snapshot dan pelepasan koneksi. |
| `apps/admin/src/features/orders/order-export-contract.ts` (baru) | Kontrak bersama `OrderExportRow`, `OrderExportEvent` dan `OrderExportProgress`, tanpa dependensi DB atau server. | Versi, urutan, field yang diizinkan dan tipe nilai. |
| `apps/admin/src/features/orders/order-export-mapper.ts` (baru) | Server: `mapOrderExportRow(item, context): OrderExportRow`, nominal sekali lintas batch, masking dan Catatan. | Fixture item, grup parsial dan data legacy. |
| `apps/admin/src/features/orders/order-export-client.ts` (baru) | Client: `startOrderExport(filters, onProgress): OrderExportHandle` dengan `cancel()` dan hasil akhir; kelola worker, download dan cleanup. | Browser: progres, batal, retry dan klik ganda. |
| `apps/admin/src/features/orders/order-export.worker.ts` (baru) | Worker: pesan masuk `start(filters)` / `cancel`, baca dan validasi stream, kirim progres atau hasil akhir. | Stream terpotong, error dan transfer binary. |
| `apps/admin/src/features/orders/order-export-workbook.ts` (baru) | Adapter khusus worker: `buildOrderExportWorkbook(rows: AsyncIterable<OrderExportRow>): Promise<ArrayBuffer>` memformat 39 kolom dan teks literal tanpa menghitung ulang transaksi. | Baca ulang XLSX aktual dengan pembaca independen. |
| `packages/db/src/rbac/catalog.ts`, `packages/db/src/schema/rbac.ts`, `packages/db/src/rbac/seed-defaults.ts`, `packages/db/src/seed.ts` | Izin: katalog, validasi grant, constraint dan seed konsisten. Migrasi hanya melalui generator di `packages/db/drizzle/`. | Grant legal/ilegal, seed dan constraint. |
| `apps/admin/src/lib/rbac/grant-matrix.ts`, `apps/admin/src/lib/rbac/roles-planner.ts`, `apps/admin/src/lib/rbac/order-export-access.ts` (file terakhir baru) | RBAC: label, validasi perubahan role dan `canExportOrders(policy): boolean` untuk UI/server; verifikasi ulang current policy melalui `apps/admin/src/lib/rbac/guard.ts`. | Akses langsung, pencabutan izin dan hak cabang. |
| `apps/admin/src/features/orders/export-orders-service.test.ts`, `apps/admin/src/features/orders/order-export-workbook.test.ts`, `apps/admin/src/features/orders/order-export-repository.db.test.ts` (baru) | Unit dan DB: keluaran publik operasi, workbook dibaca balik, filter dan alokasi aktual. | AC2–AC8. |
| `packages/db/src/rbac/catalog.test.ts`, `packages/db/src/rbac/seed-defaults.test.ts`, `apps/admin/src/lib/rbac/grant-matrix.test.ts`, `apps/admin/src/lib/rbac/roles-planner.test.ts` | Regresi kontrak izin, seed dan editor role. | AC1. |
| `e2e/admin/order-export-mock.spec.ts` (baru), `playwright.mock.config.ts`, `e2e/admin/orders.spec.ts`, `e2e/admin/roles-ui.spec.ts` | Browser/API: daftarkan spec baru di kedua `testMatch`, periksa isi unduhan dan regresi daftar serta izin. | AC1–AC12 bersama fixture DB dan benchmark. |
| `docs/features/order-export.md` (baru), `docs/features/rbac.md`, `docs/api-reference.md`, `docs/README.md` | Dokumentasi penggunaan, kolom, izin, filter dan respons HTTP saat implementasi. | Cocokkan contoh dengan file aktual. |

Tidak ada kode eksternal ditulis pada tahap dokumen. Sebelum coding, muat skill terkait dan verifikasi API XLSX, framework, DB serta test melalui Context7 sesuai aturan proyek. Perubahan constraint memerlukan pemeriksaan deployment dan persetujuan eksplisit sebelum sinkronisasi DB lokal. Tanpa constraint baru, penyimpanan grant baru dapat ditolak. Jangan melakukan backfill atau memberikan hak ke pengguna secara otomatis.

## Kriteria penerimaan dan strategi pengujian

Periksa perilaku lewat download nyata, isi file yang dibaca ulang, HTTP dan data uji terkontrol. Gunakan nilai harapan independen seperti contoh di atas. Referensi `e2e/admin/price-change-excel-mock.spec.ts`, `e2e/admin/admin-order-group-mock.spec.ts`, `e2e/admin/roles-api.spec.ts`.

| ID | Kriteria | Bukti yang diperlukan |
|---|---|---|
| AC1 | System Owner tetap berhak. HQ dan role custom Finance hanya mendapat tombol dan stream setelah grant manual dengan baca semua cabang. Tanpa sesi, admin cabang, hak tidak lengkap atau dicabut ditolak pada request baru. | Uji seed, editor role, HTTP langsung dan browser sebelum/sesudah grant dan pencabutan. |
| AC2 | Seluruh halaman tiga tab mengikuti filter aktual, termasuk search, cabang, tanggal, tahap, status dan kendala. Halaman 2 bukan batas export. | Fixture >20 order; cocokkan ID hasil setelah syarat lunas. |
| AC3 | Order lintas tengah malam mengikuti tanggal dibuat. Pernah lunas lalu batal ikut sesuai filter; pending/gagal tanpa bukti dan retry tidak menambah baris. | DB dan HTTP dengan contoh 13–14 Desember. |
| AC4 | Hanya satu sheet, satu baris per item, Qty 2 tidak dipecah, judul dan urutan kolom benar, pengelompokan stabil. | Baca XLSX yang diunduh, termasuk ID dengan nol awal. |
| AC5 | Nilai order/grup dicatat sekali. Contoh G1 menghasilkan SUM Rp500.000 per kolom; filter satu cabang tetap menunjukkan penanda dan total grup yang benar. | Workbook lengkap dan parsial termasuk saat order pertama asli tersaring. |
| AC6 | Harga normal, Markdown, alokasi voucher, pengiriman, pajak, biaya dan total konsisten tanpa potongan ganda. | Contoh Rp170.000, pickup, PPN nonnol dan promo publik/manual. |
| AC7 | Tidak ada PII customer, kode literal, token maupun formula dari input. Identitas promo tersamar berulang pada item yang sesuai. | Periksa stream, isi XLSX, metadata, log aman dan nilai teks berawalan formula. |
| AC8 | Data historis kosong disertai alasan; nol, tidak berlaku dan pengulangan dibedakan. Status dan nilai aktual tidak berubah ketika katalog berubah. | Fixture legacy dan transaksi versi baru. |
| AC9 | Progres, batal, kosong, error, retry, kapasitas dan klik ganda memberi feedback yang benar tanpa mengubah daftar. Hanya stream lengkap menghasilkan file. | HTTP dan browser: putus di tengah baris, tanpa end, hitungan salah, worker gagal, batal saat membaca dan saat membuat file, lalu retry. |
| AC10 | Tombol konsisten dengan admin, aksesibel pada tiga viewport; header, freeze, auto-filter, kolom angka dan tanggal terbaca di aplikasi spreadsheet. | Review tampilan aktual, keyboard dan file hasil implementasi. |
| AC11 | Server hanya mengirim baris bertahap; workbook dibuat di Web Worker tanpa memblokir interaksi. Pembatalan membebaskan resource. | Inspeksi respons HTTP dan download lokal, uji interaksi, benchmark volume dan konkurensi pada server, browser dan pool DB. |
| AC12 | Tidak ada kehilangan atau duplikasi item dan total lintas batch; perubahan transaksi saat export tidak mencampur snapshot. | Fixture batch kecil memisahkan item satu order dan order satu grup; ubah data di tengah pembacaan dan cocokkan workbook dengan snapshot awal. |

Setelah approval, mulai dengan alur utuh HQ berizin → filter daftar → unduhan satu order; lanjutkan kasus grup, harga dan kegagalan. TDD di kontrak publik. Per slice `npm run verify:types:admin` dan `npm run verify:unit:slice -- <path unit terkait>` dengan path eksplisit. Akhir integrasi: `npm run test:unit`, tes DB pada DB uji terisolasi, `npm run verify:batch:e2e -- e2e/admin/order-export-mock.spec.ts e2e/admin/admin-order-group-mock.spec.ts e2e/admin/price-change-excel-mock.spec.ts`, review tampilan dan file, serta `npm run test:e2e` dengan izin terpisah. Catat AC → bukti sebelum klaim selesai.

## Batas dan review sebelum implementasi

- Keputusan pengguna tercatat: 39 kolom tetap, System Owner tetap berhak, HQ dan role custom melalui grant manual. Kode voucher tetap tersamar + ID sesuai kebijakan.
- Fakta repo: Markdown kontrak berversi adalah potongan seluruh baris (`packages/db/src/versioned-pricing.ts:161,492`). Batas akhir tanggal delivery eksklusif (`apps/admin/src/lib/delivery-work-list.ts:64–66`), daftar umum inklusif (`apps/admin/src/features/orders/list-orders-repository.ts:107–109`). Pertahankan paritas per tab dan uji tepat di batas; penyeragaman daftar bukan bagian perubahan ini.
- Buktikan jalur historis pembayaran yang dibatalkan, arti nilai per item, sumber tanggal pembayaran, pemetaan voucher lama dan kapasitas aman. Jika bukti tidak mendukung aturan bisnis, hentikan bagian terkait untuk keputusan pengguna; jangan mengubah definisi “pernah lunas”.
- Tidak mencakup rekap HQ, perhitungan laba, notifikasi 5B, konfigurasi Instant, voucher targeting Fase 6, perubahan checkout, prototype, tiket atau implementasi.

## Persetujuan

Pada 2026-12-13, pengguna menyetujui seluruh draft Fase 5A (“oke saya setujui draftnya”), termasuk blueprint teknis dan UX, streaming data dari server, pembuatan XLSX di Web Worker browser, 39 kolom, kebijakan akses dan AC1–AC12. Verifikasi teknis di atas tetap diperlukan. Persetujuan ini tidak mencakup publikasi tiket, sinkronisasi database lokal, atau perubahan scope.

---

## Catatan implementasi — Context7 checkpoint

Catatan ini ditambahkan terpisah oleh tahap implementasi tanpa mengubah spesifikasi yang telah disetujui di atas.

- Context7 checkpoint: `/101arrowz/fflate` — streaming arsip ZIP (`ZipDeflate.push` per potongan dan finalisasi `Zip.end`).
- Context7 checkpoint: `/drizzle-team/drizzle-orm-docs` — deklarasi constraint `pgTable` `check(name, sql)` serta opsi `transaction` (`isolationLevel: "repeatable read"`, `accessMode: "read only"`).
- Context7 checkpoint: `/vercel/next.js` — streaming `Response` berbasis `ReadableStream` dengan callback `pull` pada App Router route handler.
- Context7 checkpoint: `/vitest-dev/vitest` — assertion promise ditolak menggunakan `await expect(p).rejects.toThrow()`.
- Context7 checkpoint: `/microsoft/playwright` — penangkapan unduhan melalui `page.waitForEvent("download")` yang didaftarkan sebelum aksi klik.
- Context7 checkpoint: `/reactjs/react.dev` — fungsi cleanup yang dikembalikan dari `useEffect` untuk menghentikan/membersihkan resource saat unmount atau pergantian state.
- Context7 checkpoint: `/brianc/node-postgres` — pelepasan koneksi klien pool (`release`) setelah transaksi/kueri selesai atau dibatalkan.
