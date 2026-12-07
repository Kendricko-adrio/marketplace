# Log Keputusan Grilling — `admin-ui-consistency`

> Tanggal: 2026-11-26  
> Cakupan: Penajaman detail & keputusan terbuka atas 4 dokumen rencana di [`plan/`](../index.md) sebelum persetujuan final (`Ready`).  
> Status: Seluruh keputusan sudah diselaraskan ke dokumen plan terkait; seluruh plan tetap berstatus **Draft** menunggu review akhir & approval user.

## Ringkasan Keputusan (Round 1 & Round 2)

| ID | Fase | Topik | Keputusan Final | Dampak ke Dokumen Plan |
|---|---|---|---|---|
| G1 | Fase 1 | Istilah baku `Customer` vs `Pelanggan` | Pertahankan **"Customer"** di seluruh `apps/admin` (termasuk Analitik) agar konsisten dengan sidebar dan URL `/admin/customers`. | Dikonfirmasi di [`phase-1-shell-p0-language.md`](../plan/phase-1-shell-p0-language.md). |
| G2 | Fase 1 | Format teks top bar shell | Gunakan format **nama grup + modul** (mis. `"Operasional · Pesanan"`, non-`<h1>`), sementara tiap halaman modul memiliki `<h1>` tunggal. | Dikonfirmasi di [`phase-1-shell-p0-language.md`](../plan/phase-1-shell-p0-language.md). |
| G3 | Fase 2 | Posisi ikon `ExternalLink` storefront di `/admin/products` | Letakkan di **kolom Aksi sejajar tombol *"Detail"*** agar kolom nama produk bersih untuk pemindaian cepat. | Dikunci di [`phase-2-lists-tables-semantic-colors.md`](../plan/phase-2-lists-tables-semantic-colors.md). |
| G4 | Fase 2 | Header gelap `bg-slate-950` pada `orders/[id]` | Ganti ke **header kartu semantik terang (`bg-muted/50 text-foreground border-b`)** agar konsisten di light & dark mode. | Dikonfirmasi di [`phase-2-lists-tables-semantic-colors.md`](../plan/phase-2-lists-tables-semantic-colors.md). |
| G5 | Fase 3 | `ExitGuard` (unsaved changes) pada form lain | Tetap **Non-scope** di Fase 3 (hanya dipertahankan di editor Diskon `discounts/[id]`). | Dikonfirmasi di [`phase-3-forms-editors-auth-mobile.md`](../plan/phase-3-forms-editors-auth-mobile.md). |
| G6 | Fase 3 | Opsi `"— Kosongkan pilihan —"` di 4 `Select` wilayah `BranchForm` | **Tidak perlu** item kosongkan pilihan — operator cukup memilih wilayah baru (level anak otomatis reset saat induk berubah). | **Diubah** di [`phase-3-forms-editors-auth-mobile.md`](../plan/phase-3-forms-editors-auth-mobile.md) (sentinel `"__clear__"` dihapus). |
| G7 | Fase 4 | Struktur 2 Tab `orders/[id]` delivery (Keuangan & Aktivitas Pengiriman) | Gunakan **2 Tab**, dengan **ringkasan Keuangan Pengiriman (ongkir & selisih) tetap tampil di Tab 1 (`Pemenuhan & Ringkasan`)**, sedangkan **Aktivitas Pengiriman (timeline)** tetap di **Tab 2 (`Diagnostik & Riwayat`)**. | **Diubah** di [`phase-4-complex-workflows-ux.md`](../plan/phase-4-complex-workflows-ux.md). |
| G8 | Fase 4 | Perilaku `NotificationBell` top bar vs `/admin/notifications` | Pertahankan `NotificationBell` auto-`markAllRead()` saat dibuka; penghapusan auto-`markAllRead()` hanya berlaku pada halaman `/admin/notifications`. | Dikonfirmasi di [`phase-4-complex-workflows-ux.md`](../plan/phase-4-complex-workflows-ux.md). |
| G9 | Fase 4 | Prototype layout 2-Tab `orders/[id]` | **Tanpa prototype** — implementasi langsung dari spec dan review di browser saat implementasi. | Dikunci di [`phase-4-complex-workflows-ux.md`](../plan/phase-4-complex-workflows-ux.md). |
| G10 | Semua | Langkah lanjutan setelah update dokumen | Perbarui seluruh dokumen plan + catat log grilling, tetap berstatus **Draft** agar user review dulu sebelum menandai `Ready`. | Diterapkan pada [`index.md`](../index.md) dan seluruh file di `plan/`. |
