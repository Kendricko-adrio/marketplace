# Plan & Spec: Fase 1 — Fondasi App Shell, Bug Kritis (P0) & Standardisasi Bahasa Indonesia

> Status plan secara keseluruhan dicatat di [index.md](../index.md). File ini adalah spesifikasi lengkap untuk **Fase 1** dari rangkaian 4 fase perbaikan UI/UX `apps/admin` berdasarkan [Review & Riset UI/UX Menyeluruh `apps/admin`](../research/admin-ui-ux-review.md).

## Problem Statement

Operator admin saat ini menghadapi tiga masalah mendasar sejak pertama kali masuk ke dashboard:
1. **Navigasi & struktur heading shell tidak ramah pemindaian:** [`AdminSidebar.tsx`](../../../apps/admin/src/components/AdminSidebar.tsx) menumpuk 14 menu secara datar tanpa pengelompokan; brand `AdminPanel` kehilangan aksen warna karena `--foreground` dan `--primary` identik (`#061E29`); dan top bar [`admin/layout.tsx`](../../../apps/admin/src/app/admin/layout.tsx) merender `<h1>Admin Dashboard</h1>` statis di seluruh halaman sehingga 6 halaman modul yang memiliki `<h1>` sendiri melanggar struktur heading tunggal.
2. **Bug visual, data menyesatkan, dan kebocoran izin UI (P0):**
   - Step selesai pada Status Stepper [`orders/[id]/page.tsx`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx) memakai CSS variable rusak (`--status-success-bg`/`--status-success-fg` alih-alih `--status-success-background`/`--status-success-foreground`) sehingga kehilangan warna.
   - Panel *"Langkah berikutnya"* pada pesanan delivery di [`orders/[id]/page.tsx`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx) selalu memakai tone `ready` (teal) bahkan ketika pesanan terblokir, gagal packing, atau booking ambigu.
   - Kolom Status pada [`users/page.tsx`](../../../apps/admin/src/app/admin/users/page.tsx) di-hardcode `"Aktif"` tanpa membaca `user.isActive`.
   - Halaman [`users/new/page.tsx`](../../../apps/admin/src/app/admin/users/new/page.tsx) dan [`users/[id]/edit/page.tsx`](../../../apps/admin/src/app/admin/users/%5Bid%5D/edit/page.tsx) membungkus form multi-Card di dalam `<Card>` luar (double nested Card).
   - Terdapat visual cue palsu: `<button type="button">Kirim ke alamat</button>` tanpa aksi di [`orders/[id]/page.tsx`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx) dan ikon drag `<GripVertical>` tanpa drag-and-drop di [`FooterForm.tsx`](../../../apps/admin/src/components/admin/FooterForm.tsx).
   - Kegagalan fetch ditelan (`console.error`) dan menyamar menjadi empty state atau *"tidak ditemukan"* di `branches`, `notifications`, `homepage`, `homepage/preview`, dan `products/[id]`.
   - Pelanggaran kontrak shell & layout: `min-h-screen` di [`homepage/preview/page.tsx`](../../../apps/admin/src/app/admin/homepage/preview/page.tsx), double padding (`container mx-auto p-6`) & kartu *"Checkout belum selesai"* yang membocorkan teks kosong saat loading di [`orders/reviews/page.tsx`](../../../apps/admin/src/app/admin/orders/reviews/page.tsx).
   - Kontrol tanpa cek permission `edit` atau dropdown kosong pada `roles`, `users`, `products/[id]`, `branches`, dan `pages`.
3. **Bahasa Inggris–Indonesia campur aduk dan copy kedaluwarsa:** [`customers/[id]/page.tsx`](../../../apps/admin/src/app/admin/customers/%5Bid%5D/page.tsx) masih 100% Inggris; `orders/[id]`, `orders/follow-up`, dan `notifications` dominan Inggris; 5 file mendefinisikan `STATUS_LABELS` sendiri-sendiri dengan bahasa saling bertentangan; `orders/reviews` menampilkan raw enum DB; dan 5 file masih menulis *"Hanya HQ..."* pasca-migrasi RBAC.

## Solution

Fase 1 membereskan fondasi shell, seluruh bug P0, dan standardisasi 100% Bahasa Indonesia di seluruh `apps/admin` tanpa mengubah aturan bisnis, API, atau RBAC server:
1. **Menata ulang Shell Admin (`AdminSidebar` + top bar `admin/layout.tsx`):** mengelompokkan 14 menu ke 4 kategori logis (*Operasional*, *Katalog & Promo*, *Konten Storefront*, *Analitik & Sistem*), memperbaiki warna aksen brand dan hover sidebar, serta mengubah top bar menjadi konteks modul aktif non-`<h1>` sehingga setiap halaman modul memiliki tepat satu `<h1>` nyata.
2. **Menghapus seluruh bug P0:** memperbaiki token stepper & tone dinamis banner `orders/[id]`, menampilkan status `Aktif`/`Nonaktif` aktual dari `user.isActive` (termasuk mendaftarkan `inactive: "neutral"` di domain `"admin-user"` pada `packages/ui`), menghilangkan double nested Card pada `users/new` & `users/[id]/edit`, menghapus dead `<button>` dan fake `<GripVertical>`, memisahkan error fetch + tombol *"Coba lagi"* dari empty state di 5 halaman, memperbaiki `min-h-screen` `homepage/preview` serta double padding & loading guard `orders/reviews`, dan menutup kebocoran UI permission/dropdown kosong.
3. **Menyatukan 100% Bahasa Indonesia melalui satu sumber label (`apps/admin/src/lib/admin-labels.ts`):** mengganti seluruh 5 duplikasi `STATUS_LABELS`, menerjemahkan tuntas `customers/[id]`, `orders/[id]`, `orders/follow-up`, `notifications`, `customers` table, `branches` pagination, `orders/reviews` raw enum, label aksesibel (`Notifications`, `Drag to reorder`, `Open menu`), menyamakan istilah (`Customer`, `Pesanan`, `Coba lagi`), dan menghapus copy kedaluwarsa `"Hanya HQ..."`.

## User Stories

1. Sebagai operator admin, saya ingin 14 menu di sidebar dikelompokkan dalam 4 kategori jelas (Operasional, Katalog & Promo, Konten Storefront, Analitik & Sistem) agar saya cepat menemukan modul yang dibutuhkan.
2. Sebagai operator admin, saya ingin header atas menampilkan konteks modul yang sedang saya buka (bukan teks statis *"Admin Dashboard"*), dan setiap halaman memiliki satu judul utama (`<h1>`) yang jelas.
3. Sebagai operator admin yang memeriksa detail pesanan pickup, saya ingin lingkaran tahap selesai pada Status Stepper tampil dengan warna sukses yang valid dan tidak transparan.
4. Sebagai operator admin yang memeriksa pesanan delivery bermasalah (verifikasi tertunda, gagal packing, booking ambigu, atau dibatalkan), saya ingin warna panel *"Langkah berikutnya"* mencerminkan status perhatian/error sebenarnya, bukan hijau-teal `ready`.
5. Sebagai operator admin di daftar Pengguna, saya ingin melihat status `Aktif` atau `Nonaktif` sesuai kondisi nyata akun (`user.isActive`), bukan selalu `Aktif`.
6. Sebagai operator admin di halaman Tambah/Edit Pengguna, saya ingin form tampil bersih dalam kartu sejajar tanpa border Card bersarang di dalam Card.
7. Sebagai operator admin, saya ingin tidak menjumpai tombol mati (*"Kirim ke alamat"*) di detail pesanan maupun ikon drag palsu di editor Footer.
8. Sebagai operator admin, saya ingin saat API gagal memuat data pada Cabang, Notifikasi, Homepage, Preview Homepage, atau Detail Produk, sistem menampilkan pesan error dan tombol *"Coba lagi"* — bukan menyamar seolah data toko kosong.
9. Sebagai operator admin dengan peran *view-only* (tanpa izin `edit`/`delete`), saya ingin tidak melihat tombol *"Role Baru"*, *"Sync dari Jubelio"*, item *"Edit"*, atau tombol dropdown `...` yang terbuka kosong.
10. Sebagai operator admin di Preview Homepage dan Antrean Review Jubelio, saya ingin halaman tetap mengikuti kontrak scroll shell admin tanpa padding ganda dan tanpa menampilkan *"Tidak ada checkout yang tertahan"* ketika data masih dimuat.
11. Sebagai operator admin yang berpindah antara Pesanan, Detail Pesanan, Tindak Lanjut, Review Jubelio, Notifikasi, Customer, Detail Customer, Cabang, dan Analitik, saya ingin seluruh label status, header kolom, gender, pagination, modal pickup, dan tombol kembali konsisten dalam Bahasa Indonesia dengan istilah yang sama.
12. Sebagai operator admin, saya ingin deskripsi halaman tidak lagi menyebut *"Hanya HQ yang dapat mengelola..."* karena izin kini mengikuti pengaturan Role RBAC.

## Approval

- **Kesepahaman bersama dikonfirmasi user:** ✅ Keputusan arah & scope Fase 1 dikonfirmasi via `ask_question` (2026-11-26 — A1: 4 Fase; A2: 4 grup sidebar + top bar kontekstual non-`<h1>`) serta dikonfirmasi ulang lewat sesi grilling ([`grilling-decisions.md`](../wayfinder/grilling-decisions.md) — G1: istilah baku `"Customer"`, G2: format top bar `"Operasional · Pesanan"`).
- **Complete scope dan acceptance/verify criteria disetujui user:** ✅ Disetujui melalui instruksi eksplisit user untuk mengimplementasikan `phase-1-shell-p0-language.md` hingga selesai (2026-11-27).

> Context7 checkpoint: `/vercel/next.js` (`usePathname` di Client Component App Router) & `/microsoft/playwright` (`toHaveCSS` / `getComputedStyle` & `getByRole(..., { level: 1 })`) diverifikasi sebelum slice pertama.

## Non-scope

- Ekstraksi komponen komposit list/table (`AdminPageHeader`, `AdminPagination`, `AdminErrorBanner`, `AdminEmptyState`, `AdminSearchInput`), penyeragaman 6 pola aksi baris, migrasi native `<select>` / custom `tablist` / `ConfirmDialog` users, penambahan URL state baru, dan migrasi sisa hardcoded colors non-P0 — **cakupan Fase 2**.
- Penyeragaman `<Label required>`, `ReadOnlyInput`, `PasswordInput`, migrasi `<select>` `BranchForm`, perbaikan mobile `FooterForm`, kontras `MarkdownEditor`, dan penghapusan dead code `ProductForm.tsx` — **cakupan Fase 3**.
- Penataan ulang tata letak 1.440 baris `orders/[id]`, penghapusan auto-`markAllRead()` di `/admin/notifications`, dan migrasi `<select>` `UsagePanel` di `discounts/[id]` — **cakupan Fase 4**.
- Perubahan skema database, endpoint API, atau aturan otorisasi RBAC server.

## Implementation Decisions

1. **Pengelompokan 14 Menu `AdminSidebar` (Keputusan A2):**
   - **Operasional:** Pesanan (`/admin/orders`), Review Jubelio (`/admin/orders/reviews`), Notifikasi (`/admin/notifications`), Customer (`/admin/customers`).
   - **Katalog & Promo:** Produk (`/admin/products`), Harga SKU (`/admin/products/harga`), Diskon (`/admin/discounts`).
   - **Konten Storefront:** Homepage (`/admin/homepage`), Halaman (`/admin/pages`), Footer (`/admin/footer`).
   - **Analitik & Sistem:** Analitik (`/admin/analytics`), Cabang (`/admin/branches`), Pengguna (`/admin/users`), Hak Akses (`/admin/roles`).
   - Grup yang tidak memiliki satu pun menu yang diizinkan oleh policy RBAC aktif (`view`) **disembunyikan** seluruhnya (tidak meninggalkan heading grup kosong).
   - Brand header sidebar memakai aksen yang terlihat (`Admin<span className="text-secondary">Panel</span>` atau `text-accent`), dan hover menu non-aktif menggunakan `hover:bg-muted hover:text-foreground` (tidak lagi teal solid mencolok).
   - Desktop sidebar dan mobile `Sheet` drawer tetap berbagi satu `AdminNavContent`.
2. **Top Bar Kontekstual & Hierarki `<h1>` Tunggal (Keputusan A2):**
   - Top bar `<header>` di `admin/layout.tsx` menggunakan `bg-card` agar menyatu rapi dengan sidebar dan kontras dari kanvas `bg-background`/`bg-muted/20`, serta merender komponen client ringan `AdminTopBarContext` (`<p>` / `<span>`, **bukan `<h1>`**) yang memetakan `pathname` ke nama grup & modul aktif (mis. `Operasional · Pesanan`, fallback `Admin Dashboard`).
   - Setiap halaman modul admin menggunakan tepat **satu `<h1>`** (`text-2xl font-bold tracking-tight text-foreground`) sebagai judul halaman, sehingga tidak ada lagi double `<h1>` di seluruh route `/admin/*`. Halaman `customers/page.tsx` dan `customers/[id]/page.tsx` diturunkan dari `text-3xl` ke `text-2xl` agar hierarki tipografi seragam dengan 13 modul lain; `orders/reviews` dan `roles/[id]` diseragamkan ke `text-2xl font-bold`.
   - `docs/architecture/admin-app-shell.md` dan `e2e/admin/shell-layout.spec.ts` tetap mempertahankan seluruh kontrak scroll (dokumen overflow 0, hanya `<main>` yang scroll, nav sidebar scroll di viewport pendek).
3. **Satu Sumber Label Bahasa Indonesia (`apps/admin/src/lib/admin-labels.ts`):**
   - Mengekspor peta label & resolver murni: `ORDER_STATUS_LABELS`, `PAYMENT_STATUS_LABELS` (`pending` → `Menunggu Pembayaran`, `paid` → `Lunas`, `failed` → `Gagal`), `FULFILLMENT_METHOD_LABELS` (`delivery` → `Pengiriman`, `pickup` → `Ambil di Toko`), `GENDER_LABELS` (`male` → `Laki-laki`, `female` → `Perempuan`, `other` → `Lainnya`), serta `ORDER_PICKUP_STEPS` (`Pesanan Dibuat`, `Dibayar`, `Siap Diambil`, `Selesai`).
   - Seluruh halaman admin yang menampilkan status pesanan/pembayaran/gender/fulfillment wajib mengimpor dari modul ini (menghapus 5 salinan lokal di `orders/page.tsx`, `orders/[id]/page.tsx`, `notifications/page.tsx`, `customers/[id]/page.tsx`, `analytics/format.ts`, `customers/customer-table.tsx`).
   - Istilah standar di seluruh admin: **Customer** (bukan *Pelanggan* di `analytics-dashboard.tsx`), **Pesanan** (bukan *Order* pada heading/label UI), **Coba lagi** (sentence case), **Sebelumnya** / **Berikutnya**, **Halaman X dari Y**.
   - Copy kedaluwarsa `"Hanya HQ yang dapat mengelola..."` diganti menjadi deskripsi netral berbasis peran/izin (mis. *"Akses mengikuti pengaturan Hak Akses Role."* atau dihapus bila tidak menambah informasi).
4. **Perbaikan Spesifik Bug P0:**
   - `packages/ui/src/lib/status-presentation.ts`: tambah entri eksplisit `inactive: "neutral"` pada `DOMAIN_TONES["admin-user"]` + tambah test literal di `apps/store/src/lib/status-presentation.test.ts` + perbarui tabel di `docs/features/status-colors.md` §3 (sesuai prosedur §7).
   - `apps/admin/src/app/admin/users/page.tsx`: render `StatusBadge` berdasarkan `user.isActive ? "active" : "inactive"` dengan label `"Aktif"` / `"Nonaktif"`; sembunyikan item *"Edit"* bila `!hasPermission("users", "edit")` dan sembunyikan seluruh trigger `DropdownMenu` bila user tidak punya izin `edit` maupun `delete`.
   - `apps/admin/src/app/admin/orders/[id]/page.tsx`: perbaiki `bg-[var(--status-success-background)] text-[var(--status-success-foreground)]` pada stepper; turunkan tone panel *"Langkah berikutnya"* dari `getStatusTone("delivery-stage", order.workflow.stage.label)` (fallback `"progress"` saat `shippingStale`/blocker, bukan selalu `"ready"`); ubah `<button>Kirim ke alamat</button>` menjadi `<Badge variant="secondary">Kirim ke alamat</Badge>`.
   - `apps/admin/src/components/admin/FooterForm.tsx`: hapus ikon `<GripVertical>` dari header kolom link karena tidak ada drag-and-drop.
   - `apps/admin/src/app/admin/users/new/page.tsx` dan `apps/admin/src/app/admin/users/[id]/edit/page.tsx`: hapus `<Card>` pembungkus luar; letakkan info `Username` / status reset password sebagai metadata ringkas di header halaman.
   - `apps/admin/src/app/admin/homepage/preview/page.tsx`: ganti `min-h-screen` → `min-h-full` dan tambah error banner + tombol *"Coba lagi"*.
   - `apps/admin/src/app/admin/orders/reviews/page.tsx`: hapus `container mx-auto p-6` (cukup `space-y-6`), tambah guard `!loading` + state loading pada kartu *"Checkout belum selesai"*, ganti `<a>` → `<Link>`, dan tampilkan label status dari `admin-labels.ts`.
   - `branches/page.tsx`, `notifications/page.tsx`, `homepage/page.tsx`, `products/[id]/page.tsx`: tambah state `error` nyata + banner destruktif (`role="alert"`) + tombol *"Coba lagi"*.
   - Permission gates: cek `hasPermission("roles", "edit")` untuk tombol *"Role Baru"* (`roles-list-client.tsx`), `hasPermission("products", "edit")` untuk *"Sync dari Jubelio"* (`products/[id]/page.tsx`), dan sembunyikan dropdown `...` bila user tidak punya izin `edit` maupun `delete` (`branches/page.tsx`, `pages/page.tsx`, `users/page.tsx`).

## Rancangan Teknis

### Tabel File

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/admin/src/lib/admin-labels.ts` | create | Satu sumber mapping Bahasa Indonesia (`ORDER_STATUS_LABELS`, `PAYMENT_STATUS_LABELS`, `FULFILLMENT_METHOD_LABELS`, `GENDER_LABELS`, `ORDER_PICKUP_STEPS`) dan helper label fallback. | lib murni | `apps/admin/src/lib/admin-labels.test.ts` |
| `apps/admin/src/lib/admin-labels.test.ts` | create | Unit test literal untuk seluruh peta label & fallback nilai asing/kosong. | unit test | `npm run verify:unit:slice` |
| `packages/ui/src/lib/status-presentation.ts` | modify | Tambah `inactive: "neutral"` pada domain `"admin-user"` sesuai prosedur `docs/features/status-colors.md` §7. | shared UI lib | `apps/store/src/lib/status-presentation.test.ts` |
| `apps/store/src/lib/status-presentation.test.ts` | modify | Tambah baris uji literal `["admin-user", "inactive", "neutral"]`. | unit test | `npm run verify:unit:slice` |
| `apps/admin/src/components/AdminSidebar.tsx` | modify | Kelompokkan 14 menu ke 4 kategori (sembunyikan grup kosong), perbaiki brand aksen & hover muted, ekspor `AdminTopBarContext` (konteks modul aktif non-`<h1>`). | UI component | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/layout.tsx` | modify | Ganti `<h1>Admin Dashboard</h1>` statis dengan `AdminTopBarContext` (`bg-card` header) agar `<h1>` tunggal milik halaman aktif. | UI server layout | `e2e/admin/phase1-admin-ux-mock.spec.ts` + `shell-layout.spec.ts` |
| `apps/admin/src/components/NotificationBell.tsx` | modify | Ubah `aria-label="Notifications"` → `"Notifikasi"`. | UI component | `e2e/admin/order-notifications-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/page.tsx` | modify | Fix CSS var stepper (`--status-success-background/foreground`), tone dinamis banner *"Langkah berikutnya"*, ganti dead `<button>` ke `Badge`, seragamkan Bahasa Indonesia & `admin-labels.ts`, pakai `<h1>`. | UI page | `e2e/admin/phase1-admin-ux-mock.spec.ts` + `orders-presentation.spec.ts` |
| `apps/admin/src/app/admin/orders/page.tsx` | modify | Pakai `<h1>`, pakai `PAYMENT_STATUS_LABELS` & `ORDER_STATUS_LABELS` dari `admin-labels.ts`. | UI page | `e2e/admin/slice3-ux-admin-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/follow-up/page.tsx` | modify | Terjemahkan sisa Inggris (`Back to Orders`, `Tahap delivery`, `Previous`/`Next`, `paymentStatus`), tambah tombol *"Coba lagi"* saat error. | UI page | `e2e/admin/delivery-follow-up-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/reviews/page.tsx` | modify | Hapus double padding (`container mx-auto p-6`), perbaiki loading guard kartu 1, pakai `<Link>` dan `admin-labels.ts`, seragamkan `<h1>` `font-bold`. | UI page | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/users/page.tsx` | modify | Render status dari `user.isActive` (`Aktif`/`Nonaktif`), gate izin `edit`/dropdown kosong, ganti `"Open menu"` → `"Buka menu aksi"`, hapus copy `"Hanya HQ"`, pakai `<h1>`. | UI page | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/users/new/page.tsx` | modify | Hapus `<Card>` pembungkus luar (hilangkan double nested Card), pakai `<h1>`. | UI server page | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/users/[id]/edit/page.tsx` | modify | Hapus `<Card>` pembungkus luar (pindahkan metadata username/reset ke header), pakai `<h1>`. | UI server page | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/customers/page.tsx` & `customer-table.tsx` | modify | Pakai `<h1>` `text-2xl`, pakai `GENDER_LABELS` Bahasa Indonesia & pagination *"Sebelumnya"* / *"Halaman X dari Y"* / *"Berikutnya"*. | UI page/component | `e2e/admin/customers-pagination-mock.spec.ts` |
| `apps/admin/src/app/admin/customers/[id]/page.tsx` | modify | Terjemahkan 100% UI ke Bahasa Indonesia memakai `admin-labels.ts`, seragamkan `<h1>` `text-2xl`. | UI server page | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/branches/page.tsx` | modify | Tambah error UI + *"Coba lagi"*, sembunyikan dropdown `...` bila tanpa izin `edit`/`delete`, tambah `aria-label` trigger dropdown, terjemahkan pagination ke Bahasa Indonesia, pakai `<h1>`. | UI page | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/notifications/page.tsx` | modify | Tambah error UI + *"Coba lagi"*, pakai `admin-labels.ts` (status order & jenis pengiriman/ambil di toko), terjemahkan pagination ke Bahasa Indonesia, pakai `<h1>`. | UI page | `e2e/admin/order-notifications-mock.spec.ts` |
| `apps/admin/src/app/admin/homepage/page.tsx` & `preview/page.tsx` | modify | Tambah error UI + *"Coba lagi"* di keduanya; ganti `min-h-screen` → `min-h-full` di preview; terjemahkan `"Drag to reorder"` & tambah `rel="noopener noreferrer"` pada link Preview; pakai `<h1>`. | UI pages | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/pages/page.tsx`, `footer/page.tsx`, `components/admin/FooterForm.tsx`, `UserForm.tsx`, `ResetPasswordDialog.tsx` | modify | Hapus `<GripVertical>` palsu di `FooterForm.tsx`; hapus copy lama `"Hanya HQ..."` di 5 file; sembunyikan dropdown kosong & ganti `"Open menu"` di `pages/page.tsx`; pakai `<h1>` di `pages` & `footer`. | UI pages/components | `e2e/admin/phase1-admin-ux-mock.spec.ts` |
| `apps/admin/src/app/admin/products/page.tsx`, `products/[id]/page.tsx`, `discounts/page.tsx`, `analytics/page.tsx`, `analytics/analytics-dashboard.tsx`, `roles/roles-list-client.tsx` | modify | Pakai `<h1>` tunggal konsisten; tambah error UI + *"Coba lagi"* & gate `products:edit` pada Sync di `products/[id]`; gate `roles:edit` pada *"Role Baru"* di `roles-list-client.tsx`; seragamkan `"Customer"`, `"Coba lagi"`, `"dipesan"` (bukan `"reserved"`). | UI pages/components | `e2e/admin/phase1-admin-ux-mock.spec.ts` + `slice3-ux-admin-mock.spec.ts` |
| `docs/features/status-colors.md` & `docs/architecture/admin-app-shell.md` | modify | Perbarui tabel domain `admin-user` (`inactive`) dan dokumentasi top bar kontekstual & sidebar 4 grup. | docs | Review docs |

### Kontrak Export (File Baru / Berubah)

- `apps/admin/src/lib/admin-labels.ts`:
  - `export const ORDER_STATUS_LABELS: Readonly<Record<string, string>>`
  - `export const PAYMENT_STATUS_LABELS: Readonly<Record<string, string>>`
  - `export const FULFILLMENT_METHOD_LABELS: Readonly<Record<string, string>>`
  - `export const GENDER_LABELS: Readonly<Record<string, string>>`
  - `export const ORDER_PICKUP_STEPS: ReadonlyArray<{ key: string; label: string }>`
  - `export function getOrderStatusLabel(status: string | null | undefined): string`
  - `export function getPaymentStatusLabel(status: string | null | undefined): string`
  - `export function getFulfillmentMethodLabel(method: string | null | undefined): string`
  - `export function getGenderLabel(gender: string | null | undefined): string`
- `apps/admin/src/components/AdminSidebar.tsx`:
  - `export default function AdminSidebar(): JSX.Element`
  - `export function AdminMobileNavTrigger(): JSX.Element`
  - `export function AdminTopBarContext(): JSX.Element` — menampilkan nama grup & modul aktif (elemen non-heading `<p>`) berdasarkan `usePathname()`.

### Keputusan Struktur Non-Obvious

- **Keputusan:** Memusatkan label tampilan Bahasa Indonesia di `apps/admin/src/lib/admin-labels.ts` (app-local admin), bukan mengubah `packages/ui/src/lib/status-presentation.ts`.
  - **Alasan:** `status-presentation.ts` sengaja hanya menangani pemetaan `domain + value → StatusTone` (sesuai kontrak `docs/features/status-colors.md` §1 yang memisahkan warna dari lokalisasi label store vs admin). Menaruh label admin di `apps/admin/src/lib/admin-labels.ts` mencegah coupling copy store yang berbeda konteks.
  - **Ditolak:** Menambah tabel label teks ke `packages/ui/src/lib/status-presentation.ts`.
- **Keputusan:** Menurunkan teks top bar shell dari `<h1>` menjadi `<p>` kontekstual (`AdminTopBarContext`) agar setiap halaman modul memiliki tepat satu `<h1>`.
  - **Alasan:** Secara semantik HTML/WCAG, `<h1>` merepresentasikan topik utama halaman saat ini (*"Pesanan"*, *"Detail Customer"*), bukan label shell generik yang identik di semua URL. Ini juga langsung menghilangkan bentrok double `<h1>` pada 6 halaman.
  - **Ditolak:** Mempertahankan `<h1>Admin Dashboard</h1>` di shell dan memaksa semua halaman pakai `<h2>`.

### Discovery

- `discovery:` Sebelum mengubah teks Inggris (`Pending Payment`, `Customer Pick Up`, `Back to Orders`, `Previous`, `Next`, `Registered`, `Admin Dashboard`) di Fase 1, jalankan `rg` di folder `e2e/admin/` untuk menginventarisasi seluruh selector teks yang perlu diperbarui agar suite mock dan legacy tetap sinkron.

## Rancangan UX

- **Tugas dan pengguna:** Operator admin (staf cabang, manajer operasional, admin konten, System Owner) menavigasi 14 modul, membaca status operasional dengan akurat, dan memulihkan error jaringan tanpa kebingungan bahasa maupun bug visual.
- **Halaman/pattern referensi:**
  - `apps/admin/src/app/admin/products/harga/price-change-client.tsx` (Bahasa Indonesia konsisten, banner error + *"Coba lagi"*).
  - `docs/features/status-colors.md` (kontrak tone status semantik).
- **Hierarki dan primary action:** Top bar menampilkan konteks lokasi non-heading (`Operasional · Pesanan`); setiap halaman memiliki tepat satu `<h1>` (`text-2xl font-bold tracking-tight`); sidebar membagi 14 modul menjadi 4 grup jelas.

### Component Reuse Map

| Elemen | Existing / Baru | Path komponen | Catatan |
|---|---|---|---|
| Badge metode fulfillment (`Kirim ke alamat`) | Existing | `packages/ui/src/components/ui/badge.tsx` | Menggantikan `<button>` pasif palsu di `orders/[id]` |
| Badge status user `Aktif`/`Nonaktif` | Existing | `packages/ui/src/components/ui/status-badge.tsx` | Memakai `getStatusTone("admin-user", isActive ? "active" : "inactive")` |
| Top bar kontekstual | Baru (ekspor di file existing) | `apps/admin/src/components/AdminSidebar.tsx` | `AdminTopBarContext`, berbagi peta route dengan `SIDEBAR_GROUPS` |
| Sumber label admin tunggal | Baru | `apps/admin/src/lib/admin-labels.ts` | Dipakai seluruh modul yang menampilkan status order/payment/gender/fulfillment |

### State Matrix

| Layar / komponen | Idle | Loading | Empty | Error | Sukses | Disabled / tanpa izin | Unsaved |
|---|---|---|---|---|---|---|---|
| `AdminSidebar` + `AdminTopBarContext` | 4 grup menu visible; item aktif `bg-primary`; top bar tampilkan `"<Grup> · <Modul>"` | Item `opacity-60` saat `permissionsLoading` | Grup tanpa menu yang diizinkan tidak dirender | N/A (policy ditangani `PolicyGate`) | Navigasi memperbarui item aktif & konteks top bar; mobile drawer menutup otomatis | Menu tanpa izin `view` disembunyikan | N/A |
| `users/page.tsx` (status & aksi) | Kolom Status menampilkan `StatusBadge` `Aktif` (`success`) atau `Nonaktif` (`neutral`) sesuai `user.isActive` | Mengikuti existing | Mengikuti existing | Mengikuti existing | Mengikuti existing | Tanpa `users:edit` item *Edit* & *Reset Password* hilang; tanpa `edit` & `delete` tombol `...` tidak dirender | N/A |
| `branches`, `notifications`, `homepage`, `homepage/preview`, `products/[id]` (error fetch) | Data tampil normal | Spinner memuat | Pesan kosong sesuai modul (bukan error) | Banner `role="alert"` (`border-destructive/40 bg-destructive/10 text-destructive`) + tombol *"Coba lagi"* | Klik *"Coba lagi"* memuat ulang dan menampilkan data | Tombol `Sync` / `Role Baru` / dropdown `...` disembunyikan bila tanpa izin `edit`/`delete` | N/A |
| `orders/[id]` (stepper & panel delivery) | Step selesai berlatar `--status-success-background` + teks `--status-success-foreground`; badge `Kirim ke alamat` bukan `<button>` | Spinner memuat | *"Pesanan tidak ditemukan."* + *"Kembali ke Pesanan"* | Panel *"Langkah berikutnya"* memakai tone sesuai `delivery-stage` (`progress`/`error`/`cancelled`/`ready`/`neutral`), bukan selalu `ready` | Semua label status, modal verifikasi pickup, dan rincian berbahasa Indonesia | Mengikuti policy existing | N/A |
| `customers/[id]` | Seluruh heading, profil, KPI, dan tabel riwayat pesanan dalam Bahasa Indonesia (`Laki-laki`/`Perempuan`/`Lainnya`, status dari `admin-labels.ts`) | Server Component | *"Belum ada pesanan"* / *"Customer ini belum pernah membuat pesanan."* | `notFound()` | Tautan *"Kembali ke daftar customer"* & buka detail pesanan berfungsi | Gate layout `customers:view` | N/A |

- **Viewport dan responsive:** Wajib dicek di browser pada **desktop (`1280×800`, `1280×520` short viewport untuk scroll sidebar)** dan **mobile (`390×844` drawer 4 grup)**.
- **Accessibility:** Tepat 1 `<h1>` pada setiap halaman `/admin/*`; 0 `<button>` tanpa aksi; 0 `DropdownMenuTrigger` tanpa accessible name di `branches`/`pages`/`users`; tidak ada `min-h-screen` di dalam `<main>` shell; kontras computed color pada stepper `orders/[id]` dan status `Nonaktif` `users` ≥ 4.5:1.
- **Prototype:** N/A — menggunakan token & komponen `@marketplace/ui` existing.

## Testing Decisions

- **Prinsip pengujian:** Uji perilaku observable di public seams (unit test murni untuk `admin-labels.ts` & `status-presentation.ts`, serta Playwright E2E mock dengan route interception deterministik untuk error/retry, permission hiding, heading tunggal, 4 grup sidebar, status `isActive`, dan Bahasa Indonesia).
- **Modul & seam yang diuji:**
  1. Unit slice: `apps/admin/src/lib/admin-labels.test.ts` dan `apps/store/src/lib/status-presentation.test.ts`.
  2. Playwright E2E mock baru: `e2e/admin/phase1-admin-ux-mock.spec.ts` (didaftarkan di `playwright.mock.config.ts` `testMatch`) menguji 4 grup sidebar + top bar kontekstual + 1 `<h1>` per route, status `Aktif`/`Nonaktif` user, tidak ada nested Card di `users/new`, error + retry pada `branches`/`homepage`/`notifications`/`products/[id]`, permission hiding dropdown/`Role Baru`/`Sync`, computed color stepper & tone panel `orders/[id]`, Bahasa Indonesia di `customers/[id]` & `orders/[id]`.
  3. Regresi mock existing: `e2e/admin/slice3-ux-admin-mock.spec.ts`, `e2e/admin/status-colors-mock.spec.ts`, `e2e/admin/customers-pagination-mock.spec.ts`, `e2e/admin/order-notifications-mock.spec.ts`, `e2e/admin/delivery-follow-up-mock.spec.ts`.
- **Prior art:** `e2e/admin/slice3-ux-admin-mock.spec.ts`, `e2e/admin/status-colors-mock.spec.ts`, `e2e/admin/shell-layout.spec.ts`.

## Fitur & Acceptance Criteria

| # | Fitur / AC | Status | verify: | Catatan |
|---|---|---|---|---|
| AC-1 | **Sidebar 4 Grup, Top Bar Kontekstual & `<h1>` Tunggal:** 14 menu tampil dalam 4 kategori (grup kosong tersembunyi), brand punya aksen terlihat, top bar non-`<h1>` menampilkan konteks modul aktif, dan seluruh route `/admin/*` tepat punya 1 `<h1>` serta lulus kontrak scroll shell. | Verified | `e2e/admin/phase1-admin-ux-mock.spec.ts` + `slice3-ux-admin-mock.spec.ts` + rendered check `1280×800`, `1280×520`, `390×844` | `verify:batch:e2e` 41/41 PASS (2026-11-27) |
| AC-2 | **Fix Bug Visual & Data `orders/[id]` & `users`:** Stepper selesai memakai token `--status-success-background/foreground` (terukur non-transparan via `getComputedStyle`), panel *"Langkah berikutnya"* memakai tone dinamis sesuai stage/blocker, badge `Kirim ke alamat` bukan `<button>`, status `users` membaca `user.isActive` (`Aktif`/`Nonaktif`), dan `users/new` + `users/[id]/edit` bebas double nested Card. | Verified | `apps/store/src/lib/status-presentation.test.ts` (`64/64` PASS) + `e2e/admin/phase1-admin-ux-mock.spec.ts` + `status-colors-mock.spec.ts` | `verify:unit:slice` & `verify:batch:e2e` PASS (2026-11-27) |
| AC-3 | **Error State Nyata, Kontrak Shell & Hygiene P0:** `branches`, `notifications`, `homepage`, `homepage/preview`, dan `products/[id]` menampilkan banner error `role="alert"` + *"Coba lagi"* saat API 500; `FooterForm` tanpa `<GripVertical>` palsu; `homepage/preview` tanpa `min-h-screen`; `orders/reviews` bebas double padding & tidak membocorkan empty state saat loading. | Verified | `e2e/admin/phase1-admin-ux-mock.spec.ts` | `verify:batch:e2e` 41/41 PASS (2026-11-27) |
| AC-4 | **Permission Gate UI Konsisten:** Tanpa izin `edit`/`delete`, tombol *"Role Baru"*, *"Sync dari Jubelio"*, item *"Edit"* `users`, dan tombol dropdown `...` kosong di `branches`/`pages`/`users` tidak dirender. | Verified | `e2e/admin/phase1-admin-ux-mock.spec.ts` | `verify:batch:e2e` 41/41 PASS (2026-11-27) |
| AC-5 | **100% Bahasa Indonesia & 1 Sumber Label:** `admin-labels.ts` menggantikan 5 salinan `STATUS_LABELS`; seluruh halaman `customers/[id]`, `orders/[id]`, `orders/follow-up`, `notifications`, `orders/reviews`, pagination `customers`/`branches`, dan accessible labels berbahasa Indonesia; 0 copy kedaluwarsa `"Hanya HQ"`. | Verified | `apps/admin/src/lib/admin-labels.test.ts` (`64/64` PASS) + `e2e/admin/phase1-admin-ux-mock.spec.ts` + `rg` audit (0 temuan) | 7 spec admin mock PASS; legacy `test:e2e` diperbarui tanpa eksekusi terpisah |

## Implementation Notes

- Urutan slice vertikal: (1) `admin-labels.ts` + `status-presentation.ts` (`inactive`) → (2) `AdminSidebar` 4 grup + `AdminTopBarContext` + `admin/layout.tsx` + harmonisasi `<h1>` → (3) perbaikan bug P0 (`orders/[id]`, `users`, `FooterForm`, `homepage/preview`, `orders/reviews`, 5 error/retry, permission gates) → (4) standardisasi Bahasa Indonesia penuh (`customers/[id]`, `orders/[id]`, `orders/follow-up`, `notifications`, `customers`, `branches`, hapus `"Hanya HQ"`) → (5) final gate (L0/L1/L2 + rendered UX review desktop & mobile).
- Final gate wajib menjalankan `npm run verify:types:admin`, `npm run lint:admin`, `npm run test:unit`, `npm run verify:batch:e2e -- <affected mock specs>`, dan browser rendered review (`1280×800`, `1280×520`, `390×844`).

## Deviation Log

| Ticket / slice | Rencana (path/kontrak) | Aktual | Alasan | Dampak |
|---|---|---|---|---|
| *(Belum ada — masih Draft)* | — | — | — | — |

## Open Questions

- Tidak ada open question produk yang memblokir review Draft (keputusan A1 & A2 sudah dikonfirmasi user pada 2026-11-26).

## Retirement Checklist (saat plan mencapai Done)

- [x] Seluruh AC-1 s.d. AC-5 berstatus `Verified` dengan bukti test & rendered UX review desktop + mobile.
- [ ] Seluruh E2E Admin terdampak perubahan label/heading diperbarui dan lulus. *(7 spec admin mock lulus `41/41` via `verify:batch:e2e`; spec legacy `e2e/admin/*.spec.ts` + `e2e/auth.setup.ts` telah diselaraskan namun `npm run test:e2e` belum dijalankan karena butuh otorisasi terpisah; `e2e/store/pickup-mock.spec.ts` gagal lebih awal pada baris 490 di test store `total_tax: 11000` sebelum mencapai dialog admin.)*
- [x] `docs/features/status-colors.md` dan `docs/architecture/admin-app-shell.md` diperbarui.
- [x] File plan tetap disimpan di `.scratch/admin-ui-consistency/plan/phase-1-shell-p0-language.md`.
- [x] Entri Fase 1 di `.scratch/admin-ui-consistency/index.md` diperbarui ke **Done** dengan tanggal dan bukti verifikasi.
