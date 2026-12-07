# Plan & Spec: Fase 4 — Penyederhanaan Halaman Kompleks (`orders/[id]`, `discounts/[id]` UsagePanel & `notifications`)

> Status plan secara keseluruhan dicatat di [index.md](../index.md). File ini adalah spesifikasi lengkap untuk **Fase 4** dari rangkaian 4 fase perbaikan UI/UX `apps/admin` berdasarkan [Review & Riset UI/UX Menyeluruh `apps/admin`](../research/admin-ui-ux-review.md). **Prasyarat:** Fase 1–3 selesai sehingga seluruh pola admin, komponen shared, dan bahasa sudah seragam.

## Problem Statement

Tiga permukaan operasional kompleks masih menyisakan beban kognitif tinggi, gesekan alur kerja, dan sisa kontrol native:
1. **Detail Pesanan ([`orders/[id]/page.tsx`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx), 1.440 baris):**
   - Aksi operasional harian (*Tandai siap*, *Pesan pengiriman*, *Catat serah terima*, *Perbarui tracking*, rincian customer & barang) bercampur dalam satu aliran vertikal panjang bersama 3 blok diagnostik teknis (`Diagnostik tracking`, `Diagnostik stok Jubelio`, `Diagnostik transaksi Jubelio`) dan penanganan khusus.
   - Dinding teks operasional/hukum yang panjang diulang di beberapa tempat sekaligus (panel *"Langkah berikutnya"*, blok penanganan khusus, dan di dalam dialog konfirmasi), termasuk duplikasi judul pada dialog `finish-manually` (`<DialogTitle>` dan `<h3>` berteks identik).
   - Masih menggunakan kontrol native/ad-hoc: 2 `<input type="checkbox">` native pada dialog `release-booking`, custom `role="listbox"` pada dialog `packing-failure`, `<details>`/`<summary>` HTML polos tanpa indikator disclosure konsisten, serta badge status pengiriman mentah (`<span className="rounded-full ...">`) alih-alih `StatusBadge`.
   - File monolitik 1.440 baris menyulitkan pemeliharaan perubahan UI yang aman terhadap aturan fulfillment delivery.
2. **Tab Pemakaian pada Editor Diskon ([`discounts/[id]/discount-editor-client.tsx`](../../../apps/admin/src/app/admin/discounts/%5Bid%5D/discount-editor-client.tsx)):**
   - `UsagePanel` masih memakai `<select>` native dengan `bg-background` (baris 909–919), kontras dengan daftar diskon yang sudah memakai `Select` shared.
   - Feedback aksi simpan draft/publish/jeda/arsip hanya memakai teks inline tanpa konsistensi toast seperti dialog buat diskon.
3. **Alur Halaman Notifikasi ([`notifications/page.tsx`](../../../apps/admin/src/app/admin/notifications/page.tsx)):**
   - Membuka halaman `/admin/notifications` langsung menjalankan `markAllRead()` otomatis pada mount, sehingga filter *"Belum Dibaca"* dan tombol *"Tandai Semua Dibaca"* menjadi rancu/kontradiktif.
   - Tombol *"Hapus Dibaca"* langsung menghapus massal tanpa `ConfirmDialog` dan tanpa toast konfirmasi; aksi *"Verifikasi pickup"* memakai ikon `<Send>` (pesawat kertas) yang tidak intuitif; dan menandai satu item dibaca di halaman tidak otomatis menyinkronkan `unreadCount` pada `NotificationProvider`.

## Solution

Fase 4 menyederhanakan tata letak visual, alur interaksi, dan kontrol pada tiga area kompleks tersebut **tanpa mengubah satu pun aturan bisnis, transisi state, eligibility, maupun kontrak API backend**:
1. **Menata ulang & memecah presentasi `orders/[id]` menjadi struktur berhierarki jelas:**
   - Memisahkan area kerja menjadi 2 lapisan visual yang jelas (memakai shared `Tabs` atau section terstruktur dengan pemisahan *"Ringkasan & Pemenuhan"* vs *"Diagnostik & Riwayat Teknis"* untuk pesanan delivery — seluruh fakta dan bukti tetap dapat diakses tanpa disembunyikan dari operator yang berwenang).
   - Memecah komponen presentasi lokal di `apps/admin/src/app/admin/orders/[id]/` (mis. `order-delivery-dialogs.tsx`, `order-diagnostics-panel.tsx`, `order-summary-cards.tsx`) agar JSX bersih dan mudah diaudit.
   - Meringkas pengulangan kalimat tanpa mengurangi satu pun peringatan konsekuensi bisnis/hukum penting (setiap konsekuensi dijelaskan satu kali di titik keputusan paling relevan sesuai `ux-design` §4C), dan menghapus duplikasi judul `<h3>` pada dialog `finish-manually`.
   - Mengganti 2 `<input type="checkbox">` native di `release-booking` menjadi shared `Checkbox`, mengganti custom `role="listbox"` di `packing-failure` menjadi shared `RadioGroup`, mengganti pill status pengiriman polos menjadi `StatusBadge` (`getStatusTone("tracking", ...)`), dan membungkus disclosure *"Penanganan khusus"* dengan styling konsisten berikon chevron jelas.
2. **Menyelesaikan sisa konsistensi di `discounts/[id]`:**
   - Mengganti `<select>` native di `UsagePanel` menjadi shared `Select` (dengan sentinel `"__all__"` untuk *"Semua"*).
   - Menambahkan `toast.success` non-mengganggu untuk aksi simpan draft, publish, jeda, aktifkan kembali, dan arsip (sambil mempertahankan inline error/reload notice untuk kondisi gagal/konflik).
3. **Merapikan alur & keselamatan aksi `/admin/notifications` (Keputusan A5):**
   - **Menghapus pemanggilan otomatis `markAllRead()` saat mount** di `/admin/notifications` — notifikasi ditandai dibaca saat operator mengklik item/tautan pesanan, mengklik tombol tandai dibaca per baris, atau mengklik tombol *"Tandai Semua Dibaca"* (`NotificationBell` di top bar tetap mengikuti perilaku existing-nya agar tidak mengubah kontrak lonceng secara diam-diam).
   - Menambahkan helper `markRead(id)` pada [`NotificationProvider`](../../../apps/admin/src/providers/notification-provider.tsx) agar `unreadCount` di lonceng top bar dan title browser langsung sinkron ketika item ditandai dibaca dari halaman `/admin/notifications`.
   - Menambahkan `ConfirmDialog` sebelum menjalankan *"Hapus Dibaca"* massal, menambahkan `toast.success`/`toast.error` untuk aksi hapus/clear/tandai dibaca, dan mengganti ikon *"Verifikasi pickup"* dari `<Send>` menjadi `<PackageCheck>` (seragam dengan tombol verifikasi pickup di detail pesanan).

## User Stories

1. Sebagai operator cabang yang membuka detail pesanan delivery, saya ingin langsung melihat status saat ini, langkah berikutnya beserta 1 aksi utama yang relevan, alamat/layanan, dan daftar barang di atas — tanpa tenggelam di antara log diagnostik teknis Jubelio.
2. Sebagai operator yang perlu memeriksa kendala atau audit (riwayat tracking terabaikan, operasi stok Jubelio, ID Sales Order/Invoice/Payment, dan penanganan khusus), saya ingin seluruh data diagnostik dan tindakan khusus tetap tersedia rapi dalam tab/panel tersendiri yang mudah dibuka.
3. Sebagai operator yang membuka dialog `packing-failure`, `release-booking`, atau `finish-manually`, saya ingin melihat alasan dan konsekuensi secara ringkas tanpa paragraf berulang atau judul ganda, menggunakan komponen `RadioGroup` dan `Checkbox` yang konsisten dengan seluruh aplikasi.
4. Sebagai operator yang membuka tab Pemakaian pada editor Diskon, saya ingin dropdown filter status pemakaian memakai komponen `Select` yang seragam (bukan `<select>` native) dan mendapat feedback toast jelas saat draft tersimpan atau status diskon berubah.
5. Sebagai operator yang membuka halaman `/admin/notifications`, saya ingin notifikasi yang belum dibaca tetap berstatus *"Belum Dibaca"* sampai saya membuka/menandainya, sehingga filter *"Belum Dibaca"* dan tombol *"Tandai Semua Dibaca"* berfungsi sesuai ekspektasi.
6. Sebagai operator yang mengklik *"Hapus Dibaca"* di `/admin/notifications`, saya ingin melihat dialog konfirmasi (`ConfirmDialog`) terlebih dahulu agar tidak tidak sengaja menghapus seluruh riwayat notifikasi yang sudah dibaca.
7. Sebagai operator di `/admin/notifications`, saya ingin aksi *"Verifikasi pickup"* memakai ikon paket (`PackageCheck`) yang jelas maknanya, bukan ikon pesawat kertas (`Send`).

## Approval

- **Kesepahaman bersama dikonfirmasi user:** ✅ Keputusan arah & scope Fase 4 dikonfirmasi via `ask_question` (2026-11-26 — A1: 4 Fase; A5: nonaktifkan auto-`markAllRead` di `/admin/notifications` + tambah `ConfirmDialog` pada *"Hapus Dibaca"*) serta dikunci lewat sesi grilling ([`grilling-decisions.md`](../wayfinder/grilling-decisions.md) — G7: 2 Tab dengan ringkasan Keuangan Pengiriman di Tab 1 & Aktivitas Pengiriman di Tab 2, G8: `NotificationBell` tetap auto-`markAllRead`, G9: tanpa prototype).
- **Complete scope dan acceptance/verify criteria disetujui user:** ✅ Disetujui & diinstruksikan user untuk implementasi hingga selesai (2026-11-27).

> Jangan menandai plan ini `Ready` selama approval masih pending. Approval plan tidak menyetujui subagent, commit, remote access, atau deployment.

## Non-scope

- Mengubah aturan bisnis, eligibility, mesin status, payload API, atau guard keamanan pada alur delivery (`packing`, `book`, `handoff`, `reconcile`, `packing-failure`, `release-booking`, `finish-manually`) dan `verify-pickup`.
- Mengubah teks konsekuensi wajib yang diuji oleh kontrak operasional/E2E tanpa memastikan makna hukum/operasionalnya tetap utuh (tidak boleh menghapus informasi bahwa tindakan tidak melakukan refund/batal SO/ubah stok/komunikasi otomatis).
- Mengubah perilaku klik lonceng `NotificationBell` di top bar (keputusan A5 khusus untuk halaman `/admin/notifications`).

## Implementation Decisions

1. **Struktur Presentasi Baru `orders/[id]` (Tetap Mempertahankan Semua Kontrak Aksi & Bukti):**
   - Header memakai `AdminPageHeader` (`backHref` menjaga `returnTo` yang aman ke `/admin/orders` atau `/admin/orders/follow-up`), judul `Pesanan #<ID>`, tanggal, dan status badges (`delivery-stage`, `order`, `payment`).
   - Untuk **pesanan delivery**, isi halaman dibagi dengan shared `Tabs` (Keputusan G7):
     - **Tab 1 — `Pemenuhan & Ringkasan` (default):** Panel *"Langkah berikutnya"* (dengan tone dinamis dari Fase 1 + tombol *"Muat ulang detail"*), Card *"Pemenuhan Pengiriman"* (Tujuan + Asal kirim + Primary CTA aktif saat ini: *Tandai siap* / *Pesan pengiriman* / *Catat serah terima* + tombol sekunder *Perbarui tracking* + disclosure *"Penanganan khusus"* berikon `ChevronDown`), Ringkasan Resi & Tracking (AWB, link tracking, bukti penerimaan), **Ringkasan Keuangan Pengiriman** (Ongkir checkout, Biaya booking, Tagihan kurir, Rincian selisih), Info Customer & Cabang, Daftar Barang & Rincian Harga.
     - **Tab 2 — `Diagnostik & Riwayat`:** *Riwayat Aktivitas Pengiriman* (`Activity delivery` → *"Aktivitas Pengiriman"*), *Diagnostik Tracking* (receipt diabaikan), *Diagnostik Stok Jubelio* (dengan tombol *"Periksa ulang dengan aman"* saat `manual_review`), dan *Diagnostik Transaksi Jubelio* (SO/Invoice/Payment ID & block reason).
     - Indikator visual (badge jumlah kecil atau penanda perhatian) pada label tab `Diagnostik & Riwayat` bila ada `stockOperations` berstatus `manual_review` atau `fulfillmentBlockedReason`, sehingga operator tidak melewatkan blocker meski tab default adalah `Pemenuhan & Ringkasan`.
     - Deep-link hash `#special-handling` (dipakai dari `/admin/orders/follow-up`) tetap membuka disclosure *"Penanganan khusus"* di Tab 1 secara otomatis!
   - Untuk **pesanan pickup**, tidak perlu tab buatan — tetap satu aliran bersih (Status Stepper, tombol *"Verifikasi Pickup"* saat siap, Info Customer & Lokasi Pengambilan, Daftar Barang & Rincian Harga, dan disclosure Diagnostik Jubelio di bagian bawah).
   - **Dekomposisi file UI lokal** di `apps/admin/src/app/admin/orders/[id]/`:
     - `order-delivery-dialogs.tsx`: seluruh dialog konfirmasi delivery (`packing`, `book`, `handoff`, `packing-failure` dengan `RadioGroup`, `release-booking` dengan 2 `Checkbox` shared, `finish-manually` tanpa duplikasi `<h3>`).
     - `order-diagnostics-panel.tsx`: komponen panel diagnostik Tab 2 (aktivitas pengiriman, tracking diabaikan, stok Jubelio, transaksi Jubelio).
     - `order-summary-cards.tsx`: komponen ringkasan keuangan pengiriman, info customer, cabang/pickup, dan daftar barang + rincian biaya (Tab 1).
2. **Pembaruan `discounts/[id]/discount-editor-client.tsx`:**
   - Ganti `<select>` native pada `UsagePanel` (baris 909–919) menjadi shared `Select` (`value={props.status || "__all__"}`, opsi `Semua`, `Ditahan`, `Terpakai`, `Dilepas`).
   - Tambah `toast.success` setelah draft tersimpan, publish berhasil, dan perubahan state (`paused`/`enabled`/`archived`) berhasil.
3. **Pembaruan `/admin/notifications` & `NotificationProvider` (Keputusan A5):**
   - Hapus `useEffect(() => { markAllRead(); }, [])` di `apps/admin/src/app/admin/notifications/page.tsx`.
   - Tambah `markRead(id: string): Promise<boolean>` di `apps/admin/src/providers/notification-provider.tsx` (memanggil `PATCH /api/admin/notifications/${id}`, memperbarui list & menurunkan `unreadCount` secara sinkron).
   - Di `notifications/page.tsx`: klik link pesanan pada notifikasi yang belum dibaca juga menandai item tersebut dibaca (`markRead(n.id)`); tombol *"Tandai Semua Dibaca"* disabled saat `unreadCount === 0`; tombol *"Hapus Dibaca"* membuka `ConfirmDialog` (*"Hapus semua notifikasi yang sudah dibaca?"*) dan menampilkan toast sukses/error; ikon verifikasi pickup memakai `<PackageCheck>` menggantikan `<Send>`.

## Rancangan Teknis

### Tabel File

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/admin/src/app/admin/orders/[id]/page.tsx` | modify | Orchestrator halaman detail pesanan dengan `AdminPageHeader`, `Tabs` (untuk delivery), handling `#special-handling`, dan komposisi subkomponen lokal. | UI page | `e2e/admin/phase4-complex-workflows-mock.spec.ts` + `shipment-booking-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/order-delivery-dialogs.tsx` | create | Dialog konfirmasi normal (`packing`/`book`/`handoff`) & khusus (`packing-failure` dengan `RadioGroup`, `release-booking` dengan `Checkbox` shared, `finish-manually` bebas duplikasi judul). | UI local component | `e2e/admin/phase4-complex-workflows-mock.spec.ts` + `delivery-follow-up-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/order-diagnostics-panel.tsx` | create | Panel Tab 2 diagnostik (aktivitas pengiriman, tracking diabaikan, stok Jubelio, transaksi Jubelio). | UI local component | `e2e/admin/phase4-complex-workflows-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/order-summary-cards.tsx` | create | Kartu Tab 1: ringkasan keuangan pengiriman (ongkir & selisih), info customer, cabang/lokasi pickup, dan daftar barang + rincian harga. | UI local component | `e2e/admin/phase4-complex-workflows-mock.spec.ts` |
| `apps/admin/src/app/admin/discounts/[id]/discount-editor-client.tsx` | modify | Ganti `<select>` native di `UsagePanel` menjadi shared `Select`, tambah `toast.success` untuk mutasi editor. | UI client component | `e2e/admin/discounts-usage-mock.spec.ts` + `discounts-admin-mock.spec.ts` |
| `apps/admin/src/providers/notification-provider.tsx` | modify | Tambah `markRead(id)` pada context dan sinkronisasi `unreadCount` + mengembalikan status sukses untuk feedback toast. | UI provider | `e2e/admin/order-notifications-mock.spec.ts` |
| `apps/admin/src/app/admin/notifications/page.tsx` | modify | Hapus auto-`markAllRead` saat mount, pakai `markRead(id)` saat klik item/tombol baca, tambah `ConfirmDialog` untuk *"Hapus Dibaca"* + toast, ganti ikon `<Send>` → `<PackageCheck>`. | UI page | `e2e/admin/order-notifications-mock.spec.ts` + `phase4-complex-workflows-mock.spec.ts` |

### Kontrak Export (File Baru / Berubah)

- `apps/admin/src/providers/notification-provider.tsx`:
  - `NotificationContextValue` ditambah `markRead: (id: string) => Promise<boolean>`, serta `deleteNotification` / `clearRead` / `markAllRead` mengembalikan `Promise<boolean>` agar halaman bisa menampilkan toast sukses/gagal dengan akurat.
- `apps/admin/src/app/admin/orders/[id]/order-delivery-dialogs.tsx`:
  - `export function OrderDeliveryDialogs(props: OrderDeliveryDialogsProps): JSX.Element`
- `apps/admin/src/app/admin/orders/[id]/order-diagnostics-panel.tsx`:
  - `export function OrderDiagnosticsPanel(props: OrderDiagnosticsPanelProps): JSX.Element`
- `apps/admin/src/app/admin/orders/[id]/order-summary-cards.tsx`:
  - `export function OrderSummaryCards(props: OrderSummaryCardsProps): JSX.Element`

### Keputusan Struktur Non-Obvious

- **Keputusan:** Memecah `apps/admin/src/app/admin/orders/[id]/page.tsx` menjadi 3 subkomponen co-located di folder `orders/[id]/` (tetap app-local, bukan `packages/ui`).
  - **Alasan:** File 1.440 baris saat ini mencampurkan 5 dialog konfirmasi, 5 panel diagnostik, dan ringkasan pesanan dalam satu komponen. Pemecahan co-located memudahkan audit `ux-design` dan pengujian tanpa menciptakan abstraksi lintas fitur yang semu.
  - **Ditolak:** Membiarkan seluruh 1.440 baris di satu file atau memindahkannya ke `packages/ui`.
- **Keputusan:** Mempertahankan perilaku klik `NotificationBell` di top bar (hanya menonaktifkan auto-`markAllRead()` di halaman `/admin/notifications`).
  - **Alasan:** Keputusan user A5 menargetkan kerancuan filter *"Belum Dibaca"* pada halaman `/admin/notifications`. Mengubah perilaku `NotificationBell` tanpa keputusan terpisah berisiko mematahkan ekspektasi & E2E lonceng notifikasi existing.
  - **Ditolak:** Menghapus auto-`markAllRead()` dari `NotificationBell` secara sepihak.

### Discovery

- `discovery:` Periksa seluruh assertion di `e2e/admin/delivery-actions.spec.ts`, `e2e/admin/delivery-workflow.spec.ts`, `e2e/admin/shipment-booking-mock.spec.ts`, `e2e/admin/delivery-follow-up-mock.spec.ts`, `e2e/admin/order-notifications-mock.spec.ts`, dan `e2e/admin/discounts-usage-mock.spec.ts` sebelum menata tab `orders/[id]` agar elemen yang diuji langsung di halaman awal (mis. `#special-handling`, AWB, tombol `Tandai siap`/`Pesan pengiriman`) tetap berada di Tab 1 default dan elemen diagnostik (SO/Invoice/Stock/Timeline) mudah dijangkau lewat Tab 2.

## Rancangan UX

- **Tugas dan pengguna:** Operator cabang memproses pengiriman/pickup harian dengan fokus tinggi dan cepat, sementara staf operasional/investigasi tetap dapat memeriksa bukti/diagnostik lengkap dan mengelola notifikasi belum dibaca tanpa kehilangan status unread.
- **Halaman/pattern referensi:** `apps/admin/src/app/admin/products/[id]/page.tsx` & `discounts/[id]/discount-editor-client.tsx` (penggunaan shared `Tabs` pada halaman detail), `packages/ui/src/components/ui/{radio-group,checkbox,confirm-dialog,status-badge}.tsx`.
- **Hierarki dan primary action:** Pada `orders/[id]` delivery, Tab 1 memprioritaskan status saat ini + 1 tombol primary action aktif; blok teknis pindah ke Tab 2 dengan penanda jika ada item butuh perhatian. Pada `/admin/notifications`, status unread tetap utuh sampai operator bertindak.

### Component Reuse Map

| Elemen | Existing / Baru | Path komponen | Catatan |
|---|---|---|---|
| Tab Pemenuhan vs Diagnostik | Existing | `packages/ui/src/components/ui/tabs.tsx` | Dipakai untuk pesanan delivery di `orders/[id]` |
| Pilihan alasan kendala packing | Existing | `packages/ui/src/components/ui/radio-group.tsx` | Menggantikan custom `role="listbox"` |
| Checklist bukti `release-booking` | Existing | `packages/ui/src/components/ui/checkbox.tsx` | Menggantikan 2 `<input type="checkbox">` native |
| Badge status tracking kurir | Existing | `packages/ui/src/components/ui/status-badge.tsx` | Memakai `getStatusTone("tracking", latestStatus)` |
| Filter status pemakaian diskon | Existing | `packages/ui/src/components/ui/select.tsx` | Menggantikan `<select>` native di `UsagePanel` |
| Konfirmasi *"Hapus Dibaca"* | Existing | `packages/ui/src/components/ui/confirm-dialog.tsx` | Melindungi aksi hapus massal di `/admin/notifications` |

### State Matrix

| Layar / komponen | Idle | Loading | Empty | Error | Sukses | Disabled / tanpa izin | Unsaved |
|---|---|---|---|---|---|---|---|
| `orders/[id]` (delivery Tabs) | Tab 1 (`Pemenuhan & Ringkasan`) aktif; Tab 2 (`Diagnostik & Riwayat`) menampilkan penanda bila ada `manual_review`/blocker | Spinner `AdminLoadingState` | *"Pesanan tidak ditemukan."* + tombol kembali | `AdminErrorBanner` + *"Muat ulang detail"* | Aksi packing/booking/handoff/reconcile memperbarui status & data | Tombol aksi disembunyikan/disabled dengan penjelasan akses/blocker | Dialog konfirmasi tidak bisa ditutup saat `shippingActionPending` |
| `orders/[id]` (`#special-handling`) | Disclosure tertutup rapi (terbuka otomatis bila URL ber-hash `#special-handling`) | Tombol dialog tampilkan *"Memproses…"* | Menampilkan pesan bila belum ada riwayat penanganan khusus | Pesan error inline di panel/dialog | Penanganan khusus tercatat & UI diperbarui | Hanya tampil bila policy & eligibility mengizinkan | Input alasan/referensi dipertahankan jika submit gagal |
| `discounts/[id]` (`UsagePanel`) | `Select` shared (`bg-field`) berlabel `Status` | `AdminLoadingState` | *"Belum ada pemakaian pada filter ini."* | Notice error + retry | Daftar pemakaian terfilter; mutasi editor menampilkan `toast.success` | Mengikuti permission & `entriesAccess` | Dijaga `ExitGuard` existing |
| `/admin/notifications` | Item unread tetap berlatar sorotan & tidak otomatis `markAllRead` saat mount; filter *"Belum Dibaca"* bekerja akurat | `AdminLoadingState` | `AdminEmptyState` (bedakan belum ada notifikasi vs filter kosong) | `AdminErrorBanner` + *"Coba lagi"* | Klik item/tombol baca → `markRead(id)` + sinkron `unreadCount`; *"Hapus Dibaca"* via `ConfirmDialog` + `toast.success` | *"Tandai Semua Dibaca"* disabled bila `unreadCount === 0`; *"Hapus Dibaca"* disabled bila tak ada item dibaca | N/A |

- **Viewport dan responsive:** Desktop `1280×800` & Mobile `390×844` — `TabsList` `orders/[id]` scroll horizontal halus bila sempit, dialog konfirmasi `max-h-[90vh] overflow-y-auto`, dan tabel notifikasi tidak meluap keluar viewport.
- **Accessibility:** 0 native `<input type="checkbox">`, 0 custom `role="listbox"`, 0 native `<select>` di `UsagePanel`, fokus kembali ke tombol pembuka dialog saat modal delivery ditutup, dan tidak ada judul ganda di dialog `finish-manually`.
- **Prototype:** N/A (Keputusan G9 — langsung implementasi dari spec & review di browser).

## Testing Decisions

- **Prinsip pengujian:** Uji penuh jalur user delivery (Tab 1 ↔ Tab 2, deep-link `#special-handling`, dialog `RadioGroup` & `Checkbox` shared), `Select` `UsagePanel` diskon, dan siklus unread → filter *"Belum Dibaca"* → `markRead` → *"Hapus Dibaca"* dengan `ConfirmDialog` di `/admin/notifications`.
- **Modul & seam yang diuji:**
  1. Playwright E2E mock baru: `e2e/admin/phase4-complex-workflows-mock.spec.ts` (didaftarkan di `playwright.mock.config.ts`).
  2. Regresi mock existing: `e2e/admin/shipment-booking-mock.spec.ts`, `e2e/admin/delivery-follow-up-mock.spec.ts`, `e2e/admin/discounts-usage-mock.spec.ts`, `e2e/admin/discounts-admin-mock.spec.ts`, `e2e/admin/order-notifications-mock.spec.ts`, `e2e/admin/status-colors-mock.spec.ts`.
- **Prior art:** `e2e/admin/shipment-booking-mock.spec.ts`, `e2e/admin/delivery-follow-up-mock.spec.ts`, `e2e/admin/order-notifications-mock.spec.ts`.

## Fitur & Acceptance Criteria

| # | Fitur / AC | Status | verify: | Catatan |
|---|---|---|---|---|
| AC-1 | **Hierarki 2 Tab & Dekomposisi `orders/[id]`:** Pesanan delivery terbagi rapi menjadi Tab `Pemenuhan & Ringkasan` (default, mencakup ringkasan Keuangan Pengiriman/selisih ongkir) dan Tab `Diagnostik & Riwayat` (Aktivitas Pengiriman, diagnostik tracking/stok/transaksi Jubelio, dengan indikator perhatian saat `manual_review`/blocker); hash `#special-handling` tetap membuka penanganan khusus; 0 perubahan aturan bisnis delivery. | Verified | `e2e/admin/phase4-complex-workflows-mock.spec.ts` + `shipment-booking-mock.spec.ts` + `delivery-follow-up-mock.spec.ts` | 27/27 PASS (batch mock E2E 2026-11-27) |
| AC-2 | **Kontrol Shared & Copy Ringkas Dialog Delivery:** Dialog `packing-failure` memakai `RadioGroup`, `release-booking` memakai 2 `Checkbox` shared, `finish-manually` bebas duplikasi judul, status tracking memakai `StatusBadge`, dan teks konsekuensi penting tetap utuh tanpa pengulangan berlebihan. | Verified | `e2e/admin/phase4-complex-workflows-mock.spec.ts` + `delivery-follow-up-mock.spec.ts` + `rg` audit `<input type="checkbox"` & `role="listbox"` = 0 | 0 native checkbox / custom listbox tersisa |
| AC-3 | **Migrasi `Select` `UsagePanel` & Toast Editor Diskon:** `UsagePanel` memakai shared `Select` (0 native `<select>` tersisa di seluruh `apps/admin`) dan aksi simpan/publish/state editor diskon menampilkan `toast.success`. | Verified | `e2e/admin/phase4-complex-workflows-mock.spec.ts` + `discounts-usage-mock.spec.ts` + `discounts-admin-mock.spec.ts` + `rg "<select"` di `apps/admin/src/` = 0 | `discounts-usage-mock` & `discounts-admin-mock` PASS (`10/10` di `marketplace_discounts_test_e2e_shared`, 2026-11-27) |
| AC-4 | **Alur `/admin/notifications` Tanpa Auto-`markAllRead` & `ConfirmDialog`:** Membuka `/admin/notifications` tidak otomatis menandai unread menjadi terbaca; filter *"Belum Dibaca"* menampilkan item unread; klik item/tombol baca memperbarui `unreadCount` lewat `markRead`; *"Hapus Dibaca"* meminta `ConfirmDialog` + toast; ikon pickup memakai `PackageCheck`. | Verified | `e2e/admin/order-notifications-mock.spec.ts` + `phase4-complex-workflows-mock.spec.ts` | PASS (2026-11-27) |

## Implementation Notes

- Urutan slice vertikal: (1) `discounts/[id]` `UsagePanel` `Select` + toast → (2) `NotificationProvider` (`markRead`) + `/admin/notifications` (hapus auto-markAllRead, `ConfirmDialog`, `PackageCheck`) → (3) Dekomposisi & Tab 2-lapis `orders/[id]` + dialog shared controls → (4) Final gate L0/L1/L2 + rendered UX review desktop & mobile (termasuk audit `rg "<select"` = 0 di seluruh `apps/admin/src/`).

## Deviation Log

| Ticket / slice | Rencana (path/kontrak) | Aktual | Alasan | Dampak |
|---|---|---|---|---|
| *(Belum ada — masih Draft)* | — | — | — | — |

## Open Questions

- Tidak ada open question produk yang memblokir review Draft (keputusan A5 sudah dikonfirmasi user pada 2026-11-26).

## Retirement Checklist (saat plan mencapai Done)

- [x] Seluruh AC-1 s.d. AC-4 berstatus `Verified` dengan bukti test & rendered UX review desktop + mobile.
- [x] Seluruh E2E delivery, diskon, dan notifikasi mock diperbarui dan lulus (keterbatasan: legacy `npm run test:e2e` butuh otorisasi terpisah).
- [x] Dokumentasi [`docs/features/notifications.md`](../../../docs/features/notifications.md) diperbarui untuk mencatat perubahan perilaku auto-markAllRead pada halaman `/admin/notifications`.
- [x] File plan tetap disimpan di `.scratch/admin-ui-consistency/plan/phase-4-complex-workflows-ux.md`.
- [x] Entri Fase 4 di `.scratch/admin-ui-consistency/index.md` diperbarui ke **Done** dengan tanggal dan bukti verifikasi.
