# Verifikasi Export Excel Pesanan HQ (Fase 5A) — 13 Desember 2026

[Spec yang disetujui](../plan/export-excel-pesanan-hq.md) · [Indeks feedback](../../index.md) · [Dokumentasi fitur](../../../../docs/features/order-export.md)

> **Status penutupan:** **Done administratif implementasi** sesuai keputusan eksplisit pengguna pada **2026-12-13** untuk menandai Fase 5A selesai secara administratif dan memisahkan sisa regresi E2E standar ke satu tiket baru di [`.scratch/test-fail-2/ticket/01-regresi-e2e-standar.md`](../../../test-fail-2/ticket/01-regresi-e2e-standar.md).
>
> **Belum semua AC berstatus Verified:** **AC1**, **AC10**, dan **AC11** masih **Pending** pada aspek verifikasi lanjutan, dan migrasi `0059` (`packages/db/drizzle/0059_reflective_captain_midlands.sql`) masih **ditahan review karena schema drift**. Pengguna di lingkungan lokal/target masih belum memiliki constraint DB baru untuk menyimpan grant `order_exports:view` sampai migrasi bersih direview dan diterapkan.

## Ringkasan bukti gate verifikasi

| Gate / Pemeriksaan | Hasil | Catatan bukti |
|---|---|---|
| Typecheck store & admin (`verify:types:store`, `verify:types:admin`) | **PASS** | Lulus tanpa error tipe pada `apps/store` dan `apps/admin`. |
| Unit test final (`npm run test:unit`) | **PASS** | `2.773` lulus, `39` skip, `0` gagal (mencakup unit + DB test terisolasi). |
| Mock E2E Export Pesanan (`order-export-mock`) | **PASS** | `16/16` lulus, mencakup download `.xlsx` nyata (grup lengkap, grup parsial), konsistensi snapshot, dan keadaan UI/error. |
| Review UX 3 viewport | **PASS** | Lulus pada viewport 360×800, 768×1024, dan 1280×800. |
| Benchmark ringan | **PASS** (terbatas) | 3 stream kecil + skenario abort lulus; belum mencakup peak RAM/CPU pada volume besar. |
| Isolasi port & artefak Playwright (`test:playwright-artifacts`) | **PASS** | `12/12` lulus; port standar `3200–3202`, dev `3000`/`3001`, mock `3110–3112`, lock `.next/standard` teramati. |
| E2E standar (`npm run test:e2e`, `CI=true`, DB disposable, provider loopback) | **FAIL (di luar fitur export)** | Sebelumnya: `160` pass, `3` fail, `2` flaky, `2` skip, `7` tidak jalan (`6.8m`). Sesudah: `161` pass, `3` fail, `1` flaky, `2` skip, `7` tidak jalan (`7m`). Sisa kegagalan dilacak di [`.scratch/test-fail-2/ticket/01-regresi-e2e-standar.md`](../../../test-fail-2/ticket/01-regresi-e2e-standar.md). |
| Migrasi DB `0059` (`packages/db/drizzle/0059_reflective_captain_midlands.sql`) | **PENDING** | Ditahan review karena mengandung schema drift dari snapshot sebelumnya; belum diterapkan ke DB lokal maupun deployment. |

## Cakupan Acceptance Criteria (AC1–AC12)

| AC | Status | Bukti dan batasan |
|---|---|---|
| AC1 | **Pending** | Akses System Owner, penolakan `401`/`403`, editor UI role, dan `roles-api` lulus. **Pending:** verifikasi siklus grant/revoke end-to-end pada DB yang telah menerapkan constraint `order_exports` (terhalang review drift migrasi `0059`). |
| AC2 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`) untuk paritas filter lintas tab tanpa batas pagination. |
| AC3 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`) untuk irisan bukti pernah lunas, batas tanggal dibuat, dan transaksi batal setelah lunas. |
| AC4 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`) pada download `.xlsx` nyata: satu sheet `Pesanan`, 39 kolom `A–AM`, satu baris per `order_item`, Qty tidak dipecah, urutan stabil. |
| AC5 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`) pada download nyata grup lengkap dan grup parsial (nominal order/grup ditulis sekali, penanda cakupan grup benar). |
| AC6 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`) untuk konsistensi harga normal, Markdown, alokasi voucher, ongkir, PPN, biaya layanan, dan total tanpa potongan ganda. |
| AC7 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`): tanpa PII customer, kode promo tersamar + `codeId`, sel teks literal anti-formula, header keamanan, dan log aman. |
| AC8 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`): pembedaan nol vs kosong vs tidak berlaku, data historis hilang dicatat di kolom `Catatan` (termasuk kolom `AK` `Tanggal Pembayaran (WIB)` selalu kosong dengan catatan `"Tanggal pembayaran tidak terekam"`). |
| AC9 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`): progres, batal, kosong (`204`), error, retry, batas kapasitas, pencegahan klik ganda, dan tidak ada file parsial saat stream gagal. |
| AC10 | **Pending** | Review UX pada 3 viewport (360×800, 768×1024, 1280×800) lulus. **Pending:** verifikasi pembukaan dan keterbacaan file `.xlsx` hasil unduhan secara langsung di aplikasi spreadsheet nyata (Excel / LibreOffice / Google Sheets). |
| AC11 | **Pending** | Streaming server → Web Worker browser dan benchmark 3 stream kecil + abort lulus. **Pending:** pengukuran peak RAM dan CPU (server & browser) serta dampak pool DB pada volume besar dan konkurensi tinggi. |
| AC12 | **Verified** | Terverifikasi sesuai spec melalui unit + DB test serta mock E2E (`16/16`): konsistensi satu snapshot `REPEATABLE READ READ ONLY` serta tidak ada duplikasi/kehilangan nominal lintas batch. |

## Tindak lanjut yang dipisahkan

1. **Regresi E2E standar (3 fail, 1 flaky, 7 tidak jalan):** dilacak terpisah di [`.scratch/test-fail-2/ticket/01-regresi-e2e-standar.md`](../../../test-fail-2/ticket/01-regresi-e2e-standar.md) (menunggu owner authorization). Referensi historis sebelumnya tetap di [`.scratch/test-fail/index.md`](../../../test-fail/index.md).
2. **Review migrasi `0059`:** membersihkan schema drift pada `packages/db/drizzle/0059_reflective_captain_midlands.sql` sebelum sinkronisasi DB dan verifikasi akhir AC1.
3. **Verifikasi lanjutan AC10 & AC11:** pengecekan file di aplikasi spreadsheet nyata dan benchmark kapasitas volume besar.
