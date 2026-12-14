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
- Bentuk disepakati: satu notifikasi ringkas dalam aplikasi per admin sesuai cakupan akses,
  dengan tautan ke daftar transaksi terkait. Contoh: “Ada 3 pesanan yang belum
  diproses. Lihat pesanan”. Status dibaca terpisah dari status pemrosesan order.
- Instant diabaikan: menurut pengguna, penonaktifan sementara dapat dilakukan
  melalui Jubelio. Tidak ada perubahan checkout, kode, atau konfigurasi
  marketplace oleh agen. Ini bukan konfirmasi bahwa Instant sudah dinonaktifkan.

## Keputusan pengguna

- Setiap hari pukul **08.00 WIB**, periksa pesanan yang dibuat sebelum pukul 00.00 WIB hari itu. Acuan tanggal dibuat, bukan tanggal lunas atau durasi 24 jam.
- Hanya delivery yang saat pemeriksaan masuk **Perlu dikerjakan → Siapkan barang**: pembayaran terverifikasi, tidak terblokir, belum dikemas. Kecualikan pickup, pesanan batal, belum lunas, terblokir, sudah dikemas dan sudah booking.
- Satu ringkasan harian sesuai akses pesanan admin. Hitung per pesanan cabang, bukan pembayaran: satu checkout Jakarta + Bandung yang keduanya belum dikemas berarti 2 untuk HQ dan 1 bagi masing-masing cabang.
- Ulangi setiap hari selama memenuhi syarat, terlepas dari status dibaca. Tanggal 15, dua pesanan tersisa dari tanggal 13 dan tiga dari tanggal 14 menghasilkan satu ringkasan berisi lima pesanan.

- Tidak ada pesan jika nol. Jika gagal, susul pada hari yang sama. Angka dan waktu pesan tetap; klik membuka daftar aktual sampai kemarin WIB menurut tanggal klik. Buka lonceng menandai dibaca hanya bagi admin tersebut. Baca/hapus tidak memengaruhi admin lain.

## Status

- Rancangan dan verifikasi implementasi dicatat di [indeks](../index.md) dan [bukti AC1–AC12](ticket/verifikasi-pengingat-pengemasan.md).
- Riset teknis dan keputusan pengguna tersedia di [research](research/pengingat-pesanan-belum-diproses.md).
- Rollout terpisah: terapkan migrasi `0061` sebelum versi admin baru dijalankan. Cron belum diaktifkan.

## Dokumen fase

[Riset dan keputusan](research/pengingat-pesanan-belum-diproses.md) · [Spec Pengingat Pengemasan](plan/pengingat-pengemasan.md) · [Bukti verifikasi](ticket/verifikasi-pengingat-pengemasan.md)
