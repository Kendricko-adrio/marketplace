#!/usr/bin/env bash
#
# packing-reminders.sh — wrapper cron untuk
# POST /api/cron/packing-reminders (aplikasi ADMIN).
#
# Job harian pengingat pengemasan (Fase 7 #6): setiap hari kalender pukul
# 08.00 Asia/Jakarta, job menghitung pesanan delivery yang masih perlu
# dikemas per admin sesuai akses, lalu menyimpan ringkasan pribadi. Endpoint
# idempoten: sebelum 08.00 WIB no-op, setelah hasil harian lengkap no-op, dan
# penyusulan dalam hari yang sama hanya memproses penerima yang belum tuntas.
#
# Dipanggil tiap menit pada deployment yang mengaktifkannya; script ini TIDAK
# memasang cron. Tugas script:
#   1. POST ke endpoint job dengan header `X-Cron-Secret`. Secret dibaca dari
#      env `CRON_SECRET` atau dari file `.env` (`--env-file`) — tidak pernah
#      ditulis di crontab, tidak pernah berada di argv (terlihat di `ps`)
#      ataupun di log: header dikirim lewat file konfigurasi curl sementara
#      bermode 0600 yang dihapus saat keluar. Secret yang sama dengan cron
#      store; container admin mendapat env CRON_SECRET lewat docker-compose.
#   2. Menambahkan satu baris hasil ke file log harian:
#      <log-dir>/marketplace-packing-reminders-YYYY-MM-DD.log
#   3. Housekeeping: menghapus file log harian yang lebih tua dari
#      --retention-days (default 7 hari).
#
# Pemakaian:
#   packing-reminders.sh --url https://dev-admin.adfsport.cloud \
#     --env-file /home/ops/marketplace/deployment/staging/.env \
#     --log-dir /home/ops/log/marketplace-packing-reminders/staging
#
# Konfigurasi via argumen CLI atau env var (argumen menang atas env):
#   --url URL                  | REMINDER_URL            | URL admin HTTPS (wajib)
#   --env-file PATH            | REMINDER_ENV_FILE       | file .env sumber CRON_SECRET
#   --log-dir PATH             | REMINDER_LOG_DIR        | default $HOME/logs/marketplace-packing-reminders
#   --retention-days N         | REMINDER_RETENTION_DAYS | default 7
#   --timeout DETIK            | REMINDER_CURL_TIMEOUT   | default 55 (curl --max-time)
#   (env CRON_SECRET menimpa nilai dari --env-file)
#
# Endpoint TIDAK menerima parameter query (tanggal/jumlah/pengguna/cabang
# selalu ditentukan server). Menghentikan pengiriman: nonaktifkan baris cron
# ini — hasil harian yang sudah tersimpan tidak dihapus oleh job ataupun
# pemicu berikutnya.

set -euo pipefail

PROG="packing-reminders"

usage() {
  sed -n '2,41p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
  printf '%s: %s\n' "$PROG" "$1" >&2
  exit 1
}

# ---------------------------------------------------------------- parsing arg
while [ $# -gt 0 ]; do
  case "$1" in
    --url)
      [ $# -ge 2 ] || die "--url butuh nilai"
      REMINDER_URL="$2"; shift 2 ;;
    --env-file)
      [ $# -ge 2 ] || die "--env-file butuh nilai"
      REMINDER_ENV_FILE="$2"; shift 2 ;;
    --log-dir)
      [ $# -ge 2 ] || die "--log-dir butuh nilai"
      REMINDER_LOG_DIR="$2"; shift 2 ;;
    --retention-days)
      [ $# -ge 2 ] || die "--retention-days butuh nilai"
      REMINDER_RETENTION_DAYS="$2"; shift 2 ;;
    --timeout)
      [ $# -ge 2 ] || die "--timeout butuh nilai"
      REMINDER_CURL_TIMEOUT="$2"; shift 2 ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "argumen tidak dikenal: $1 (lihat --help)" ;;
  esac
done

# ------------------------------------------------------------------- default
REMINDER_URL="${REMINDER_URL:-}"
REMINDER_ENV_FILE="${REMINDER_ENV_FILE:-}"
REMINDER_LOG_DIR="${REMINDER_LOG_DIR:-${HOME}/logs/marketplace-packing-reminders}"
# Default hanya saat UNSET (tanda "-", tanpa colon): nilai kosong dari
# --retention-days / --timeout harus sampai ke validasi dan ditolak, bukan
# diam-diam menjadi default.
REMINDER_RETENTION_DAYS="${REMINDER_RETENTION_DAYS-7}"
REMINDER_CURL_TIMEOUT="${REMINDER_CURL_TIMEOUT-55}"
REMINDER_LOG_PREFIX="${REMINDER_LOG_PREFIX:-marketplace-packing-reminders}"

# ------------------------------------------------------------------ env .env
# Baca nilai satu variabel dari file .env (dukung kutip ganda/tunggal, CRLF).
read_env_value() {
  local key="$1" file="$2" line value
  [ -f "$file" ] || return 1
  line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n 1)" || return 1
  value="${line#*=}"
  value="${value%$'\r'}"
  if [ "${#value}" -ge 2 ]; then
    case "$value" in
      '"'*'"') value="${value:1:${#value}-2}" ;;
      "'"*"'") value="${value:1:${#value}-2}" ;;
    esac
  fi
  printf '%s' "$value"
}

# --------------------------------------------------------------- validasi
case "$REMINDER_URL" in
  https://*) ;;
  http://*) die "URL admin harus HTTPS: gunakan https://dev-admin.adfsport.cloud" ;;
  *) die "URL admin wajib HTTPS diisi (--url / REMINDER_URL), contoh: https://dev-admin.adfsport.cloud" ;;
esac

case "$REMINDER_RETENTION_DAYS" in
  ''|*[!0-9]*) die "--retention-days harus angka bulat positif (dapat: '$REMINDER_RETENTION_DAYS')" ;;
esac
[ "$REMINDER_RETENTION_DAYS" -ge 1 ] || die "--retention-days minimal 1"

case "$REMINDER_CURL_TIMEOUT" in
  ''|*[!0-9]*) die "--timeout harus angka detik (dapat: '$REMINDER_CURL_TIMEOUT')" ;;
esac

secret="${CRON_SECRET:-}"
if [ -z "$secret" ] && [ -n "$REMINDER_ENV_FILE" ]; then
  secret="$(read_env_value CRON_SECRET "$REMINDER_ENV_FILE")" \
    || die "CRON_SECRET tidak ditemukan di $REMINDER_ENV_FILE"
fi
[ -n "$secret" ] || die "CRON_SECRET kosong: set env CRON_SECRET atau --env-file yang berisi CRON_SECRET"

# ------------------------------------------------- folder log + file harian
mkdir -p "$REMINDER_LOG_DIR" || die "tidak bisa membuat folder log: $REMINDER_LOG_DIR"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" >> "$LOG_FILE"
}

LOG_FILE="${REMINDER_LOG_DIR}/${REMINDER_LOG_PREFIX}-$(date +%F).log"

# ------------------------------------------------------------- panggil endpoint
# --url adalah base URL aplikasi admin; normalisasi trailing slash agar
# bentuk dengan/tanpa slash menghasilkan URL yang sama.
endpoint_url="${REMINDER_URL%/}/api/cron/packing-reminders"

# --max-time menjaga agar satu run tidak menumpuk dengan run cron berikutnya.
# Endpoint idempoten (klaim harian + hasil bersyarat), retry aman.
#
# Secret TIDAK ditempatkan di argv curl (argv terlihat pada `ps` sesi lain)
# dan tidak pernah ditulis ke log: header dikirim lewat file konfigurasi
# curl sementara (0600). err_file hanya memuat stderr curl yang tidak
# pernah memuat nilai header.
err_file="$(mktemp)"
conf_file="$(mktemp)"
trap 'rm -f "$err_file" "$conf_file"' EXIT
chmod 600 "$conf_file"
printf 'header = "X-Cron-Secret: %s"\n' "$secret" > "$conf_file"
rc=0
body="$(curl -fsS --max-time "$REMINDER_CURL_TIMEOUT" \
  -X POST --config "$conf_file" "$endpoint_url" 2>"$err_file")" || rc=$?

if [ "$rc" -eq 0 ]; then
  log "OK ${body}"
else
  # Contoh isi err_file: "curl: (22) The requested URL returned error: 503"
  log "FAIL rc=${rc} $(tr '\n' ' ' < "$err_file")"
fi

# --------------------------------------------------------------- housekeeping
# File log harian terakhir ditulis mendekati akhir hari, jadi -mtime +6
# (untuk retensi 7) menyimpan tepat 7 hari kalender terakhir.
deleted="$(find "$REMINDER_LOG_DIR" -maxdepth 1 -type f \
  -name "${REMINDER_LOG_PREFIX}-*.log" \
  -mtime +"$((REMINDER_RETENTION_DAYS - 1))" -print -delete | wc -l)"
deleted="${deleted//[[:space:]]/}"
if [ "$deleted" -gt 0 ]; then
  log "housekeeping: hapus ${deleted} file log lama (retensi ${REMINDER_RETENTION_DAYS} hari)"
fi

exit "$rc"
