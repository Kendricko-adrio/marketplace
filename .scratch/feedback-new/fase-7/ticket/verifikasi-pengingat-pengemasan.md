# Verifikasi Fase 7 — Pengingat Pengemasan (#6)

[Spec dan AC](../plan/pengingat-pengemasan.md) · [Riset dan keputusan](../research/pengingat-pesanan-belum-diproses.md) · [Index fase](../../index.md)

**Bukti penutupan implementasi.** AC1–AC12 terverifikasi pada database uji disposable. Rollout staging/production dan aktivasi cron tetap di luar verifikasi ini.

Tanggal bukti: **2026-12-14**. Pencatat bukti adalah sesi implementasi (orchestrator); dokumen ini merangkum bukti tersebut per AC dan menghubungkan docs permanen yang sudah diperbarui.

## Ringkasan implementasi

Jalur end-to-end: `POST /api/cron/packing-reminders` (pemicu mesin tiap menit, jendela 08.00 WIB) → klaim harian atomik + daftar penerima beku (`packing_reminder_run`) → agregat `countPackingOrdersByBranch` per penerima (transaksi repeatable read, re-check izin + pergantian hari sebelum commit) → hasil pribadi atomik per `(kind, day_key, admin_id)` (`packing_reminder_recipient`) → feed campuran lonceng/halaman Notifikasi (`packing_reminder` union `NotificationListItem`) → klik membuka `/admin/orders?tab=delivery&queue=actionable&stage=Siapkan%20barang&reminder=packing` dengan batas eksklusif 00.00 WIB **tanggal klik**.

File utama (path relatif root):

- Schema + migration: `packages/db/src/schema/packing-reminders.ts`, `packages/db/src/schema/index.ts`, `packages/db/src/seed.ts`, `packages/db/drizzle/0061_secret_thunderbolt.sql`.
- Domain + job: `apps/admin/src/features/packing-reminders/{packing-window,packing-reminder-access,run-packing-reminders-service,packing-reminders-repository}.ts`.
- Feed pribadi: `apps/admin/src/features/packing-reminders/{personal-reminder-feed-repository,packing-reminder-feed-types}.ts`; integrasi `apps/admin/src/lib/notifications.ts`, route notifikasi list/poll/aksi, `apps/admin/src/components/{NotificationBell,PackingReminderContent}.tsx`, `apps/admin/src/app/admin/notifications/page.tsx`.
- Filter daftar/export: `apps/admin/src/features/orders/{count-packing-orders-repository,order-list-filters,order-export-repository,order-export-client}.ts`, `apps/admin/src/lib/delivery-work-list.ts`, `apps/admin/src/app/api/admin/orders/route.ts`, `apps/admin/src/app/admin/orders/page.tsx`.
- Cron: `apps/admin/src/app/api/cron/packing-reminders/route.ts`, `deployment/common/cron/packing-reminders.sh`, `deployment/common/cron/packing-reminders.test.sh`, `deployment/staging/packing-reminders.cron`, `deployment/production/packing-reminders.cron`.

## Bukti gate final (2026-12-14)

| Gate | Perintah | Hasil |
|---|---|---|
| Typecheck admin | `npm run verify:types:admin` | Lulus |
| Wrapper cron | `bash deployment/common/cron/packing-reminders.test.sh` | PASS (tanpa jaringan nyata) |
| Unit final (serial) | `npm run test:unit -- --no-file-parallelism` | **2944 lulus, 39 dilewati, 0 gagal**; 256 file lulus, 4 dilewati; pada PostgreSQL disposable `marketplace_discounts_test_pack50` hasil `db:push` + seed demo |

Catatan jalur ke gate final:

- Eksekusi paralel awal unit bentrok pada **shared gate diskon/RBAC** dan **fixture AWB** (bentrok antar-file, bukan kegagalan logika fase 7). Fixture AWB diperbaiki; pasangan spek terdampak di-rerun **12/12 lulus**.
- Gate final dijalankan serial (`--no-file-parallelism`) atas DB disposable — bukan DB development user.

## Bukti per AC

| AC | Perilaku | Bukti | Status |
|---|---|---|---|
| AC1 | Tidak berjalan sebelum 08.00 WIB; tepat 08.00 tanpa browser; batas 23.59 kemarin masuk / 00.00 hari ini tidak | `packing-window.test.ts` (jam terkontrol 07.59/08.00, offset tetap +07:00 tanpa DST, timezone host berbeda) + job DB uji (`packing-reminders.db.test.ts`) dengan `getPackingWindow` satu waktu acuan | **Verified** (non-E2E) |
| AC2 | Hanya delivery actionable tahap Siapkan barang; semua pengecualian (pickup, blokir, booking, dst.) ditolak | `count-packing-orders-repository` memakai `evaluateDeliveryWorkRow` + `matchesDeliveryWorkStageAndQueue` yang sama dengan daftar kerja; fixture positif/negatif dibandingkan daftar pada `packing-reminders.db.test.ts` | **Verified** (non-E2E) |
| AC3 | Qty/banyak item/join tidak menggandakan; 2 cabang satu checkout → 2/1/1; 21 pekerjaan → hitungan 21 + dua halaman | Integrasi DB (`packing-reminders.db.test.ts`) + paritas daftar/penghitung pada fixture >20 order; dedup per order ID dalam satu snapshot repeatable read | **Verified** (non-E2E) |
| AC4 | Satu pesan pribadi per admin bila positif; nol tanpa pesan/badge/retry baru; tersisa diingatkan esok hari | Dua hari jam terkontrol + dua akun pada DB uji; hasil nol tetap disimpan (bukti idempotensi) tetapi tidak pernah muncul di feed (`personal-reminder-feed.db.test.ts`) | **Verified** (non-E2E) |
| AC5 | Retry paralel / resp hilang / gagal sebagian / hapus / pemulihan 10.12 → maksimal satu pesan per admin per hari; tanpa susulan lintas hari | Klaim `day_key` UNIQUE + pembaruan bersyarat `status='pending'` (dua worker aman); `packing-reminders.db.test.ts` mensimulasikan `throw` **setelah sebagian write, sebelum commit** batch kedua → rollback bersih, lalu pemulihan pukul 10.12 WIB hanya memproses penerima `pending` tanpa menyentuh hasil awal; re-check pergantian hari sebelum commit (`day_changed`); uji wrapper cron PASS | **Verified** (non-E2E) |
| AC6 | Scope HQ/cabang dan hak list/badge/poll/klik/mutasi dicek server; akses menyempit tidak membocorkan jumlah asal | `packing-reminder-access.test.ts` (irisan `orders:view` + `notifications:view`, Home Branch hilang fail closed) + tes route feed langsung termasuk grant dicabut; feed/badge/poll memvalidasi ulang Current Policy saat respons | **Verified** (non-E2E) |
| AC7 | Baca/hapus/massal hanya memengaruhi akun sendiri; notifikasi order biasa tak berubah | `notifications.spec.ts`: dua sesi admin nyata + cek baris DB setelah tandai semua dan hapus. `personal-reminder-feed.db.test.ts`: tandai/baca/hapus tunggal dan massal untuk dua admin satu cabang dan regresi notifikasi order. | **Verified** |
| AC8 | Login terlambat/reconnect/feed campuran timestamp sama tanpa hilang/dua kali; badge satu untuk lima pesanan | `order-notifications-mock.spec.ts`: putuskan jaringan browser, simpan pengingat dan notifikasi order dengan timestamp DB identik, sambung ulang; sesi baru menerima snapshot, tanpa duplikasi, dan badge 2 mewakili dua pesan, bukan enam pesanan. `personal-reminder-feed.db.test.ts` membuktikan pagination stabil untuk >20 entri bertimestamp sama; `poll/route.test.ts` membuktikan watermark dan catch-up. | **Verified** |
| AC9 | Angka pesan tetap, daftar aktual berubah; klik pesan lama memakai batas tanggal klik WIB | `order-export-mock.spec.ts`: dari lonceng, klik pengingat lama dengan angka 5; backend nyata menampilkan pesanan kemarin yang dibuat setelah cutoff pesan, mengecualikan pesanan tepat 00.00 WIB hari ini, lalu memperbarui daftar 2 → 1 setelah pesanan dikemas; angka pesan tetap 5. `orders/route.test.ts` memverifikasi cutoff dengan jam request tetap; tujuan riwayat dan state kosong juga dicek di browser. | **Verified** |
| AC10 | Filter bertahan saat navigasi, dapat dilepas, tidak memperluas scope/export | `order-export-mock.spec.ts`: detail → kembali → refresh mempertahankan filter dan pencarian; melepas pengingat mengembalikan daftar biasa; request export tetap terikat filter. `orders/route.test.ts`, `export/route.test.ts`, dan `order-export-repository.db.test.ts`: validasi, scope, batas WIB, izin export dan kolom Excel tetap sesuai kontrak. | **Verified** |
| AC11 | Copy, jam WIB, loading, retry, empty, mobile, fokus, keyboard sesuai blueprint | Review Chromium aktual 360/768/1280 px; regresi responsif di `order-notifications-mock.spec.ts` dan state daftar di `order-export-mock.spec.ts` | **Verified** — lihat verifikasi lanjutan |
| AC12 | Endpoint menolak pemicu tak sah, melaporkan kegagalan tanpa rahasia, konfigurasi staging/production terdokumentasi tanpa aktivasi remote otomatis | Tes route (401/400/503, proyeksi error statis tanpa nilai catch); `packing-reminders.test.sh` PASS; konfigurasi `deployment/{staging,production}/packing-reminders.cron` + runbook di `docs/deployment-docs/README.md`; **tidak ada** sinkronisasi/aktivasi remote oleh agent | **Verified** (non-E2E) |

## Verifikasi lanjutan browser dan responsif (2026-12-14)

- `npm run test:e2e -- e2e/admin/notifications.spec.ts --project=admin --workers=1 --reporter=line`: **7 lulus**, termasuk dua sesi admin.
- `npm run verify:batch:e2e -- e2e/admin/order-notifications-mock.spec.ts e2e/admin/order-export-mock.spec.ts`: **17 lulus**.
- `npm run verify:types:admin` dan `git diff --check`: **lulus**.
- Review Chromium sebagai HQ pada DB disposable: di 360/768 px isi ringkasan, jam WIB, dan **Lihat pesanan** terbaca tanpa geser horizontal. Di 768 px judul dan semua aksi header utuh; di 1280 px jam dan aksi kembali ke kolom desktop. Perbandingan dengan halaman Pesanan dan baris notifikasi biasa menunjukkan pola tabel dan header lama tetap dipakai. Artefak lokal: [`playwright/mcp/packing-visual-fixed/`](../../../../playwright/mcp/packing-visual-fixed/).
- `Escape` mengembalikan fokus ke lonceng pada ketiga lebar. `Enter` pada tautan riwayat mobile membuka daftar terfilter; hapus tidak memicu navigasi. Loading, error, retry dan empty diperiksa pada review visual awal dan diuji ulang lewat spec mock daftar.
- Run akhir setelah perbaikan fixture: unit serial **2.944 lulus, 39 dilewati, 0 gagal**; E2E standar **7 lulus**, mock **17 lulus**. Database dev tidak digunakan oleh runner.

## Ukuran operasional (focus run, bukan benchmark produksi)

Volume representatif pada DB disposable: **44 pekerjaan, 9 penerima, 27 statement SQL, 28 ms, heap delta 2.90 MB**. Pemicu ulang setelah hari lengkap → **6× no-op tanpa memindai ulang order** (klaim harian sudah `completed`). Angka ini mengonfirmasi batas batch 200 penerima/pass dan jalur no-op, bukan benchmark produksi (volume cabang/HQ riil dapat berbeda).

## Context7 checkpoint

Dicatat per slice implementasi (lookup dijalankan sesi implementasi; docs worker tidak menjalankan MCP):

- `/drizzle-team/drizzle-orm-docs` — `db.transaction` `isolationLevel`, `onConflictDoNothing` (klaim harian & idempotensi hasil), `drizzle-kit generate`.
- `/vercel/next.js` — `NextResponse.json` (respons route cron/admin).
- `/vitest-dev/vitest` — `vi.useFakeTimers` (jam terkontrol AC1/AC4/AC5).
- `/reactjs/react.dev` — `useEffect` cleanup (provider/bell reconnect).
- `/microsoft/playwright` — `page.route` (mock spec feed/list).

## Rollout, risiko, dan runbook

- **DB development user TIDAK disinkronkan.** Migration `0061` belum diterapkan ke DB dev. **Peringatan:** menjalankan aplikasi admin baru sebelum schema tersedia akan menggagalkan feed notifikasi (error 500) sampai `db:push` dijalankan — urutan rollout: schema → pembaca/penulis kompatibel → uji → aktifkan cron terpisah setelah izin.
- **Cron belum diaktifkan di environment manapun**; berkas `deployment/{staging,production}/packing-reminders.cron` hanya contoh konfigurasi. Sinkronisasi DB remote, akses remote dan aktivasi cron memerlukan izin tersendiri.
- **Runbook** (pemasangan wrapper, prasyarat migration + `CRON_SECRET`, **retry aman** idempoten per hari WIB, **stop** dengan komentar baris cron tanpa menghapus hasil historis, monitoring log): `docs/deployment-docs/README.md` bagian *Pengingat pengemasan*.
- Seeder sudah menyertakan baris contoh inert sehingga `db:reset && db:seed` menghasilkan DB yang bisa diuji.

## Checklist penutupan spec

- [x] AC1–AC12 memiliki bukti terverifikasi, termasuk isolasi antaradmin, batas WIB dan review UI aktual.
- [x] Perbarui `docs/features/notifications.md`, `docs/features/admin-delivery-workflow.md`, `docs/api-reference.md`, `docs/deployment-docs/README.md` dan `docs/README.md` sesuai perubahan. — 2026-12-14: kelima docs diperbarui (pengingat pengemasan, feed campuran, `reminder=packing`, endpoint cron, runbook).
- [x] Simpan spec serta bukti verifikasi dan perbarui `../../index.md` dengan tanggal serta hasil akhir implementasi.
