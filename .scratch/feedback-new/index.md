# Feedback terbaru Alex

Fase 1 mengumpulkan pertanyaan yang cukup dijawab dengan informasi. Fase 2–7 hanya memuat permintaan perubahan tampilan, perilaku, atau data, diurutkan dari yang paling mudah hingga paling kompleks. Jika pengecekan menunjukkan perilaku yang diminta sudah tersedia, pindahkan jawabannya ke Fase 1 tanpa membuat tiket perubahan. Nomor feedback mengacu pada daftar asli Alex. Ini adalah daftar tindak lanjut, bukan persetujuan implementasi.

| Fase | Fokus | Feedback | Status spec |
|---|---|---|---|
| [Fase 1](fase-1/README.md) | Informasi batas import Excel | #12 | Tidak perlu spec implementasi |
| [Fase 2](fase-2/README.md) | Grid katalog dan hasil pencarian | #9 | [Done](fase-2/plan/grid-katalog-dan-pencarian.md) — 2026-12-12 · [AC1–AC12 Verified](fase-2/plan/grid-katalog-dan-pencarian.md#bukti-review--12-desember-2026), E2E katalog 19/19 dan mock 8/8 |
| [Fase 3](fase-3/README.md) | Pemilihan cabang dan ketersediaan size | #1, #10 | [Done](fase-3/plan/pemilihan-cabang-dan-size.md) — 2026-12-12 · [AC1–AC8 Verified](fase-3/ticket/verifikasi-cabang-dan-size.md), unit 2.649 lulus / 39 dilewati, mock 20/20, regresi 23/23. |
| [Fase 4](fase-4/README.md) · [Riset gender Jubelio](fase-4/research/gender-produk-jubelio.md) | Navigasi dan filter produk | #3, #4 | [Done](fase-4/plan/menu-dan-filter-produk.md) — 2026-12-13 · [AC1–AC9 Verified](fase-4/plan/menu-dan-filter-produk.md#bukti-integrasi-2026-12-13), unit serial 2.662 lulus / 39 dilewati, E2E katalog 19/19 dan 23/23. Sisa 2 kegagalan store di luar katalog (harga coret keranjang dan duplikasi DOM `provisional-stock`) dilacak di [`.scratch/test-fail`](../test-fail/index.md), bukan scope filter. |
| [Fase 5](fase-5/README.md) | Excel data mentah pesanan HQ | #7 | [Riset dan klarifikasi](fase-5/research/export-dan-monitoring-pesanan.md) — [5A Done (administratif implementasi)](fase-5/plan/export-excel-pesanan-hq.md) — 2026-12-13 sesuai keputusan user · [bukti verifikasi](fase-5/ticket/verifikasi-export-pesanan.md): AC2–AC9 & AC12 Verified (typecheck store/admin lulus, unit final 2.773 lulus / 39 skip, mock E2E 16/16 termasuk download nyata grup/parsial & snapshot); AC1 (siklus grant/revoke end-to-end), AC10 (cek aplikasi spreadsheet), AC11 (peak RAM/CPU volume), dan review drift migrasi `0059` masih Pending. Sisa regresi E2E standar dilacak di [`.scratch/test-fail-2`](../test-fail-2/index.md). Pengingat #6 dipindahkan ke Fase 7. |
| [Fase 6](fase-6/README.md) | Target voucher berdasarkan brand atau produk | #8 | [Done](fase-6/plan/target-voucher-brand-dan-produk.md) — 2026-12-13 · [AC1–AC12 Verified](fase-6/ticket/verifikasi.md), typecheck admin & store lulus, unit+DB `2.830` lulus / `39` skip (`244` file lulus, `4` skip), mock E2E `33/33`, non-mock `target-voucher.spec.ts` `4/4` (provider lokal, DB disposable `marketplace_discounts_test_f6_t4x`), dan review manual UX 9 screenshot (`360×800`, `768×1024`, `1280×800`). DB development lokal belum diubah; rollout terpisah (schema → semua reader → publish). |
| [Fase 7](fase-7/README.md) | Pengingat Pengemasan | #6 | [Done](fase-7/plan/pengingat-pengemasan.md) — 2026-12-14 · [AC1–AC12 Verified](fase-7/ticket/verifikasi-pengingat-pengemasan.md): typecheck admin dan wrapper cron lulus; unit serial 2.944 lulus / 39 dilewati; E2E standar 7/7, mock 17/17; review Chromium 360/768/1280 px. DB dev/remote tidak diubah; rollout dan aktivasi cron terpisah. |

## Rilis lintas fase

| Plan | Status | Persetujuan dan batas eksekusi |
|---|---|---|
| [Spec dan rencana rollout staging](plan/rollout-staging.md) | Draft | 2026-12-14 — gate Fase 7 lulus (`172839c`) · cron staging tetap termasuk rollout. Verifikasi mode wrapper `100755` pada commit target dan izin eksekusi di host sebelum aktivasi. Menunggu persetujuan dokumen lengkap; belum ada eksekusi atau bukti server. |

## Keputusan di luar pekerjaan aktif

- #5 Diabaikan sesuai arahan pengguna karena [filter kategori](../../apps/store/src/features/products/list-storefront-categories.ts) sudah mensyaratkan [stok yang bisa dijual](../../apps/store/src/lib/storefront-stock.ts) di setidaknya satu cabang aktif yang terhubung ke Jubelio. Dasar: pemeriksaan kode, bukan UAT.
- #11 Diabaikan atas arahan pengguna. Tidak ada pengisian alamat maupun pengujian ongkir.
- #2 Ditunda atas arahan pengguna. Keterangan dan validasi stok tetap seperti sekarang.

## Penyimpanan per fase

- `research/`: hasil riset dan bukti pendukung.
- `plan/`: spec dan rencana implementasi.
- `ticket/`: peta dan tiket bernomor jika diperlukan setelah persetujuan pembagian tiket.

Catat tautan dokumen, persetujuan, hambatan, dan bukti verifikasi di indeks ini saat tersedia. Status tiap tiket hanya dicatat di tiket terkait.
