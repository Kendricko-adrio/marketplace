# Plan: Konsolidasi Error Pesanan ke `/admin/orders` & Perombakan UI Tab Diagnostik & Riwayat

> Status plan secara keseluruhan dicatat di [`../index.md`](../index.md).
> Dokumen ini menyintesis hasil analisis dan konfirmasi kesepahaman pengguna (Opsi A + penyeragaman 2 tab untuk order Ambil di Toko + perombakan UI/UX tab Diagnostik & Riwayat).

---

## Tujuan / Motivasi

### Pernyataan Masalah (Problem Statement)
1. **Halaman `/admin/orders/reviews` tidak efektif dan membingungkan:**
   - Bersifat 100% read-only tanpa aksi pemulihan, tanpa pencarian, dan tanpa pagination, namun menduduki menu utama sejajar dengan "Pesanan" di sidebar (`Review Jubelio`).
   - Query `blockedOrders` saat ini (`status = 'processing' AND paymentStatus = 'paid'`) menimbulkan banyak *false positive* karena seluruh pesanan pengiriman normal yang sudah lunas dan menunggu packing ikut masuk sebagai "diblokir pengambilan".
   - Operator tetap harus membuka `/admin/orders/[id]`, namun detail `lastError` dari `jubelioSalesOperations` justru **tidak ditampilkan** di detail pesanan.
2. **Tab "Diagnostik & Riwayat" pada `/admin/orders/[id]` tidak standar dan sulit dibaca:**
   - Menggunakan `<details>` mentah yang membungkus `<Card>` (nested box), tidak konsisten dengan pola `<Card>` di tab "Pemenuhan & Ringkasan" (`order-summary-cards.tsx`) maupun halaman admin lainnya.
   - Daftar aktivitas pengiriman menumpuk sebagai baris teks datar dengan UUID mentah (`Actor: d90c0a69-...`), status tracking terhimpit menyamping, dan menampilkan baris *"Serah terima manual: Belum tercatat"* meskipun belum pernah terjadi.
   - Informasi ID transaksi Jubelio (`Sales Order ID`, `Invoice ID`, `Payment ID`) berjajar datar tanpa grid metadata, tanpa riwayat operasi sales (`create`/`invoice`/`payment`/`cancel`), dan tanpa detail error.
   - Order *Ambil di Toko* (pickup) tidak menggunakan struktur 2 tab yang sama dengan order *Pengiriman* (delivery).

### Solusi (Solution)
1. **Menghapus menu "Review Jubelio" dari sidebar** dan mengalihkan `/admin/orders/reviews` ke `/admin/orders?issues=1` agar bookmark lama tetap bekerja.
2. **Memusatkan visibilitas kendala & error langsung di `/admin/orders`:**
   - Setiap baris pesanan bermasalah menampilkan badge kendala semantik + ringkasan error singkat (1 baris) + tautan cepat ke `/admin/orders/[id]?tab=diagnostics`.
   - Menambahkan filter backend **"Hanya bermasalah"** (`issues=1`) pada `/admin/orders` dengan definisi kendala berbasis bukti (tidak menarik order delivery `processing + paid` yang normal).
   - Menampilkan **banner/panel kondisional `checkoutAttempts` (checkout tertahan sebelum jadi order)** di atas tabel `/admin/orders` yang **hanya muncul jika jumlahnya > 0**.
3. **Merombak total UI/UX Tab "Diagnostik & Riwayat" di `/admin/orders/[id]`** (berlaku seragam untuk order **Pengiriman** maupun **Ambil di Toko**):
   - Menggunakan `<Card>` standar (`CardHeader` + `CardContent`) yang konsisten dengan `order-summary-cards.tsx`.
   - Menyediakan **Ringkasan Kendala & Error** di bagian paling atas (jika ada), **Status & Riwayat Transaksi Jubelio** (grid metadata 3 kolom + daftar `jubelioSalesOperations` lengkap dengan `lastError`), **Timeline Aktivitas Pengiriman** vertikal dengan nama admin (bukan UUID mentah), serta **Diagnostik Tracking** & **Siklus Stok Jubelio** yang terstruktur.

---

## User Stories

1. Sebagai operator admin, saya tidak lagi melihat menu "Review Jubelio" yang terpisah di sidebar, sehingga seluruh pemantauan pesanan dan kendala terpusat di satu menu **Pesanan**.
2. Sebagai operator admin yang membuka bookmark lama `/admin/orders/reviews`, saya otomatis diarahkan ke `/admin/orders?issues=1` sehingga tidak menemui halaman 404 atau kehilangan daftar kendala.
3. Sebagai operator admin di `/admin/orders`, saya dapat langsung melihat badge kendala dan ringkasan error singkat pada baris pesanan yang bermasalah tanpa harus membuka halaman lain.
4. Sebagai operator admin di `/admin/orders`, saya dapat mengaktifkan filter **"Hanya bermasalah"** (`issues=1`) untuk menyaring seluruh pesanan yang memiliki error/kendala (baik di tab Pengiriman, Ambil di Toko, maupun Semua) dengan pagination dan pencarian backend yang tetap berfungsi normal.
5. Sebagai operator admin, saya tidak lagi melihat pesanan delivery `processing + paid` yang normal (sudah verified dan menunggu packing) tercampur ke dalam daftar pesanan bermasalah.
6. Sebagai operator admin di `/admin/orders`, ketika ada percobaan checkout tertahan yang belum membentuk order (`checkoutAttempts` > 0) pada cabang yang berada dalam cakupan akses saya, saya melihat banner peringatan kondisional di bagian atas yang dapat dibuka untuk melihat detail referensi checkout dan `failureCode`; ketika tidak ada, halaman tetap bersih tanpa banner.
7. Sebagai operator admin dengan scope `own_branch`, saya hanya melihat pesanan bermasalah dan `checkoutAttempts` milik cabang saya sendiri (tidak ada kebocoran lintas cabang).
8. Sebagai operator admin, ketika saya mengklik tautan kendala pada baris pesanan di `/admin/orders`, saya langsung dibawa ke `/admin/orders/[id]?tab=diagnostics` dengan tab **Diagnostik & Riwayat** sudah aktif.
9. Sebagai operator admin pada order **Ambil di Toko (pickup)** maupun **Pengiriman (delivery)** di `/admin/orders/[id]`, saya melihat struktur 2 tab yang seragam (*Pemenuhan & Ringkasan* | *Diagnostik & Riwayat*) dengan badge jumlah item perhatian pada tab *Diagnostik & Riwayat*.
10. Sebagai operator admin di tab **Diagnostik & Riwayat**, saya melihat ringkasan kendala/error aktif di bagian atas (bila ada), grid referensi ID Jubelio yang rapi, serta riwayat operasi sales Jubelio (`create`, `invoice`, `payment`, `cancel`) lengkap dengan status, jumlah percobaan, referensi, waktu, dan pesan `lastError`.
11. Sebagai operator admin di tab **Diagnostik & Riwayat**, saya melihat riwayat aktivitas pengiriman dalam bentuk timeline vertikal yang terstruktur dengan **nama admin** (bukan UUID mentah) dan status kurir yang terpisah rapi, serta tanpa baris *"Serah terima manual: Belum tercatat"* jika memang belum terjadi.
12. Sebagai operator admin di tab **Diagnostik & Riwayat**, saya tetap dapat melihat operasi stok Jubelio dan menjalankan aksi *Periksa ulang aman* pada operasi stok `manual_review` sesuai izin existing.

---

## Scope & Acceptance Criteria

| ID | Kriteria Penerimaan (Observable Acceptance Criteria) | Cara Verifikasi |
|---|---|---|
| **AC-01** | Menu `"Review Jubelio"` tidak ada lagi di `AdminSidebar`; seluruh rute `/admin/orders*` menyorot menu `"Pesanan"`. Mengakses `/admin/orders/reviews` langsung mengarahkan (redirect) ke `/admin/orders?issues=1`. | E2E Playwright (`orders-presentation.spec.ts`, `phase1-admin-ux-mock.spec.ts`) |
| **AC-02** | Endpoint `GET /api/admin/orders` (baik mode `delivery`, `pickup`, maupun `all`) mendukung parameter `issues=1` dan mengembalikan proyeksi `issueSummary` per baris (`hasIssue`, `badges`, `summary`). Order delivery `processing + paid` yang sudah verified dan tanpa error **tidak** masuk saat `issues=1`. Pagination, search backend lintas halaman, dan branch scope (`own_branch` vs `all_branches`) tetap berjalan akurat. | Unit test (`order-issue-projection.test.ts` / `delivery-work-list.test.ts`) + E2E Playwright |
| **AC-03** | Halaman `/admin/orders` menampilkan filter toggle **"Hanya bermasalah"** yang tersimpan di URL (`issues=1`) dan me-reset `page` ke 1 saat diubah. Baris pesanan bermasalah menampilkan badge kendala semantik, 1 baris ringkasan error, serta tombol/link cepat ke `/admin/orders/[id]?tab=diagnostics`. | E2E Playwright (`admin-orders-error-consolidation-mock.spec.ts`) + rendered UX review |
| **AC-04** | Halaman `/admin/orders` menampilkan banner/panel kondisional **"Checkout belum selesai"** yang hanya muncul bila `checkoutAttempts.length > 0` dalam scope cabang pengguna. Saat dibuka, menampilkan `requestKey`, status, tahap, customer, cabang, waktu, dan `failureCode` (tanpa tautan order palsu). Scope `own_branch` menyembunyikan attempt cabang lain. | E2E Playwright (`checkout-attempt-review-mock.spec.ts`) |
| **AC-05** | Endpoint `GET /api/admin/orders/[id]` mengembalikan: (a) `salesOperations` (riwayat `jubelioSalesOperations` untuk order tsb termasuk `type`, `status`, `reference`, `salesOrderId`, `invoiceId`, `paymentId`, `attemptCount`, `dispatchedAt`, `confirmedAt`, `lastError`, `updatedAt`), dan (b) nama actor admin ter-resolve (`actorNames` / field `*ByName`) dari tabel `users` untuk `packedBy`, `bookedBy`, `handedOverBy`, `deliveryFailureBy`, `deliveryManualBy` (fallback aman bila user tidak ditemukan). | Unit test (`apps/admin/src/app/api/admin/orders/[id]/route.test.ts`) |
| **AC-06** | Halaman `/admin/orders/[id]` menggunakan struktur 2 tab seragam (*Pemenuhan & Ringkasan* dan *Diagnostik & Riwayat*) untuk order **Pengiriman** maupun **Ambil di Toko**, mendukung query `?tab=diagnostics` untuk membuka tab Diagnostik secara langsung, dan badge perhatian tab menghitung kendala aktif (`stockOperations` `manual_review`, `salesOperations` `manual_review`, `fulfillmentBlockedReason`, `paymentFailureReason`, `deliveryFailureCode`). | E2E Playwright (`admin-orders-error-consolidation-mock.spec.ts`) |
| **AC-07** | Tab **Diagnostik & Riwayat** (`OrderDiagnosticsPanel`) menggunakan komponen `<Card>` standar tanpa `<details>` membungkus `<Card>`, menampilkan: (1) Card Ringkasan Kendala di atas bila ada error, (2) Card Transaksi Jubelio dengan grid 3 kolom ID remote + daftar `salesOperations` & `lastError`, (3) Card Riwayat Aktivitas Pengiriman sebagai timeline vertikal dengan nama admin (bukan UUID mentah) dan tanpa baris *"Serah terima manual: Belum tercatat"*, (4) Card Diagnostik Tracking & Siklus Stok Jubelio yang rapi dan konsisten di desktop (1280px) maupun mobile (390px) tanpa overflow horizontal. | E2E Playwright + rendered browser UX review (light & mobile viewport) |

---

## Approval

- **Kesepahaman bersama dikonfirmasi user:** Dikonfirmasi melalui `ask_question` pada sesi 2026-12-10 (Opsi A disetujui, penyeragaman 2 tab untuk order Ambil di Toko disetujui, `/admin/orders/follow-up` out of scope).
- **Complete scope dan acceptance/verify criteria disetujui user:** Disetujui eksplisit oleh user melalui `ask_question` pada 2026-12-10 ("Setuju dengan spec lengkap — ubah status ke Ready dan langsung mulai implementasi").
- **Context7 checkpoint:** `/vercel/next.js` (verifikasi `redirect` di App Router Server Component) dan `/drizzle-team/drizzle-orm-docs` (verifikasi `inArray` & `exists`/subquery PostgreSQL).

> Jangan menandai plan ini `Ready` atau memulai implementasi sebelum approval eksplisit pengguna diterima. Approval plan tidak menyetujui subagent, commit, remote access, atau deployment.

---

## Non-scope

- Tidak mengubah skema database (`packages/db/src/schema/`).
- Tidak menambah aksi write/retry baru ke Jubelio untuk `jubelioSalesOperations` (tetap read-only sesuai kebijakan keamanan provider; aksi *Periksa ulang aman* pada `jubelioStockOperations` tetap dipertahankan).
- Tidak mengubah halaman atau API `/admin/orders/follow-up`.
- Tidak menghapus endpoint `GET /api/admin/reviews/sales-operations` bila masih dipakai untuk mengambil `checkoutAttempts` secara terpisah, atau akan difokuskan/dipertahankan kompatibel untuk kebutuhan banner kondisional `checkoutAttempts` di `/admin/orders`.

---

## Rancangan Teknis (Technical Blueprint)

### Tabel File

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/admin/src/features/orders/order-issue-projection.ts` | create | Fungsi domain murni untuk mengevaluasi apakah sebuah order bermasalah (`salesOperations` `manual_review`, `fulfillmentBlockedReason`, `stockNeedsReview`, `paymentFailureReason`, `deliveryFailureCode`) dan memproyeksikan `OrderIssueSummary` (badge + ringkasan 1 baris). | modul domain murni | `apps/admin/src/features/orders/order-issue-projection.test.ts` |
| `apps/admin/src/features/orders/list-orders-repository.ts` | create | Query Drizzle terfokus untuk `GET /api/admin/orders` (pickup & all) dengan filter `issues=1`, pagination, search backend, branch scope, serta join/exists ke `jubelioSalesOperations` dan `jubelioStockOperations` (memindahkan query dari `route.ts` sesuai `maintainable-code`). | `-repository.ts` | `apps/admin/src/features/orders/order-issue-projection.test.ts` + E2E |
| `apps/admin/src/lib/delivery-work-list.ts` | modify | Tambah dukungan parameter opsional `issuesOnly?: boolean` serta sertakan proyeksi `issueSummary` (dari `order-issue-projection.ts`) pada tiap baris delivery tanpa memasukkan delivery normal `processing + paid`. | `-repository.ts` / query module | `apps/admin/src/lib/delivery-work-list.test.ts` (jika ada) / unit test baru |
| `apps/admin/src/app/api/admin/orders/route.ts` | modify | Parse query param `issues=1`, teruskan ke `listDeliveryWork` (delivery) atau `listOrdersRepository` (pickup/all), jaga kontrak HTTP dan contextual logging. | `route.ts` | E2E `admin-orders-error-consolidation-mock.spec.ts` |
| `apps/admin/src/features/orders/order-detail-diagnostics-repository.ts` | create | Query Drizzle terfokus untuk mengambil `salesOperations` (`jubelioSalesOperations`) milik order dan me-resolve nama admin dari tabel `users` untuk sekumpulan actor IDs (`packedBy`, `bookedBy`, `handedOverBy`, `deliveryFailureBy`, `deliveryManualBy`). | `-repository.ts` | `apps/admin/src/app/api/admin/orders/[id]/route.test.ts` |
| `apps/admin/src/app/api/admin/orders/[id]/route.ts` | modify | Panggil `order-detail-diagnostics-repository.ts` untuk menyertakan `salesOperations` dan `actorNames` (map `userId -> name`) dalam respons `GET /api/admin/orders/[id]`. | `route.ts` | `apps/admin/src/app/api/admin/orders/[id]/route.test.ts` |
| `apps/admin/src/components/AdminSidebar.tsx` | modify | Hapus entri `{ href: "/admin/orders/reviews", label: "Review Jubelio", ... }` dari `SIDEBAR_GROUPS`. | UI component | E2E `orders-presentation.spec.ts` & `phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/reviews/page.tsx` | modify | Ubah menjadi server redirect (`redirect("/admin/orders?issues=1")`) agar bookmark lama langsung menuju daftar pesanan bermasalah tanpa 404. | UI route | E2E `orders-presentation.spec.ts` & `checkout-attempt-review-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/checkout-attempts-banner.tsx` | create | Komponen banner/panel kondisional untuk menampilkan `checkoutAttempts` tertahan di atas tabel `/admin/orders` (hanya dirender jika jumlah > 0; dapat dibuka/tutup dengan disclosure aksesibel). | UI component | E2E `checkout-attempt-review-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/page.tsx` | modify | Tambah filter toggle **"Hanya bermasalah"** (`issues=1`), tampilkan badge kendala + ringkasan error + link ke `?tab=diagnostics` pada baris bermasalah, dan pasang `<CheckoutAttemptsBanner />` kondisional. | UI page | E2E `admin-orders-error-consolidation-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/order-summary-cards.tsx` | modify | Tambah tipe `SalesOperation` dan field `salesOperations?: SalesOperation[]`, `actorNames?: Record<string, string>` pada interface `OrderDetail`. | UI types/component | Typecheck L0 |
| `apps/admin/src/app/admin/orders/[id]/order-diagnostics-panel.tsx` | modify | Perombakan total UI/UX tab Diagnostik & Riwayat: standar `<Card>`, ringkasan kendala di atas, grid metadata ID Jubelio + daftar `salesOperations` & `lastError`, timeline aktivitas vertikal dengan nama admin, serta panel tracking & stok yang rapi. | UI component | E2E `admin-orders-error-consolidation-mock.spec.ts` + UX review |
| `apps/admin/src/app/admin/orders/[id]/page.tsx` | modify | Seragamkan 2 tab (*Pemenuhan & Ringkasan* | *Diagnostik & Riwayat*) untuk order **delivery** dan **pickup**, baca query `?tab=diagnostics`, dan perbarui `diagnosticsAttentionCount` agar mencakup `salesOperations` `manual_review`, `paymentFailureReason`, dan `deliveryFailureCode`. | UI page | E2E `admin-orders-error-consolidation-mock.spec.ts` |
| `e2e/admin/admin-orders-error-consolidation-mock.spec.ts` | create | Spec E2E mock deterministik untuk filter `issues=1` lintas halaman, badge/ringkasan error, link `?tab=diagnostics`, 2 tab seragam pickup & delivery, dan UI tab Diagnostik & Riwayat baru. | E2E test | `npm run verify:batch:e2e` |
| `e2e/admin/checkout-attempt-review-mock.spec.ts` | modify | Perbarui skenario UI agar memverifikasi banner kondisional `checkoutAttempts` di `/admin/orders` (termasuk redirect dari `/admin/orders/reviews`) dan tetap memverifikasi isolasi `own_branch`. | E2E test | `npm run verify:batch:e2e` |
| `e2e/admin/orders-presentation.spec.ts` | modify | Perbarui test sidebar: pastikan menu `"Review Jubelio"` sudah tidak ada, redirect `/admin/orders/reviews` bekerja, dan rute `/admin/orders*` tetap menyorot `"Pesanan"`. | E2E test | `npm run verify:batch:e2e` |
| `e2e/admin/phase1-admin-ux-mock.spec.ts` | modify | Perbarui assertion navigasi/halaman yang sebelumnya mengunjungi `/admin/orders/reviews` agar sesuai dengan penghapusan menu dan redirect baru. | E2E test | `npm run verify:batch:e2e` |

### Kontrak Export (tanpa body kode)

- `apps/admin/src/features/orders/order-issue-projection.ts`:
  - `export type OrderIssueKind = "sales_manual_review" | "fulfillment_blocked" | "stock_manual_review" | "payment_failed" | "delivery_failed"`
  - `export interface OrderIssueBadge { kind: OrderIssueKind; label: string; tone: "progress" | "failure" }`
  - `export interface OrderIssueSummary { hasIssue: boolean; badges: OrderIssueBadge[]; primaryMessage: string | null }`
  - `export function projectOrderIssueSummary(input: OrderIssueProjectionInput): OrderIssueSummary` — fungsi murni untuk membangun sinyal kendala dan ringkasan 1 baris error per pesanan.
- `apps/admin/src/features/orders/list-orders-repository.ts`:
  - `export async function listOrders(input: ListOrdersInput): Promise<ListOrdersResult>` — query berpaginasi untuk daftar pesanan (`pickup` / `all`) dengan branch scope, search backend, date filters, filter `issuesOnly`, dan `issueSummary`.
- `apps/admin/src/features/orders/order-detail-diagnostics-repository.ts`:
  - `export interface OrderSalesOperationRow { id: string; type: string; status: string; reference: string; salesOrderId: number | null; invoiceId: number | null; paymentId: number | null; attemptCount: number; dispatchedAt: string | null; confirmedAt: string | null; lastError: string | null; updatedAt: string }`
  - `export async function loadOrderDiagnosticsExtras(input: { orderId: string; actorIds: Array<string | null | undefined> }): Promise<{ salesOperations: OrderSalesOperationRow[]; actorNames: Record<string, string> }>` — memuat riwayat operasi sales Jubelio dan map nama admin dari tabel `users`.

### Keputusan Struktur Non-Obvious

- **Keputusan:** Mempertahankan `GET /api/admin/reviews/sales-operations` (hanya dipakai untuk membaca `checkoutAttempts` oleh `<CheckoutAttemptsBanner />` atau tetap kompatibel) daripada menggabungkan query `checkoutAttempts` ke dalam `GET /api/admin/orders`.
  - **Alasan:** `checkoutAttempts` tidak terikat filter/pagination/search tabel `orders`; memisahkan fetch-nya mencegah beban query berulang setiap kali operator mengetik di kotak pencarian atau pindah halaman di `/admin/orders`.
  - **Ditolak:** Menempelkan `checkoutAttempts` ke response `GET /api/admin/orders` (memperberat setiap request pagination/search dan merusak kesederhanaan kontrak list order).
- **Keputusan:** Mengalihkan `/admin/orders/reviews` via Next.js server `redirect("/admin/orders?issues=1")` daripada menghapus file route-nya total.
  - **Alasan:** Mencegah 404 pada bookmark operator atau tautan lama di dokumentasi/riwayat browser.
  - **Ditolak:** Menghapus `reviews/page.tsx` dan membiarkan 404.
- **Keputusan:** Memindahkan query Drizzle pickup/all dari `apps/admin/src/app/api/admin/orders/route.ts` ke `apps/admin/src/features/orders/list-orders-repository.ts` dan query tambahan detail ke `order-detail-diagnostics-repository.ts`.
  - **Alasan:** Memenuhi aturan `maintainable-code` bahwa kode baru/yang disentuh tidak menambah query Drizzle langsung di `route.ts`.
  - **Ditolak:** Menambah subquery `jubelioSalesOperations` dan `users` langsung di dalam `route.ts`.

### Discovery & Context7
- Tidak ada file yang belum diketahui (`discovery:` kosong — seluruh file terkait sudah diverifikasi langsung di repo).
- **Context7 checkpoint** wajib dijalankan sebelum menulis kode slice pertama yang menyentuh Next.js 16 `redirect` (`next/navigation`) dan Drizzle ORM (`inArray` / `exists`).

---

## Rancangan UX (UX Blueprint)

- **Tugas dan pengguna:** Operator admin (cabang maupun HQ) memantau pesanan harian, segera mengenali pesanan yang mengalami error/kendala (Jubelio, pembayaran, stok, fulfillment), dan memeriksa detail diagnostik teknis di satu tempat tanpa berpindah ke menu terpisah.
- **Halaman/pattern referensi:**
  - Daftar pesanan: `apps/admin/src/app/admin/orders/page.tsx` (toolbar filter, `AdminSearchInput`, `Table`, `AdminPagination`, `AdminStateFeedback`, `StatusBadge`).
  - Detail pesanan: `apps/admin/src/app/admin/orders/[id]/order-summary-cards.tsx` (`Card`, `CardContent className="p-6"`, grid 2 kolom, tipografi `font-semibold`, `text-sm`, `text-muted-foreground`).
- **Hierarki dan primary action:**
  - Di `/admin/orders`: tabel pesanan tetap dominan; banner `checkoutAttempts` kondisional hanya muncul bila ada data > 0 di atas toolbar/tabel; setiap baris bermasalah menampilkan badge + ringkasan error + tombol sekunder **"Lihat kendala"** (ke `?tab=diagnostics`) di sebelah **"Detail"**.
  - Di `/admin/orders/[id]` tab **Diagnostik & Riwayat**:
    1. **Card Ringkasan Kendala** (paling atas, hanya muncul bila ada error/blokir aktif) — tone `failure` atau `progress` sesuai jenis kendala.
    2. **Card Transaksi Jubelio** — grid metadata 3 kolom (`Sales Order ID`, `Invoice ID`, `Payment ID`) + daftar riwayat operasi sales (`create`, `invoice`, `payment`, `cancel`) dengan `StatusBadge`, waktu, percobaan, referensi, dan blok pesan `lastError` bila ada.
    3. **Card Riwayat Aktivitas Pengiriman** (khusus delivery) — timeline vertikal bersih (titik penanda + garis vertikal tipis, judul kejadian, `Badge` sumber `Admin` / `Kurir`, nama admin dari `actorNames`, waktu lokal terformat, dan detail status kurir di baris terpisah). Baris *Serah terima manual* hanya muncul bila memang tercatat.
    4. **Card Siklus Stok Jubelio** (hanya muncul bila `stockOperations.length > 0`) — mempertahankan tombol aksi *Periksa ulang aman* untuk status `manual_review`.
    5. **Card Diagnostik Tracking** (khusus delivery) — menampilkan ringkasan receipt yang diabaikan dalam daftar rapi (atau teks netral *"Tidak ada update tracking yang diabaikan."*), menggunakan disclosure ringan hanya bila jumlah item panjang, **bukan** `<details>` membungkus `<Card>`.

### Component Reuse Map

| Elemen | Existing / Baru | Path komponen | Catatan |
|---|---|---|---|
| Header halaman | Existing | `apps/admin/src/components/admin/patterns/AdminPageHeader.tsx` | Dipakai di `/admin/orders` dan `/admin/orders/[id]` |
| Search & Pagination | Existing | `apps/admin/src/components/admin/patterns/AdminSearchInput.tsx`, `AdminPagination.tsx` | Dipertahankan utuh di `/admin/orders` |
| Empty / Error / Loading | Existing | `apps/admin/src/components/admin/patterns/AdminStateFeedback.tsx` | `AdminEmptyState`, `AdminErrorBanner`, `AdminLoadingState` |
| Badge status semantik | Existing | `apps/admin/src/components/ui/status-badge.tsx` | Pakai `getStatusTone` + `getStatusToneClassName` |
| Card, Badge, Button, Tabs | Existing | `apps/admin/src/components/ui/{card,badge,button,tabs}.tsx` | Standar visual seluruh tab Diagnostik & Riwayat |
| Banner checkout tertahan | Baru (app-local) | `apps/admin/src/app/admin/orders/checkout-attempts-banner.tsx` | Kondisional (muncul hanya jika `attempts.length > 0`) |

### Kontrak List/Table Lintas UX & Backend (`/admin/orders`)

- **Sumber data & cakupan search:** Backend `GET /api/admin/orders` mencakup seluruh dataset sesuai `branchScope` pengguna (`own_branch` vs `all_branches`), bukan filter browser atas current page.
- **Pagination & sorting:** Server-side pagination tetap **20 item per halaman**, sorting stabil (`createdAt ASC, id ASC`), reset `page` ke 1 setiap kali filter `issues`, `tab`, `queue`, `stage`, `status`, `branchId`, `search`, atau tanggal berubah.
- **URL State:** Menambahkan parameter `issues=1` di query string `/admin/orders` (disertakan dalam `returnTo` saat membuka detail pesanan agar tombol *Kembali ke Pesanan* mempertahankan filter).
- **Definisi `issues=1`:** Order memiliki minimal satu dari: `jubelioSalesOperations.status = 'manual_review'`, `fulfillmentBlockedReason IS NOT NULL`, `jubelioStockOperations.status = 'manual_review'`, `paymentStatus = 'failed'` / `paymentFailureReason IS NOT NULL`, atau `deliveryFailureCode IS NOT NULL`. Order delivery `processing + paid` yang verified dan tanpa kendala **tidak** termasuk.
- **Banner `checkoutAttempts`:** Diambil sekali saat mount (dan saat tombol muat ulang banner diklik) dari `GET /api/admin/reviews/sales-operations` dengan branch scope server-side; tidak memengaruhi pagination tabel pesanan.

### State Matrix (Copy Final Bahasa Indonesia)

| Layar / Komponen | Idle | Loading | Empty | Error | Sukses | Disabled / Tanpa Izin | Unsaved |
|---|---|---|---|---|---|---|---|
| **Filter "Hanya bermasalah" (`/admin/orders`)** | Tombol toggle/checkbox *"Hanya bermasalah"* (aktif saat `issues=1`) | Disabled ringan saat tabel sedang memuat | Mengikuti `AdminEmptyState`: *"Tidak ada pesanan bermasalah yang cocok. Sesuaikan filter atau pencarian."* | `AdminErrorBanner`: *"Daftar pesanan belum berhasil dimuat."* + tombol *Coba lagi* | Menampilkan baris bermasalah dengan `StatusBadge` kendala, 1 baris ringkasan error, dan tombol *Lihat kendala* | Tidak tampil jika user tidak punya izin `orders:view` | N/A (langsung sinkron ke URL) |
| **Banner Checkout Tertahan (`/admin/orders`)** | Tersembunyi saat 0 item; saat > 0 tampil banner tone `progress`: *"Ada N checkout belum selesai sebelum pesanan terbentuk"* + tombol *Lihat detail* / *Tutup* | Tidak memblokir tabel (silent load; tidak menampilkan skeleton kosong) | Tidak dirender (halaman bersih) | Tidak memblokir tabel pesanan; tampilkan pesan ringkas dalam banner *"Status checkout tertahan belum berhasil diperiksa."* + tombol *Muat ulang* | Menampilkan daftar kartu ringkas per attempt (`requestKey`, status, tahap, customer, cabang, waktu, `failureCode`, tanpa link order) | Scope `own_branch` otomatis hanya menerima data cabangnya | N/A |
| **Tab Diagnostik & Riwayat (`/admin/orders/[id]`)** | Tab *"Diagnostik & Riwayat"* dengan badge angka bila `diagnosticsAttentionCount > 0`; menampilkan Card terstruktur | Mengikuti loading halaman detail (`AdminLoadingState`) | Jika tanpa kendala: Card Ringkasan Kendala tidak dirender; Riwayat Operasi Jubelio menampilkan *"Belum ada catatan operasi sales Jubelio."*; Aktivitas Pengiriman menampilkan *"Belum ada aktivitas pengiriman tercatat."*; Diagnostik Tracking menampilkan *"Tidak ada update tracking yang diabaikan."* | Jika ada error: Card Ringkasan Kendala tampil paling atas (tone `failure`/`progress`); pada riwayat operasi Jubelio, `lastError` tampil dalam kotak berborder warna semantik | Semua ID remote, riwayat operasi, timeline nama admin, dan status stok tampil rapi; tombol *Periksa ulang aman* memicu recheck + toast hasil | Tombol *Periksa ulang aman* hanya muncul jika `canEditOrders` (dan `canFulfillDelivery` untuk delivery); nonaktif + spinner saat `recheckingOperationId === op.id` | N/A (read-only kecuali aksi recheck stok) |

- **Viewport & Responsive:**
  - Desktop (`1280×800`): grid 3 kolom untuk ID remote Jubelio; layout timeline & metadata leluasa tanpa teks menumpuk.
  - Mobile (`390×844`): grid metadata menjadi 1 kolom; tabel `/admin/orders` tetap di dalam container `overflow-x-auto` tanpa overflow horizontal halaman (`scrollWidth <= innerWidth`); tab list dapat di-scroll horizontal dengan rapi.
- **Accessibility:**
  - Tombol toggle filter *"Hanya bermasalah"* memakai `aria-pressed` (atau checkbox dengan `<Label>` nyata).
  - Disclosure banner `checkoutAttempts` memakai `<button type="button" aria-expanded={open}>` dengan focus ring terlihat.
  - Seluruh status memakai `StatusBadge` (bukan warna saja — label teks selalu jelas).
  - Tab *Pemenuhan & Ringkasan* dan *Diagnostik & Riwayat* memakai Radix `Tabs` existing (keyboard arrow navigation & `aria-selected`).

---

## Testing Decisions

- **Prinsip:** Uji perilaku di public seams saja (fungsi proyeksi domain, endpoint API, dan perilaku user-visible di Playwright mock E2E). Tidak ada assertion terhadap detail internal/private helper.
- **Prior art:**
  - Unit route test: `apps/admin/src/app/api/admin/orders/[id]/route.test.ts`
  - E2E mock: `e2e/admin/checkout-attempt-review-mock.spec.ts`, `e2e/admin/orders-presentation.spec.ts`, `e2e/admin/phase1-admin-ux-mock.spec.ts`
- **Verification ladder (`AGENTS.md` §5):**
  - **L0 (per slice):** `npm run verify:types:admin`
  - **L1 (per slice TDD):** `npm run verify:unit:slice -- apps/admin/src/features/orders/order-issue-projection.test.ts apps/admin/src/app/api/admin/orders/[id]/route.test.ts`
  - **L2 (final gate setelah terintegrasi):** `npm run test:unit`, `npm run verify:batch:e2e -- e2e/admin/admin-orders-error-consolidation-mock.spec.ts e2e/admin/checkout-attempt-review-mock.spec.ts e2e/admin/orders-presentation.spec.ts e2e/admin/phase1-admin-ux-mock.spec.ts`, serta rendered browser UX review pada desktop (1280px) & mobile (390px).

---

## Fitur & Urutan Vertical Slice

| # | Fitur | Status | verify: | Catatan |
|---|---|---|---|---|
| 1 | **Slice 1 — Backend & UI Konsolidasi `/admin/orders` + Hapus menu `/admin/orders/reviews`** (`order-issue-projection`, `list-orders-repository`, `delivery-work-list`, `api/admin/orders`, `AdminSidebar`, redirect `reviews/page.tsx`, `CheckoutAttemptsBanner`, filter `issues=1` + badge error di `orders/page.tsx`) | Done | Unit `order-issue-projection.test.ts` (5/5) + `verify:types:admin` + E2E (`phase1-admin-ux-mock` 5/5, `admin-orders-error-consolidation-mock` 3/3) | Vertical slice langsung terlihat di daftar pesanan & navigasi |
| 2 | **Slice 2 — Backend & Perombakan Total Tab "Diagnostik & Riwayat" di `/admin/orders/[id]`** (`order-detail-diagnostics-repository`, `api/admin/orders/[id]`, 2 tab seragam pickup & delivery + `?tab=diagnostics` + `diagnosticsAttentionCount`, redesign total `OrderDiagnosticsPanel`) | Done | Unit `api/admin/orders/[id]/route.test.ts` (10/10) + `verify:types:admin` + E2E `admin-orders-error-consolidation-mock` (3/3) + rendered browser UX review desktop & mobile | Vertical slice langsung terlihat di detail pesanan delivery & pickup |
| 3 | **Slice 3 — Dokumentasi & Final Gate Verification** (update plan/index, jalankan L2 unit + E2E mock batch + `lint:admin` + rendered UX review) | Done | Semua AC-01 s.d. AC-07 `Verified` | Selesai 2026-12-10 |

---

## Deviation log

| Ticket / slice | Rencana (path/kontrak) | Aktual | Alasan | Dampak |
|---|---|---|---|---|
| — | — | — | — | — |

---

## Open questions

- Tidak ada pertanyaan terbuka yang memblokir `Ready`. Menunggu persetujuan eksplisit pengguna atas keseluruhan dokumen spec ini.

---

## Retirement checklist (saat plan mencapai Done)

- [ ] Semua fitur (Slice 1–3) lulus `verify:` sesuai `AGENTS.md` §5.
- [ ] Seluruh baris AC-01 s.d. AC-07 berstatus `Verified` dengan bukti nyata (unit, E2E mock, dan rendered UX review).
- [ ] Konten enduring diekstrak/diperbarui ke `docs/` sesuai `docs/README.md`.
- [ ] File plan ini tetap disimpan di `.scratch/orders-presentation/plan/`.
- [ ] Entri di [`../index.md`](../index.md) diperbarui ke **Done** dengan tanggal dan ringkasan bukti verifikasi.
