# Fase 1 — Informasi untuk Alex

[Indeks feedback Alex](../index.md)

Fase ini hanya berisi jawaban atas pertanyaan. Tidak ada perubahan aplikasi, data, atau konfigurasi. Tidak diperlukan spec implementasi maupun tiket.

## #12 — Apakah import Excel ada batasnya?

**Jawaban untuk Alex:** Ya. Kalau yang dimaksud import perubahan harga, batas bawaannya 1.000 baris data dan 5 MiB per file Excel. Misalnya, dengan pengaturan bawaan, bagi 1.500 baris menjadi dua file berisi 1.000 dan 500 baris. Masing-masing file tetap harus memenuhi batas ukuran.

**Catatan internal:** Modul yang dimaksud Alex dan konfigurasi aktif belum dikonfirmasi. Jangan menyatakan angka bawaan sebagai batas aktual semua import. Batas bawaan setelah isi file diekstrak adalah 25 MiB. Angka 5.000 baris adalah batas maksimum batch perubahan harga, bukan batas bawaan.

## Dasar jawaban

- [Konfigurasi dan nilai bawaan](../../../packages/db/src/discount-import-limits.ts#L23)
- [Pemeriksaan ukuran dan baris workbook](../../../apps/admin/src/lib/price-workbook.ts#L866)
- [Batas maksimum batch](../../../apps/admin/src/lib/price-changes-administration.ts#L161) dan [pemeriksaan batas konfigurasi](../../../apps/admin/src/lib/price-changes-administration.ts#L1378)
