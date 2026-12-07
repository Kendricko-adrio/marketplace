# Plan & Spec: Fase 3 — Standardisasi Form, Editor CMS, Auth, Mobile Polish & Hygiene

> Status plan secara keseluruhan dicatat di [index.md](../index.md). File ini adalah spesifikasi lengkap untuk **Fase 3** dari rangkaian 4 fase perbaikan UI/UX `apps/admin` berdasarkan [Review & Riset UI/UX Menyeluruh `apps/admin`](../research/admin-ui-ux-review.md). **Prasyarat:** Fase 1 & Fase 2 selesai agar `AdminPageHeader`, `AdminErrorBanner`, dan token semantik sudah tersedia.

## Problem Statement

Halaman form, editor CMS, dialog kredensial, dan halaman autentikasi di `apps/admin` masih memiliki inkonsistensi besar dan celah usability/accessibility:
1. **Aturan field wajib & field terkunci tidak diterapkan:** [`docs/architecture/ui-tokens.md`](../../../docs/architecture/ui-tokens.md) §5–6 sudah menyediakan `<Label required>` + legenda `* Wajib diisi` dan `ReadOnlyInput`, tetapi **0 file** di `apps/admin` memakai `<Label required>` (`discount-settings-section.tsx` menulis `*` dan `(opsional)` manual; form lain tanpa tanda wajib sama sekali), dan `ReadOnlyInput` tidak dipakai di [`CredentialsDialog.tsx`](../../../apps/admin/src/components/admin/CredentialsDialog.tsx) maupun [`edit-user-client.tsx`](../../../apps/admin/src/app/admin/users/%5Bid%5D/edit/edit-user-client.tsx).
2. **Native `<select>` wilayah di `BranchForm.tsx`:** 4 dropdown wilayah pengiriman masih memakai `<select>` native (pending keputusan produk di `ui-tokens.md` §4), dan tombol *"Buat Cabang"* di bagian paling bawah terkunci (`disabled={!regionReady}`) tanpa pesan di dekat tombol yang menjelaskan penyebabnya.
3. **Navigasi & footer form tidak seragam:** [`homepage/new/page.tsx`](../../../apps/admin/src/app/admin/homepage/new/page.tsx) dan [`homepage/[id]/edit/page.tsx`](../../../apps/admin/src/app/admin/homepage/%5Bid%5D/edit/page.tsx) **tidak memiliki tombol Kembali** sama sekali; tombol submit kadang di kanan dengan *"Batal"* (`BranchForm`, `PageForm`), kadang di kanan tanpa *"Batal"* (`UserForm`, `EditUserClient`, `FooterForm`), kadang di kiri tanpa *"Batal"* (`HomepageSectionForm`, `RolesEditorClient`); posisi error form juga terbalik di `HomepageSectionForm` (di bawah form).
4. **UX Password, Kredensial & Editor kurang ramah:** Tidak ada toggle lihat/sembunyikan password di `login`, `reset-password`, `UserForm`, dan `ResetPasswordDialog`; validasi kompleksitas password manual berbeda antara `UserForm` (wajib huruf besar+kecil+angka) dan `ResetPasswordDialog` (hanya cek panjang ≥ 8); `CredentialsDialog` tidak memiliki tombol *"Salin semua"*; tombol aktif toolbar [`MarkdownEditor.tsx`](../../../apps/admin/src/components/admin/MarkdownEditor.tsx) memakai `bg-muted` di atas `bg-muted/30` (nyaris tak terlihat); dan menghapus kolom di `FooterForm` tidak memakai `ConfirmDialog`.
5. **Mobile `390px` & Accessibility form bermasalah:** Baris link & social media di [`FooterForm.tsx`](../../../apps/admin/src/components/admin/FooterForm.tsx) tidak stack di layar kecil; popover [`FooterLinkPicker.tsx`](../../../apps/admin/src/components/admin/footer/FooterLinkPicker.tsx) berlebar tetap `w-[380px]`; banyak kontrol form tidak punya label/`aria-label` (`BranchForm` 7 switch hari & 14 input `time`, `FooterForm` input kolom/link/social, `PageForm` `<Label htmlFor="content">` yatim, `CredentialsDialog` input, `MarkdownEditor` link dialog); halaman auth (`login`, `forgot-password`, `reset-password`) tidak punya `<h1>`.
6. **Dead code & duplikasi:** [`ProductForm.tsx`](../../../apps/admin/src/components/admin/ProductForm.tsx) memiliki 0 consumer, dan [`admin/no-access/page.tsx`](../../../apps/admin/src/app/admin/no-access/page.tsx) menduplikasi [`PolicySafeState.tsx`](../../../apps/admin/src/components/PolicySafeState.tsx).

## Solution

Fase 3 menyeragamkan seluruh pengalaman form, editor CMS, dialog akun, halaman auth, mobile responsiveness, dan kebersihan kode UI `apps/admin`:
1. **Menerapkan kontrak form `ui-tokens.md` di seluruh form admin:** menggunakan `<Label required>` + legenda `* Wajib diisi` pada seluruh form utama (`BranchForm`, `UserForm`, `EditUserClient`, `PageForm`, `FooterForm`, `RolesEditorClient`, `DiscountSettingsSection`, `ResetPasswordDialog`, dan halaman auth) serta menghapus suffix `(opsional)` yang tidak sesuai pedoman; mengganti field read-only di `CredentialsDialog` dan `EditUserClient` (*Peran Saat Ini*) menjadi `ReadOnlyInput`.
2. **Migrasi `BranchForm.tsx` ke shared `Select` (Keputusan A4 & G6):** mengganti 4 `<select>` native wilayah menjadi shared `Select` dengan cascade otomatis mereset level anak saat wilayah induk berubah (tanpa item `"— Kosongkan pilihan —"` karena 4 wilayah bersifat wajib), dan menambahkan hint kontekstual tepat di dekat tombol submit saat `!regionReady` menjelaskan wilayah pengiriman wajib dilengkapi.
3. **Menyeragamkan struktur form & navigasi kembali:** menggunakan `AdminPageHeader` lengkap dengan tombol Kembali di `homepage/new`, `homepage/[id]/edit`, `branches/new`, `branches/[id]/edit`, `users/new`, `users/[id]/edit`, `pages/new`, `pages/[id]/edit`, dan `roles/[id]`; menyeragamkan penempatan error form di bagian atas (`role="alert"`) dan footer form di kanan dengan pasangan tombol `Batal` + Primary Submit (`AdminFormActions`); menambahkan `ConfirmDialog` sebelum menghapus kolom yang berisi link di `FooterForm`.
4. **Meningkatkan UX Password, Kredensial & Markdown Editor:** membuat komponen tipis `PasswordInput` (toggle lihat/sembunyikan password aksesibel) untuk `login`, `reset-password`, `UserForm`, dan `ResetPasswordDialog`; menyamakan validasi & hint aturan password (minimal 8 karakter, huruf besar, huruf kecil, angka) sebelum submit pada `UserForm` & `ResetPasswordDialog`; menambahkan tombol *"Salin semua"* di `CredentialsDialog`; meningkatkan kontras tombol aktif toolbar `MarkdownEditor` (`bg-primary text-primary-foreground` atau `bg-secondary/20 text-foreground border-border`) dan memastikan area ketik memakai permukaan `--field`.
5. **Menuntaskan Mobile `390px`, Accessibility & Hygiene (Keputusan A4):** memperbaiki responsivitas `FooterForm` (stack vertikal di `< sm`), `FooterLinkPicker` (`w-[min(380px,calc(100vw-2rem))]`), menambahkan semua label/`aria-label` yang hilang, menambahkan `<h1>` + spinner `Loader2` pada halaman auth (`login`, `forgot-password`, `reset-password`), menghapus dead code `ProductForm.tsx`, dan menjadikan `admin/no-access/page.tsx` memakai `PolicySafeState` tanpa duplikasi.

## User Stories

1. Sebagai operator admin yang mengisi form Cabang, Pengguna, Halaman, Footer, Role, atau Diskon, saya ingin field wajib ditandai seragam dengan `*` dan legenda `* Wajib diisi`, sementara field non-editable terlihat jelas terkunci dengan `ReadOnlyInput`.
2. Sebagai operator admin yang mengedit Cabang, saya ingin 4 dropdown wilayah pengiriman memakai komponen `Select` yang seragam dengan seluruh aplikasi (dengan cascade otomatis mereset level anak saat induk berubah), dan melihat alasan jelas di dekat tombol simpan jika tombol masih nonaktif.
3. Sebagai operator admin di halaman Tambah/Edit Section Homepage, saya ingin memiliki tombol Kembali ke daftar Homepage dan tombol Batal di footer form sama seperti modul form lainnya.
4. Sebagai operator admin yang mengetik kata sandi saat login, reset password, atau membuat admin baru, saya ingin bisa mengklik tombol tampilkan/sembunyikan kata sandi dan melihat syarat minimal kata sandi sebelum menekan submit.
5. Sebagai operator admin yang baru membuat/mereset akun admin, saya ingin menyalin seluruh ringkasan kredensial dalam satu klik lewat tombol *"Salin semua"* di `CredentialsDialog`.
6. Sebagai operator admin yang menulis halaman statis di `MarkdownEditor`, saya ingin format aktif (Bold, Heading, List, dll.) pada toolbar terlihat jelas kontrasnya dan kotak editor terlihat jelas dapat diketik.
7. Sebagai operator admin yang mengelola Footer di layar mobile (`390px`), saya ingin baris input link, tombol `FooterLinkPicker`, dan baris social media tersusun rapi tanpa terpotong ke samping, serta ada konfirmasi sebelum menghapus kolom yang sudah berisi link.
8. Sebagai pengguna keyboard/screen reader, saya ingin seluruh input waktu Jam Operasional, switch aktif, input kolom/link/social Footer, input URL tautan MarkdownEditor, serta halaman auth memiliki label/heading yang benar.
9. Sebagai pengembang repo, saya ingin dead code `ProductForm.tsx` dihapus dan `admin/no-access/page.tsx` memakai `PolicySafeState` agar tidak ada kode UI mati atau duplikat.

## Approval

- **Kesepahaman bersama dikonfirmasi user:** ✅ Keputusan arah & scope Fase 3 dikonfirmasi via `ask_question` (2026-11-26 — A1: 4 Fase; A4: migrasi `BranchForm` ke `Select` shared + hapus dead code `ProductForm.tsx`) serta dikunci lewat sesi grilling ([`grilling-decisions.md`](../wayfinder/grilling-decisions.md) — G5: `ExitGuard` tetap Non-scope, G6: `BranchForm` tanpa opsi `"— Kosongkan pilihan —"`, cukup cascade otomatis).
- **Complete scope dan acceptance/verify criteria disetujui user:** ✅ Disetujui & diinstruksikan user untuk implementasi hingga selesai (2026-11-27).

> Jangan menandai plan ini `Ready` selama approval masih pending. Approval plan tidak menyetujui subagent, commit, remote access, atau deployment.

## Non-scope

- Penambahan `ExitGuard` unsaved-changes global di seluruh form (opsional bila diminta terpisah; `discounts/[id]` mempertahankan `ExitGuard`-nya).
- Perombakan tata letak `orders/[id]/page.tsx`, migrasi `<select>` `UsagePanel` di `discounts/[id]`, dan perubahan alur `/admin/notifications` — **cakupan Fase 4**.
- Perubahan skema validasi backend API atau kebijakan kompleksitas password server (hanya menyamakan validasi client `ResetPasswordDialog` dengan kontrak server & `UserForm` yang sudah ada di `apps/admin/src/lib/password-policy.ts`).

## Implementation Decisions

1. **Komponen Form Baru yang Tipis:**
   - `apps/admin/src/components/admin/patterns/PasswordInput.tsx`: membungkus `Input` shared dengan tombol ikon `Eye` / `EyeOff` (`type="button"`, `aria-label="Tampilkan kata sandi"` / `"Sembunyikan kata sandi"`, `aria-pressed`) di sisi kanan (`pr-10`).
   - `apps/admin/src/components/admin/patterns/AdminFormActions.tsx`: footer aksi form standar (`flex flex-wrap items-center justify-end gap-2 border-t pt-4`) dengan tombol opsional `Batal` (`variant="outline"`) dan slot tombol submit utama + opsional `disabledReason` (teks hint ringkas saat submit dinonaktifkan).
2. **Migrasi `BranchForm.tsx` ke Shared `Select` (Keputusan A4 & G6):**
   - Mengganti 4 `<select>` native wilayah menjadi `Select` / `SelectTrigger` / `SelectContent` / `SelectItem` dari `@marketplace/ui` tanpa opsi kosongkan pilihan (karena ke-4 wilayah wajib diisi), dengan `aria-required="true"` dan cascade otomatis mengosongkan level anak saat parent diubah.
   - Memperbarui `docs/architecture/ui-tokens.md` §4 untuk mencatat bahwa `BranchForm` kini sudah selesai dimigrasikan ke `Select` shared.
   - Menghubungkan setiap `Switch` Jam Operasional dengan `<Label htmlFor="day-open-<key>">` dan memberi `aria-label="Jam buka <Hari>"` / `"Jam tutup <Hari>"` pada input `type="time"`.
   - Menampilkan hint di dekat tombol submit saat `!regionReady`: *"Lengkapi 4 wilayah pengiriman terlebih dahulu untuk menyimpan cabang."*
3. **Standar `<Label required>` & `ReadOnlyInput`:**
   - Seluruh form utama menampilkan legenda `<p className="text-xs text-muted-foreground">* Wajib diisi</p>` di dekat awal form, memakai `<Label htmlFor="..." required>` untuk field wajib, dan tidak menulis `(opsional)` pada label field opsional (`BranchForm.tsx:301`, `discount-settings-section.tsx:162,176,199`, `ProductFilterEditor.tsx:82`, `price-change-excel-client.tsx:317`).
   - `CredentialsDialog.tsx`: ganti `<Input readOnly>` menjadi `ReadOnlyInput` (dengan `id` terhubung ke `<Label htmlFor>`) dan tambahkan tombol *"Salin semua"* yang menyalin format teks rapi (Nama, Username, Email, Kata Sandi, URL Login) + feedback ikon centang/toast.
   - `edit-user-client.tsx`: ganti kotak `<div>` *"Peran Saat Ini"* menjadi `ReadOnlyInput` dengan `hint="Peran diatur melalui menu Hak Akses."`.
4. **Seragamkan Form, Editor, Dialog & Auth:**
   - `homepage/new/page.tsx` & `homepage/[id]/edit/page.tsx`: pakai `AdminPageHeader` dengan `backHref="/admin/homepage"` & `backLabel="Kembali ke daftar homepage"`; `HomepageSectionForm.tsx`: pindahkan error banner ke atas form (`role="alert"`), hapus teks redundant `"Mode: Buat baru/Edit"`, tambah `DialogDescription` pada modal Preview, dan pakai `AdminFormActions` (`Batal` ke `/admin/homepage` + submit di kanan).
   - `UserForm.tsx` & `EditUserClient.tsx`: seragamkan `space-y-6`, tambah tombol *"Batal"* ke `/admin/users`, gunakan `PasswordInput` + hint syarat password (mengacu `apps/admin/src/lib/password-policy.ts`) di `UserForm` & `ResetPasswordDialog`, dan tambahkan tombol *"Batal"* di `ResetPasswordDialog` `DialogFooter`.
   - `RolesEditorClient.tsx`: pakai `AdminPageHeader` (back link konsisten ke `/admin/roles`), `AdminFormActions` (rata kanan, dengan hint saat nama kosong/coverage error), `toast.success` setelah simpan, dan `<Label required>` pada Nama Role & alasan wajib di dialog.
   - `FooterForm.tsx` & `FooterLinkPicker.tsx`: ubah baris link menjadi `flex flex-col sm:flex-row gap-2` dan baris social media menjadi `flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3`; tambah `aria-label` pada seluruh input kolom/link/social; tambah `ConfirmDialog` saat menghapus kolom yang sudah berisi ≥1 link; ganti popover width `FooterLinkPicker` menjadi `w-[min(380px,calc(100vw-2rem))]`; seragamkan label tombol simpan menjadi `"Simpan Perubahan"`.
   - `PageForm.tsx` & `MarkdownEditor.tsx`: hubungkan `<Label htmlFor="page-content">Konten</Label>` ke wrapper/editor (`aria-labelledby`), beri permukaan `bg-field` pada area ketik editor, tingkatkan kontras tombol aktif toolbar (`bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground`), dan tambahkan `<Label htmlFor="markdown-link-url">URL Tautan</Label>` di dialog link.
   - Halaman auth (`login/login-form.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx`): ubah judul card menjadi `<h1>` (menggunakan `asChild` atau `<h1 className="text-2xl font-bold text-center">`), pakai `PasswordInput`, tambah `<Loader2>` saat loading di `login-form.tsx`, ganti `<a href="/login">` di `reset-password/page.tsx` ke `<Link href="/login">`, dan tambah `role="alert"` pada error banner.
5. **Cleanup (Keputusan A4):**
   - Hapus [`apps/admin/src/components/admin/ProductForm.tsx`](../../../apps/admin/src/components/admin/ProductForm.tsx).
   - Ubah [`apps/admin/src/app/admin/no-access/page.tsx`](../../../apps/admin/src/app/admin/no-access/page.tsx) menjadi wrapper tipis yang merender `<div className="flex min-h-full items-center justify-center p-6"><PolicySafeState /></div>`.

## Rancangan Teknis

### Tabel File

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/admin/src/components/admin/patterns/PasswordInput.tsx` | create | Input password dengan tombol toggle lihat/sembunyikan aksesibel (`aria-label`, `aria-pressed`). | UI pattern | `e2e/admin/phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/components/admin/patterns/AdminFormActions.tsx` | create | Bar footer form standar (rata kanan, opsional `Batal`, primary submit, opsional `disabledReason`). | UI pattern | `e2e/admin/phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/components/admin/BranchForm.tsx` | modify | Migrasi 4 `<select>` wilayah ke shared `Select` (tanpa opsi kosongkan + cascade otomatis), `<Label required>` + legenda, `AdminFormActions` + `disabledReason`, label/a11y jam operasional. | UI component | `e2e/admin/branch-form-layout-mock.spec.ts` + `branch-origin-mock.spec.ts` |
| `apps/admin/src/app/admin/branches/new/page.tsx` & `[id]/edit/page.tsx` | modify | Pakai `AdminPageHeader` (`<ArrowLeft>`) & `AdminErrorBanner` dengan *"Coba lagi"* (hapus `<button>` native error). | UI pages | `e2e/admin/branch-form-layout-mock.spec.ts` |
| `apps/admin/src/components/admin/UserForm.tsx`, `ResetPasswordDialog.tsx`, `CredentialsDialog.tsx`, `app/admin/users/[id]/edit/edit-user-client.tsx` | modify | `<Label required>`, `PasswordInput` + validasi/hint seragam, tombol `Batal`, `ReadOnlyInput` di `CredentialsDialog` & `EditUserClient`, tombol *"Salin semua"* di `CredentialsDialog`. | UI components | `e2e/admin/phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/app/admin/homepage/new/page.tsx`, `[id]/edit/page.tsx`, `components/admin/homepage/HomepageSectionForm.tsx`, `ProductFilterEditor.tsx` | modify | Tambah `AdminPageHeader` dengan tombol Kembali, pindah error ke atas, tambah `AdminFormActions` (`Batal`), `DialogDescription` Preview, hapus `(opsional)` manual. | UI pages/components | `e2e/admin/homepage-form-layout-mock.spec.ts` |
| `apps/admin/src/components/admin/FooterForm.tsx` & `footer/FooterLinkPicker.tsx` | modify | `<Label required>`, mobile stacking `< sm`, popover responsif `w-[min(380px,calc(100vw-2rem))]`, `aria-label` semua input, `ConfirmDialog` hapus kolom berisi link, `AdminFormActions` (`Simpan Perubahan`). | UI components | `e2e/admin/phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/components/admin/PageForm.tsx`, `MarkdownEditor.tsx`, `app/admin/pages/new/page.tsx`, `[id]/edit/page.tsx` | modify | `AdminPageHeader`, `<Label required>`, hubungkan label Konten, kontras toolbar aktif + `bg-field` editor, label input link dialog, `AdminFormActions`. | UI pages/components | `e2e/admin/phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/app/admin/roles/roles-editor-client.tsx`, `discounts/[id]/discount-settings-section.tsx`, `products/harga/price-change-excel-client.tsx` | modify | Pakai `<Label required>` + legenda standar (hapus `*` & `(opsional)` manual), `AdminPageHeader` & `AdminFormActions` + toast sukses di `roles-editor-client.tsx`. | UI components | `e2e/admin/discounts-admin-mock.spec.ts` + `phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/app/login/login-form.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx` | modify | Tambah `<h1>`, `PasswordInput`, `Loader2` di login, `role="alert"`, `<Link>` di reset-password. | UI auth pages | `e2e/admin/phase3-forms-mobile-mock.spec.ts` |
| `apps/admin/src/components/admin/ProductForm.tsx` | delete | Hapus dead code (0 consumer). | cleanup | `npm run verify:types:admin` + `rg "ProductForm"` = 0 |
| `apps/admin/src/app/admin/no-access/page.tsx` | modify | Delegasikan render ke `PolicySafeState` agar bebas duplikasi. | UI page | `e2e/admin/shell-layout.spec.ts` |
| `docs/architecture/ui-tokens.md` | modify | Perbarui §4 (migrasi `BranchForm` ke `Select` shared selesai) dan §6 (penerapan `<Label required>` di Admin). | docs | Review docs |

### Kontrak Export (File Baru)

- `PasswordInput.tsx`: `export const PasswordInput: React.ForwardRefExoticComponent<React.ComponentProps<"input"> & React.RefAttributes<HTMLInputElement>>`
- `AdminFormActions.tsx`: `export function AdminFormActions(props: { cancelHref?: string; onCancel?: () => void; cancelLabel?: string; disabledReason?: string | null; children: React.ReactNode }): JSX.Element`

### Keputusan Struktur Non-Obvious

- **Keputusan:** Tidak menyediakan item `"— Kosongkan pilihan —"` pada 4 Radix `Select` wilayah di `BranchForm.tsx` (Keputusan G6); cukup cascade otomatis yang mereset level anak saat parent diganti.
  - **Alasan:** Ke-4 wilayah pengiriman bersifat wajib agar cabang dapat disimpan (`!regionReady` menonaktifkan submit). Memilih wilayah induk baru sudah otomatis mereset dropdown anak tanpa menambah item sentinel palsu.
  - **Ditolak:** Menambah item sentinel `"__clear__"` atau mempertahankan `<select>` native.

### Discovery

- `discovery:` Periksa `e2e/admin/branch-origin-mock.spec.ts`, `e2e/admin/branch-form-layout-mock.spec.ts`, dan `e2e/store/form-field-contrast-mock.spec.ts` untuk memastikan selector wilayah `BranchForm` diperbarui dari `selectOption` ke Radix `Select` sekaligus tetap mengunci kontrak kontras `--field`/`--placeholder`.

## Rancangan UX

- **Tugas dan pengguna:** Operator mengisi dan menyunting master data (Cabang, Pengguna, Role, Homepage, Halaman Statis, Footer, Diskon) serta mengakses akun (Login/Reset Password) secara akurat di desktop maupun mobile.
- **Halaman/pattern referensi:** `docs/architecture/ui-tokens.md` (§3 `--field`, §4 `--placeholder`, §5 `ReadOnlyInput`, §6 `<Label required>`), `apps/admin/src/app/admin/branches/new/page.tsx`, `apps/admin/src/components/admin/PageForm.tsx`.
- **Hierarki dan primary action:** Setiap form memakai `AdminPageHeader` dengan tombol kembali `<ArrowLeft>`, legenda `* Wajib diisi`, error `role="alert"` di bagian atas, grup Card rapi (tanpa Card bersarang), dan `AdminFormActions` rata kanan (`Batal` + 1 primary submit dominan).

### Component Reuse Map

| Elemen | Existing / Baru | Path komponen | Catatan |
|---|---|---|---|
| Penanda field wajib | Existing | `packages/ui/src/components/ui/label.tsx` | Prop `required` + legenda `* Wajib diisi` |
| Field read-only terkunci | Existing | `packages/ui/src/components/ui/read-only-input.tsx` | Dipakai di `BranchForm`, `CredentialsDialog`, `EditUserClient` |
| Select wilayah cabang | Existing | `packages/ui/src/components/ui/select.tsx` | Menggantikan 4 `<select>` native di `BranchForm` |
| Konfirmasi hapus kolom footer | Existing | `packages/ui/src/components/ui/confirm-dialog.tsx` | Dipicu jika kolom yang dihapus memiliki ≥1 link |
| Input password toggle | Baru | `apps/admin/src/components/admin/patterns/PasswordInput.tsx` | Dipakai di `login`, `reset-password`, `UserForm`, `ResetPasswordDialog` |
| Footer aksi form | Baru | `apps/admin/src/components/admin/patterns/AdminFormActions.tsx` | Konsisten rata kanan + `Batal` + opsional `disabledReason` |

### State Matrix

| Layar / komponen | Idle | Loading | Empty | Error | Sukses | Disabled / tanpa izin | Unsaved |
|---|---|---|---|---|---|---|---|
| `BranchForm` (wilayah & submit) | 4 `Select` shared (`bg-field`, prompt `--placeholder`) | Trigger menampilkan `"Memuat wilayah…"` + disabled | Prompt `"Pilih provinsi/kota/kecamatan/kelurahan"` saat belum dipilih | Pesan error `role="alert"` + *"Coba lagi — <Level>"* | `toast.success` + kembali ke `/admin/branches` | Saat `!regionReady`, tombol submit disabled + hint jelas di dekat tombol | N/A |
| `PasswordInput` | `type="password"` + tombol `Eye` (`aria-pressed="false"`) | `disabled` saat form submitting | Placeholder `"••••••••"` | Border/pesan validasi di bawah input | Klik tombol ubah ke `type="text"` + ikon `EyeOff` (`aria-pressed="true"`) | `disabled` saat form busy | N/A |
| `CredentialsDialog` | 4–5 `ReadOnlyInput` + tombol salin per baris + tombol *"Salin semua"* | N/A | N/A | Fallback jika clipboard ditolak (`toast.error`) | Ikon centang / `toast.success("Semua kredensial tersalin")` | N/A | Peringatan semantic `progress` bahwa password hanya tampil sekali |
| `MarkdownEditor` | Area ketik `bg-field`; tombol aktif toolbar kontras tinggi (`bg-primary text-primary-foreground`) | `"Memuat editor..."` | Kosong dengan border jelas | N/A | Format langsung diterapkan; dialog link punya `<Label>` nyata | Undo/Redo disabled saat stack kosong | N/A |
| `FooterForm` + `FooterLinkPicker` | Desktop: baris link sejajar; Mobile `390px`: input stack vertikal tanpa overflow | Spinner pada `FooterLinkPicker` saat memuat tujuan | Box putus-putus *"Belum ada kolom."* | Banner `role="alert"` di atas form | `toast.success("Konfigurasi footer tersimpan")` | Tombol *"Tambah Kolom"* disabled saat 3 kolom; hapus kolom berisi link membuka `ConfirmDialog` | N/A |

- **Viewport dan responsive:** Desktop `1280×800` & Mobile `390×844` — `FooterForm`, `FooterLinkPicker`, `BranchForm`, `UserForm`, `HomepageSectionForm`, dan halaman auth wajib 0 horizontal overflow.
- **Accessibility:** 0 input/switch form tanpa label/accessible name; 1 `<h1>` di tiap halaman auth; `<Label required>` menjaga bintang `aria-hidden="true"` sementara kontrol memakai `required`/`aria-required="true"`; kontras tombol aktif toolbar `MarkdownEditor` ≥ 4.5:1.
- **Prototype:** N/A.

## Testing Decisions

- **Prinsip pengujian:** Uji perilaku user-visible pada form (toggle `PasswordInput`, validasi password konsisten `UserForm` vs `ResetPasswordDialog`, pilih & cascade wilayah di `BranchForm` berbasis Radix `Select`, tombol *"Salin semua"* `CredentialsDialog`, tombol Kembali di `homepage/new` & `edit`, `ConfirmDialog` hapus kolom di `FooterForm`, layout mobile `390×844` bebas overflow, dan kontras toolbar aktif `MarkdownEditor`).
- **Modul & seam yang diuji:**
  1. Playwright E2E mock baru: `e2e/admin/phase3-forms-mobile-mock.spec.ts` (didaftarkan di `playwright.mock.config.ts`).
  2. Regresi mock existing: `e2e/admin/branch-form-layout-mock.spec.ts`, `e2e/admin/branch-origin-mock.spec.ts`, `e2e/admin/homepage-form-layout-mock.spec.ts`, `e2e/store/form-field-contrast-mock.spec.ts`, `e2e/admin/discounts-admin-mock.spec.ts`.
- **Prior art:** `e2e/admin/branch-form-layout-mock.spec.ts`, `e2e/admin/homepage-form-layout-mock.spec.ts`, `e2e/store/form-field-contrast-mock.spec.ts`.

## Fitur & Acceptance Criteria

| # | Fitur / AC | Status | verify: | Catatan |
|---|---|---|---|---|
| AC-1 | **Kontrak `<Label required>` & `ReadOnlyInput` Terpasang:** Seluruh form admin memakai `<Label required>` + legenda `* Wajib diisi` (tanpa `(opsional)` manual); `CredentialsDialog` & `EditUserClient` memakai `ReadOnlyInput`. | Verified | `e2e/admin/phase3-forms-mobile-mock.spec.ts` + `form-field-contrast-mock.spec.ts` | PASS (25/25 batch E2E) |
| AC-2 | **Migrasi `BranchForm` ke `Select` Shared & A11y Jam Operasional:** 4 dropdown wilayah memakai shared `Select` (tanpa opsi kosongkan, dengan cascade otomatis saat induk berubah), tombol submit menampilkan `disabledReason` saat `!regionReady`, dan semua switch/time input punya label aksesibel. | Verified | `e2e/admin/branch-form-layout-mock.spec.ts` + `branch-origin-mock.spec.ts` | `ui-tokens.md` §4 & §6 diperbarui |
| AC-3 | **Navigasi Kembali, `AdminFormActions`, `PasswordInput` & `CredentialsDialog`:** `homepage/new` & `edit` punya tombol Kembali; seluruh form memakai `AdminFormActions` rata kanan + `Batal`; `PasswordInput` terpasang di 4 surface password dengan validasi konsisten; `CredentialsDialog` punya *"Salin semua"*. | Verified | `e2e/admin/phase3-forms-mobile-mock.spec.ts` + `homepage-form-layout-mock.spec.ts` | PASS |
| AC-4 | **Mobile `390px` `FooterForm`, `MarkdownEditor` & Auth `<h1>`:** `FooterForm` & `FooterLinkPicker` 0 overflow di `390×844`, hapus kolom berisi link pakai `ConfirmDialog`, toolbar aktif `MarkdownEditor` berkontras tinggi, dan 3 halaman auth punya `<h1>` + `role="alert"`. | Verified | `e2e/admin/phase3-forms-mobile-mock.spec.ts` + rendered review `390×844` | PASS |
| AC-5 | **Cleanup Dead Code & Duplikasi:** `ProductForm.tsx` dihapus (0 referensi tersisa) dan `admin/no-access/page.tsx` memakai `PolicySafeState`. | Verified | `npm run verify:types:admin` + `rg "ProductForm"` = 0 | `verify:types:admin` & `lint:admin` PASS (0 errors) |

## Implementation Notes

- Urutan slice vertikal: (1) Buat `PasswordInput` & `AdminFormActions` → (2) Migrasi `BranchForm` + halaman branch new/edit → (3) Seragamkan `UserForm`, `EditUserClient`, `ResetPasswordDialog`, `CredentialsDialog`, dan 3 halaman auth → (4) Seragamkan `HomepageSectionForm`, `FooterForm`/`FooterLinkPicker`, `PageForm`/`MarkdownEditor`, `RolesEditorClient`, dan `DiscountSettingsSection` → (5) Hapus `ProductForm.tsx` & dedup `no-access` → (6) Final gate L0/L1/L2 + rendered review desktop & mobile.

## Deviation Log

| Ticket / slice | Rencana (path/kontrak) | Aktual | Alasan | Dampak |
|---|---|---|---|---|
| Fase 3 | `e2e/admin/branch-form-layout-mock.spec.ts` & `branch-origin-mock.spec.ts` | Selector `Batal` diperbarui ke `role="link"` (`AdminFormActions`) dan region `Select` ke `role="combobox"` / `role="option"` | `BranchForm` bermigrasi ke Radix `Select` & `AdminFormActions` (`cancelHref`) | Semua 12 test branch mock PASS |

## Open Questions

- Tidak ada open question produk yang memblokir review Draft (keputusan A4 sudah dikonfirmasi user pada 2026-11-26).

## Retirement Checklist (saat plan mencapai Done)

- [x] Seluruh AC-1 s.d. AC-5 berstatus `Verified` dengan bukti test & rendered UX review desktop + mobile (`390×844`).
- [x] `docs/architecture/ui-tokens.md` (§4 & §6) diperbarui.
- [x] File plan tetap disimpan di `.scratch/admin-ui-consistency/plan/phase-3-forms-editors-auth-mobile.md`.
- [x] Entri Fase 3 di `.scratch/admin-ui-consistency/index.md` diperbarui ke **Done** dengan tanggal dan bukti verifikasi.
