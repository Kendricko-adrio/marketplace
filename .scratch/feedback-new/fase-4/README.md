# Fase 4 — Navigasi dan filter produk

[Indeks feedback Alex](../index.md)

## Feedback

- #3 Persingkat pemilihan size apparel pria dan wanita dengan opsi sesuai gender. Pertimbangkan dropdown.
- #4 Sediakan akses filter dari beranda lewat burger menu tanpa harus mencari produk terlebih dahulu.

## Keputusan sementara

- Keluarkan gender dari filter Fase 4 sesuai arahan pengguna. Jangan menghapus field database atau menebak gender dari nama produk.
- Hamburger di kiri atas beranda pada mobile dan desktop. Customer bisa memilih filter langsung, lalu membuka hasil di `/products` tanpa mengetik pencarian.
- Filter utama: Kategori, Size, Brand, Cabang. Filter lanjutan: Harga dan Urutan. Size memakai dropdown multi-select untuk semua produk bersize. Harga, diskon, dan urutan harga mengikuti varian tersedia yang cocok dengan size pilihan.

## Tindak lanjut

Keputusan lanjutan untuk dasar draft:

- Satu hamburger kiri atas di seluruh header storefront, menggantikan sidebar katalog. Pertahankan navigasi lama dan tampilkan label filter aktif yang bisa dihapus satu per satu di katalog.
- Dropdown size multi-select dengan pencarian lokal dan label asli, tanpa menggabungkan `A/L`, `AL`, atau `A/L AB`. Ambil opsi saat menu dibuka pertama kali, perbarui saat kategori, brand, atau cabang berubah. Mengetik dan memilih size tidak memicu query opsi baru.
- Setelah pembaruan opsi berhasil, hapus size yang tidak tersedia dan beri tahu customer. Jika semua terhapus, jelaskan sebelum “Lihat Produk” bahwa hasil tidak lagi dibatasi size.
- Tambahkan “Hanya Produk Diskon” untuk diskon harga varian, bukan voucher. Jika dicentang, gunakan varian termurah yang cocok dengan filter dan sedang diskon untuk harga kartu, rentang harga, dan urutan. Contoh: M Rp200.000 tanpa diskon dan L Rp250.000 setelah diskon, keduanya dipilih → tampilkan L Rp250.000.

## Dokumen fase

[Riset](research/) · [Spec menu dan filter produk](plan/menu-dan-filter-produk.md) · [Tiket jika diperlukan](ticket/)
