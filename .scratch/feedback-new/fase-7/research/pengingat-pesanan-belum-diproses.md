# Riset awal Fase 7 — Pengingat pesanan yang belum diproses (#6)

[Indeks feedback Alex](../../index.md) · [Konteks fase](../README.md)

Dipindahkan dari riset Fase 5 pada 2026-12-13 saat #6 dipisahkan menjadi fase
sendiri. Sumber: pemeriksaan statis kode, test, dan dokumentasi repository;
bukan UAT, pengukuran volume production, atau keputusan produk. Semua path di
bawah relatif terhadap root repositori.

## Temuan repository

- [`docs/features/admin-delivery-workflow.md`](../../../../docs/features/admin-delivery-workflow.md)
  membedakan delivery terverifikasi yang belum dikemas, sudah dikemas, dan sudah
  booking. Ketiganya bisa berada di **Perlu dikerjakan**. Tidak adanya scan
  kurir bukan bukti terlambat, dan indikator yang ada di halaman daftar bukan SLA.
- [`packages/db/src/schema/orders.ts`](../../../../packages/db/src/schema/orders.ts)
  membedakan status pembayaran dan status order. Pickup memiliki
  `ready_for_pickup`; delivery tidak memakai transisi itu. Jangan menyimpulkan
  semua order `processing` belum disiapkan.
- [`packages/db/src/schema/notifications.ts`](../../../../packages/db/src/schema/notifications.ts),
  [`apps/admin/src/lib/notifications.ts`](../../../../apps/admin/src/lib/notifications.ts),
  `apps/admin/src/components/NotificationBell.tsx`, dan
  `apps/admin/src/app/api/admin/notifications/poll/route.ts` menyediakan
  notifikasi terkait order/cabang beserta UI admin. Ini bukan bukti bahwa
  pengingat terjadwal atau pencegahan notifikasi ganda sudah ada.
- Bukti waktu yang berbeda-beda: `packages/db/src/schema/checkout.ts`
  (`paymentEvent.verifiedAt`), `packages/db/src/schema/payment-sessions.ts`
  (`lastVerifiedAt`), dan `packages/db/src/schema/jubelio-sales.ts`
  (`confirmedAt`). Ketiganya tidak otomatis sama dengan waktu pertama order siap
  diproses. Jangan memakai `updatedAt` karena edit lain dapat menggeser deadline.

## Arahan pengguna dan contoh

Tujuan pengingat adalah pemberitahuan admin pada hari berikutnya, bukan
penilaian keterlambatan. Contoh: transaksi masuk 13 Desember 2026 dan belum
diproses ketika pengingat berjalan pada 14 Desember → tampilkan jumlah transaksi
yang masih perlu ditangani. Jika sudah diproses sebelum pengingat, jangan
dihitung. Pengingat tidak harus menunggu 24 jam sejak pembayaran.

Usulan bentuk: satu notifikasi ringkas dalam aplikasi per cakupan akses, dengan
tautan ke daftar transaksi terkait, misalnya “Ada 3 pesanan yang belum diproses.
Lihat pesanan”. Status dibaca dipisahkan dari status pemrosesan order.

## Keputusan pengguna — dua putaran klarifikasi

- Setiap hari pukul **08.00 WIB**, periksa pesanan yang dibuat sebelum pukul 00.00 WIB hari itu. Acuan tanggal dibuat, bukan tanggal lunas atau durasi 24 jam.
- Hanya delivery yang saat pemeriksaan masuk **Perlu dikerjakan → Siapkan barang**: pembayaran terverifikasi, tidak terblokir, belum dikemas. Kecualikan pickup, pesanan batal, belum lunas, terblokir, sudah dikemas dan sudah booking.
- Satu ringkasan harian sesuai akses pesanan admin. Hitung per pesanan cabang, bukan pembayaran: satu checkout Jakarta + Bandung yang keduanya belum dikemas berarti 2 untuk HQ dan 1 bagi masing-masing cabang.
- Ulangi setiap hari selama memenuhi syarat, terlepas dari status dibaca. Tanggal 15, dua pesanan tersisa dari tanggal 13 dan tiga dari tanggal 14 menghasilkan satu ringkasan berisi lima pesanan.

## Batas dan langkah berikutnya

- Contoh batas hari: dibuat tanggal 13 pukul 23.50, siap tanggal 14 pukul 00.10 → masuk tanggal 14 pukul 08.00. Jika baru siap pukul 08.10, pemeriksaan berikutnya tanggal 15 pukul 08.00 selama masih memenuhi syarat.
- Rangkuman berikut dikonfirmasi pengguna sebagai dasar spec, bukan persetujuan implementasi.

## Keputusan lanjutan — Pengingat Pengemasan

- Jumlah nol: tidak ada pesan. Jika pemeriksaan gagal, susul pada hari yang sama memakai kondisi dan jam aktual; jangan mengirim ringkasan untuk hari yang terlewat. Jika pemeriksaan sukses dengan nol, jangan hitung ulang sebagai retry.
- Satu ringkasan pribadi per admin per tanggal WIB. Membuka lonceng menandai dibaca sesuai izin; status baca dan hapus pengingat Rina tidak memengaruhi Budi. Status ini tidak memengaruhi pekerjaan atau pengingat esok hari.
- Angka, tanggal dan jam di pesan adalah hasil pemeriksaan saat itu. Klik dari lonceng atau halaman notifikasi membuka daftar terkini sesuai akses, bukan salinan pesanan pagi. Dari 5 pesanan, 2 dikemas dan 1 pesanan lama baru siap → daftar berisi 4. Jika habis, tampilkan daftar kosong.
- Tanggal klik menentukan batas. Membuka pesan tanggal 14 pada tanggal 16 berarti semua pesanan yang masih memenuhi syarat sampai tanggal 15 WIB. Tidak ada batas bawah tanggal.

## Bukti teknis dan rekomendasi untuk spec

1. **Jadwal.** Contoh [production](../../../../deployment/production/order-communications.cron#L11), [staging](../../../../deployment/staging/order-communications.cron) dan [wrapper](../../../../deployment/common/cron/process-order-communications.sh#L130) menunjukkan pola cron berkala ke endpoint internal. Ini bukan bukti cron terpasang. Usulan: job terpisah terautentikasi, tanpa bergantung pada admin membuka browser. Cek hari dan jam Asia/Jakarta di server. Sebelum 08.00 abaikan; setelahnya proses penerima yang belum berhasil hingga akhir hari.
2. **Anti-duplikasi.** [Schema notifikasi](../../../../packages/db/src/schema/notifications.ts#L20) mewajibkan satu order dan cabang, dengan satu status baca. Jangan pinjam order pertama untuk ringkasan HQ. Usulan: catatan hasil per jenis, tanggal WIB dan ID admin dengan kunci unik DB; simpan hasil nol atau pengingat secara atomik. Pertahankan bukti pengiriman setelah pesan dihapus agar retry atau dua worker tidak membuat ulang. Kegagalan sebagian hanya diulang untuk penerima yang belum berhasil.
3. **Hak akses.** [Grant pesanan dan notifikasi](../../../../packages/db/src/rbac/seed-defaults.ts#L31) terpisah. Batasi ringkasan pada irisan akses keduanya, validasi kembali saat list, poll, badge, operasi baca/hapus dan klik. Sembunyikan ringkasan lama bila cakupan asal tidak lagi diizinkan. Jangan mengubah perilaku notifikasi order biasa.
4. **Lonceng.** [Buka lonceng](../../../../apps/admin/src/components/NotificationBell.tsx#L30) memanggil tandai semua dibaca; [poll](../../../../apps/admin/src/app/api/admin/notifications/poll/route.ts#L79) membaca jumlah awal dan mengejar pesan terlewat. Gabungkan pengingat pribadi pada feed, pagination, badge, baca/hapus massal dan pembaruan sesi aktif tanpa menyiarkan pesan per admin ke seluruh cabang. [Lonceng](../../../../apps/admin/src/components/NotificationBell.tsx#L109) dan [halaman notifikasi](../../../../apps/admin/src/app/admin/notifications/page.tsx#L365) saat ini mengarah ke detail satu order; tambahkan tujuan daftar untuk pengingat.
5. **Batas WIB.** [Halaman pesanan](../../../../apps/admin/src/app/admin/orders/page.tsx#L89) dan [filter server](../../../../apps/admin/src/features/orders/order-list-filters.ts#L30) mendukung delivery, antrean actionable dan tahap Siapkan barang. [Batas to](../../../../apps/admin/src/features/orders/list-orders-repository.ts#L111) menambah satu hari dan memakai perbandingan inklusif, bukan batas eksklusif WIB. Usulkan filter khusus pengingat pada daftar existing yang berbagi predikat dengan penghitung sebelum pagination: createdAt < awal hari WIB saat permintaan. Jangan ubah arti filter umum. Tanggal 13 pukul 23.59.59 WIB masuk pemeriksaan tanggal 14, pukul 00.00 tepat tanggal 14 tidak masuk.

## Bukti yang diperlukan saat implementasi

- Uji batas WIB, jadwal terlambat dan pergantian hari, hasil nol, retry paralel, crash sebagian, penghapusan lalu retry, akses berubah, dua admin satu cabang, HQ lintas cabang, dan daftar melebihi satu halaman. Uji browser dari lonceng serta histori ke daftar termasuk kondisi kosong. Pemeriksaan ini belum dijalankan; riset terbatas pada repository.
- Di luar scope: Instant, SLA, eskalasi, akses production dan implementasi sebelum persetujuan spec.
