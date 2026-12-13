# Fase 6 — Target voucher barang (#8)

Alex meminta admin dapat membatasi voucher berdasarkan brand atau produk. Riset statis repository, bukan UAT atau pemeriksaan produksi.

## Kondisi saat ini

- [Editor Diskon](../../../../apps/admin/src/app/admin/discounts/[id]/discount-settings-section.tsx#L146) menerima minimum setelah harga coret. [Dokumentasi admin](../../../../docs/features/discount-administration.md#L86) mengecualikan targeting dari cakupan lama. [Schema](../../../../packages/db/src/schema/discounts.ts#L333) membedakan manfaat barang dan ongkir; ini bukan pemilihan brand/produk.
- [Katalog](../../../../packages/db/src/schema/products.ts#L78) menyimpan brand pada produk (boleh kosong), sedangkan varian terhubung ke produk. [Ketersediaan voucher](../../../../apps/store/src/lib/discount-availability.ts#L133) mengakumulasi subtotal setelah Markdown. [Seleksi](../../../../apps/store/src/lib/discount-selection.ts#L179) dan [reservasi](../../../../apps/store/src/lib/discount-reservation.ts#L108) menerima subtotal. Menambah pilihan di editor saja tidak cukup.
- [Kontrak multi-cabang](../../../../docs/features/discount-redemption.md#L3) saat ini menghitung promo tingkat grup, kuota sekali, dan alokasi proporsional rupiah utuh. Perlu memeriksa jalur hitung sampai item sebelum spec.

## Keputusan pengguna — putaran pertama

1. Pilih satu mode: semua produk, satu atau beberapa brand, atau satu atau beberapa produk. Tidak mencampur brand dan produk dalam satu voucher.
2. Produk mencakup semua size dan warna, termasuk varian baru pada produk yang sama. Tidak ada pilihan SKU khusus.
3. Minimum dan potongan hanya berdasarkan subtotal barang target setelah Markdown. Adidas Rp200.000 + Nike Rp300.000 tidak memenuhi minimum voucher Adidas Rp400.000. Kekurangan Rp200.000, bukan Rp0.
4. Hanya voucher barang nominal dan persentase. Aturan voucher ongkir tidak berubah.

## Keputusan pengguna — putaran kedua

1. Gabungkan subtotal target lintas cabang. Adidas Jakarta Rp150.000, Adidas Bandung Rp250.000 dan Nike Bandung Rp100.000: minimum Adidas Rp400.000 tercapai; voucher 10% memberi Rp15.000 dan Rp25.000 pada Adidas, Nike Rp0. Kuota terpakai sekali per checkout.
2. Batasi potongan nominal sebesar subtotal target. Voucher Rp100.000 tanpa minimum untuk Adidas Rp60.000 dan Nike Rp200.000 memberi potongan Rp60.000 saja. Sisa Rp40.000 hangus; penggunaan tetap satu kali.
3. Sembunyikan promo publik jika tidak ada barang target yang dipilih. Jika barang target ada tetapi belum mencapai minimum, tampilkan nonaktif dengan nominal kekurangan berdasarkan barang target saja.
4. Aturan target berlaku bagi promo publik dan kode manual. Kode valid yang tidak cocok ditolak dengan penjelasan target; kode manual tidak masuk daftar publik. Pertahankan [pemisahan kanal promo](../../../../docs/features/discount-redemption.md#L388).

## Keputusan grilling — editor dan checkout

1. Admin mencari produk berdasarkan nama atau SKU, memfilter brand dan mencentang produk. Pilihan bertahan lintas halaman. Pencarian SKU memilih produk induk, bukan satu varian.
2. Target brand mengikuti katalog terkini untuk checkout baru: produk baru otomatis ikut; yang berpindah brand dievaluasi sesuai brand baru. Order lama tidak dihitung ulang.
3. Jika promo aktif gugur, tampilkan alasan, kekurangan bila relevan dan total baru tanpa potongan. Tahan pembayaran hingga pelanggan memilih promo lain yang valid atau mengonfirmasi “Lanjut tanpa promo”, mengikuti [alur existing](../../../../docs/features/discount-redemption.md#L295).
4. Detail promo publik menampilkan daftar nama target tanpa meninggalkan checkout. Jika minimum belum terpenuhi, tampilkan kekurangannya.

## Pemeriksaan teknis sebelum implementasi

- Verifikasi teknis: penyimpanan target per revisi, kompatibilitas voucher lama, perubahan katalog, picker admin, jalur preview sampai checkout dan pembulatan alokasi. Jangan menyimpulkan target kosong berarti semua produk.
