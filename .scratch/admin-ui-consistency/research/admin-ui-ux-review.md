# Review & Riset UI/UX Menyeluruh — `apps/admin`

- **Tanggal audit:** 2026-11-26
- **Cakupan inspeksi:** 96 file komponen/halaman UI (`*.tsx`, non-API, non-test) di `apps/admin/src/app/` dan `apps/admin/src/components/`, token CSS (`apps/admin/src/app/globals.css`, `apps/store/src/app/globals.css`), serta shared UI primitives di `packages/ui/src/`.
- **Konteks historis:** Melanjutkan — tanpa mengulang — perbaikan yang telah selesai pada [Slice 3 — UX Admin (`codebase-ui-audit`)](../../codebase-ui-audit/plan/slice-3-ux-admin.md) (Done 2026-11-25) dan kontrak [Warna Status Semantik](../../../docs/features/status-colors.md) serta [Token UI & Warna](../../../docs/architecture/ui-tokens.md).
- **Metode & batas verifikasi:** Seluruh temuan di bawah adalah **temuan terverifikasi dari source code** (inspeksi langsung file & pemindaian pola). Audit ini **belum mencakup verifikasi visual hasil render di browser** (Playwright/manual desktop `1280×800` & mobile `390×844`), dan belum melakukan usability testing dengan operator aktual.

---

## 1. Ringkasan Eksekutif & Akar Masalah

Keluhan bahwa UI `apps/admin` terasa **kurang UX-friendly** dan **tidak konsisten antar-halaman** terkonfirmasi kuat oleh bukti kode. Meskipun `packages/ui` sudah memiliki primitif dasar shadcn/ui (`Button`, `Card`, `Table`, `Input`, `Select`, `Tabs`, `ConfirmDialog`, `StatusBadge`, `ReadOnlyInput`, `InfoHint`, `Label required`), terdapat **tiga akar masalah struktural**:

1. **Tidak ada lapisan komponen komposit khusus Admin (*Admin UI Patterns*).**
   Setiap halaman merakit sendiri *Page Header*, *Back Navigation*, *Filter Toolbar*, *Table Wrapper*, *Row Actions*, *Pagination*, *Error Banner*, *Empty State*, dan *Form Footer* secara manual. Akibatnya, fungsi yang sama tampil dan berperilaku berbeda di hampir setiap modul.
2. **Empat "era desain" berbeda hidup berdampingan di dalam satu aplikasi.**
   - *Era Lama / Bahasa Inggris:* `/admin/customers/[id]` (100% Inggris, `rounded-2xl`, `text-3xl`, `max-w-6xl mx-auto`), `/admin/orders/[id]` (campuran berat Inggris–Indonesia, 1.440 baris, header `bg-slate-950` gelap), `/admin/notifications` (status & pagination Inggris).
   - *Era Dashboard Standar Card + Table:* `/admin/products`, `/admin/branches`, `/admin/pages`, `/admin/users`.
   - *Era Utilitarian Padat:* `/admin/orders`, `/admin/orders/follow-up` (tanpa `Card`, native `<select>`, custom `role="tablist"`).
   - *Era UX-First Modern:* `/admin/products/harga`, `/admin/discounts`, `/admin/discounts/[id]` (memakai `Tabs` shared, `InfoHint`, clear search `X`, sticky header, `ExitGuard`).
3. **Standar terdokumentasi baru diadopsi parsial.**
   - `<Label required>` ([`docs/architecture/ui-tokens.md`](../../../docs/architecture/ui-tokens.md) §6): **0 pemakaian** di seluruh `apps/admin`.
   - `ReadOnlyInput` (`ui-tokens.md` §5): hanya **1 file** (`BranchForm.tsx`), tidak dipakai di `CredentialsDialog` atau `EditUserClient`.
   - `InfoHint`: hanya **1 file** (`price-change-client.tsx`).
   - `ConfirmDialog`: hanya **4 file** (`branches`, `homepage`, `pages`, `discounts/[id]`), sementara `users/page.tsx` menulis `<Dialog>` hapus manual dan `notifications`/`FooterForm` tidak memakai konfirmasi sama sekali.
   - `Tabs` shared: hanya **3 file** (`products/harga`, `products/[id]`, `discounts/[id]`), sementara `orders/page.tsx` menulis `role="tablist"` manual.

---

## 2. Matriks Inkonsistensi Lintas-Halaman (15 Modul/Halaman Utama)

| Halaman / Modul | Heading & Ukuran | Container & Wrapper | Posisi Primary CTA | Search / Filter / URL State | Aksi Baris | Pagination | Error & Empty State | Bahasa |
|---|---|---|---|---|---|---|---|---|
| **Produk** (`products/page.tsx`) | `<h2>` `2xl` + `<p>` di **kanan** (horizontal) | Full width · `Card` | *(read-only)* | Search debounce 300ms + **URL state**; tanpa clear `X` | `Button ghost` `<Eye/> Detail`; klik nama → **tab baru storefront** | Kanan · `sm` · ID (`Halaman X / Y`) | Banner error + `Coba lagi`; empty tidak bedakan search | ID + `"reserved"` |
| **Harga SKU** (`products/harga/price-change-client.tsx`) | `<h1>` `2xl` **(double `<h1>`)** | Full width · `Tabs` + `Card` | Di bulk toolbar (`Ubah nominal`) | Search debounce + **clear `X`** + `Select` shared; **tanpa URL state** | `DropdownMenu` (`MoreHorizontal`) | `justify-between` + total SKU · `sm` · ID | Banner error + `Coba lagi`; bedakan empty/filter | ID konsisten |
| **Pesanan** (`orders/page.tsx`) | `<h2>` `2xl` + link teks kanan | Full width · **tanpa `Card`** | Link teks `"Tindak lanjut"` | Custom `role="tablist"`, **3 native `<select>` (`h-9`)**, debounce + **URL state** | Link teks underline `"Lihat detail"` | **Kiri** · **`default` size** · ID | Banner error + `Coba lagi` | ID + raw `paymentStatus` (EN) |
| **Tindak Lanjut** (`orders/follow-up/page.tsx`) | `<h1>` `2xl` **(double `<h1>`)** | `max-w-5xl` · list `<article>` | — | **2 native `<select>`** tanpa `bg-field` + **URL state** | Link teks `text-teal-800` | Kiri · `default` · **EN** (`Previous`/`Next`) | `<p role="alert">` polos tanpa Retry | Campur (**EN/ID**) |
| **Review Jubelio** (`orders/reviews/page.tsx`) | `<h1>` `2xl` `font-semibold` + **ikon** **(double `<h1>`)** | **`container mx-auto p-6`** **(double padding!)** · 3 `Card` | Header kanan (`Muat ulang`) | Tidak ada search/filter | Link `<a>` native | Tidak ada | Card error; **kartu 1 bocor empty saat loading** | ID + raw enum & `"paid"` |
| **Customer** (`customers/page.tsx` + `customer-table.tsx`) | Eyebrow + `<h2>` **`3xl`** | `space-y-7` · 4 KPI + `Card` | *(read-only)* | Search debounce 400ms; **tanpa URL state** | `Button ghost sm` `"Lihat detail"` `<ArrowUpRight/>` | Kanan · `sm` · **EN** (`Previous`/`Page X of Y`/`Next`) | Centered abu-abu + `Coba lagi`; bedakan empty/search | ID + Gender & pagination **EN** |
| **Notifikasi** (`notifications/page.tsx`) | `<h2>` `2xl` + **ikon** | Full width · `Card` | Header kanan (3 tombol) | `Select` shared; **tanpa URL state** | 3 tombol icon inline (`CheckCheck`, `ExternalLink`/`Send`, `Trash2`) | `justify-between` · `sm` · **EN** (`Previous`/`Next`) | **Error ditelan** (`console.error` → menyamar empty) | Status, jenis, pagination **EN** |
| **Diskon** (`discounts/page.tsx` + `discounts-list-client.tsx`) | `<h2>` `2xl` + `<h2>` lagi di `CardTitle` | Full width · `Card` | **Di dalam `CardHeader`** | 2 `Select` shared; tanpa search; **tanpa URL state** | `Button outline sm` `"Kelola"` | `justify-between` + total · `sm` · ID | Banner error + `Coba lagi`; bedakan empty/filter | ID konsisten |
| **Cabang** (`branches/page.tsx`) | `<h2>` `2xl` tanpa subtitle | Full width · `Card` | Header kanan **(nested `<Link><Button>`)** | Search debounce 400ms; **tanpa URL state** | `DropdownMenu` (`MoreHorizontal`, **tanpa `aria-label`**) | Kanan · `sm` · **EN** (`Previous`/`Page X of Y`/`Next`) | **Error ditelan** (`console.error` → menyamar empty) | ID + pagination **EN** |
| **Analitik** (`analytics/page.tsx` + `analytics-dashboard.tsx`) | `<h2>` `2xl` + subtitle | Full width · 6 KPI + Chart + 2 `Card` | Tidak ada tombol refresh | Tidak ada filter rentang | Link teks `"Detail"` `<ArrowUpRight/>` | N/A (top 5) | Error Card + `Coba Lagi` (Title Case); **tabel 5 terbaru tanpa empty state & tanpa border** | `"Customer"` vs `"Pelanggan"` |
| **Homepage CMS** (`homepage/page.tsx`) | `<h2>` `2xl` + subtitle **(header non-wrap)** | Full width · **tanpa `Card`** (daftar sortable) | Header kanan (`Preview` + `Tambah Section`) | Tidak ada search/filter | `Switch` + 2 icon buttons inline | N/A | **Error ditelan** (`console.error` → menyamar empty) | ID + `"Drag to reorder"` |
| **Halaman Statis** (`pages/page.tsx`) | `<h2>` `2xl` + subtitle **(header non-wrap)** | Full width · `Card` | Header kanan (`Halaman Baru`) | Client-side search; tanpa URL state | `DropdownMenu` (`"Open menu"` EN, ikon `Pencil`) | Tidak ada | Banner error **tanpa Retry & tanpa `role="alert"`** | ID + `"Open menu"` + copy lama `"Hanya HQ"` |
| **Pengguna** (`users/page.tsx`) | `<h2>` `2xl` + subtitle **(header non-wrap)** | Full width · `Card` | Header kanan (`Tambah Admin`) | Debounce 250ms + `Select` role; **tanpa URL state** | `DropdownMenu` (`"Open menu"`, **`Edit` tanpa cek izin**) | Tidak ada | Banner error tanpa Retry; **loading cuma teks `"Memuat..."`** | ID + `"Open menu"` + copy lama `"Hanya HQ"` |
| **Hak Akses** (`roles/page.tsx` + `roles-list-client.tsx`) | `<h1>` `2xl` **(double `<h1>`)** | Full width · `Card` | **Di dalam `CardHeader`** (**tanpa cek izin `edit`**) | Debounce 250ms + `Switch` arsip; **tanpa URL state** | `Button ghost sm` `"Buka"` / teks `"Tetap"` | Tidak ada | `<p>` teks merah polos tanpa Retry; **tabel tanpa border box** | ID konsisten |
| **Footer** (`footer/page.tsx` + `FooterForm.tsx`) | `<h2>` `2xl` + subtitle | `max-w-6xl` · `Card` | Footer form kanan (`Simpan`) | N/A | Inline delete tanpa konfirmasi | N/A | Error banner tanpa `role="alert"` | ID + copy lama `"Hanya HQ"` |

---

## 3. Temuan P0 — Bug UI/Data & Pelanggaran Kontrak Nyata

Temuan ini menyebabkan tampilan salah, data menyesatkan, aksi membingungkan, atau pelanggaran langsung terhadap kontrak arsitektur/UX yang sudah ditetapkan.

### P0-1. CSS Variable Rusak pada Status Stepper Detail Pesanan
- **Lokasi:** [`apps/admin/src/app/admin/orders/[id]/page.tsx:970`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx#L970)
- **Bukti:** Menggunakan `bg-[var(--status-success-bg)] text-[var(--status-success-fg)]`, sedangkan nama token aktual di [`apps/admin/src/app/globals.css:60-61`](../../../apps/admin/src/app/globals.css#L60-L61) adalah `--status-success-background` dan `--status-success-foreground`.
- **Dampak UX:** Lingkaran step yang sudah selesai pada pesanan pickup kehilangan warna latar & warna ikon centang (jatuh ke transparan/default browser).

### P0-2. Status Pengguna di Daftar Admin Di-hardcode `"Aktif"`
- **Lokasi:** [`apps/admin/src/app/admin/users/page.tsx:334-336`](../../../apps/admin/src/app/admin/users/page.tsx#L334-L336)
- **Bukti:** Meskipun tipe `UserRow` memiliki `isActive: boolean` (baris 80), kolom Status selalu merender `<StatusBadge tone={getStatusTone("admin-user", "active")}>Aktif</StatusBadge>` tanpa mengecek `user.isActive`.
- **Dampak UX:** Operator tidak dapat membedakan akun aktif dan akun nonaktif di tabel pengguna.

### P0-3. Kegagalan Memuat Data Ditelan dan Menyamar Menjadi Empty State
- **Lokasi:**
  - [`apps/admin/src/app/admin/branches/page.tsx:95-96`](../../../apps/admin/src/app/admin/branches/page.tsx#L95-L96) → menyamar jadi *"Belum ada cabang."*
  - [`apps/admin/src/app/admin/notifications/page.tsx:92-93`](../../../apps/admin/src/app/admin/notifications/page.tsx#L92-L93) → menyamar jadi *"Tidak ada notifikasi."*
  - [`apps/admin/src/app/admin/homepage/page.tsx:85-86`](../../../apps/admin/src/app/admin/homepage/page.tsx#L85-L86) → menyamar jadi *"Belum ada section."*
  - [`apps/admin/src/app/admin/homepage/preview/page.tsx:83-85`](../../../apps/admin/src/app/admin/homepage/preview/page.tsx#L83-L85) → menyamar jadi *"Tidak ada section untuk ditampilkan"*
  - [`apps/admin/src/app/admin/products/[id]/page.tsx:98-99`](../../../apps/admin/src/app/admin/products/%5Bid%5D/page.tsx#L98-L99) → menyamar jadi *"Produk tidak ditemukan."* tanpa tombol *"Coba lagi"*.
- **Dampak UX:** Melanggar `ux-design` §4E (membedakan empty dari error memuat). Saat jaringan/API bermasalah, operator mengira data toko hilang dan tidak punya tombol pemulihan.

### P0-4. Visual Cue Palsu (*Dead Button* & *Fake Drag Handle*)
- **Lokasi:**
  - [`apps/admin/src/app/admin/orders/[id]/page.tsx:580-585`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx#L580-L585): `<button type="button" className="rounded-full border px-3 py-0.5 text-xs font-medium bg-muted">Kirim ke alamat</button>` tanpa `onClick` — pill pasif dirender sebagai tombol fokus/klik yang tidak melakukan apa pun.
  - [`apps/admin/src/components/admin/FooterForm.tsx:353`](../../../apps/admin/src/components/admin/FooterForm.tsx#L353): merender `<GripVertical>` pada setiap kolom link, padahal tidak ada mekanisme drag-and-drop maupun tombol reorder.
- **Dampak UX:** Melanggar `ux-design` §4B & §4G — operator mencoba mengklik/menyeret kontrol yang mati dan mengira UI rusak.

### P0-5. Panel "Langkah Berikutnya" Detail Pesanan Selalu Berwarna `ready` (Teal) Meski Ada Blocker/Error
- **Lokasi:** [`apps/admin/src/app/admin/orders/[id]/page.tsx:533`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx#L533)
- **Bukti:** `className={... getStatusToneClassName("ready")}` dipakai statis untuk semua kondisi `delivery`, termasuk saat `Verifikasi tertunda`, `deliveryFailureCode` (barang rusak/stok habis), `booking_unknown`, `CANCELED`, atau `shippingStale`.
- **Dampak UX:** Melanggar `ux-design` §4G — kondisi kendala/tertahan tampil dengan warna hijau-teal yang memberi sinyal aman/siap.

### P0-6. Double Nested Card (`Card` di Dalam `Card`) pada Tambah & Edit Pengguna
- **Lokasi:**
  - [`apps/admin/src/app/admin/users/new/page.tsx:83-97`](../../../apps/admin/src/app/admin/users/new/page.tsx#L83-L97) membungkus `NewUserClient` → `UserForm` (yang sudah merender 3 `<Card>`) di dalam `<Card>`.
  - [`apps/admin/src/app/admin/users/[id]/edit/page.tsx:63-93`](../../../apps/admin/src/app/admin/users/%5Bid%5D/edit/page.tsx#L63-L93) membungkus `EditUserClient` (yang sudah merender 2 `<Card>`) di dalam `<Card>`.
- **Dampak UX:** Border bertumpuk, padding ganda, hierarki visual berat, dan terlihat sangat berbeda dari halaman form lain (`branches/new`, `pages/new`).

### P0-7. Pelanggaran Kontrak Shell & Double Padding
- **Lokasi:**
  - [`apps/admin/src/app/admin/homepage/preview/page.tsx:120`](../../../apps/admin/src/app/admin/homepage/preview/page.tsx#L120): menggunakan `min-h-screen` di dalam `<main>` milik shell admin — melanggar [`docs/architecture/admin-app-shell.md`](../../../docs/architecture/admin-app-shell.md) §2.
  - [`apps/admin/src/app/admin/orders/reviews/page.tsx:132`](../../../apps/admin/src/app/admin/orders/reviews/page.tsx#L132): `<div className="container mx-auto space-y-6 p-6">` di dalam `<main className="... p-4 md:p-8">` menimbulkan padding ganda dan lebar berbeda dari modul lain.
  - [`apps/admin/src/app/admin/orders/reviews/page.tsx:167`](../../../apps/admin/src/app/admin/orders/reviews/page.tsx#L167): kartu *"Checkout belum selesai"* lupa memeriksa `!loading`, sehingga saat loading tampil *"Tidak ada checkout yang tertahan."* (kontras dengan kartu 2 & 3 di baris 217 & 281).

### P0-8. Permission Gate UI Bocor & Dropdown Kosong
- **Lokasi:**
  - [`apps/admin/src/app/admin/roles/roles-list-client.tsx:82`](../../../apps/admin/src/app/admin/roles/roles-list-client.tsx#L82): tombol *"Role Baru"* tidak mengecek `hasPermission("roles", "edit")`.
  - [`apps/admin/src/app/admin/users/page.tsx:348-364`](../../../apps/admin/src/app/admin/users/page.tsx#L348-L364): menu *"Edit"* dan `<DropdownMenuSeparator />` selalu muncul tanpa mengecek `hasPermission("users", "edit")`.
  - [`apps/admin/src/app/admin/products/[id]/page.tsx:168`](../../../apps/admin/src/app/admin/products/%5Bid%5D/page.tsx#L168): tombol *"Sync dari Jubelio"* tidak mengecek izin edit produk.
  - [`apps/admin/src/app/admin/branches/page.tsx:213-247`](../../../apps/admin/src/app/admin/branches/page.tsx#L213-L247) dan [`apps/admin/src/app/admin/pages/page.tsx:206-237`](../../../apps/admin/src/app/admin/pages/page.tsx#L206-L237): tombol `...` tetap dirender meski user hanya punya `view` sehingga membuka popover kosong bertuliskan *"Aksi"* saja.

---

## 4. Temuan P1 — Inkonsistensi Komponen, Layout & Design System

### P1-1. App Shell, Top Bar Statis & 14 Menu Sidebar Flat Tanpa Grouping
- **Lokasi:** [`apps/admin/src/app/admin/layout.tsx:59-68`](../../../apps/admin/src/app/admin/layout.tsx#L59-L68), [`apps/admin/src/components/AdminSidebar.tsx:69-84,158-194`](../../../apps/admin/src/components/AdminSidebar.tsx#L69-L84)
- **Temuan:**
  1. **14 menu navigasi** disusun datar (*flat list*) tanpa kategori, memperlambat pemindaian operator harian. Padahal secara domain terbagi alami menjadi 4 kelompok: *Operasional* (Pesanan, Review Jubelio, Notifikasi, Customer), *Katalog & Promo* (Produk, Harga SKU, Diskon), *Konten Storefront* (Homepage, Halaman, Footer), serta *Analitik & Sistem* (Analitik, Cabang, Pengguna, Hak Akses).
  2. **Top bar `<header>`** menampilkan `<h1>Admin Dashboard</h1>` statis di semua halaman (bukan nama modul/breadcrumb aktif) dengan latar `bg-background` (`#F3F4F4`) yang sama dengan kanvas halaman, sementara sidebar memakai `bg-card` (`#FFFFFF`). Karena `<h1>` dipakai shell, **6 halaman modul** yang menulis `<h1>` menyebabkan pelanggaran double `<h1>` (`orders/follow-up`, `orders/reviews`, `products/harga`, `roles`, `roles/[id]`, `discounts/[id]`).
  3. **Brand header sidebar** `Admin<span className="text-primary">Panel</span>` (baris 159) tidak menghasilkan aksen karena `--foreground` dan `--primary` bernilai sama persis (`199 42% 9%` / `#061E29`).
  4. **Hover sidebar** memakai `hover:bg-accent hover:text-accent-foreground` (teal solid `#5F9598`), jauh lebih mencolok dibanding hover halus (`hover:bg-muted/50`) di komponen lain.

### P1-2. Enam Variasi Page Header, Enam Pola Aksi Baris & Enam Variasi Tombol Kembali
- **Page Header:**
  - Ukuran judul berbeda-beda: `text-3xl` (`customers`, `customers/[id]`), `text-2xl` (mayoritas), `text-xl` (`roles/[id]`); weight `font-bold` vs `font-semibold` (`orders/reviews`); sebagian pakai ikon di heading (`notifications`, `orders/reviews`); `products/page.tsx:127-133` menempatkan paragraf penjelasan di sisi **kanan** judul bukan di bawahnya; `homepage`, `pages`, dan `users` memakai `flex items-center justify-between` tanpa `flex-wrap`/`flex-col sm:flex-row` sehingga berisiko berdesakan di mobile.
  - Posisi Primary CTA terbelah: kanan atas Page Header (`branches`, `pages`, `users`, `homepage`) vs di dalam `CardHeader` (`discounts`, `roles`).
- **Aksi Baris Tabel (6 pola berbeda):**
  1. `DropdownMenu` `MoreHorizontal`: `branches`, `pages`, `users`, `products/harga`.
  2. `Button variant="outline" size="sm"` (`Kelola`): `discounts`.
  3. `Button variant="ghost"` + ikon `Eye` (`Detail`): `products`.
  4. `Button variant="ghost" size="sm"` + `ArrowUpRight` (`Lihat detail`): `customers`.
  5. `Button variant="ghost" size="sm"` (`Buka`): `roles`.
  6. Link teks underline / icon inline: `orders`, `orders/follow-up`, `analytics`, `notifications`, `homepage`, `customers/[id]`.
  - **Perilaku klik nama item membingungkan di `products/page.tsx:201-208`:** klik nama produk membuka storefront di tab baru (`target="_blank"`) **tanpa ikon tautan eksternal**, padahal di halaman admin lain klik nama membuka detail admin (mis. `roles`) atau tidak clickable.
- **Tombol Kembali (*Back Navigation*):**
  - 5 gaya berbeda: `<ChevronLeft>` + `"Kembali ke daftar ..."` (`branches`, `users`, `pages`), `<ArrowLeft>` + `"Kembali"` (`products/[id]`), `<ArrowLeft>` + `"Back to ..."` (`customers/[id]`, `orders/[id]`), `<Button variant="ghost">` tanpa ikon (`orders/follow-up`), `<Link>` polos (`discounts/[id]`), dan icon-only `size="icon"` (`roles/[id]`).
  - **Hilang sama sekali** di [`apps/admin/src/app/admin/homepage/new/page.tsx`](../../../apps/admin/src/app/admin/homepage/new/page.tsx) dan [`apps/admin/src/app/admin/homepage/[id]/edit/page.tsx`](../../../apps/admin/src/app/admin/homepage/%5Bid%5D/edit/page.tsx).

### P1-3. Bypass Komponen Shared `@marketplace/ui` (Kontrol Native & Dialog Manual)
- **Native `<select>`** masih dipakai di 4 file:
  - [`apps/admin/src/app/admin/orders/page.tsx:105-108`](../../../apps/admin/src/app/admin/orders/page.tsx#L105-L108) (3 buah, tinggi `h-9` bentrok dengan `Input` `h-10` di sebelahnya).
  - [`apps/admin/src/app/admin/orders/follow-up/page.tsx:44-45`](../../../apps/admin/src/app/admin/orders/follow-up/page.tsx#L44-L45) (2 buah, tanpa `bg-field` dan tanpa `border-input`).
  - [`apps/admin/src/app/admin/discounts/[id]/discount-editor-client.tsx:909-919`](../../../apps/admin/src/app/admin/discounts/%5Bid%5D/discount-editor-client.tsx#L909-L919) (`bg-background` bukan `bg-field`, padahal list diskon sudah pakai `Select` shared).
  - [`apps/admin/src/components/admin/BranchForm.tsx:351`](../../../apps/admin/src/components/admin/BranchForm.tsx#L351) (4 dropdown wilayah — *catatan: sudah terdokumentasi di `docs/architecture/ui-tokens.md` §4 sebagai menunggu keputusan produk terkait opsi reset wilayah*).
- **Kontrol custom/native lain yang menduplikasi primitif shared:**
  - Custom `role="tablist"` dengan `<Button>` di [`orders/page.tsx:103`](../../../apps/admin/src/app/admin/orders/page.tsx#L103) (seharusnya shared `Tabs`).
  - Native `<input type="checkbox">` di [`orders/[id]/page.tsx:758-759`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx#L758-L759) (seharusnya `Checkbox` shared) dan custom `role="listbox"` di baris 690 (seharusnya `RadioGroup` shared).
  - Dialog konfirmasi hapus manual di [`users/page.tsx:404-437`](../../../apps/admin/src/app/admin/users/page.tsx#L404-L437) (seharusnya `ConfirmDialog`), sementara `notifications/page.tsx` (`Hapus Dibaca` massal) dan `FooterForm.tsx` (`Hapus kolom`) tidak memakai konfirmasi sama sekali.
  - `<Input readOnly>` di [`CredentialsDialog.tsx:152`](../../../apps/admin/src/components/admin/CredentialsDialog.tsx#L152) dan `<div>` kotak polos di [`edit-user-client.tsx:185`](../../../apps/admin/src/app/admin/users/%5Bid%5D/edit/edit-user-client.tsx#L185) belum memakai `ReadOnlyInput`.
  - Nested `<Link><Button>` tersisa di [`branches/page.tsx:133-137`](../../../apps/admin/src/app/admin/branches/page.tsx#L133-L137) (seharusnya `<Button asChild><Link ...>`).

### P1-4. Kontrak List/Table (URL State, Pagination, Error/Empty, Search) Tidak Seragam
- **URL State hilang saat buka detail lalu Back:** Hanya `orders`, `orders/follow-up`, dan `products` yang menyimpan filter/search/page ke URL. Di `customers`, `branches`, `discounts`, `products/harga`, `users`, `notifications`, dan `roles`, kembali dari halaman detail mereset pencarian & halaman ke awal.
- **Pagination tidak konsisten:** Posisi kiri (`orders`, `orders/follow-up`), kanan (`products`, `customers`, `branches`), dan `justify-between` dengan total (`discounts`, `products/harga`, `notifications`); tombol `size="default"` vs `size="sm"`; teks masih bahasa Inggris di 4 halaman (`customers`, `branches`, `notifications`, `orders/follow-up`); `users`, `pages`, `roles` tidak punya pagination.
- **Empty vs No-Results belum dibedakan** pada `products`, `pages`, `users`, `notifications`, dan `roles` (hanya `customers`, `branches`, `discounts`, `products/harga` yang membedakan).
- **Clear search (`X`)** hanya tersedia di `products/harga`.
- **Error UI terpecah:** Banner `bg-destructive/10` + `Coba lagi` (`orders`, `products`), `bg-destructive/5` + `Coba lagi` (`products/harga`), `border-destructive/40` tanpa background (`discounts`), centered teks abu-abu + `Coba lagi` (`customers`), Card + tombol default `Coba Lagi` (`analytics`), banner tanpa Retry (`pages`, `users`), teks polos tanpa Retry (`roles`, `orders/follow-up`), dan ditelan diam-diam (`branches`, `notifications`, `homepage`).

### P1-5. Inkonsistensi Form, Validasi & Feedback Mutasi
- **Penanda field wajib (`ui-tokens.md` §6):** Tidak ada satu pun form admin yang memakai `<Label required>` + legenda `* Wajib diisi`. Malah `discount-settings-section.tsx` menulis `*` manual di string label & `(opsional)` pada field opsional, `BranchForm.tsx:301` menulis `(opsional)`, dan form lain (`UserForm`, `PageForm`, `FooterForm`, `RolesEditorClient`) tidak memberi penanda visual wajib sama sekali.
- **Posisi tombol aksi form & tombol Batal:**
  - Kanan + ada `Batal`: `BranchForm`, `PageForm`.
  - Kanan tanpa `Batal`: `UserForm`, `EditUserClient`, `FooterForm` (`Simpan`).
  - Kiri tanpa `Batal`: `HomepageSectionForm`, `RolesEditorClient`.
- **Posisi error form:** Di atas form (`BranchForm`, `UserForm`, `PageForm`, `FooterForm`) vs di bawah form (`HomepageSectionForm:416`). Mayoritas error banner form belum memakai `role="alert"`.
- **Validasi & UX Password:** Tidak ada tombol toggle tampilkan/sembunyikan password di mana pun (`login`, `reset-password`, `UserForm`, `ResetPasswordDialog`). Selain itu, `UserForm` mewajibkan huruf besar+kecil+angka di client tanpa hint sebelum submit, sedangkan `ResetPasswordDialog:70` hanya mengecek `length < 8`.
- **Unsaved changes guard:** Hanya ada di `discounts/[id]` (`ExitGuard`); form panjang lain (`BranchForm`, `FooterForm`, `PageForm`, `HomepageSectionForm`, `RolesEditorClient`) tidak memberi peringatan bila operator tidak sengaja berpindah menu.
- **Toolbar aktif `MarkdownEditor`:** [`MarkdownEditor.tsx:67,181`](../../../apps/admin/src/components/admin/MarkdownEditor.tsx#L67) memakai `bg-muted` untuk tombol aktif di atas toolbar `bg-muted/30` — kontras keadaan aktif sangat lemah (melanggar `ux-design` §4B).

### P1-6. Sisa Hardcoded Tailwind Colors (17 File)
Hardcoded colors yang belum memakai semantic token / `getStatusToneClassName()` / `StatusBadge` masih tersebar di 17 file:
- `orders/[id]/page.tsx` (7 baris: `bg-slate-950 text-slate-50`, `text-amber-400`, `text-slate-400`, `text-emerald-700`, `text-amber-700`, `border-amber-200 bg-amber-50 text-amber-950`, `text-amber-600`)
- `CredentialsDialog.tsx` (4 baris: `amber-300/50/600/800`, `text-green-600`)
- `BranchForm.tsx:342`, `orders/page.tsx:111`, `orders/follow-up/page.tsx:50`, `discounts/[id]/discount-editor-client.tsx:892`, `discount-review-dialog.tsx:214`, `discount-simulation-panel.tsx:179`, `homepage/preview/page.tsx:161`, `no-access/page.tsx:70`, `PolicySafeState.tsx:65`, `price-change-dialog.tsx:345`, `roles-editor-client.tsx:511`, `users/[id]/edit/page.tsx:73`, `forgot-password/page.tsx:78`, `reset-password/page.tsx:153`, `FooterPreviewDialog.tsx:44`.

---

## 5. Temuan P2 — Task Flow, Copywriting, Accessibility & Code Hygiene

### P2-1. Campur Bahasa Inggris–Indonesia & Copy Kedaluwarsa Pasca-RBAC
- **Halaman 100% / dominan Bahasa Inggris:**
  - [`apps/admin/src/app/admin/customers/[id]/page.tsx`](../../../apps/admin/src/app/admin/customers/%5Bid%5D/page.tsx) (seluruh UI, header, KPI, label profil, riwayat pesanan, dan `STATUS_LABELS`).
  - [`apps/admin/src/app/admin/orders/[id]/page.tsx`](../../../apps/admin/src/app/admin/orders/%5Bid%5D/page.tsx) (`Order not found`, `Back to Orders`, `Customer Pick Up`, `STATUS_STEPS`, `STATUS_LABELS`, `This order was cancelled`, `Payment Failed`, `Waiting for customer payment...`, `Pickup Location`, `Order Items`, `Jubelio stock lifecycle`, modal `Pickup Code` / `Cancel` / `Verify & Complete`).
  - [`apps/admin/src/app/admin/notifications/page.tsx`](../../../apps/admin/src/app/admin/notifications/page.tsx) (`STATUS_LABELS` Inggris, `Delivery`/`Pickup`, `Previous`/`Next`/`Page X of Y`).
  - [`apps/admin/src/app/admin/orders/follow-up/page.tsx`](../../../apps/admin/src/app/admin/orders/follow-up/page.tsx) (`Back to Orders`, `Tahap delivery`, `Previous`/`Next`).
- **Sisa Bahasa Inggris tersebar:** `customers/customer-table.tsx` (`Male`/`Female`/`Other`, `Previous`/`Page X of Y`/`Next`), `branches/page.tsx` (`Previous`/`Page X of Y`/`Next`), `NotificationBell.tsx:49` (`aria-label="Notifications"`), `homepage/page.tsx:323` (`aria-label="Drag to reorder"`), `pages/page.tsx:210` & `users/page.tsx:342` (`"Open menu"`).
- **Duplikasi `STATUS_LABELS` yang bertentangan:** Didefinisikan ulang di 5 file (`orders/page.tsx`, `analytics/format.ts` dalam ID; `orders/[id]/page.tsx`, `notifications/page.tsx`, `customers/[id]/page.tsx` dalam EN), sementara `orders/reviews/page.tsx` menampilkan raw DB enum & literal `"paid"`.
- **Istilah tidak konsisten:** `"Customer"` vs `"Pelanggan"` (bahkan berbeda di dalam satu halaman `analytics-dashboard.tsx:180,270`!), `"Pesanan"` vs `"Order"`, `"Senyapkan/Bunyikan"` (`notifications/page.tsx`) vs `"Matikan/Nyalakan suara"` (`NotificationBell.tsx`), `"Coba lagi"` vs `"Coba Lagi"`.
- **Copy kedaluwarsa `"Hanya HQ..."` pasca-migrasi RBAC:** Masih muncul di `pages/page.tsx:115-116`, `users/page.tsx:227-228`, `footer/page.tsx:37-38`, `UserForm.tsx:310`, `ResetPasswordDialog.tsx:168`.
- **Jargon teknis internal bocor ke UI operator:** `"hotlinked"`, `"Jubelio item_group_id"`, `"Jubelio item_id"` (`products/[id]`), `"Tidak ada POST ulang"`, `"Actor:"`, `"Receipt diabaikan"` (`orders/[id]`), `"immutable"`, `"bypass penuh dimiliki oleh kode"` (`roles-editor-client.tsx:405-406`).

### P2-2. Beban Kognitif & Gesekan Alur Kerja (*Task Flow Friction*)
- **`orders/[id]/page.tsx` (1.440 baris):** Dinding teks operasional/hukum yang panjang dan berulang (kalimat larangan refund/SO/komunikasi muncul berulang di panel `"Langkah berikutnya"`, di dalam `<details>`, dan di dalam dialog konfirmasi), dialog `finish-manually` menduplikasi judul (`<DialogTitle>` + `<h3>` identik di baris 805-806), serta diagnostik teknis (`Diagnostik tracking`, `Diagnostik stok Jubelio`, `Diagnostik transaksi Jubelio`) bercampur dalam aliran vertikal yang sama dengan aksi utama operator.
- **`notifications/page.tsx`:** Efek `markAllRead()` otomatis pada mount (baris 74-77) bertabrakan secara pengalaman dengan filter `"Belum Dibaca"` dan tombol `"Tandai Semua Dibaca"`, serta ikon `<Send>` (baris 355) kurang intuitif untuk aksi *"Verifikasi pickup"*.
- **`BranchForm.tsx`:** Tombol *"Buat Cabang"* disabled saat `!regionReady` di paling bawah halaman (setelah 7 baris Jam Operasional) tanpa pesan dekat tombol yang menjelaskan field wilayah belum lengkap.
- **`CredentialsDialog.tsx`:** Tidak ada tombol *"Salin semua"* untuk menyalin ringkasan kredensial sekali klik.
- **`analytics/analytics-dashboard.tsx`:** Tidak ada tombol *"Muat ulang"* saat dashboard sudah tampil (berbeda dari `orders/reviews`).

### P2-3. Celah Accessibility & Mobile Responsiveness
- **Heading structure:** 6 halaman double `<h1>` di dalam shell; 3 halaman auth (`login`, `forgot-password`, `reset-password`) tidak punya `<h1>` (judul memakai `<CardTitle>` berupa `<div>`).
- **Kontrol tanpa accessible name / label:**
  - `branches/page.tsx:216` (`MoreHorizontal` trigger tanpa `aria-label`/`sr-only`).
  - `homepage/page.tsx:347` (`Switch` aktif tanpa `aria-label`).
  - `BranchForm.tsx:422-446` (`Switch` hari tidak terhubung ke `<Label>`, dan 14 input `type="time"` tanpa label/`aria-label`).
  - `FooterForm.tsx:354,375,450` (input judul kolom, label link, URL social tanpa label/`aria-label`).
  - `PageForm.tsx:185` (`<Label htmlFor="content">` tanpa elemen ber-`id="content"`).
  - `CredentialsDialog.tsx:150-152` & `MarkdownEditor.tsx:314` (input tanpa `htmlFor`/`id`).
  - `homepage/page.tsx:254,319` (`<button>` tanpa `type="button"`).
- **Mobile (`390px`):** Header tanpa wrap di `homepage`, `pages`, `users`; baris link & social media `FooterForm` memakai flex horizontal kaku (`FooterForm.tsx:374,444`); `FooterLinkPicker` popover lebar tetap `w-[380px]` (`FooterLinkPicker.tsx:127`) rentan menabrak tepi layar `390px`.

### P2-4. Hygiene Kode UI
- **Dead code:** [`apps/admin/src/components/admin/ProductForm.tsx`](../../../apps/admin/src/components/admin/ProductForm.tsx) tidak diimpor di mana pun (katalog produk sudah read-only dari Jubelio).
- **Duplikasi komponen:** [`apps/admin/src/app/admin/no-access/page.tsx`](../../../apps/admin/src/app/admin/no-access/page.tsx) menduplikasi hampir seluruh JSX dan logika [`apps/admin/src/components/PolicySafeState.tsx`](../../../apps/admin/src/components/PolicySafeState.tsx).
- **Navigasi native:** `orders/reviews/page.tsx:236,291` dan `reset-password/page.tsx:49` memakai `<a>` native alih-alih `next/link`, dan `homepage/page.tsx:187` memakai `<a target="_blank">` tanpa `rel="noopener noreferrer"`.

---

## 6. Rekomendasi Arsitektur UI & Standar Konsistensi `apps/admin`

Daripada menambal tiap halaman secara terpisah (yang berisiko kembali menyimpang saat fitur baru ditambah), rekomendasinya adalah menetapkan **satu bahasa pola Admin** di atas `@marketplace/ui`:

### 6.1. Referensi Halaman Terbaik yang Sudah Ada di Repo
- **Daftar interaktif, toolbar, & pagination:** [`apps/admin/src/app/admin/products/harga/price-change-client.tsx`](../../../apps/admin/src/app/admin/products/harga/price-change-client.tsx) (clear search `X`, `Select` shared, banner status semantik, `InfoHint`, pagination dengan total count) dipadukan dengan kontrak URL state dari [`apps/admin/src/app/admin/orders/page.tsx`](../../../apps/admin/src/app/admin/orders/page.tsx) & [`apps/admin/src/app/admin/products/page.tsx`](../../../apps/admin/src/app/admin/products/page.tsx).
- **Editor multi-bagian & unsaved guard:** [`apps/admin/src/app/admin/discounts/[id]/discount-editor-client.tsx`](../../../apps/admin/src/app/admin/discounts/%5Bid%5D/discount-editor-client.tsx) (setelah mengganti native `<select>` di `UsagePanel` dan memakai `<Label required>`).
- **Skeleton loading & error recovery:** [`apps/admin/src/app/admin/analytics/analytics-dashboard.tsx`](../../../apps/admin/src/app/admin/analytics/analytics-dashboard.tsx).

### 6.2. Lapisan Komponen Komposit Admin yang Disarankan
Ditempatkan di `apps/admin/src/components/admin/patterns/` (tipis, tidak over-abstracted menjadi *universal super-table* sesuai `ux-design` §3):

1. **`AdminPageHeader`**: satu standar `backHref` + `backLabel` (`<ArrowLeft>`), judul halaman (`<h1>` bila top bar shell diturunkan ke brand/breadcrumb label non-heading, atau `<h2>` bila top bar tetap `<h1>`), subtitle, dan slot `actions` responsif kanan atas.
2. **`AdminPagination`**: satu komponen pagination Bahasa Indonesia (`Halaman X dari Y · N item`, `Sebelumnya` / `Berikutnya`, `size="sm"`, `justify-between`).
3. **`AdminErrorBanner` & `AdminEmptyState`**: satu treatment untuk error (`role="alert"`, `border-destructive/40 bg-destructive/10 text-destructive`, tombol `"Coba lagi"` opsional) dan satu pola empty state yang secara eksplisit membedakan *"belum ada data"* vs *"tidak ada hasil pencarian/filter"*.
4. **`AdminSearchInput`**: input pencarian dengan ikon `Search` sejajar tengah vertikal (`top-1/2 -translate-y-1/2`) dan tombol clear `X` aksesibel.
5. **`PasswordInput`**: wrapper tipis di atas `Input` dengan toggle lihat/sembunyikan password aksesibel (`aria-label`) untuk `login`, `reset-password`, `UserForm`, dan `ResetPasswordDialog`.
6. **Satu modul label & formatter terpusat** (mis. `apps/admin/src/lib/admin-labels.ts`): satu sumber tunggal untuk `ORDER_STATUS_LABELS`, `PAYMENT_STATUS_LABELS`, `FULFILLMENT_LABELS`, `GENDER_LABELS`, dan `formatRupiah` (menghapus 5 salinan berbeda yang saling bertentangan).

### 6.3. Usulan Tahapan Eksekusi (3 Wave)

| Wave | Fokus Utama | Dampak Langsung bagi Operator |
|---|---|---|
| **Wave 1 — Fondasi Shell, Bug Kritis & 100% Bahasa Indonesia** | Perbaiki seluruh temuan P0 (CSS var stepper, status `isActive` users, double card users, dead button/fake grip, tone banner delivery, silent fetch errors, permission leak UI, `homepage/preview` `min-h-screen`, `orders/reviews` double padding & loading leak); satukan `admin-labels.ts` & selesaikan 100% Bahasa Indonesia (termasuk `customers/[id]`, `orders/[id]`, `orders/follow-up`, `notifications`, hapus copy `"Hanya HQ"`); kelompokkan 14 menu `AdminSidebar` ke 4 grup + perbaiki top bar & hierarki `<h1>`. | Bug visual/data hilang, navigasi langsung mudah dipindai, tidak ada lagi layar bahasa Inggris/campuran yang memutus konteks kerja. |
| **Wave 2 — Penyeragaman Daftar, Tabel, Filter & Warna Semantik** | Ekstrak `AdminPageHeader`, `AdminPagination`, `AdminErrorBanner`, `AdminEmptyState`, `AdminSearchInput`; seragamkan pola aksi baris & klik item (termasuk `products`); migrasikan native `<select>` (`orders`, `orders/follow-up`, `discounts/[id]` UsagePanel), custom `tablist` (`orders`), dan dialog hapus manual (`users` → `ConfirmDialog`); lengkapi URL state di daftar utama; migrasikan sisa hardcoded colors (17 file) ke semantic tokens. | Setiap halaman daftar punya struktur, kontrol, pagination, error/empty state, dan perilaku Back-button yang seragam. |
| **Wave 3 — Penyeragaman Form, Editor, Mobile & Penyederhanaan Alur Kompleks** | Terapkan `<Label required>` + legenda `* Wajib diisi`, `ReadOnlyInput`, `PasswordInput`, posisi tombol form (`Batal` + Primary Submit konsisten), tombol Kembali di `homepage/new` & `edit`, perbaiki kontras toolbar aktif `MarkdownEditor`; perbaiki mobile layout `FooterForm`/`FooterLinkPicker` & label a11y; rapikan hierarki visual & dinding teks `orders/[id]`; bersihkan `ProductForm.tsx` & duplikasi `PolicySafeState`/`no-access`. | Pengisian form jauh lebih jelas dan aman dari kesalahan, nyaman di mobile, dan halaman operasional terpadat (`orders/[id]`) jauh lebih mudah dipindai. |

---

## 7. Open Items (Transisi Research → Alignment)

### A. Fakta Belum Diketahui
1. **Inspeksi visual hasil render di browser (`1280×800` & `390×844`):** Audit ini dilakukan berbasis source code. Sebelum/saat implementasi nanti, wajib dilakukan inspeksi browser nyata (terutama untuk `orders/[id]`, `products/harga`, `discounts/[id]`, `FooterForm`, dan `customers/[id]`) untuk menangkap celah spacing/overflow/contrast yang hanya terlihat saat ter-render.
2. **Konfirmasi status `ProductForm.tsx`:** Terverifikasi tidak memiliki consumer di `apps/admin/src/`, tetapi perlu dikonfirmasi sekilas sebelum dihapus apakah tidak ada rencana mengaktifkan kembali pembuatan/edit produk lokal di luar Jubelio.

### B. Keputusan User Diperlukan

Setiap keputusan di bawah adalah keputusan produk/UX/prioritas milik user (bukan detail warna/spacing yang sudah diatur token existing):

1. **Prioritas & Cakupan Eksekusi (Wave 1 saja, Wave 1–2, atau bertahap Wave 1–3):**
   - *Konteks:* Terdapat 3 lapisan pekerjaan yang jelas: perbaikan bug kritis + bahasa + shell (Wave 1), penyeragaman daftar/tabel/filter/warna (Wave 2), dan penyeragaman form/editor/penyederhanaan `orders/[id]` (Wave 3).
   - *Opsi:* (a) Bertahap mulai dari **Wave 1** terlebih dahulu (direkomendasikan — dampak terbesar dengan risiko regresi paling terkendali), (b) Gabungkan Wave 1 + Wave 2 dalam satu spec, atau (c) Susun spec menyeluruh Wave 1–3 dengan pemecahan ticket.
2. **Struktur Navigasi `AdminSidebar` & Top Bar Shell:**
   - *Konteks:* Saat ini 14 menu tampil rata tanpa grup dan top bar menampilkan `<h1>Admin Dashboard</h1>` statis di semua halaman.
   - *Opsi:* (a) Kelompokkan 14 menu ke 4 kategori (*Operasional*, *Katalog & Promo*, *Konten Storefront*, *Analitik & Sistem*) dan ganti teks top bar menjadi konteks/nama modul aktif (non-`<h1>` agar setiap halaman punya satu `<h1>` nyata — direkomendasikan), atau (b) Pertahankan daftar flat dan hanya perbaiki hierarki heading halaman ke `<h2>`.
3. **Standar Pola Aksi Baris Tabel & Klik Nama Item:**
   - *Konteks:* Saat ini ada 6 pola aksi baris berbeda, dan di `/admin/products` klik nama produk langsung membuka storefront di tab baru (`target="_blank"`) tanpa ikon eksternal.
   - *Opsi:* (a) Seragamkan ke 2 pola terukur: **1 aksi langsung** (`Button variant="outline" size="sm"`, mis. *"Detail"* / *"Kelola"*) untuk tabel dengan 1 aksi utama, dan **`DropdownMenu` `MoreHorizontal`** untuk tabel dengan ≥2 aksi (`Edit`/`Reset`/`Hapus`), serta jadikan klik nama produk membuka `/admin/products/[id]` dan pindahkan link storefront ke ikon/aksi eksternal eksplisit (direkomendasikan), atau (b) Pertahankan klik nama produk menuju storefront dengan menambahkan ikon `ExternalLink`.
4. **Migrasi Native `<select>` Wilayah di `BranchForm.tsx`:**
   - *Konteks:* Sesuai [`docs/architecture/ui-tokens.md`](../../../docs/architecture/ui-tokens.md) §4, `BranchForm` masih memakai 4 `<select>` native karena opsi kosong *"Pilih wilayah"* berfungsi sebagai reset wilayah yang belum ada padanannya di `Select` shared.
   - *Opsi:* (a) Migrasikan ke `Select` shared dengan opsi reset eksplisit atau perilaku cascade otomatis saat parent diganti (direkomendasikan agar 100% kontrol select konsisten), atau (b) Pertahankan native `<select>` khusus `BranchForm` untuk sementara.
5. **Perilaku Auto-`markAllRead()` di Halaman `/admin/notifications`:**
   - *Konteks:* Membuka `/admin/notifications` langsung menandai semua notifikasi sebagai dibaca (berdasarkan keputusan terdahulu), namun halaman tersebut menyediakan filter *"Belum Dibaca"* dan tombol *"Tandai Semua Dibaca"* yang menjadi rancu karena semuanya langsung terbaca.
   - *Opsi:* (a) Pertahankan auto-mark-all-read sesuai keputusan lama dan sederhanakan kontrol yang redundan, atau (b) Ubah agar `/admin/notifications` hanya menandai dibaca saat diklik / via tombol *"Tandai Semua Dibaca"* (hanya lonceng `NotificationBell` atau keduanya tidak auto-mark).

### C. Di Luar Scope (Non-Goals)
- Perubahan aturan bisnis, skema database (`packages/db`), endpoint API, kalkulasi diskon/harga, atau aturan otorisasi RBAC server.
- Aktivasi toggle *Dark Mode* untuk end-user (tetap menjaga dark-mode safety pada token semantik, tetapi tidak menambah `ThemeProvider`/switch tema kecuali diminta terpisah).
- Perubahan tampilan storefront (`apps/store`), kecuali dampak yang tidak sengaja jika menyentuh komponen di `packages/ui` (harus diverifikasi lintas app bila terjadi).
- Refactor internal arsitektur backend atau pembersihan ESLint warning non-UI.

---

## 8. Rekomendasi Jalur Tindak Lanjut

- **Rekomendasi agent:** **`grill-with-docs` singkat (1–2 ronde)** atau **Klarifikasi langsung** untuk mengunci 5 keputusan produk/UX pada Bagian 7B di atas, lalu lanjut menyusun **Spec/Plan Wave 1** menggunakan `to-spec` (wajib per `AGENTS.md` §4 & `development-workflow` §2 untuk perubahan nontrivial).
- **Alasan:** Temuan teknis & inkonsistensinya sudah sangat jelas dan terverifikasi penuh, sehingga tidak memerlukan `wayfinder` lintas sesi. Yang tersisa hanya 5 keputusan arah desain/scope yang saling ringan sebelum kita mengunci *UX blueprint*, *component reuse map*, dan *acceptance criteria* untuk Wave pertama.
