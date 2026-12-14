# Deployment Docs — Marketplace

Dokumentasi operasional untuk men-deploy aplikasi marketplace (store + admin)
ke VPS menggunakan Docker. PostgreSQL berjalan **bare-metal di VPS** (tanpa
Docker), Caddy sebagai reverse proxy dengan auto-HTTPS.

Dokumentasi ini dipecah menjadi banyak file kecil (satu topik per file) supaya
mudah dicari. Mulai dari sini, lalu ikuti urutan di bawah.

Shipment quote credentials and operational prerequisites: [shipment-readiness.md](shipment-readiness.md). Mock verification does not authorize deployment or live provider requests.

## Struktur folder `deployment/`

```
deployment/
├── common/                      # file yang SAMA untuk staging & production
│   ├── store/Dockerfile         # image storefront
│   ├── admin/Dockerfile         # image admin
│   └── migrate/Dockerfile       # image one-shot migration (seed eksplisit)
├── staging/                     # config KHUSUS staging
│   ├── docker-compose.yml
│   ├── caddy/Caddyfile          # domain dev-store / dev-admin
│   └── .env.example             # template env staging (di-commit)
├── production/                  # config KHUSUS production
│   ├── docker-compose.yml
│   ├── caddy/Caddyfile          # domain store / admin
│   └── .env.example             # template env production (di-commit)
└── .gitignore                   # ignore .env asli + caddy state
```

- **`common/`** — Dockerfile yang identik untuk kedua environment. Kalau ada
  perubahan cara build (bukan config), edit di sini.
- **`staging/`** & **`production/`** — config yang pasti berbeda: domain,
  `NEXT_PUBLIC_*`, Midtrans sandbox vs live, Caddyfile, dan `.env`.
- File `.env` asli (hasil `cp .env.example .env`) **JANGAN di-commit**.

## Daftar isi (urutan baca)

| # | File | Isi |
|---|------|-----|
| 1 | [architecture.md](architecture.md) | Arsitektur, komponen, alur request |
| 2 | [server-setup.md](server-setup.md) | Prasyarat VPS + firewall |
| 3 | [server-hardening.md](server-hardening.md) | Hardening VPS (user ops, SSH, fail2ban) |
| 4 | [postgresql.md](postgresql.md) | Setup PostgreSQL bare-metal + dua database |
| 5 | [dns.md](dns.md) | Konfigurasi DNS (A record) |
| 6 | [google-oauth.md](google-oauth.md) | Google OAuth client + redirect URI |
| 7 | [midtrans.md](midtrans.md) | Midtrans sandbox & production |
| 8 | [deploy.md](deploy.md) | Deploy aplikasi (clone, env, build, migrate; seed disposable opsional) |
| 9 | [verification.md](verification.md) | Verifikasi deployment |
| 10 | [operations.md](operations.md) | Operasional sehari-hari (redeploy, backup, stop) |
| 11 | [cron-sweep.md](cron-sweep.md) | Sweep reservasi stok (cron) |
| 12 | [jubelio-sync.md](jubelio-sync.md) | Sync Jubelio (import, webhook, stock-only cron + rollout checks) |
| 13 | [letsencrypt.md](letsencrypt.md) | Rate-limit Let's Encrypt |
| 14 | [troubleshooting.md](troubleshooting.md) | Troubleshooting |
| 15 | [environments.md](environments.md) | Memisahkan staging & production |
| 16 | [reference.md](reference.md) | Cheat-sheet command, port, domain |
| 18 | [stock-adjustment-rollout.md](stock-adjustment-rollout.md) | Production preflight, operator canary, monitoring, and kill-switch recovery |
| 19 | [logging.md](logging.md) | Log container di journald dengan retensi host 7 hari |
| 20 | [rbac-rollout.md](rbac-rollout.md) | RBAC cutover maintenance window: verified backup/restore, paired code+schema migration, Owner bootstrap, smoke tests, monitoring, paired rollback |
| 21 | [rbac-owner-bootstrap.md](rbac-owner-bootstrap.md) | One-time System Owner bootstrap CLI (RBAC) |
| 22 | [discounts-cutover.md](discounts-cutover.md) | Cutover/rollout/rollback diskon: gate `discounts.contractVersion`, trusted IP + batas request proxy, UAT staging dan forward-fix |
| 23 | [order-communications.md](order-communications.md) | Cron komunikasi order (proyeksi fakta + antrean email/retry) |
| 24 | [first-production-deployment.md](first-production-deployment.md) | Bootstrap production pertama: preflight → migrate → seed referensi → Owner → full import Jubelio → verifier, recovery dan gate go-live |

## Pengingat pengemasan (cron harian 08.00 WIB — Fase 7 #6)

Runbook operasional untuk pengingat pengemasan harian admin. Fitur ini sudah diimplementasikan, tetapi **belum diaktifkan di environment manapun** — pemasangan cron, sinkronisasi DB remote dan akses server memerlukan izin tersendiri.

**Prasyarat (urutan wajib):**

1. Migration `0061_secret_thunderbolt.sql` (tabel `packing_reminder_run` + `packing_reminder_recipient`) **harus diterapkan sebelum** versi aplikasi admin yang membaca feed notifikasi di-deploy — sebaliknya halaman notifikasi/lonceng admin akan mengalami error 500 pada feed sampai schema tersedia.
2. `CRON_SECRET` terisi di env admin (sudah ada di `.env.example`, `deployment/staging/.env.example` dan `deployment/production/.env.example`) dengan nilai yang sama untuk wrapper cron dan container admin.

**Pemasangan:**

- Wrapper: `deployment/common/cron/packing-reminders.sh` — dipanggil tiap menit; job sendiri yang menentukan jendela 08.00 WIB. Contoh jadwal siap pakai: `deployment/staging/packing-reminders.cron` dan `deployment/production/packing-reminders.cron` (berkas contoh — tidak ada pemasangan otomatis).
- Pemakaian: `packing-reminders.sh --url https://<admin-host> --env-file <env admin> --log-dir <dir log>`. Secret dibaca dari env/`.env`, tidak pernah berada di argv/crontab/log (header dikirim lewat file konfigurasi curl sementara bermode 0600 yang dihapus saat keluar).
- Wrapper menulis satu baris hasil per pemanggilan ke `<log-dir>/marketplace-packing-reminders-YYYY-MM-DD.log` dan membersihkan log lebih tua dari `--retention-days` (default 7).

**Retry aman (idempoten):**

- Sebelum 08.00 WIB → job no-op. Setelah hasil harian lengkap → no-op **tanpa memindai ulang order**. Endpoint `POST /api/cron/packing-reminders` aman dipanggil berulang kapan pun: kegagalan/timeout/resp hilang hanya menyisakan penerima `pending`, dan pemicu berikutnya dalam hari WIB yang sama hanya melanjutkan sisa batch (batas 200 penerima per pass) tanpa mengirim ulang ringkasan yang sudah berhasil dan tanpa me-reset status baca/hapus admin.
- Tidak ada susulan untuk tanggal yang sudah lewat — bila pemulihan terjadi besok, job menunggu jendela 08.00 WIB hari baru.
- Respons non-200 (401/503) atau baris log `success: false` = tanda gagal; koreksi penyebab (env/DB) lalu biarkan pemicu menit berikutnya menyusul sendiri.

**Menghentikan pengiriman:** komentari/nonaktifkan baris cron saja. Hasil harian yang sudah tersimpan **tidak dihapus** oleh job ataupun pemicu berikutnya, notifikasi order biasa tidak terpengaruh, dan feed tidak mengirim ulang hari-hari yang sudah lengkap. Tidak perlu mengubah DB untuk berhenti.

**Monitoring:** log aplikasi `packing-reminders-run` (info hasil per pass: jumlah penerima, positif, nol, dilewati, durasi, tanggal bisnis) dan `packing-reminders-cron` (error tanpa rahasia). Uji wrapper tanpa jaringan nyata: `bash deployment/common/cron/packing-reminders.test.sh`.

## Cutover staging fase 2

Untuk upgrade staging lama ke tenant sandbox dengan data baru, ikuti
[deployment staging fase 2](staging-phase-2-deployment.md). Quick start di bawah
bukan prosedur cutover: jangan menyalakan aplikasi sebelum migration/config siap,
dan jangan memakai seed demo atau credentials Jubelio server lama.

## Quick start (staging)

```bash
# 1. SSH ke VPS sebagai operational user
ssh ops@IP_VPS

# 2. Clone repo
cd ~ && git clone <url-repo-anda> marketplace && cd marketplace

# 3. Siapkan env staging
cd deployment/staging
cp .env.example .env
nano .env          # isi semua secret

# 4. Build + start
docker compose -p staging --env-file .env up -d --build

# 5. Migration + seed (staging boleh seed)
docker compose -p staging --env-file .env --profile tools run --rm migrate
```

> **Konvensi command:** semua perintah `docker compose` dijalankan **dari dalam
> folder env** (`deployment/staging` atau `deployment/production`) dengan flag
> `-p staging` / `-p production` dan `--env-file .env`. Lihat
> [reference.md](reference.md) untuk cheat-sheet lengkap.

## Staging vs Production

Saat ini project masih di **tahap staging**. Struktur production sudah disiapkan
termasuk service one-shot `bootstrap` (profile `tools`). **First production
deployment tidak boleh memakai `up -d --build` penuh atau seed demo**; ikuti
[first-production-deployment.md](first-production-deployment.md) dari database
baru sampai gate go-live.

| Aspek | Staging | Production |
|-------|---------|------------|
| Domain | `dev-store` / `dev-admin` | `store` / `admin` |
| Midtrans | Sandbox (`IS_PRODUCTION=false`) | Live (`true`) |
| Seed | Jalankan eksplisit hanya untuk data disposable | **Diblokir oleh seeder**; gunakan `bootstrap seed` (referensi non-destruktif) |
| Bootstrap | migration + seed demo opsional | preflight → migrate → seed referensi → Owner → full import → verify |
| DB | `qadfstore` (user `qmarketplace`) | `qadfstore_production` — belum dibuat |

Lihat [environments.md](environments.md) untuk detail pemisahan environment.
