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

## Keputusan yang belum diambil

Hari acuan (order masuk atau siap diproses), indikator belum diproses untuk
delivery dan pickup, jam serta zona waktu, penerima notifikasi, dan apakah
transaksi lama ikut diingatkan lagi setiap hari. Pencegahan notifikasi ganda
juga belum ditentukan.

## Batas dan langkah berikutnya

- **Fakta belum diketahui:** mekanisme penjadwalan, sumber waktu “siap
  diproses” yang otoritatif, dan pencegahan pengingat ganda. Tidak mengakses
  production atau Jubelio.
- **Di luar scope:** perubahan Instant, penilaian SLA, dan implementasi sebelum
  spec disetujui.
- **Rekomendasi:** uji contoh transaksi malam hari agar perbedaan hari kalender
  dengan durasi 24 jam menjadi jelas sebelum aturan pengingat disepakati.
