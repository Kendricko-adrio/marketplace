# Fase 7 — Pengingat Pengemasan (#6)

[Status dan persetujuan](../../index.md) · [Riset dan keputusan pengguna](../research/pengingat-pesanan-belum-diproses.md) · [Glosarium](../../../../CONTEXT.md#pemenuhan-order-delivery)

## Masalah dan hasil yang diinginkan

Alex ingin admin mengetahui jumlah pesanan dari hari sebelumnya yang masih perlu ditangani. Daftar **Perlu dikerjakan** juga memuat barang yang sudah dikemas atau menunggu kurir. Menghitung seluruh daftar akan melebihkan jumlah pekerjaan pengemasan.

Setiap pagi admin mendapat satu ringkasan pribadi jika ada barang yang masih perlu dikemas. Pesan menyatakan kondisi saat diperiksa. Tautannya membuka pekerjaan yang masih relevan saat diklik. Ini pengingat operasional, bukan penilaian keterlambatan 24 jam.

**Batas persetujuan:** pengguna telah mengonfirmasi perilaku pada sesi grilling. Rancangan teknis, copy, urutan implementasi dan AC berikut diajukan untuk review lengkap. Persetujuan perilaku belum mengizinkan implementasi, sinkronisasi DB, pemasangan cron, delegasi atau publikasi tiket.

## Cerita pengguna

1. Sebagai admin cabang, saya ingin mengetahui jumlah paket yang masih perlu saya siapkan tanpa melihat pekerjaan cabang lain.
2. Sebagai HQ, saya ingin satu angka lintas cabang yang menghitung pekerjaan pengemasan, bukan jumlah pembayaran.
3. Sebagai admin, saya ingin pengingat tetap tersedia jika saya baru login setelah pemeriksaan pagi.
4. Sebagai rekan satu cabang, saya ingin status baca dan hapus pengingat saya terpisah dari rekan saya.
5. Sebagai admin, saya ingin membedakan angka saat pemeriksaan dari jumlah pekerjaan saat ini.
6. Sebagai admin, saya ingin membuka pengingat lama tanpa perlu mengatur ulang tanggal, antrean dan tahap.
7. Sebagai admin, saya ingin pesanan lama tetap diingatkan sampai dikemas, tanpa notifikasi kosong atau duplikat.
8. Sebagai operator, saya ingin kegagalan sementara dapat dipulihkan hari itu tanpa mengirim ulang ringkasan yang berhasil.

## Aturan yang disepakati

| Aspek | Kontrak |
|---|---|
| Waktu | Setiap hari kalender pukul **08.00 Asia/Jakarta (WIB)**, termasuk akhir pekan. Tidak bergantung pada browser atau admin sedang login. |
| Tanggal acuan | `orders.createdAt` **sebelum** pukul 00.00 WIB hari pemeriksaan. Tanpa batas bawah. Bukan waktu lunas, waktu verifikasi, `updatedAt` atau umur 24 jam. |
| Pekerjaan | Delivery yang pada waktu pemeriksaan cocok dengan **Perlu dikerjakan → Siapkan barang**. Gunakan pemeriksaan pembayaran, kesiapan Jubelio, blokir, status dan tahap yang sama dengan daftar kerja. Jangan menyimpulkan dari `processing` saja. |
| Pengecualian | Pickup, hari ini, belum lunas, belum terverifikasi, terblokir, batal, sudah dikemas, sudah booking, dikirim atau selesai tidak dihitung. |
| Satuan | Satu **Branch Order** unik, bukan item, Qty, Order Group atau pembayaran. Dua cabang dalam satu pembayaran berarti dua pekerjaan bagi HQ jika keduanya memenuhi syarat. |
| Penerima | Satu ringkasan pribadi per admin sesuai akses. HQ mendapat satu jumlah gabungan, bukan pesan per cabang. Tidak mensyaratkan hak mengemas untuk sekadar membaca. |
| Nol dan pengulangan | Nol berarti tidak ada pesan atau penambahan badge. Periksa kembali esok hari meskipun pesan sebelumnya sudah dibaca atau dihapus. |
| Gangguan | Jika gagal, ulangi di hari WIB yang sama berdasarkan kondisi dan jam aktual. Tidak mengirim pengingat susulan untuk tanggal yang sudah lewat. Pemeriksaan sukses dengan nol bukan kegagalan. |
| Status baca | Membuka lonceng menandai pengingat pribadi dibaca sesuai izin existing. Baca, hapus dan aksi massal tidak mengubah pengingat orang lain atau tahap order. |
| Klik | Jumlah dan waktu di pesan tetap. Buka daftar terkini sampai kemarin menurut **tanggal klik WIB**, dengan akses terkini; bukan daftar ID saat pesan dibuat. |

### Contoh acuan independen

- **Batas hari:** pemeriksaan 14 Desember pukul 08.00 WIB memakai batas eksklusif 13 Desember pukul 17.00 UTC. Order dibuat tanggal 13 pukul 23.59 WIB dan siap tanggal 14 pukul 07.59 ikut. Order dibuat tanggal 14 tepat pukul 00.00 WIB tidak ikut. Order lama yang baru siap pukul 08.10 tidak memicu pesan kedua.
- **Per cabang:** satu pembayaran memiliki paket Jakarta dan Bandung. Jakarta berisi tiga item. Jika kedua paket belum dikemas, HQ melihat 2, Jakarta 1, Bandung 1. Jika Bandung sudah dikemas sebelum pemeriksaan, HQ dan Jakarta melihat 1, Bandung tidak mendapat pesan.
- **Perubahan pekerjaan:** pukul 08.00 ada 5. Dua dikemas dan satu order kemarin baru siap. Pukul 10.00 pesan tetap 5, tetapi daftar memuat 4. Jika semua selesai, tampilkan daftar kosong, bukan seluruh delivery.
- **Pengingat lama:** klik pesan tanggal 14 pada tanggal 16 mencakup pekerjaan tersisa hingga tanggal 15. Hari ini tetap dikecualikan. Dua pekerjaan lama ditambah tiga dari kemarin menghasilkan satu pengingat berisi 5.
- **Gangguan:** pemeriksaan gagal pukul 08.00, pulih 10.12. Jika tersisa 3, pesan menyebut 3 pada 10.12 WIB. Jika nol, tidak ada pesan. Jika baru pulih besok pukul 07.00, tunggu 08.00 untuk hari baru.

## Blueprint UX yang diajukan

**Referensi:** [lonceng](../../../../apps/admin/src/components/NotificationBell.tsx), [halaman Notifikasi](../../../../apps/admin/src/app/admin/notifications/page.tsx), [Pesanan](../../../../apps/admin/src/app/admin/orders/page.tsx) dan [alur delivery](../../../../docs/features/admin-delivery-workflow.md). Gunakan komponen, tipografi, token, badge, pola loading dan izin existing. Tidak ada dashboard atau halaman baru.

| Permukaan | Tampilan dan interaksi |
|---|---|
| Lonceng dan Notifikasi | Judul **Pengingat pengemasan**. Isi “Ada 5 pesanan delivery yang belum dikemas.” Keterangan “Diperiksa 14 Des 2026, 08.00 WIB”. Aksi utama **Lihat pesanan**. Satu pesan menambah badge satu, bukan lima. |
| Riwayat | Gunakan baris ringkasan, bukan detail order palsu. Cakupan: nama cabang untuk admin cabang atau “Semua cabang” untuk HQ. Kolom yang tidak berlaku tampil “—”. Tidak ada aksi verifikasi pickup, nomor order contoh, nama customer atau link detail satu order. Ikuti urutan terbaru, filter baca dan pagination existing. |
| Klik | Buka Pesanan → Delivery → Perlu dikerjakan → Siapkan barang, halaman 1. Abaikan filter lama dari kunjungan sebelumnya. Tampilkan filter aktif “Dibuat sebelum hari ini (WIB)” serta keterangan “Daftar ini menampilkan pesanan yang masih perlu dikemas. Jumlahnya bisa berubah sejak pengingat dikirim.” |
| Daftar | Tampilkan jumlah terkini sebelum pagination. Urutan terlama dahulu lalu ID stabil, 20 per halaman. Gunakan pencarian server, cabang sesuai izin dan filter masalah existing sebagai penyempitan. Pertahankan URL saat pagination, refresh, detail → kembali. |
| Keluar dari filter | Aksi **Hapus filter pengingat** kembali ke daftar biasa tanpa batas khusus. Mengganti tab, antrean, tahap atau rentang tanggal manual juga melepas filter pengingat secara terlihat dan kembali ke halaman 1. Jangan diam-diam menggabungkan dua aturan tanggal. |

### State dan aksesibilitas

| Situasi | Hasil atau copy |
|---|---|
| Belum ada pemeriksaan / nol | Tidak ada baris pengingat; notifikasi lain tetap terlihat. Tidak membuat toast nol. |
| Baru / dibaca | Gunakan indikator belum dibaca existing. Buka lonceng → tandai dibaca untuk akun sendiri. Jika mutasi gagal, pulihkan status dari server dan tampilkan “Status baca gagal diperbarui.” |
| Memuat daftar / gagal | “Memuat pesanan...” / “Pesanan gagal dimuat.” → **Coba lagi** dengan URL yang sama. Error tidak dianggap nol. |
| Tidak ada sisa | “Tidak ada pesanan dari hari sebelumnya yang perlu dikemas.” Jika ada pencarian tambahan, gunakan “Tidak ada pesanan yang sesuai dengan filter.” |
| Izin berubah | Sembunyikan pesan dan badge di luar akses terkini. Akses daftar tanpa izin pesanan mengikuti halaman ditolak existing. Jangan menampilkan angka lama dari cakupan yang dicabut. |
| Hapus | Gunakan aksi hapus dan bersihkan yang sudah dibaca sesuai izin. Tidak memicu pengiriman ulang. Tidak ada form atau perubahan belum disimpan. |

Periksa lebar 360, 768 dan 1280 px. Pastikan angka dan jam terbaca, link dapat diaktifkan dengan keyboard, tombol hapus tidak memicu navigasi, fokus kembali ke lonceng saat ditutup, dan status tidak bergantung pada warna. Hormati pengaturan mute existing. Bandingkan notifikasi biasa dan ringkasan pada layar yang sama.

## Blueprint teknis yang diajukan

### Sumber data dan batas tanggal

[Route daftar](../../../../apps/admin/src/app/api/admin/orders/route.ts#L61) menggunakan `listDeliveryWork` untuk delivery, bukan repository daftar umum. [Jalur delivery](../../../../apps/admin/src/lib/delivery-work-list.ts#L119) saat ini memakai batas tanggal UTC dan mengevaluasi tahap sebelum pagination. Karena itu, mengisi `to=kemarin` saja tidak memenuhi kontrak WIB. Jangan mengubah interpretasi tanggal umum.

- Gunakan satu fungsi untuk mendapatkan tanggal bisnis, waktu buka dan awal hari WIB dari waktu server tepercaya. Satu waktu acuan untuk seluruh evaluasi dalam satu transaksi. Simpan timestamp sebagai `timestamptz`; tanggal bisnis sebagai tanggal kalender WIB.
- Gunakan kembali `evaluateDeliveryWorkRow` dan `matchesDeliveryWorkStageAndQueue` dengan kondisi yang sama untuk penghitung dan daftar. Batasi kandidat di DB, baca fakta operasional secara batch, deduplikasi berdasarkan order ID dan agregasikan per cabang di satu snapshot konsisten. Hindari memanggil daftar 20 baris per admin, mengambil PII atau membuat query per order. Jangan memakai jumlah baris satu halaman sebagai total.
- Usulan URL: `/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing`. API daftar menerima `fulfillment=delivery` dan filter yang sama. Server menentukan batas waktu, bukan tanggal dari notifikasi atau browser. Tolak mode tidak dikenal, parameter berulang ambigu dan kombinasi yang bertentangan dengan 400; jangan memperluas hasil diam-diam.
- Filter pengingat harus ikut ke export existing bila pengguna memang berhak melakukan export. Gunakan batas WIB dan tahap yang sama sebelum pagination, pertahankan seluruh pembatas tambahan export termasuk izin dan riwayat pembayaran. Jangan mengunduh semua tanggal karena parameter diabaikan. Tidak mengubah kolom Excel, grant atau aturan dasar Fase 5.

### Penjadwalan, penyimpanan dan idempotensi

[Schema notifikasi](../../../../packages/db/src/schema/notifications.ts#L20) mengharuskan satu order dan cabang serta menyimpan status baca bersama. Usulan: tabel hasil pengingat pribadi tersendiri, bukan menempel pada satu order acak atau mengubah status baca semua notifikasi lain.

1. Ikuti pola [cron existing](../../../../deployment/common/cron/process-order-communications.sh) dengan wrapper dan endpoint admin terpisah. Usulan pemicu tiap menit, pemeriksaan ringan sebelum 08.00 dan setelah hasil harian lengkap. Bukan timer di UI. Autentikasi mesin terpisah; jangan menerima tanggal, jumlah, pengguna atau cabang dari pemanggil. Jangan menaruh kredensial pada URL/log.
2. Identifikasi admin aktif menggunakan kebijakan RBAC yang sama dengan aplikasi, termasuk System Owner. Gunakan irisan `orders:view` dan `notifications:view`, berdasarkan cakupan server. Jika akses cabang tidak dapat dipastikan, jangan kirim. Aksi baca/hapus tetap tunduk pada grant masing-masing. Jangan menambahkan grant otomatis.
3. Bekukan daftar penerima untuk pemeriksaan harian yang berhasil dimulai; rekam progres agar retry hanya memproses penerima yang belum tuntas. Periksa ulang izin sebelum menyimpan hasil. Jika proses gagal sebelum daftar terbentuk, bentuk saat pulih. Cegah dua worker membuat daftar berbeda untuk tanggal sama. Saat hari berganti, hentikan pekerjaan hari lalu.
4. Untuk setiap penerima, simpan hasil pemeriksaan secara atomik dengan kunci unik `(jenis, tanggalWib, adminId)`. Simpan cakupan asal, jumlah, waktu pemeriksaan aktual, status baca dan waktu hapus pribadi. Hasil nol selesai tetapi tidak terlihat. Pesan positif berasal dari hasil tersimpan itu sendiri. Kesalahan query bukan nol. Hapus dari tampilan tanpa menghilangkan bukti idempotensi. Konflik retry tidak boleh mereset baca/hapus atau memperbarui angka lama.
5. Proses batch terbatas, gunakan agregat bersama untuk penerima dengan waktu pemeriksaan sama. Pada retry hitung ulang hanya hasil yang belum berhasil. Bila seluruh penerima selesai, pemicu berikutnya tidak memindai ulang order. Retry setelah respons hilang harus aman. Periksa pergantian tanggal sebelum commit.
6. Log terstruktur per modul: `info` untuk hasil sukses/no-op dan `error` dengan konteks aman untuk kegagalan. Ukur durasi, jumlah penerima, terkirim, nol, dilewati, gagal dan tanggal bisnis. Jangan log token, data customer atau daftar ID pesanan. Bedakan job sukses nol dari job gagal.

### Kontrak HTTP dan feed pribadi

| Permukaan | Perilaku |
|---|---|
| `POST /api/cron/packing-reminders` (usulan) | 200 hasil agregat sukses atau tidak ada pekerjaan; 401/403 tanpa otorisasi; 5xx jika gagal atau sebagian belum tersimpan akibat error. Retry aman. Tidak membuka trigger publik lewat sesi admin. |
| `GET /api/admin/notifications` dan `/poll` | Tambahkan tipe `packing_reminder` dengan ID feed yang tidak bertabrakan, `count`, `checkedAt`, label cakupan, `isRead`, dan tujuan daftar yang ditentukan aplikasi. Tidak membutuhkan `orderId`. Gunakan predicate penerima dan izin yang sama untuk data, jumlah, badge dan catch-up. |
| Aksi `[id]`, `mark-all-read`, `clear-all-read` | Pertahankan kontrak HTTP existing. Identifikasi jenis item di server dan validasi pemilik serta hak aksi. Mutasi milik pengguna lain ditolak tanpa membocorkan keberadaan pesan. Pertahankan semantik notifikasi order biasa. |
| `GET /api/admin/orders` dan `/export` | Validasi `reminder=packing` pada server, gunakan aturan khusus sebelum perhitungan total dan pagination. Scope berasal dari akses pesanan terkini, bukan dari pesan atau query. |

Gabungkan hasil pribadi dan notifikasi biasa **sebelum** sorting, filter baca dan pagination. Urutkan terbaru dengan ID stabil saat waktu sama. [Long poll](../../../../apps/admin/src/app/api/admin/notifications/poll/route.ts#L61) perlu menangani sesi aktif, sesi baru dan reconnect. Usulan: sinyal perubahan hanya memicu pembacaan ulang yang terotorisasi; jangan menyebarkan payload pribadi di kanal cabang/HQ. Pastikan pesan tidak hilang saat beberapa entri berbagi timestamp, tidak muncul dua kali saat reconnect dan tidak mengubah badge admin lain. Gunakan pemeriksaan hak terkini saat pengiriman respons, bukan hanya saat mulai menunggu.

### Peta file dan kontrak

Path relatif root. Nama baru merupakan usulan. Route memvalidasi transport dan mendelegasikan operasi; query berada di repository. Referensi [struktur backend](../../../../docs/architecture/code-organization.md).

| File dan tindakan | Layer / tanggung jawab dan kontrak | Titik uji |
|---|---|---|
| `packages/db/src/schema/packing-reminders.ts` (baru), `packages/db/src/schema/index.ts`, `packages/db/src/seed.ts` | Schema hasil dan progres harian, constraint unik, relasi admin, indeks feed; seed dan reset sesuai urutan FK. Migrasi hanya lewat generator. | Dua worker, nol, retry setelah hapus, reset DB uji. |
| `apps/admin/src/features/packing-reminders/packing-window.ts` (baru) | Domain `getPackingWindow(now: Date): PackingWindow` → tanggal WIB, batas eksklusif dan kelayakan waktu. | Jam 07.59/08.00, pergantian bulan/tahun, timezone host berbeda. |
| `apps/admin/src/app/api/cron/packing-reminders/route.ts` (baru), `apps/admin/src/proxy.ts` (audit) | HTTP `POST(request)` → autentikasi mesin, service, hasil agregat. Jangan melonggarkan proteksi halaman admin. | Request tanpa kredensial, valid, gagal sebagian. |
| `apps/admin/src/features/packing-reminders/run-packing-reminders-service.ts`, `apps/admin/src/features/packing-reminders/packing-reminders-repository.ts` (baru) | `runPackingReminders(now): Promise<RunSummary>`, `claimDailyRun(day)`, `listPendingRecipients(day)`, `saveRecipientResult(result)`. Progres dan hasil atomik. | Integrasi DB, crash dan konkurensi. |
| `apps/admin/src/features/packing-reminders/packing-reminder-access.ts` (baru), `apps/admin/src/lib/rbac/resolver.ts`, `apps/admin/src/lib/rbac/branch-scope.ts` (reuse) | `resolvePackingAccess(authorization): PackingScope \| null` untuk job dan pembaca feed. | HQ, cabang, grant campuran, tanpa cabang, pencabutan. |
| `apps/admin/src/features/orders/count-packing-orders-repository.ts` (baru), `apps/admin/src/lib/delivery-work-list.ts`, `apps/admin/src/lib/delivery-workflow.ts` (reuse) | `countPackingOrdersByBranch(tx, before): Promise<BranchCounts>`; perluas `listDeliveryWork` agar memakai batas khusus yang sama. | Paritas daftar dan penghitung pada fixture >20 order. |
| `apps/admin/src/features/orders/order-list-filters.ts`, `apps/admin/src/app/api/admin/orders/route.ts`, `apps/admin/src/features/orders/order-export-repository.ts`, `apps/admin/src/app/admin/orders/order-export-button.tsx` | `parseOrderListFilters(params, mode)` dan input repository membawa filter khusus sampai query. | HTTP list/export termasuk kombinasi invalid dan regresi tanggal umum. |
| `apps/admin/src/features/packing-reminders/personal-reminder-feed-repository.ts` (baru), `apps/admin/src/lib/notifications.ts` | `readPersonalReminders(viewer, filters)`, `updatePersonalReminder(viewer, action)`; perluas `NotificationListItem`, `listNotifications`, `getUnreadCount`, baca/hapus tunggal dan massal dengan identitas penerima. | Feed campuran lintas halaman, badge dan isolasi antaradmin. |
| `apps/admin/src/app/api/admin/notifications/route.ts`, `apps/admin/src/app/api/admin/notifications/poll/route.ts`, `apps/admin/src/lib/notification-broadcaster.ts` | List/poll dan invalidasi terotorisasi, DTO berbeda per jenis, tanpa payload pribadi lintas pengguna. | Login sesudah job, sesi aktif dan reconnect. |
| `apps/admin/src/app/api/admin/notifications/[id]/route.ts`, `apps/admin/src/app/api/admin/notifications/mark-all-read/route.ts`, `apps/admin/src/app/api/admin/notifications/clear-all-read/route.ts` | Teruskan viewer terautentikasi dan aksi existing; jangan menerima ID penerima dari body. | Aksi pribadi dan massal oleh dua admin. |
| `apps/admin/src/providers/notification-provider.tsx`, `apps/admin/src/components/NotificationBell.tsx`, `apps/admin/src/app/admin/notifications/page.tsx` | UI feed dan status baca; gunakan `PackingReminderContent({ item })` di `apps/admin/src/components/PackingReminderContent.tsx` (baru) untuk copy, waktu WIB dan tujuan yang sama. | Browser lonceng, histori, mute, keyboard dan mobile. |
| `apps/admin/src/app/admin/orders/page.tsx` | UI filter pengingat, tanggal relatif, reset, URL dan daftar terkini. | Klik pesan lama → detail → kembali, empty dan error. |
| `deployment/common/cron/packing-reminders.sh`, `deployment/common/cron/packing-reminders.test.sh`, `deployment/staging/packing-reminders.cron`, `deployment/production/packing-reminders.cron` (baru) | Pemicu mesin, timeout, kegagalan teramati, uji tanpa jaringan nyata. Sesuaikan `.env.example`, `deployment/staging/.env.example`, `deployment/production/.env.example` jika perlu secret baru. | Uji wrapper dengan respons simulasi tanpa menyentuh remote. |

## Kriteria penerimaan

| ID | Perilaku yang harus terbukti | Bukti yang diminta |
|---|---|---|
| AC1 | Tidak berjalan sebelum 08.00 WIB. Tepat 08.00 dapat berjalan tanpa browser. Pesanan pukul 23.59 WIB kemarin masuk dan 00.00 hari ini tidak masuk. | Unit jam terkontrol dan job DB uji. |
| AC2 | Hanya delivery actionable tahap Siapkan barang. Semua pengecualian termasuk pickup, blokir dan booking ditolak. | Fixture status positif/negatif dibandingkan daftar kerja. |
| AC3 | Qty, banyak item dan join operasi tidak menggandakan pesanan. Dua cabang satu checkout memberi 2/1/1; 21 pekerjaan menghasilkan hitungan 21 dan dua halaman. | Integrasi DB dan daftar. |
| AC4 | Satu pesan pribadi per admin bila positif. Nol tidak menghasilkan pesan, badge, bunyi atau retry baru hari itu. Pesanan tersisa diingatkan lagi esok hari. | Dua hari dengan jam terkontrol dan dua akun. |
| AC5 | Retry paralel, respons hilang, kegagalan sebagian, penghapusan dan pemulihan pukul 10.12 menghasilkan paling banyak satu pesan per admin per hari. Tidak ada susulan lintas hari. | Integrasi transaksi, simulasi crash dan uji wrapper. |
| AC6 | Scope HQ/cabang dan hak list, badge, poll, klik serta mutasi diperiksa di server. Akses yang menyempit tidak membocorkan jumlah asal. | HTTP langsung termasuk grant dicabut selama poll. |
| AC7 | Buka lonceng, hapus, tandai semua dan bersihkan hanya memengaruhi pengingat akun sendiri. Notifikasi order biasa tetap berperilaku seperti sebelumnya. | Dua sesi browser dan verifikasi DB. |
| AC8 | Login terlambat, reconnect dan feed campuran dengan timestamp sama tidak kehilangan atau menggandakan pesan. Badge satu untuk lima pesanan. | Poll, pagination, filter dan browser. |
| AC9 | Dari lonceng maupun histori, angka 5 tetap pada pesan; daftar aktual 4 atau kosong sesuai fixture. Klik tanggal 16 pada pesan tanggal 14 menyertakan pesanan sampai tanggal 15 WIB. | Browser dengan perubahan data dan waktu terkontrol. |
| AC10 | Filter bertahan saat navigasi, dapat dilepas, tidak memperluas scope atau export. Filter tanggal biasa dan izin export tidak berubah. | HTTP dan regresi browser daftar/export. |
| AC11 | Copy, jam WIB, loading, retry, empty, format mobile, fokus dan navigasi keyboard sesuai blueprint. | Review UI aktual di tiga viewport dan Playwright. |
| AC12 | Endpoint menolak pemicu tidak sah, melaporkan kegagalan tanpa rahasia, dan konfigurasi staging/production terdokumentasi tanpa aktivasi remote otomatis. | Tes route, wrapper, review konfigurasi dan log teredaksi. |

## Urutan implementasi dan verifikasi setelah persetujuan

1. **Jalur nyata pertama:** job terkontrol → satu admin cabang → lonceng → antrean pengemasan. Sertakan validasi izin, idempotensi, batas WIB dan hasil nol sejak awal. Jangan mengaktifkan jadwal riil selama jalur lain belum aman.
2. **Banyak pengguna:** HQ, dua admin satu cabang, status baca/hapus pribadi, feed campuran, perubahan akses dan reconnect. Uji daftar lama serta paritas export.
3. **Ketahanan:** retry paralel, pemulihan parsial, pergantian hari, volume, wrapper dan runbook. Verifikasi antarmuka dan regresi akhir sebagai satu kesatuan.

Gunakan TDD di kontrak publik. Tes pertama: tanggal 14 pukul 08.00 WIB, dua delivery yang siap dikemas dibuat tepat sebelum dan tepat pada tengah malam; admin hanya menerima satu pengingat berisi satu pesanan dan tautannya mengembalikan order yang sama. Gunakan jam dan DB uji terisolasi, tanpa Jubelio atau production.

- **Fokus:** `npm run verify:types:admin` dan `npm run verify:unit:slice --` diikuti path tes relevan. Tambahkan `apps/admin/src/features/packing-reminders/packing-window.test.ts`, `apps/admin/src/features/packing-reminders/packing-reminders.db.test.ts`, `apps/admin/src/app/api/cron/packing-reminders/route.test.ts`; perluas `apps/admin/src/lib/notifications.test.ts` dan `apps/admin/src/features/orders/order-list-filters.test.ts`.
- **Akhir:** `npm run test:unit`, integrasi DB uji tanpa melewatkan skenario kritis, uji wrapper, serta `npm run verify:batch:e2e -- e2e/admin/order-notifications-mock.spec.ts e2e/admin/order-export-mock.spec.ts`. Perluas `e2e/admin/notifications.spec.ts` untuk dua sesi nyata. `npm run test:e2e` memerlukan izin terpisah. Periksa UI aktual; mock tidak membuktikan isolasi DB atau scheduler.
- **Operasional:** ukur waktu, jumlah query dan memori pada volume representatif, termasuk antrean lama dan banyak admin HQ. Pastikan pemicu berulang sesudah sukses tidak memproses ulang seluruh daftar. Dokumentasikan cara memeriksa kegagalan, retry aman dan menghentikan pemicu tanpa menghapus histori.

## Batas scope dan pemeriksaan teknis tersisa

- Tidak ada SLA, eskalasi, pickup, perubahan Instant, email, WhatsApp, pengaturan jam per cabang, perubahan checkout, pengubahan status order otomatis atau perombakan status baca notifikasi lama.
- Sebelum coding, periksa jalur aman dari scheduler ke admin, mekanisme secret, kontrak broadcaster, kemampuan query batch, pemetaan akses aktual, biaya job dan jalur pembentukan parameter export. Jika memerlukan perubahan izin atau perilaku di luar kontrak, minta keputusan sebelum mengubahnya.
- Urutan rollout: perluas schema → siapkan pembaca dan penulis kompatibel → uji → aktifkan cron terpisah setelah izin. Menjalankan aplikasi baru sebelum schema tersedia dapat menggagalkan feed. Sinkronisasi DB pengguna, akses remote dan aktivasi cron memerlukan izin tersendiri. Untuk menghentikan pengiriman, nonaktifkan pemicu tanpa menghapus hasil atau mengubah notifikasi biasa.
- Dokumen ini tidak menambahkan kode API eksternal. Saat implementasi, muat skill terkait dan catat pemeriksaan Context7 per slice.

## Checklist penutupan

- [ ] AC1–AC12 memiliki bukti terverifikasi, termasuk isolasi antaradmin, batas WIB dan review UI aktual.
- [ ] Perbarui `docs/features/notifications.md`, `docs/features/admin-delivery-workflow.md`, `docs/api-reference.md`, `docs/deployment-docs/README.md` dan `docs/README.md` sesuai perubahan.
- [ ] Simpan spec serta bukti verifikasi dan perbarui `../../index.md` dengan tanggal serta hasil akhir.
