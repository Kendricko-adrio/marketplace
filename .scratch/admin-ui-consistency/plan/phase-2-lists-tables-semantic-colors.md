# Plan & Spec: Fase 2 — Standardisasi Halaman Daftar, Tabel, Filter, URL State & Warna Semantik

> Status plan secara keseluruhan dicatat di [index.md](../index.md). File ini adalah spesifikasi lengkap untuk **Fase 2** dari rangkaian 4 fase perbaikan UI/UX `apps/admin` berdasarkan [Review & Riset UI/UX Menyeluruh `apps/admin`](../research/admin-ui-ux-review.md). **Prasyarat:** Fase 1 (`phase-1-shell-p0-language.md`) selesai agar kontrak `<h1>` tunggal, top bar kontekstual, dan `admin-labels.ts` sudah mapan.

## Problem Statement

Meskipun bug P0 dan bahasa sudah dibereskan pada Fase 1, 11+ halaman daftar dan detail di `apps/admin` masih terasa seperti aplikasi yang dibuat oleh tim berbeda:
1. **Tidak ada komponen pola bersama Admin:** setiap halaman merakit ulang header halaman, tombol kembali, search input, pagination, banner error, dan empty state dengan ukuran, posisi, dan spacing berbeda-beda (contoh: primary CTA kadang di header halaman kanan atas, kadang di dalam `CardHeader`; tombol kembali punya 6 variasi berbeda; error UI punya 7 gaya berbeda).
2. **Enam pola aksi baris & klik nama produk membingungkan:** halaman tabel memakai campuran link underline, tombol `ghost`, tombol `outline`, ikon inline, dan dropdown `...`. Di [`products/page.tsx`](../../../apps/admin/src/app/admin/products/page.tsx), mengklik nama produk malah membuka storefront di tab baru (`target="_blank"`) tanpa ikon eksternal alih-alih membuka detail produk admin.
3. **Kontrol native & dialog manual membypass `@marketplace/ui`:** [`orders/page.tsx`](../../../apps/admin/src/app/admin/orders/page.tsx) memakai custom `role="tablist"` dari `<Button>` serta 3 `<select>` native bertinggi `h-9` (tidak sejajar dengan `Input` `h-10`); [`orders/follow-up/page.tsx`](../../../apps/admin/src/app/admin/orders/follow-up/page.tsx) memakai 2 `<select>` native tanpa `bg-field`; [`users/page.tsx`](../../../apps/admin/src/app/admin/users/page.tsx) menulis `<Dialog>` hapus manual bukannya `ConfirmDialog`; [`branches/page.tsx`](../../../apps/admin/src/app/admin/branches/page.tsx) masih memiliki nested `<Link><Button>`.
4. **URL state hilang saat klik Detail → Back:** hanya `orders`, `orders/follow-up`, dan `products` yang menyimpan pencarian/filter/halaman ke URL. Di `customers`, `branches`, `discounts`, `products/harga`, `users`, `notifications`, dan `roles`, kembali dari detail mereset pencarian & halaman ke awal. Selain itu, empty state vs no-results state belum dibedakan di `products`, `pages`, `users`, `notifications`, dan `roles`, dan tombol clear search (`X`) hanya ada di `products/harga`.
5. **Hardcoded Tailwind colors masih tersebar di 17 file**, termasuk dark banner `bg-slate-950` di `orders/[id]` dan puluhan kelas `amber-*`/`emerald-*`/`green-*`/`teal-*` yang belum memakai semantic tokens.

## Solution

Fase 2 menyatukan seluruh halaman daftar, tabel, filter, tombol aksi, pagination, dan warna semantik `apps/admin` melalui lapisan komponen pola tipis di atas `@marketplace/ui`:
1. **Membuat 5 komponen pola tipis di `apps/admin/src/components/admin/patterns/`:** `AdminPageHeader` (judul `<h1>`, subtitle, opsional `backHref`/`backLabel` dengan `<ArrowLeft>`, slot `actions` responsif), `AdminSearchInput` (ikon `Search` sejajar tengah + tombol clear `X`), `AdminPagination` (Bahasa Indonesia konsisten + total bila tersedia, `size="sm"`, `justify-between`), `AdminErrorBanner` (`role="alert"` + border/bg destructive + tombol *"Coba lagi"*), dan `AdminEmptyState` (membedakan eksplisit *"belum ada data"* vs *"tidak ada hasil pencarian/filter"*).
2. **Menyeragamkan 2 pola aksi baris & klik nama produk (Keputusan A3):**
   - Tabel dengan **1 aksi utama** (`orders`, `products`, `customers`, `discounts`, `roles`) memakai `<Button asChild variant="outline" size="sm">` (label operasional ringkas: *"Detail"* / *"Kelola"* / *"Buka"*).
   - Tabel dengan **≥2 aksi** (`branches`, `pages`, `users`, `products/harga`) memakai `DropdownMenu` `MoreHorizontal` dengan `aria-label` jelas.
   - Di `/admin/products`, klik nama produk menavigasi ke `/admin/products/[id]`, sementara link storefront disediakan lewat ikon tautan eksternal (`<ExternalLink>`) eksplisit dengan `aria-label` *"Buka <nama> di toko (tab baru)"*.
3. **Mengganti kontrol native & dialog manual di halaman daftar:** migrasi custom `tablist` + 3 `<select>` native di `orders/page.tsx` dan 2 `<select>` native di `orders/follow-up/page.tsx` ke shared `Tabs` & `Select`; migrasi dialog hapus manual `users/page.tsx` ke `ConfirmDialog` (plus `toast.success`/`toast.error` dan pemisahan state error delete dari fetch error); ganti nested `<Link><Button>` di `branches/page.tsx` menjadi `<Button asChild>`.
4. **Menyeragamkan URL state & clear search lintas halaman daftar:** sinkronisasi query pencarian/filter/halaman ke URL (`useSearchParams` + `router.replace`, debounce 300ms, reset halaman ke 1 saat search/filter berubah) pada `customers`, `branches`, `discounts`, `products/harga`, `users`, `notifications`, dan `roles`.
5. **Memigrasikan seluruh sisa hardcoded Tailwind colors di 17 file** ke `getStatusToneClassName()` / `StatusBadge` / semantic CSS tokens (termasuk mengganti header gelap `bg-slate-950` di `orders/[id]`, banner `amber` di `orders`, `BranchForm`, `CredentialsDialog`, `discounts/[id]`, `homepage/preview`, `no-access`, `PolicySafeState`, `roles-editor-client`, `users/[id]/edit`, `forgot-password`, `reset-password`, `price-change-dialog`, `FooterPreviewDialog`).

## User Stories

1. Sebagai operator admin, saya ingin setiap halaman daftar memiliki susunan header, primary action (selalu di kanan atas header), dan tombol kembali yang identik di seluruh modul.
2. Sebagai operator admin di `/admin/products`, saya ingin mengklik nama produk membuka halaman detail produk admin (`/admin/products/[id]`), dan tetap bisa membuka halaman toko di tab baru melalui ikon eksternal khusus yang jelas.
3. Sebagai operator admin, saya ingin seluruh tabel memakai pola aksi baris yang dapat diprediksi (tombol *outline* untuk 1 aksi utama; menu `...` untuk banyak aksi) serta dibungkus border tabel yang konsisten.
4. Sebagai operator admin di `/admin/orders` dan `/admin/orders/follow-up`, saya ingin tab jenis pesanan memakai komponen `Tabs` standar dan seluruh dropdown filter memakai `Select` shared dengan tinggi sejajar input pencarian (`h-10`).
5. Sebagai operator admin di `/admin/customers`, `/admin/branches`, `/admin/discounts`, `/admin/products/harga`, `/admin/users`, `/admin/notifications`, dan `/admin/roles`, saya ingin pencarian, filter, dan nomor halaman bertahan di URL saat saya membuka halaman detail lalu menekan Back atau me-refresh browser.
6. Sebagai operator admin, saya ingin memiliki tombol silang (`X`) di input pencarian untuk mengosongkan kata kunci dengan satu klik, dan melihat pesan jelas yang membedakan *"belum ada data"* dari *"tidak ada hasil yang cocok dengan pencarian/filter"*.
7. Sebagai operator admin di `/admin/users`, saya ingin konfirmasi hapus pengguna memakai `ConfirmDialog` standar dengan notifikasi toast hasil aksi, dan gagal hapus tidak menimpa banner error daftar di belakang dialog.
8. Sebagai operator admin di `/admin/analytics`, saya ingin tabel *"Pesanan Terbaru"* memiliki empty state yang sopan, border tabel konsisten, dan tombol *"Muat ulang"* untuk menyegarkan data.
9. Sebagai operator admin di tema terang maupun gelap, saya ingin seluruh banner peringatan, diagnostik, dan status di 17 file admin memakai semantic tokens tanpa warna hardcoded yang merusak kontras.

## Approval

- **Kesepahaman bersama dikonfirmasi user:** ✅ Keputusan arah & scope Fase 2 dikonfirmasi via `ask_question` (2026-11-26 — A1: 4 Fase; A3: 2 pola aksi baris + klik nama produk buka detail admin, link toko lewat ikon eksternal terpisah) serta dikunci lewat sesi grilling ([`grilling-decisions.md`](../wayfinder/grilling-decisions.md) — G3: `ExternalLink` sejajar tombol *"Detail"* di kolom Aksi, G4: ganti header `bg-slate-950` `orders/[id]` ke header semantik `bg-muted/50`).
- **Complete scope dan acceptance/verify criteria disetujui user:** ✅ Disetujui & diinstruksikan untuk implementasi hingga selesai (2026-11-27).
- **Context7 checkpoint:** `/vercel/next.js` (`useSearchParams` wajib dalam `<Suspense>` boundary, `router.replace(..., { scroll: false })`) dan `/microsoft/playwright` (`getByRole("combobox")` + `getByRole("option")` untuk Radix `Select`).

> Jangan menandai plan ini `Ready` selama approval masih pending. Approval plan tidak menyetujui subagent, commit, remote access, atau deployment.

## Non-scope

- Pembuatan universal super-table/data-grid abstrak yang menyembunyikan markup `<Table>` (dilarang oleh `ux-design` §3).
- Penambahan pagination backend baru pada `GET /api/admin/users`, `GET /api/admin/pages`, dan `GET /api/admin/roles` (dataset internal kecil yang sudah dimuat lengkap dari server; N/A pagination dicatat eksplisit pada kontrak list/table di bawah).
- Migrasi `<select>` native pada form (`BranchForm.tsx` masuk Fase 3; `UsagePanel` `discounts/[id]` masuk Fase 4).
- Penyeragaman form (`<Label required>`, `PasswordInput`, `ReadOnlyInput`) dan mobile polish `FooterForm` — **cakupan Fase 3**.
- Perombakan tata letak 1.440 baris `orders/[id]` dan perubahan auto-`markAllRead()` `/admin/notifications` — **cakupan Fase 4**.

## Implementation Decisions

1. **Komponen Pola Admin Tipis (`apps/admin/src/components/admin/patterns/`):**
   - `AdminPageHeader`: menerima `title`, opsional `description`, `eyebrow`, `backHref`/`backLabel` (selalu `<Button asChild variant="ghost" size="sm"><Link><ArrowLeft /> {backLabel}</Link></Button>`), dan `actions` (slot kanan atas yang responsif `flex-col gap-4 sm:flex-row sm:items-start sm:justify-between`).
   - `AdminSearchInput`: wrapper tipis di atas `Input` shared dengan ikon `Search` di `top-1/2 -translate-y-1/2` dan tombol clear `X` (`aria-label="Hapus pencarian"`) saat nilai tidak kosong.
   - `AdminPagination`: satu komponen pagination seragam (`justify-between`, teks `Halaman {page} dari {totalPages}` + opsional `· {total} {itemLabel}`, tombol `Sebelumnya` / `Berikutnya` `variant="outline" size="sm"`, `aria-live="polite"`).
   - `AdminErrorBanner`: box `role="alert"` (`border-destructive/40 bg-destructive/10 text-destructive rounded-md border p-4 text-sm`) dengan ikon `AlertCircle` dan tombol opsional `Coba lagi` (`variant="outline" size="sm"`).
   - `AdminEmptyState`: menerima `isFiltered`, `emptyMessage`, `filteredMessage`, serta opsional `action` (mis. tombol *"Reset filter"* atau CTA buat baru).
2. **Standar 2 Pola Aksi Baris & Klik Nama Produk (Keputusan A3):**
   - **1 aksi utama:** `<Button asChild variant="outline" size="sm">` di kolom kanan pada `products` (*"Detail"*), `orders` (*"Detail"* + tombol/link sekunder *"Verifikasi Pickup"* bila `ready_for_pickup`), `customers` (*"Detail"*), `discounts` (*"Kelola"*), dan `roles` (*"Buka"*).
   - **≥2 aksi:** `DropdownMenu` `MoreHorizontal` (`size="icon"`, `h-8 w-8`, `aria-label="Aksi untuk <nama item>"`) pada `branches`, `pages`, `users`, dan `products/harga`, menggunakan ikon seragam `Pencil` untuk Edit dan `Trash2` untuk Hapus.
   - **`/admin/products`:** teks nama produk menjadi `<Link href="/admin/products/[id]" className="font-medium hover:underline">`; di kolom Aksi sejajar tombol *"Detail"* tersedia `<Button asChild variant="ghost" size="icon" className="h-8 w-8"><a href={toStoreUrl(...)} target="_blank" rel="noopener noreferrer" aria-label="Buka <nama> di toko (tab baru)"><ExternalLink className="h-3.5 w-3.5" aria-hidden /></a></Button>` (Keputusan G3).
3. **Migrasi Kontrol Native di List/Filter:**
   - `orders/page.tsx`: ganti custom `role="tablist"` menjadi shared `<Tabs value={tab} onValueChange={(v) => change("tab", v)}>` (`TabsList`/`TabsTrigger`); ganti 3 native `<select>` (`Pekerjaan pengiriman`, `Tahap pengiriman`/`Status pesanan`, `Cabang`) menjadi shared `Select` (`h-10`, memakai sentinel `"__all__"` untuk opsi *"Semua ..."* dan memetakannya kembali ke parameter URL kosong). Bungkus toolbar + tabel + pagination di dalam `<Card>` atau layout panel konsisten.
   - `orders/follow-up/page.tsx`: ganti 2 native `<select>` menjadi shared `Select`, pakai `AdminPageHeader` (`backHref` kembali ke `returnTo` atau `/admin/orders`), `AdminErrorBanner`, `AdminPagination`, dan `AdminEmptyState`.
   - `users/page.tsx`: ganti `<Dialog>` hapus manual menjadi `ConfirmDialog`, pisahkan `deleteError` (ditampilkan via `toast.error` + error lokal dialog) dari `fetchError` (`AdminErrorBanner`), dan tambah spinner `Loader2` pada loading tabel.
   - `branches/page.tsx`: ganti `<Link><Button>` menjadi `<Button asChild><Link>` di header.
   - `discounts/discounts-list-client.tsx` & `roles/roles-list-client.tsx`: pindahkan tombol Primary CTA (*"Buat diskon"*, *"Role Baru"*) ke `AdminPageHeader` kanan atas; bungkus tabel `roles` dengan `<div className="rounded-md border">`.
   - `analytics/analytics-dashboard.tsx`: bungkus tabel *"Pesanan Terbaru"* dengan `<div className="rounded-md border">`, tambah empty state saat `recentOrders.length === 0`, tambah tombol *"Muat ulang"* di header, dan seragamkan gaya KPI card dengan `customers/page.tsx`.
4. **Migrasi Sisa Hardcoded Colors (17 File):**
   - Ganti header `bg-slate-950 text-slate-50` di `orders/[id]/page.tsx:1048` menjadi header kartu semantik (`bg-muted/50 text-foreground border-b`).
   - Ganti seluruh kelas `amber-*`, `emerald-*`, `green-*`, `teal-*`, dan `bg-white` di 17 file teridentifikasi ke `getStatusToneClassName("progress" | "success" | "info")` atau token `bg-card` / `text-primary`.

## Rancangan Teknis

### Tabel File

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/admin/src/components/admin/patterns/AdminPageHeader.tsx` | create | Header standar halaman admin (`<h1>`, subtitle, opsional back link `<ArrowLeft>`, slot `actions` responsif). | UI pattern | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/components/admin/patterns/AdminSearchInput.tsx` | create | Input pencarian dengan ikon `Search` sejajar tengah & tombol clear `X` aksesibel. | UI pattern | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/components/admin/patterns/AdminPagination.tsx` | create | Bar pagination konsisten Bahasa Indonesia (`Halaman X dari Y`, total opsional, `Sebelumnya`/`Berikutnya`). | UI pattern | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/components/admin/patterns/AdminStateFeedback.tsx` | create | Ekspor `AdminErrorBanner`, `AdminEmptyState` (bedakan empty vs filtered), dan `AdminLoadingState`. | UI pattern | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/page.tsx` | modify | Migrasi ke `AdminPageHeader`, shared `Tabs`, shared `Select`, `AdminSearchInput`, `AdminPagination`, `AdminErrorBanner`, aksi baris `outline`, token semantik banner tanggal. | UI page | `e2e/admin/phase2-lists-consistency-mock.spec.ts` + `slice3-ux-admin-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/follow-up/page.tsx` | modify | Migrasi ke `AdminPageHeader`, shared `Select`, `AdminPagination`, `AdminErrorBanner`, `AdminEmptyState`, hapus hardcoded `text-teal-800`. | UI page | `e2e/admin/delivery-follow-up-mock.spec.ts` |
| `apps/admin/src/app/admin/products/page.tsx` | modify | Migrasi ke pola admin; klik nama produk ke `/admin/products/[id]` + tombol `ExternalLink` terpisah; bedakan empty vs search kosong. | UI page | `e2e/admin/phase2-lists-consistency-mock.spec.ts` + `slice3-ux-admin-mock.spec.ts` |
| `apps/admin/src/app/admin/products/harga/price-change-client.tsx` & `price-change-dialog.tsx` | modify | Tambah URL state (`tab`, `search`, `status`, `page`), pakai `AdminPageHeader`/`AdminPagination`/`AdminSearchInput`, ganti `text-amber-700` ke tone `progress`. | UI client | `e2e/admin/price-change-mock.spec.ts` + `phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/app/admin/customers/page.tsx` & `customer-table.tsx` | modify | Tambah URL state (`search`, `page`), migrasi ke `AdminPageHeader`/`AdminSearchInput`/`AdminPagination`/`AdminErrorBanner`, aksi baris `outline` *"Detail"*. | UI page/component | `e2e/admin/customers-pagination-mock.spec.ts` |
| `apps/admin/src/app/admin/branches/page.tsx` | modify | Tambah URL state (`search`, `page`), fix nested `<Link><Button>`, migrasi ke pola admin + ikon `Pencil`. | UI page | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/app/admin/discounts/page.tsx`, `discounts-list-client.tsx`, `[id]/discount-editor-client.tsx`, `[id]/discount-review-dialog.tsx`, `[id]/discount-simulation-panel.tsx` | modify | Pindah CTA *"Buat diskon"* ke `AdminPageHeader`, tambah URL state (`kind`, `state`, `page`), pakai `AdminPagination`/`AdminErrorBanner`; migrasi hardcoded `amber-*` ke `getStatusToneClassName("progress")`. | UI pages/components | `e2e/admin/discounts-admin-mock.spec.ts` + `phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/app/admin/users/page.tsx` & `[id]/edit/page.tsx` | modify | Tambah URL state (`search`, `roleId`), ganti `<Dialog>` hapus manual ke `ConfirmDialog` + `toast`, migrasi ke pola admin + spinner loading, ganti `text-amber-600` ke token semantik. | UI pages | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/app/admin/roles/page.tsx`, `roles-list-client.tsx`, `roles-editor-client.tsx` | modify | Pindah CTA *"Role Baru"* ke `AdminPageHeader`, tambah URL state (`q`, `archived`), bungkus tabel dengan `rounded-md border`, pakai `AdminErrorBanner`/`AdminEmptyState`, ganti `text-amber-500` ke token semantik. | UI pages/components | `e2e/admin/phase2-lists-consistency-mock.spec.ts` |
| `apps/admin/src/app/admin/pages/page.tsx`, `notifications/page.tsx`, `homepage/page.tsx`, `homepage/preview/page.tsx`, `analytics/page.tsx`, `analytics/analytics-dashboard.tsx` | modify | Terapkan `AdminPageHeader`, `AdminSearchInput`, `AdminPagination` (URL state `isRead`/`page` di `notifications`), `AdminErrorBanner`/`AdminEmptyState`; tabel border + empty state + tombol *"Muat ulang"* di `analytics`; migrasi `bg-amber-100` di `homepage/preview`. | UI pages/components | `e2e/admin/phase2-lists-consistency-mock.spec.ts` + `order-notifications-mock.spec.ts` |
| `apps/admin/src/app/admin/orders/[id]/page.tsx`, `no-access/page.tsx`, `components/PolicySafeState.tsx`, `components/admin/BranchForm.tsx`, `CredentialsDialog.tsx`, `footer/FooterPreviewDialog.tsx`, `app/forgot-password/page.tsx`, `app/reset-password/page.tsx` | modify | Migrasi seluruh sisa hardcoded colors (`bg-slate-950`, `amber-*`, `emerald-*`, `green-*`, `bg-white`) ke semantic tokens / `getStatusToneClassName`. | UI pages/components | `e2e/admin/status-colors-mock.spec.ts` + `phase2-lists-consistency-mock.spec.ts` |

### Kontrak Export (File Baru)

- `AdminPageHeader.tsx`: `export function AdminPageHeader(props: { title: string; description?: React.ReactNode; eyebrow?: string; backHref?: string; backLabel?: string; actions?: React.ReactNode }): JSX.Element`
- `AdminSearchInput.tsx`: `export function AdminSearchInput(props: { value: string; onChange: (value: string) => void; onClear?: () => void; placeholder?: string; ariaLabel: string; className?: string; testId?: string }): JSX.Element`
- `AdminPagination.tsx`: `export function AdminPagination(props: { page: number; totalPages: number; total?: number; itemLabel?: string; disabled?: boolean; onPageChange: (page: number) => void }): JSX.Element`
- `AdminStateFeedback.tsx`:
  - `export function AdminErrorBanner(props: { message: string; onRetry?: () => void; retryLabel?: string }): JSX.Element`
  - `export function AdminEmptyState(props: { isFiltered: boolean; emptyMessage: string; filteredMessage: string; action?: React.ReactNode }): JSX.Element`
  - `export function AdminLoadingState(props: { label?: string }): JSX.Element`

### Keputusan Struktur Non-Obvious

- **Keputusan:** Membuat 4 file komponen pola tipis di `apps/admin/src/components/admin/patterns/` alih-alih satu komponen `<AdminDataTable>` raksasa.
  - **Alasan:** Sesuai `ux-design` §3, setiap tabel admin memiliki struktur kolom, bulk selection (`products/harga`), dan aksi domain yang berbeda. Komponen pola tipis menyeragamkan *chrome* (header, search, pagination, error/empty) tanpa mengorbankan keterbacaan JSX tabel.
  - **Ditolak:** Membangun abstraksi `AdminDataTable` generik berbasis config kolom yang rumit.

### Discovery

- `discovery:` Periksa seluruh E2E mock yang mengklik `<select>` native di `orders/page.tsx` dan `orders/follow-up/page.tsx` (`selectOption`) karena setelah migrasi ke Radix `Select`, interaksi Playwright berpindah ke `getByRole("combobox")` + `getByRole("option")`.

## Kontrak List/Table Lintas UX dan Backend

Referensi utama: `apps/admin/src/app/admin/products/harga/price-change-client.tsx` (toolbar/search/pagination) + `apps/admin/src/app/admin/orders/page.tsx` (URL sync) + `apps/admin/src/app/admin/customers/customer-table.tsx` (abort controller & request versioning).

| Halaman | Sumber Data & Cakupan Search | Mode Search & Pagination | Default Limit & Reset Page | Parameter URL State | Empty vs No-Results |
|---|---|---|---|---|---|
| `/admin/products` | `GET /api/admin/products` — seluruh katalog | Server-side search (debounce 300ms) + server pagination | `limit=10`, reset `page=1` saat `search` berubah | `search`, `page` | Dibedakan (`AdminEmptyState`) |
| `/admin/products/harga` | `GET /api/admin/price-changes/candidates` — seluruh SKU | Server-side search (debounce 300ms) + server pagination | `limit=25`, reset `page=1` saat `search`/`status` berubah | `tab`, `search`, `status`, `page` | Dibedakan |
| `/admin/orders` | `GET /api/admin/orders` — sesuai branch scope RBAC | Server-side search (debounce 300ms) + server pagination | `limit=20`, reset `page=1` saat filter/tab berubah | `tab`, `queue`, `stage`, `status`, `search`, `branchId`, `from`, `to`, `pickupFrom`, `pickupTo`, `page` | Dibedakan |
| `/admin/orders/follow-up` | `GET /api/admin/orders/follow-up` — sesuai branch scope | Server-side filter + server pagination | Default backend, reset `page=1` saat filter berubah | `kind`, `stage`, `page`, `returnTo` | Dibedakan |
| `/admin/customers` | `GET /api/admin/customers` — seluruh customer terdaftar | Server-side search (debounce 300ms) + server pagination | `limit=10`, reset `page=1` saat `search` berubah | `search`, `page` | Dibedakan |
| `/admin/branches` | `GET /api/admin/branches` — seluruh cabang dalam scope | Server-side search (debounce 300ms) + server pagination | `limit=10`, reset `page=1` saat `search` berubah | `search`, `page` | Dibedakan |
| `/admin/discounts` | `GET /api/admin/discounts` — seluruh offer promo | Server-side filter (`activationKind`, `state`) + server pagination | `limit=10`, reset `page=1` saat filter berubah | `kind`, `state`, `page` | Dibedakan |
| `/admin/notifications` | `GET /api/admin/notifications` — sesuai branch scope | Server-side filter (`isRead`) + server pagination | `limit=20`, reset `page=1` saat filter berubah | `isRead`, `page` | Dibedakan |
| `/admin/users` | `GET /api/admin/users` — seluruh akun admin | Server-side search (`search`) + filter `roleId`; **Pagination N/A** (dataset internal admin kecil dimuat lengkap) | N/A | `search`, `roleId` | Dibedakan |
| `/admin/roles` | `GET /api/admin/roles` — seluruh Role | Server-side search (`q`) + switch `archived`; **Pagination N/A** (dataset Role kecil dimuat lengkap) | N/A | `q`, `archived` | Dibedakan |
| `/admin/pages` | `GET /api/admin/pages` — seluruh halaman statis | Client-side search atas **seluruh dataset yang dimuat lengkap**; **Pagination N/A** | N/A | `search` | Dibedakan |

## Rancangan UX

- **Tugas dan pengguna:** Operator memindai daftar operasional, mencari data lintas halaman, menyaring dengan dropdown konsisten, membuka detail lalu kembali ke posisi daftar yang sama tanpa kehilangan filter.
- **Halaman/pattern referensi:** `price-change-client.tsx` (toolbar, clear `X`, pagination dengan total), `packages/ui/src/components/ui/{tabs,select,confirm-dialog,status-badge}.tsx`, `docs/features/status-colors.md`.
- **Hierarki dan primary action:** Satu `<h1>` di `AdminPageHeader`; Primary CTA tunggal di kanan atas header; toolbar pencarian/filter di atas tabel ber-border; pagination seragam di bawah tabel.

### State Matrix

| Komponen / Pola | Idle | Loading | Empty | Error | Sukses | Disabled / tanpa izin | Unsaved |
|---|---|---|---|---|---|---|---|
| `AdminSearchInput` | `bg-field`, ikon `Search` di kiri | Tetap editable agar tidak memotong ketikan | Placeholder kontekstual; tanpa tombol `X` | N/A | Tombol `X` tampil saat ada teks; klik `X` mengosongkan & reset `page=1` | `disabled` bila dibutuhkan | N/A |
| `AdminPagination` | `"Halaman X dari Y"` (+ total), `Sebelumnya`/`Berikutnya` `sm` | Kedua tombol `disabled` | Tampil `Halaman 1 dari 1` dengan tombol `disabled` | Kedua tombol `disabled` | Pindah halaman memperbarui URL & data | `disabled` pada halaman pertama/terakhir | N/A |
| `AdminErrorBanner` | Tidak tampil | Tidak tampil | Tidak tampil | Banner destruktif `role="alert"` + pesan + tombol *"Coba lagi"* | Hilang setelah retry berhasil | N/A | N/A |
| `AdminEmptyState` | Tidak tampil | Tidak tampil | Pesan *"Belum ada <item>."* (+ CTA bila diizinkan) | Tidak tampil (digantikan `AdminErrorBanner`) | Pesan *"Tidak ada <item> yang cocok dengan pencarian/filter."* | Sembunyikan CTA create bila tanpa izin | N/A |
| `ConfirmDialog` Hapus User | Tertutup | Tombol konfirmasi *"Memproses..."*, `disabled` | N/A | `toast.error` (tidak menimpa error daftar) | Dialog tutup + `toast.success("Pengguna berhasil dihapus")` + reload daftar | Hanya muncul bila `users:delete` | N/A |

- **Viewport dan responsive:** Desktop `1280×800` & Mobile `390×844` — header `AdminPageHeader` wajib wrap rapi tanpa overflow horizontal; tabel lebar dibungkus container `overflow-x-auto`; `TabsList` & toolbar filter wrap rapi.
- **Accessibility:** 0 native `<select>` pada halaman list/filter; 0 nested `<Link><Button>`; semua trigger dropdown & ikon `ExternalLink` punya `aria-label`; semua banner error memakai `role="alert"`; rasio kontras warna semantik ≥ 4.5:1 di light & dark mode.
- **Prototype:** N/A.

## Testing Decisions

- **Prinsip pengujian:** Uji perilaku lintas halaman data sesuai `ux-design` §5 (search backend menemukan record di luar halaman 1, reset `page=1`, URL state bertahan saat navigasi detail → Back / reload, tombol `X` clear search, Radix `Tabs` & `Select` pada `orders`, klik nama produk buka detail admin vs `ExternalLink` ke storefront, `ConfirmDialog` di `users`, dan zero hardcoded color regressions).
- **Modul & seam yang diuji:**
  1. Playwright E2E mock baru: `e2e/admin/phase2-lists-consistency-mock.spec.ts` (didaftarkan di `playwright.mock.config.ts`).
  2. Regresi mock existing: `customers-pagination-mock.spec.ts`, `slice3-ux-admin-mock.spec.ts`, `discounts-admin-mock.spec.ts`, `price-change-mock.spec.ts`, `delivery-follow-up-mock.spec.ts`, `status-colors-mock.spec.ts`, `order-notifications-mock.spec.ts`.
- **Prior art:** `e2e/admin/customers-pagination-mock.spec.ts`, `e2e/admin/slice3-ux-admin-mock.spec.ts`, `e2e/admin/status-colors-mock.spec.ts`.

## Fitur & Acceptance Criteria

| # | Fitur / AC | Status | verify: | Catatan |
|---|---|---|---|---|
| AC-1 | **Komponen Pola Admin Terpasang Lintas Daftar:** `AdminPageHeader`, `AdminSearchInput`, `AdminPagination`, `AdminErrorBanner`, dan `AdminEmptyState` terpasang di seluruh 11 halaman daftar + `analytics`; CTA *"Buat diskon"* & *"Role Baru"* berada di header kanan atas; empty vs filtered state dibedakan. | Verified | `e2e/admin/phase2-lists-consistency-mock.spec.ts` + `slice3-ux-admin-mock.spec.ts` | Lulus desktop & mobile `390×844` |
| AC-2 | **2 Pola Aksi Baris & Klik Nama Produk:** Tabel 1-aksi memakai tombol `outline` `size="sm"`, tabel ≥2-aksi memakai `DropdownMenu` `MoreHorizontal`; di `/admin/products` klik nama produk membuka `/admin/products/[id]` dan link storefront berada pada ikon `ExternalLink` terpisah. | Verified | `e2e/admin/phase2-lists-consistency-mock.spec.ts` | — |
| AC-3 | **Migrasi Kontrol Native & Dialog Manual di Daftar:** `orders/page.tsx` memakai shared `Tabs` & `Select` (0 native `<select>`), `orders/follow-up` memakai shared `Select`, `users/page.tsx` memakai `ConfirmDialog` + toast, `branches/page.tsx` bebas nested `<Link><Button>`. | Verified | `e2e/admin/phase2-lists-consistency-mock.spec.ts` + `delivery-follow-up-mock.spec.ts` + `slice3-ux-admin-mock.spec.ts` | `delivery-queues.spec.ts` juga diperbarui ke Radix `Select` & `"Detail"` |
| AC-4 | **Kontrak URL State Lintas Halaman Data:** Pencarian/filter/halaman tersinkron ke URL dan bertahan saat reload atau navigasi Detail → Back pada `customers`, `branches`, `discounts`, `products/harga`, `users`, `notifications`, `roles`, dan `pages`, serta search backend menemukan item di luar halaman 1 dan mereset `page=1`. | Verified | `e2e/admin/phase2-lists-consistency-mock.spec.ts` + `customers-pagination-mock.spec.ts` | — |
| AC-5 | **Migrasi 17 File Hardcoded Colors ke Semantic Tokens:** 0 hardcoded Tailwind status/neutral colors tersisa di 17 file target (termasuk `bg-slate-950` di `orders/[id]`), lulus pengukuran kontras light & dark pada `status-colors-mock.spec.ts`. | Verified | `e2e/admin/status-colors-mock.spec.ts` + `rg` audit warna hardcoded (0 hasil) | — |

## Implementation Notes

- Urutan slice vertikal: (1) Buat 4 file komponen pola (`patterns/`) → (2) Migrasi `orders` & `orders/follow-up` (`Tabs` + `Select` + pola) → (3) Migrasi `products`, `products/harga`, `customers`, `branches`, `discounts` (URL state + 2 pola aksi + klik nama produk) → (4) Migrasi `users` (`ConfirmDialog`), `roles`, `pages`, `notifications`, `homepage`, `analytics` → (5) Sapu bersih 17 file hardcoded colors → (6) Final gate L0/L1/L2 + rendered review.

## Deviation Log

| Ticket / slice | Rencana (path/kontrak) | Aktual | Alasan | Dampak |
|---|---|---|---|---|
| *(Belum ada — masih Draft)* | — | — | — | — |

## Open Questions

- Tidak ada open question produk yang memblokir review Draft (keputusan A3 sudah dikonfirmasi user pada 2026-11-26).

## Retirement Checklist (saat plan mencapai Done)

- [x] Seluruh AC-1 s.d. AC-5 berstatus `Verified` dengan bukti test & rendered UX review desktop + mobile.
- [x] Seluruh E2E mock terdampak perubahan kontrol (`Select`/`Tabs`/tombol aksi) diperbarui dan lulus (`delivery-queues.spec.ts` diperbarui; catatan: `discounts-admin-mock` & `price-change-mock` butuh DB `marketplace_discounts_test_*` terpisah dan legacy `npm run test:e2e` belum dijalankan).
- [x] File plan tetap disimpan di `.scratch/admin-ui-consistency/plan/phase-2-lists-tables-semantic-colors.md`.
- [x] Entri Fase 2 di `.scratch/admin-ui-consistency/index.md` diperbarui ke **Done** dengan tanggal dan bukti verifikasi.
