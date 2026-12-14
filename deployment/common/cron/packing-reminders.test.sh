#!/usr/bin/env bash
#
# packing-reminders.test.sh — uji wrapper cron pengingat pengemasan TANPA
# jaringan nyata: curl di-stub, log di temp dir. Membuktikan wiring HTTP
# (endpoint admin HTTPS + header secret lewat file konfigurasi — secret tidak
# pernah di argv), log OK/FAIL, validasi argumen (termasuk penolakan URL
# non-HTTPS), housekeeping retensi, dan kehadiran baris jadwal pada berkas
# cron staging/production.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

mkdir -p "$TMP_DIR/bin" "$TMP_DIR/log" "$TMP_DIR/log/old"
printf 'CRON_SECRET=test-secret\n' > "$TMP_DIR/env"

# Stub curl: rekam SEMUA argumen, salin isi file --config (untuk membuktikan
# header secret berada di sana, bukan di argv), keluarkan MOCK_BODY, gagal pada
# FAIL_CALL.
cat > "$TMP_DIR/bin/curl" << 'CURL'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$CAPTURE_FILE"
count="$(grep -c '^' "$CAPTURE_FILE" | tr -d ' ')"
conf=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "--config" ]; then conf="$arg"; break; fi
  prev="$arg"
done
if [ -n "$conf" ] && [ -f "$conf" ]; then
  cat "$conf" > "$CAPTURE_CONF"
fi
if [ -n "${FAIL_CALL:-}" ] && [ "$count" = "$FAIL_CALL" ]; then
  printf 'curl: (22) The requested URL returned error: 503\n' >&2
  exit 22
fi
body="${MOCK_BODY:-}"
[ -n "$body" ] || body='{"success":true,"kind":"processed","dayKey":"2026-12-14"}'
printf '%s\n' "$body"
CURL
chmod +x "$TMP_DIR/bin/curl"

run_wrapper() {
  CAPTURE_FILE="$TMP_DIR/capture" CAPTURE_CONF="$TMP_DIR/conf-copy" \
    PATH="$TMP_DIR/bin:$PATH" \
    bash "$SCRIPT_DIR/packing-reminders.sh" "$@"
}

# 1. Wiring: URL endpoint admin HTTPS + header secret via file konfigurasi,
#    TANPA query string, TANPA secret di argv.
: > "$TMP_DIR/capture"
: > "$TMP_DIR/conf-copy"
run_wrapper --url "https://dev-admin.adfsport.cloud/" --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log"
args="$(cat "$TMP_DIR/capture")"
case "$args" in
  *"-X POST --config "*) ;;
  *) printf 'FAIL: --config tidak dipakai: %s\n' "$args" >&2; exit 1 ;;
esac
case "$args" in
  *"https://dev-admin.adfsport.cloud/api/cron/packing-reminders") ;;
  *) printf 'FAIL: URL endpoint admin tidak sesuai: %s\n' "$args" >&2; exit 1 ;;
esac
case "$args" in
  *"?"*) printf 'FAIL: endpoint tidak boleh menerima query string\n' >&2; exit 1 ;;
esac
# Secret tidak boleh muncul di argv (argv terlihat di ps sesi lain).
case "$args" in
  *"test-secret"*) printf 'FAIL: secret terekspos di argv curl\n' >&2; exit 1 ;;
esac
# Header justru berada di file konfigurasi sementara bermode 0600.
grep -q 'X-Cron-Secret: test-secret' "$TMP_DIR/conf-copy" \
  || { printf 'FAIL: header secret tidak berada di file config\n' >&2; exit 1; }
# File konfigurasi dihapus setelah wrapper keluar.
conf_path="$(grep -o -- '--config [^ ]*' "$TMP_DIR/capture" | head -n 1 | cut -d' ' -f2)"
[ -n "$conf_path" ] || { printf 'FAIL: path config tidak terbaca\n' >&2; exit 1; }
if [ -e "$conf_path" ]; then
  printf 'FAIL: file config secret tidak dihapus setelah run\n' >&2; exit 1
fi
grep -q 'OK {"success":true' "$TMP_DIR/log/marketplace-packing-reminders-$(date +%F).log" \
  || { printf 'FAIL: baris OK + body tidak tercatat\n' >&2; exit 1; }
# Secret juga tidak boleh bocor ke file log harian.
if grep -q 'test-secret' "$TMP_DIR/log/marketplace-packing-reminders-$(date +%F).log"; then
  printf 'FAIL: secret terekspos di log\n' >&2; exit 1
fi

# 2. Kegagalan endpoint teramati: log FAIL + exit code curl diteruskan.
: > "$TMP_DIR/capture"
if FAIL_CALL=1 run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log" 2>/dev/null; then
  printf 'FAIL: kegagalan endpoint diterima sebagai sukses\n' >&2; exit 1
fi
grep -q 'FAIL rc=22' "$TMP_DIR/log/marketplace-packing-reminders-$(date +%F).log" \
  || { printf 'FAIL: baris FAIL tidak tercatat\n' >&2; exit 1; }
if grep -q 'test-secret' "$TMP_DIR/log/marketplace-packing-reminders-$(date +%F).log"; then
  printf 'FAIL: secret terekspos di log saat gagal\n' >&2; exit 1
fi

# 3. Secret kosong / env-file tanpa CRON_SECRET ditolak tanpa request.
: > "$TMP_DIR/capture"
if env -u CRON_SECRET run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/missing.env" --log-dir "$TMP_DIR/log" 2>/dev/null; then
  printf 'FAIL: env-file hilang diterima\n' >&2; exit 1
fi
printf 'OTHER=1\n' > "$TMP_DIR/no-secret.env"
if env -u CRON_SECRET run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/no-secret.env" --log-dir "$TMP_DIR/log" 2>/dev/null; then
  printf 'FAIL: CRON_SECRET kosong diterima\n' >&2; exit 1
fi
if [ -s "$TMP_DIR/capture" ]; then
  printf 'FAIL: request terkirim tanpa secret\n' >&2; exit 1
fi

# 4. URL non-HTTPS / argumen tidak dikenal / nilai invalid ditolak tanpa request.
: > "$TMP_DIR/capture"
if run_wrapper --url http://unsafe.example --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log" 2>/dev/null; then
  printf 'FAIL: URL http diterima\n' >&2; exit 1
fi
if run_wrapper --url ftp://unsafe.example --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log" 2>/dev/null; then
  printf 'FAIL: URL ftp diterima\n' >&2; exit 1
fi
[ ! -s "$TMP_DIR/capture" ] || { printf 'FAIL: request terkirim untuk URL ditolak\n' >&2; exit 1; }
if run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log" --bogus 2>/dev/null; then
  printf 'FAIL: argumen tidak dikenal diterima\n' >&2; exit 1
fi
for invalid in 0 -1 text 1.5 ''; do
  if run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log" --retention-days "$invalid" 2>/dev/null; then
    printf 'FAIL: retention-days invalid diterima: %s\n' "$invalid" >&2; exit 1
  fi
done
for invalid_timeout in "" text; do
  if run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log" --timeout "$invalid_timeout" 2>/dev/null; then
    printf 'FAIL: timeout invalid diterima: %s\n' "$invalid_timeout" >&2; exit 1
  fi
done

# 5. Housekeeping retensi: file log lama dihapus, file hari ini tetap.
today_log="$TMP_DIR/log/marketplace-packing-reminders-$(date +%F).log"
touch "$today_log"
old_log="$TMP_DIR/log/marketplace-packing-reminders-2016-01-01.log"
touch -d '10 days ago' "$old_log" 2>/dev/null || touch -t 201601010000 "$old_log"
run_wrapper --url https://dev-admin.adfsport.cloud --env-file "$TMP_DIR/env" --log-dir "$TMP_DIR/log"
[ -f "$today_log" ] || { printf 'FAIL: log hari ini ikut terhapus\n' >&2; exit 1; }
[ ! -f "$old_log" ] || { printf 'FAIL: log lama tidak dihapus\n' >&2; exit 1; }

# 6. Jadwal: berkas cron staging/production memicu tiap menit ke wrapper ini.
for environment in staging production; do
  file="$SCRIPT_DIR/../../$environment/packing-reminders.cron"
  [ -f "$file" ] || { printf 'FAIL: %s tidak ada\n' "$file" >&2; exit 1; }
  grep -Eq '^\* \* \* \* \* .*deployment/common/cron/packing-reminders\.sh ' "$file" \
    || { printf 'FAIL: jadwal tiap menit tidak ditemukan di %s\n' "$file" >&2; exit 1; }
done

printf 'PASS: wiring admin HTTPS endpoint + secret via config file (bukan argv/log), log OK/FAIL, validasi argumen, housekeeping, jadwal staging/production\n'
