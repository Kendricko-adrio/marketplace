# Fase 7 — Pengingat pesanan yang belum diproses

[Indeks feedback Alex](../index.md)

Feedback #6 dipisahkan dari Fase 5 pada 2026-12-13 karena belum memiliki spec
dan keputusan produknya belum lengkap. Fase 5 kini hanya berisi export Excel
pesanan HQ (#7).

## Feedback

- #6 Ingatkan admin melalui notifikasi tentang jumlah transaksi yang belum
  diproses pada hari berikutnya. Contoh: pesanan 13 Desember 2026 yang masih
  belum diproses pada 14 Desember.

## Arahan pengguna

- Fokus pada pengingat admin, bukan penilaian pelanggaran SLA 24 jam atau
  eskalasi keterlambatan.
- Contoh: transaksi masuk 13 Desember 2026 dan belum diproses ketika pengingat
  berjalan pada 14 Desember → tampilkan jumlah transaksi yang masih perlu
  ditangani. Jika sudah diproses sebelum pengingat berjalan, jangan dihitung.
- Jangan mengasumsikan pengingat harus menunggu 24 jam sejak pembayaran.
- Usulan bentuk: satu notifikasi ringkas dalam aplikasi per cakupan akses,
  dengan tautan ke daftar transaksi terkait. Contoh: “Ada 3 pesanan yang belum
  diproses. Lihat pesanan”. Status dibaca terpisah dari status pemrosesan order.
- Instant diabaikan: menurut pengguna, penonaktifan sementara dapat dilakukan
  melalui Jubelio. Tidak ada perubahan checkout, kode, atau konfigurasi
  marketplace oleh agen. Ini bukan konfirmasi bahwa Instant sudah dinonaktifkan.

## Keputusan pengguna yang masih terbuka

1. **Hari acuan:** waktu order masuk atau waktu order siap diproses.
2. **Indikator “belum diproses”:** definisi untuk delivery (belum dikemas,
   sudah dikemas, sudah booking) dan untuk pickup (`ready_for_pickup`).
3. **Jadwal dan zona waktu:** jam berapa pengingat berjalan dan atas dasar zona
   waktu mana.
4. **Penerima:** per role, per cabang, atau per cakupan akses.
5. **Pengulangan:** apakah transaksi lama ikut diingatkan lagi setiap hari
   sampai diproses, dan bagaimana mencegah notifikasi ganda.

## Status

- Belum ada spec/plan implementasi, belum ada tiket, dan belum ada kode.
- Penelitian awal tersedia di [research](research/pengingat-pesanan-belum-diproses.md).
- Tidak ada perubahan aplikasi, data, atau konfigurasi.

## Dokumen fase

[Riset awal](research/pengingat-pesanan-belum-diproses.md) · Spec dan rencana
(belum ada) · Tiket (belum ada)
