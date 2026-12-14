# Spec dan rencana rilis feedback-new ke staging

## Masalah dan tujuan

Operator perlu membuktikan bahwa **kode yang disetujui benar-benar melayani staging**, bukan sekadar melihat build sukses atau container sehat. Pada 14 Desember 2026, commit `172839c9e424ace015253b22df30db4f17d19a95` sudah memuat Fase 7, SQL `0061`, wrapper dan jadwal. [Bukti final Fase 7](../fase-7/ticket/verifikasi-pengingat-pengemasan.md) mencatat AC1–AC12 Verified. **Jangan deploy `172839c` langsung**: mode wrapper di commit itu masih `100644`, sedangkan cron memanggilnya langsung. Perbaikan ke `100755` tidak mengubah isi script. Kunci SHA rilis hanya setelah memverifikasi mode tersebut pada commit yang dipublikasikan. Kondisi server belum diperiksa.

## Solusi dan persetujuan

Satu rilis dari commit final yang dikunci setelah gate Fase 7 lulus. Bangun image dari sumber itu, migrasikan DB staging bila perlu, ganti kedua aplikasi, cocokkan identitas runtime, lalu pasang cron pengingat. Simpan bukti per langkah, tanpa mengulang tes fungsional.

- Dasar dari pengguna: tunggu gate Fase 7; cron wajib ikut di staging, boleh mulai besok. Jika aktivasi hari ini setelah 08.00 WIB, ada kemungkinan pengiriman susulan hari ini. Utamakan aktivasi sebelum 08.00 WIB hari berikutnya bila ingin menghindarinya.
- Persetujuan dokumen lengkap: belum diberikan. Catat pemilik, tanggal dan cakupan setelah review. Persetujuan dokumen bukan izin commit, push, SSH, transfer, build, migrasi, restart atau instalasi cron. Minta izin eksplisit atas tindakan terkait sebelum eksekusi.
- Rujukan: [indeks dan pengecualian per fase](../index.md), [bukti Fase 7](../fase-7/ticket/verifikasi-pengingat-pengemasan.md), [deploy](../../../docs/deployment-docs/deploy.md), [riwayat staging](../../../docs/deployment-docs/staging-phase-2-deployment.md). Riwayat bukan instruksi reset atau bukti kondisi terkini.

## Kebutuhan pengguna

1. Sebagai pemilik, saya ingin semua perubahan yang disetujui ikut dalam satu revisi, tanpa menyertakan pekerjaan lain tanpa review.
2. Sebagai operator, saya ingin mendeteksi image lama, container yang belum diganti, atau migrator yang tertinggal sebelum membuka staging.
3. Sebagai admin staging, saya ingin pengingat berjalan otomatis tanpa pemicu manual atau jadwal ganda.
4. Sebagai operator, saya ingin bisa menghentikan rollout dan memulihkan layanan tanpa menghapus data staging.

## Cakupan dan batas

Cakupan Fase 1–7 mengikuti indeks: Fase 1 informasional; grid, cabang/size, menu/filter, export HQ, voucher dan pengingat mengikuti perubahan yang benar-benar diterima. Bukan klaim seluruh AC historis lulus. Pertahankan catatan penerimaan administratif Fase 5A dan pengecualian yang sudah disepakati. Tidak membuka kembali feedback yang ditunda/diabaikan.

Tidak ada tes ulang unit, E2E, UAT, transaksi, kirim notifikasi manual, import, reset, seed, `db:push`, perubahan production, perubahan fitur, endpoint versi baru, atau upgrade Caddy. Gate pengembangan yang sudah diwajibkan tetap berlaku di pekerjaan asal. Pemeriksaan di bawah hanya identitas artefak, kompatibilitas DB, kesiapan layanan dan operasi scheduler.

## Rancangan teknis dan keputusan verifikasi

| Path dari root repo | Lapisan dan tindakan saat rollout | Kontrak dan titik verifikasi |
|---|---|---|
| `deployment/staging/docker-compose.yml`, `deployment/staging/.env`, `deployment/staging/.env.example` | Orkestrasi; gunakan konfigurasi staging, pertahankan secret server | Project `staging`, host staging, DB staging, `CRON_SECRET` sama di admin dan wrapper; validasi tanpa mencetak nilai |
| `deployment/common/store/Dockerfile`, `deployment/common/admin/Dockerfile`, `.dockerignore` | Build aplikasi dari root commit terpilih | SHA sumber → referensi build unik → ID image lokal → ID image container aktif; healthcheck internal `/` dan `/login` |
| `deployment/common/migrate/Dockerfile`, `packages/db/drizzle/meta/_journal.json`, `packages/db/drizzle/0059_reflective_captain_midlands.sql`, `packages/db/drizzle/0060_curved_lockheed.sql`, `packages/db/drizzle/0061_secret_thunderbolt.sql` | Migrator sekali jalan dan audit schema; jangan edit SQL | Image migrator dari SHA sama, journal aktual dan objek DB sesuai, exit 0 bila dijalankan |
| `deployment/common/cron/packing-reminders.sh`, `deployment/staging/packing-reminders.cron` | Scheduler host; pasang satu entri milik staging | Wrapper sesuai commit, admin HTTPS, log per hari, tidak ada pemicu ganda |
| `.scratch/feedback-new/ticket/verifikasi-rollout-staging.md` | Buat saat eksekusi | Bukti tersanitasi per AC, waktu WIB, keputusan lanjut/berhenti dan pemulihan |

Tidak ada perubahan kontrak aplikasi atau exported API. Gunakan identitas image yang benar-benar dijalankan, bukan timestamp, nama tag `latest`, atau respons HTTP saja. UX: N/A — tidak mengubah layar atau interaksi. Context7 tidak diperlukan untuk penyusunan dokumen ini; tidak menulis kode atau mengubah API.

## Rencana eksekusi

### 1. Kunci sumber dan periksa gate

1. Baca ulang bukti final Fase 7 untuk revisi kandidat, termasuk AC7–AC11 yang sebelumnya tertunda dan penutupan AC1–AC12. Jika masih berjalan, gagal atau bukti tidak mencakup perubahan terbaru, **tunggu**. Jangan menjalankan ulang suite dari runbook ini.
2. Setelah commit dan publikasi yang diizinkan, catat SHA lengkap target, sumber/ref dan waktu. Audit diff terhadap rilis staging sebelumnya, termasuk perubahan di luar feedback-new. Pastikan SQL, journal, snapshot, konfigurasi admin, wrapper dan template cron terlacak. Jalankan `git ls-tree "$RELEASE_SHA" -- deployment/common/cron/packing-reminders.sh` terhadap SHA kandidat. Hasil harus diawali `100755`; jika tidak, hentikan sebelum build. Mode di index lokal saja tidak cukup. Jika ada perubahan lain yang belum disetujui, berhenti.
3. Pastikan SHA sama dengan ujung ref rilis yang disepakati saat freeze. Bila ref bergerak sebelum cutover, tinjau selisih dan minta konfirmasi target; jangan mengganti SHA diam-diam. Perubahan sumber membatalkan bukti build terkait.

### 2. Preflight staging dan jalur kembali

- `discovery:` pastikan host, user, root checkout, Compose project/file/override yang sebenarnya, sumber env, domain, lokasi cron, scheduler lain, DB dan versi aktif. Direktori historis `/home/ops/marketplace` hanya acuan. Jika checkout juga dipakai production atau ada modifikasi lokal, jangan menimpanya. Gunakan checkout staging terisolasi. Pastikan job lama tidak ikut berubah saat sumber baru disiapkan.
- Rekam baseline sebelum build: container ID dan image ID lengkap store/admin, health, Caddy dan rute aktif, volume uploads, versi konfigurasi, cron dan status awal. Pertahankan image lama dengan referensi rollback terpisah, salinan konfigurasi privat dan jadwal semula. Periksa ruang disk, kapasitas build, izin dan jendela downtime. Jangan prune.
- Periksa konfigurasi efektif secara privat: `APP_ENV=staging`, URL build dan runtime `dev-store.adfsport.cloud` / `dev-admin.adfsport.cloud`, DB bukan production, integrasi sandbox, secret terisi dan konsisten. Jangan salin env lokal atau menyimpan output env/inspect lengkap. Pastikan tidak ada override yang menimpa source aplikasi atau mengalihkan traffic ke stack lain.
- Bandingkan journal DB, urutan/hash SQL dan schema aktual dengan seluruh rentang kandidat. Khusus `0059`: bila `order_group` sudah ada namun riwayat tidak cocok, **STOP** untuk rekonsiliasi tersendiri. Jangan replay, ubah journal, atau reset. Tinjau juga perubahan constraint voucher `0060` dan kompatibilitas aplikasi lama setelah migrasi. Jika rollback aplikasi tidak aman, sepakati pemulihan DB sebelum lanjut.

### 3. Build terisolasi dan bukti asal image

1. Dalam checkout bersih tepat di SHA target, pastikan konteks root hanya berisi input yang diizinkan, termasuk pemeriksaan file ignored yang dapat masuk build. Gunakan Compose staging dengan env staging eksplisit. Kunci satu operator build/deploy; jangan membangun dari folder hidup yang masih diedit.
2. Gunakan override rilis sementara di luar repo untuk memberi referensi image unik per service dan per build (SHA lengkap + ID run) dan label build `org.opencontainers.image.revision` berisi SHA target. Pertahankan konteks, Dockerfile dan argumen staging bawaan. Gunakan kombinasi file Compose yang sama sampai cutover. Tidak perlu mengubah Dockerfile permanen. Jika override tidak kompatibel dengan instalasi server, berhenti dan revisi metode sebelum build.
3. Build `store`, `admin`, dan `migrate` (profile `tools`) berurutan sebelum downtime. Simpan log tersanitasi, SHA checkout sebelum/sesudah build, referensi, label dan ID image lengkap masing-masing. Ketiganya harus berasal dari SHA sama, **bukan** memiliki image ID sama. Build gagal, label salah, konteks berubah atau tag berubah ID → jangan cutover. Jangan gunakan kembali image lama hanya karena tag tersedia.

### 4. Migrasi dan penggantian aplikasi

1. Setelah izin maintenance, hentikan sementara penulis staging termasuk scheduler terkait; catat yang harus dipulihkan. Hentikan store/admin selama perubahan schema bila diperlukan. Simpan backup DB konsisten di tempat privat, validasi dapat dibaca dan pastikan prosedur restore tersedia. Jangan lanjut tanpa backup valid.
2. Bila ada SQL pending yang sudah ditinjau, jalankan `migrate` satu kali dari image terkunci, tanpa rebuild/pull. Pertahankan container sampai ID image aktual dan exit code dicatat. Bila tidak ada SQL pending, catat alasan dan bukti journal. Verifikasi ulang journal dan objek: `order_group`, `discount_offer_revision.goods_target` beserta constraint kandidat, `packing_reminder_run` dan `packing_reminder_recipient`. Error atau drift → hentikan rollout.
3. Recreate **hanya** `store` dan `admin` dengan image yang dicatat, tanpa build, pull atau recreate dependency. Pertahankan Caddy dan volume. Pastikan tidak ada instance lama yang masih menerima traffic. Jika satu app gagal, jangan menerima pasangan versi campuran.
4. Untuk setiap container aktif, cocokkan project, service, ID container baru, `.Image` dengan ID hasil build service itu dan label revisi image dengan SHA target. Periksa mount, status `healthy` dua kali berselang satu interval healthcheck dan restart count stabil; batas tunggu lima menit. Konfirmasi rute Caddy menuju service tersebut dan HTTPS store `/` serta admin `/login` merespons sesuai baseline tanpa 5xx atau redirect keluar staging. Ini pemeriksaan konektivitas, bukan tes fitur. Pulihkan scheduler lama sesuai baseline setelah kedua service valid.

### 5. Pasang dan observasi cron Fase 7

- Setelah migrasi dan admin valid, cocokkan checksum wrapper host dengan file pada SHA target, jalankan `test -x` pada path absolut wrapper sebagai user cron, cek format LF, akses env, dependensi wrapper dan izin tulis log. Jika cek gagal, jangan aktifkan jadwal. Pastikan path stabil sesudah checkout build dibersihkan. Bandingkan secret efektif tanpa menampilkan nilainya.
- Gunakan `deployment/staging/packing-reminders.cron` sebagai template crontab user. Pertahankan entri lain. Periksa scheduler user/sistem agar tepat satu entri staging aktif setiap menit dengan URL `https://dev-admin.adfsport.cloud`, env dan direktori log staging. Jangan pasang jadwal production. Simpan waktu aktivasi WIB dan baca kembali jadwal efektif.
- Endpoint menentukan waktu bisnis **08.00 Asia/Jakarta**, bukan jam host. Sebelum 08.00 dapat terjadi no-op; sesudahnya job bisa menyusul hari itu. Bila mulai besok, tetapkan operator dan waktu aktivasi sebelum 08.00 WIB, lalu verifikasi aktual. Menjadwalkan pekerjaan untuk besok bukan bukti sudah berjalan.
- Amati log pemicu otomatis dalam tiga menit setelah aktivasi dan pemicu pertama pada/setelah 08.00 WIB yang relevan. Catat waktu dan hasil teknis saja. No-op sukses sah; tidak harus ada pesanan/notifikasi. Tanpa log atau ada error autentikasi/HTTP, periksa scheduler, path, secret dan routing; jangan POST manual. Bedakan aplikasi aktif dari cron yang masih menunggu bukti.

## Kriteria penerimaan dan bukti yang harus disimpan

| AC | Syarat lulus | Bukti saat eksekusi | Status awal |
|---|---|---|---|
| R1 | Gate Fase 7 lulus dan sumber lengkap dikunci | Link hasil final, SHA penuh, ref, rentang diff, mode wrapper `100755` di commit dan checkout bersih | Pending |
| R2 | Target terisolasi dan pemulihan siap | Baseline, backup tervalidasi, kompatibilitas rollback, konfigurasi tersanitasi | Pending |
| R3 | Tiga image berasal dari SHA target | Log build, label dan ID per service | Pending |
| R4 | DB sesuai target tanpa reset | Journal sebelum/sesudah, objek schema, ID dan exit migrator atau bukti tidak perlu migrasi | Pending |
| R5 | Store dan admin aktif memakai image hasil build | Per service: ID build = `.Image`, SHA label = target, container ID, health dan rute HTTPS | Pending |
| R6 | Cron terpasang tepat satu dan berjalan otomatis | Checksum, jadwal efektif, waktu aktivasi dan log alami termasuk jendela 08.00 WIB | Pending |
| R7 | Tidak ada perubahan di luar staging | Perbandingan baseline Caddy, volume dan jadwal lain, laporan akhir tanpa secret | Pending |

Contoh penolakan: admin `healthy` tetapi `.Image` masih ID sebelum build → R5 gagal meskipun URL login dapat dibuka. Jangan mengaktifkan cron atau menandai rollout sukses. Catat status `Verified` hanya dengan bukti aktual, selain itu `Pending`.

## Berhenti dan rollback

- Sebelum cutover: jangan ubah runtime bila syarat gagal. Bila sudah maintenance, pulihkan kondisi awal hanya setelah memastikan DB aman.
- Jika hanya cron baru gagal: nonaktifkan entri baru, pertahankan jadwal lain, simpan log dan biarkan R6 Pending. Jangan menghapus hasil harian atau pengingat yang sudah tercatat.
- Jika aplikasi gagal: tahan traffic dan job terkait, nonaktifkan cron baru. Bila schema kompatibel, pulihkan konfigurasi dan kedua image lama dari ID baseline, lalu ulangi pemeriksaan identitas, health, routing dan scheduler terhadap baseline. Jangan rebuild dari branch bergerak.
- Bila migrasi gagal sebagian atau schema tidak kompatibel: tetap maintenance, eskalasi untuk rencana perbaikan atau restore dengan izin terpisah. Restore berisiko menghilangkan penulisan sejak backup; jangan lakukan otomatis. Tidak ada penghapusan volume atau rollback SQL improvisasi.

## Penutupan operasional

Catat selisih rencana dan hasil, bukti R1–R7, keputusan rollback bila ada, serta waktu observasi terakhir di file verifikasi. Perbarui [indeks](../index.md) hanya berdasarkan bukti. Jika ada prosedur baru yang permanen, masukkan ke `docs/deployment-docs/` tanpa menyalin rahasia. Tidak ada perubahan status Fase 7 hanya karena deployment berhasil.
