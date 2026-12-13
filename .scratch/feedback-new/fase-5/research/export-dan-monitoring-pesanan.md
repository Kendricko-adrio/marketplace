# Riset awal Fase 5A — Export Excel pesanan HQ (#7)

Sumber permintaan: [feedback #7](../README.md). Pengingat pesanan (#6) dipisahkan ke [Fase 7](../../fase-7/README.md) pada 2026-12-13. Pemeriksaan statis kode, test, dan dokumentasi repository; bukan UAT, pengukuran volume production, atau keputusan produk. Semua path di bawah relatif terhadap root.

## 5A — Export Excel (#7)

### Temuan

- Di `apps/admin/src/app/admin/orders/page.tsx` dan route pesanan yang diperiksa belum ditemukan export Excel. `apps/admin/src/app/api/admin/price-changes/export/route.ts` adalah contoh export untuk domain lain, bukan bukti akses export pesanan.
- `apps/admin/src/app/api/admin/orders/route.ts:37–125` membedakan antrean delivery dari daftar umum. Filter mencakup pencarian, cabang, rentang tanggal, serta tahap atau status sesuai tampilan. `apps/admin/src/features/orders/list-orders-repository.ts:81–96` membatasi cabang di server. Export seluruh hasil tidak boleh berarti seluruh cabang tanpa izin atau hanya halaman aktif.
- `packages/db/src/schema/orders.ts:223–295,325,368–400,647–667` membedakan grup pembayaran, order per cabang dan baris barang. Tersedia nama produk, varian, jumlah, harga, serta untuk kontrak harga baru, harga asal, Markdown, diskon barang dan nilai bersih baris. Di tingkat order ada ongkir, subsidi ongkir, pajak, biaya dan total. Beberapa rincian historis bisa kosong untuk transaksi lama. Jangan mengisi nilai yang tidak diketahui dengan harga katalog hari ini atau menganggapnya nol.

### Kesepakatan pengguna — format dan cakupan export

- HQ mengolah rekap dan pembagian keuntungan sendiri. Satu sheet raw data tanpa rekap, satu baris per item order (dua kaus identik dalam satu baris dengan Qty 2). Tanpa nama, kontak, atau alamat customer.
- Prioritas kolom: nomor order → tanggal order → cabang → total bayar order → status pembayaran → produk dan Qty → harga → diskon → voucher → ongkir → pajak. Sediakan ID grup, total grup terpisah, status pesanan, tanggal pembayaran bila tersedia dan catatan. Posisi detail kolom tambahan masih perlu review.
- Ulangi nomor order, cabang dan kode voucher per item. Nominal tingkat order (termasuk diskon order dan ongkir) hanya sekali di baris pertama order. Nilai per item tetap di baris masing-masing. Filter manual di Excel dapat menyembunyikan baris total; jangan menganggap jumlah baris tersaring sebagai total order lengkap.
- Satu pembayaran untuk beberapa cabang: total order masing-masing cabang terpisah. Tampilkan total pembayaran grup satu kali pada baris pertama grup yang masuk export. Jangan menjumlahkan kolom total grup dan total order bersama. Jika filter hanya memuat Jakarta Rp300.000 dari grup Jakarta + Bandung Rp500.000, tampilkan Rp500.000 sebagai referensi dengan penanda “Sebagian order grup masuk filter”, tanpa menambahkan baris Bandung.
- Urutkan grup dari tanggal order terbaru yang lolos filter, lalu dekatkan seluruh item per order dalam grup. Data lama yang tidak terekam dikosongkan dengan keterangan di Catatan (misalnya “Markdown tidak terekam”); nol hanya jika diketahui nol.
- Export hanya untuk HQ dengan akses semua cabang dan izin export khusus. Gunakan tab serta filter daftar aktif untuk seluruh halaman, bukan hanya halaman yang terlihat. Tidak ada form periode terpisah. Periode memakai tanggal order dibuat, bukan tanggal bayar.
- Ambil irisan hasil filter dan transaksi yang terbukti pernah lunas, termasuk yang kemudian dibatalkan jika cocok dengan filter. Contoh: dibuat 13 Desember, lunas 14 Desember → masuk periode 13 Desember saat diekspor setelah lunas. Transaksi tanpa bukti pernah lunas tidak masuk.
- Sebelum spec, periksa bukti historis pernah lunas untuk order batal, sumber kode voucher dan harga historis, serta pemetaan filter tiap tab. Tinjau susunan final kolom dengan contoh transaksi. Ini hasil klarifikasi, bukan persetujuan implementasi.

## Pengingat pesanan (#6) — dipindahkan

Sejak 2026-12-13 feedback #6 dipisahkan menjadi fase sendiri. Temuan kode,
arahan pengguna, dan keputusan yang masih terbuka ada di
[riset Fase 7](../../fase-7/research/pengingat-pesanan-belum-diproses.md).

## Batas dan langkah berikutnya

- **Fakta belum diketahui:** kelengkapan data harga lama, pemetaan biaya dan diskon per cabang. Tidak mengakses production atau Jubelio.
- **Keputusan pengguna yang masih terbuka:** review daftar kolom final.
- **Di luar scope:** implementasi, spec/tiket baru dan Fase 4. Pengingat #6 ada di Fase 7.
- **Rekomendasi:** validasi contoh Excel dengan satu pembayaran lintas cabang sebelum menyepakati kolom.
