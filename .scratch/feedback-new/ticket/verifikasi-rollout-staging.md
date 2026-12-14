# Verifikasi rollout staging

## Rilis final — 14 Desember 2026, 15.14 WIB

Pemilik menyetujui perbaikan, commit, push, build dan retry saat maintenance tanpa rollback. Tidak ada reset, seed, restore, perubahan journal manual atau pemicu manual. Target `bca7a4d005c89e15d96d3650475f4e8faa234235` di `origin/main`. Catatan percobaan pertama di bawah bersifat historis.

| AC | Status | Bukti |
|---|---|---|
| R1 | Verified | [Fase 7](../fase-7/ticket/verifikasi-pengingat-pengemasan.md), rentang `5098255..e237ee4` disetujui, tambahan hanya SQL 0059 dan tes. `git ls-remote` cocok sebelum cutover; mode wrapper `100755`. Git tree `e6d24aa706ae480a4b28683832099246c2397ab4` sama dengan direktori terisolasi `~/releases/bca7a4d-141504/src` sebelum dan sesudah build. |
| R2 | Verified | Baseline di bawah, konfigurasi dan cron terjaga, penulis tetap berhenti, 0 koneksi klien lain. Backup baru `before.dump` 19.188.556 byte lulus `pg_restore -l` dan pembacaan penuh. Bila gagal setelah 0059, tahan traffic dan minta izin restore terpisah. |
| R3 | Verified | Build berurutan, tag `marketplace-staging/<service>:<SHA>-141504`, label revisi ketiganya sama dengan target. Log privat `<service>.log` dan hasil inspect `<service>.id` di direktori rilis. ID di bawah diperiksa ulang sebelum migrasi. |
| R4 | Verified | 59 hash dan timestamp awal cocok. `staging-migrate-bca7a4d-141504` exit 0 pukul 15.11 WIB, 62/62 hash dan timestamp cocok. `order_group`, `goods_target`, dua tabel pengingat tersedia, dua constraint checkout/redemption dan tiga constraint voucher tervalidasi. |
| R5 | Verified | ID image runtime = ID build (tabel berikut), project staging, label SHA cocok, healthy dan 0 restart pukul 15.11.52 dan 15.12.23 WIB. Caddy ke store:3000 dan admin:3001, HTTPS `/` dan `/login` masing-masing 200. |
| R6 | Verified | Wrapper stabil `/home/deploy/staging-cron/packing-reminders-bca7a4d.sh`, executable LF, SHA-256 `7ee0b9c60262ebac6d6a7ec7a44d926f407a6765595ac2a145655f61d67a2449`, secret cocok. Satu entri deploy setiap menit ke `https://dev-admin.adfsport.cloud` sejak 15.12.45 WIB. Tidak ditemukan duplikat di cron sistem, timer atau journal CRON. Pemicu otomatis pasca-08.00, log OK 15.13.02 dan 15.14.01 WIB. |
| R7 | Verified | ID Caddy, mount data/config dan `staging_uploads` sama. `cmp` jadwal lama identik sebelum penambahan satu entri, crontab akhir cocok. Checkout lama tidak ditimpa. |

| Service | ID image build dan runtime (SHA-256) | Container |
|---|---|---|
| store | `6877b2c04e25484408f309002f8893d628dfbbf0c007c8e7893c8f4ba40fcfa1` | `4e1392e4d45be2aa8a793cbe1db12b342e057ec1f47499dcc69ef94fa2390e81` |
| admin | `a926b0dbca3724980f615e107d19e4f59fb7884505dea345bc165a348b78d89e` | `e332210554959f3ca5d30d35a9a08a08b2688dac0c0155cfb7ad8b033fdd9db8` |
| migrate | `e4da6793a90c56504f59bdb89687aa42eaffc7b4323893af3a9a5381e10f2e5e` | `staging-migrate-bca7a4d-141504` |

## Diagnosis dan regresi

Log PostgreSQL 14.01.33 WIB dari pemilik: FK `discount_redemption_attempt_group_fk` belum memiliki pasangan UNIQUE saat dibuat. Regenerasi via `drizzle-kit/api.generateMigration` dari snapshot 0058 dan 0059 mereproduksi 57 perintah identik. Generator mengeluarkan `checkout_attempt_order_group_identity_unique` tepat sebelum FK, tanpa mengubah isi perintah. SHA-256 SQL rilis `baa10fcb00bfe2ad2c35deaf229fd68f8ca352a22a7cef2d365ab8b23c76d869`.

- `npm run verify:unit:slice -- packages/db/src/migrations/staging-data-reset.db.test.ts packages/db/src/migrations/fresh-production-rehearsal.test.ts`: upgrade dari 0058 gagal sebelum perubahan, lalu 14/14 lulus termasuk instalasi kosong dan migrasi ulang no-op.
- `npm run test:unit -- --no-file-parallelism`: percobaan awal ditolak guard DB; setelah memakai DB disposable `marketplace_discounts_test_pack50`, 2.944 lulus, 39 dilewati. Tidak ada perubahan UI.
- Context7: `/websites/orm_drizzle_team` (statement breakpoints), `/vitest-dev/vitest` (toBe). Signature generator dikonfirmasi dari `node_modules/drizzle-kit/api.d.ts`.

## Percobaan pertama — sebelum perbaikan

14 Desember 2026, 13.37 WIB — pemilik meminta eksekusi [rencana](../plan/rollout-staging.md) dan pengiriman ke staging. Pemilik menyetujui seluruh rentang, transfer dan build terisolasi, maintenance setelah gate lulus serta cron setelah layanan sehat. Pemilik menyetujui tetap maintenance bila gagal, tanpa restore otomatis. Pada 14.01.33 WIB migrator gagal. Store, admin dan tiga cron lama tetap berhenti; belum ada izin pemulihan. Caddy tetap berjalan.

| AC | Status | Bukti dan sisa pemeriksaan |
|---|---|---|
| R1 | Verified | [Fase 7 AC1–AC12 Verified](../fase-7/ticket/verifikasi-pengingat-pengemasan.md). Worktree lokal awal bersih, HEAD dan `git ls-remote origin refs/heads/main` = `e237ee41f1b5c10b4999c52d956efc0c5573fe8f`. `git ls-tree` wrapper `100755`; SQL, snapshot 0059–0061, journal dan template terlacak. Baseline berdasarkan tag kedua image dan path override `5098255bd8c9b1fc8f56d303418b928929c4df40` (tanpa label revisi). 15 commit, 442 file, termasuk PPN, checkout multi-cabang, riwayat pesanan dan perubahan runtime di `afd49c1`. Rentang disetujui. Arsip pertama CRLF disisihkan sebelum build. Git tree `c3d87b7b0c26995d84bd60cbb7622108a45c946c` sama sebelum dan sesudah build di `~/releases/e237ee4-141340/src`; ref origin diperiksa ulang sebelum maintenance. |
| R2 | Pending | SSH `remote-server`, user `deploy`, project `staging`, Compose `/home/ops/marketplace/deployment/staging/docker-compose.yml` + `/home/ops/log/marketplace-bootstrap/staging/release-5098255bd8c9b1fc8f56d303418b928929c4df40/compose.build.json`. Checkout HEAD `6c5733833af09635de4a4990e5b1ca4ca5a8f9b5`, 33 entri status, jangan timpa. Disk tersedia 93 GiB, RAM tersedia 6,4 GiB. URL staging, sandbox sesuai sumber lokal, secret cocok, Caddy ke store:3000 dan admin:3001, HTTPS 200 keduanya. Tag rollback `rollback-141340`, salinan konfigurasi dan jadwal privat. Backup `before.dump` 19.188.556 byte lulus `pg_restore -l` dan pembacaan penuh ke `/dev/null`. Belum ada restore. |
| R3 | Verified | Build berurutan sebelum maintenance, tag `<SHA>-141340`, label revisi dan ID dicek ulang. Store `sha256:203dacddaccd1a949a47123f5dacaf2863e9101ceb222340016459722a506e0e`, admin `sha256:af41721d98aa189ec203f0a5be8de59e53bc77dc2e222d89441e812fbb06533b`, migrate `sha256:ed42ed1f2faf7c2cd20dbf1e99760d672a8466edfc9915519c7b2b86bf49db74`. |
| R4 | Pending | DB `qadfstore`: 59 pasangan hash dan timestamp terurut sama dengan Git 0000–0058 (SHA-256 gabungan `24b79439aa82e06d3eb64bcd1bcca134b92e16e8003bc27f4a4eade5973442b0`); `order_group` dan `packing_reminder_run` belum ada. 0059–0061 pending. `5098255:apps/store/src/lib/jubelio-sales-operations.ts:102,188` membutuhkan target konflik dua kolom tanpa predikat untuk attempt; `packages/db/drizzle/0059_reflective_captain_midlands.sql:46,76,79` mengganti index tersebut dengan index parsial dan index tiga kolom. `staging-migrate-e237ee4-141340` memakai ID R3, exit 1 pukul 14.01.33 WIB, log berhenti di `applying migrations...`. Journal tetap identik; SHA-256 schema dump tanpa komentar dan meta-command sebelum/sesudah `fa3f893161a0726e8c29fc7310a9e7fcfa17302601ca430781e3a6a664fbd068`. Tidak ada retry. User deploy tidak bisa membaca log PostgreSQL. |
| R5 | Pending | Kedua aplikasi lama healthy sebelum dihentikan pukul 14.01.17 WIB; belum cutover. |
| R6 | Pending | Crontab deploy 3 baris aktif, tidak ditemukan `packing-reminders`; scheduler lain belum diaudit. |
| R7 | Pending | Caddy tetap aktif, perbandingan akhir dan pemulihan jadwal masih tertunda. |

## Baseline Docker sebelum build

| Service | Container | Image SHA-256 |
|---|---|---|
| admin | `a5f69c8fe59faccffed2e3a3d40603de4c4d2819581a5aae65be6c8091235cdc` | `bcdd8df7cc0385a706d5f7d2d5e571a2c2d3312e92d9b3024e834d72b6313a92` |
| store | `f3e5344e333fe376bdba795a9f1318a9f900c91be953d1d99fb5c67dcdaf6527` | `19226840f4654d8789d7dff3f98fb17a9f19043d1a802ac4ac451db17b54c84f` |
| caddy | `bcec6046fb9cfca611d90872d05a4a1c17a36627c0c911e7d65d5a19c2d67707` | `5f5c8640aae01df9654968d946d8f1a56c497f1dd5c5cda4cf95ab7c14d58648` |
