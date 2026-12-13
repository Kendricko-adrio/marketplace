# 01 — Regresi E2E standar (3 fail, 1 flaky, 7 tidak jalan)

> Status ticket hanya di file ini; status pekerjaan tingkat fitur ada di `../index.md`.
> Referensi investigasi lama (jangan diubah): [`.scratch/test-fail/index.md`](../../test-fail/index.md).
> **Tiket ini belum memiliki owner authorization — jangan memulai perbaikan kode maupun test sebelum otorisasi eksplisit dari pemilik.**

Label: awaiting-owner-authorization
Type: task
Status: open
Assignee: none
Blocked by: none
Parent: [Indeks test-fail-2](../index.md)
Spec: N/A — investigasi akar masalah dan perbaikan regresi suite E2E standar (bukan spec fitur baru)
Acceptance IDs: N/A (menggunakan AC tiket di bawah)
Owner authorization: none

## Perilaku yang dibangun

Suite E2E standar (`npm run test:e2e` pada port terisolasi `3200–3202`, `CI=true`, DB disposable, provider loopback) menjalankan seluruh kasus yang terimbas secara deterministik tanpa 3 kegagalan konsisten, tanpa 1 kasus flaky, dan dengan kepastian status `7` tes yang sebelumnya tidak jalan — baik melalui perbaikan bug produksi maupun sinkronisasi fixture/kontrak UI yang terverifikasi, tanpa melemahkan assertion.

**Demo path:** Menjalankan ulang 4 spec terimbas secara terfokus lalu menjalankan verifikasi E2E standar pada DB disposable + provider loopback, dan mengamati seluruh 4 kasus lulus konsisten serta status 7 tes yang sebelumnya tidak jalan terjelaskan/terverifikasi.

## Ringkasan 4 kasus (3 fail konsisten + 1 flaky)

Hasil pembanding run E2E standar (`npm run test:e2e`, `CI=true`, DB disposable, provider loopback):
- Sebelumnya: `160` pass, `3` fail, `2` flaky, `2` skip, `7` tidak jalan (`6.8m`).
- Sesudah: `161` pass, `3` fail, `1` flaky, `2` skip, `7` tidak jalan (`7m`).

### 1. `e2e/store/checkout.spec.ts:422` (FAIL)
- **Nama test:** `store\checkout.spec.ts >> storefront cart & checkout >> cart page lists items with net price and RRP strikethrough`
- **Expected:** `expect(locator('.line-through').first()).toBeVisible()` — item di keranjang menampilkan harga coret (RRP/harga sebelum diskon) bersama harga bersih.
- **Actual:** `Timeout 5000ms — element(s) not found`. Snapshot halaman keranjang menampilkan `Wild Glide 38` (`Hitam / 44`, `Rp 950.000`) tanpa elemen `.line-through` dan tanpa bukti Markdown aktif pada item yang masuk keranjang.
- **Bukti error-context:**
  - `playwright/results/default/checkout-storefront-cart-c-12561-price-and-RRP-strikethrough-store/error-context.md` (serta `-retry1`, `-retry2`).
- **Diagnosis awal (belum tentu bug produksi):** Belum terbukti apakah bug ada pada render harga coret keranjang atau karena item yang dipilih fixture/seed memang tidak memiliki Markdown aktif. Wajib periksa sumber data varian/promo di DB disposable sebelum memutuskan perbaikan.

### 2. `e2e/admin/orders-presentation.spec.ts:40` (FAIL)
- **Nama test:** `admin\orders-presentation.spec.ts >> Orders uses the standard admin table styling without changing Pickup context` (deklarasi di baris `4`, kegagalan assertion di baris `40`).
- **Expected:** `expect(getByLabel('Status pesanan')).toHaveValue('ready_for_pickup')`.
- **Actual:** `Error: Not an input element`. Snapshot halaman menunjukkan kontrol adalah `combobox "Status pesanan"` (komponen Select non-native) yang sudah menampilkan label `"Siap Diambil"`, dan URL aksi `returnTo` sudah memuat `status=ready_for_pickup`.
- **Bukti error-context:**
  - `playwright/results/default/orders-presentation-Orders-d3966-out-changing-Pickup-context-admin/error-context.md` (serta `-retry1`, `-retry2`).
- **Diagnosis awal (belum tentu bug produksi):** Nilai `"Siap Diambil"` tampil di UI dan parameter `status=ready_for_pickup` terbawa di konteks Pickup. Kemungkinan besar assertion `toHaveValue` masih mengasumsikan `<select>` native sementara UI memakai komponen Select kustom; tetap perlu diverifikasi kontrak aksesibilitas dan nilai terpilihnya.

### 3. `e2e/admin/rbac-security.spec.ts:601` (FAIL)
- **Nama test:** `admin\rbac-security.spec.ts >> pickup verification — actor without a Home Branch >> verify-pickup returns 404 with edit-all grants and the correct code`
- **Expected:** Aktor fixture tanpa Home Branch (`null` branch) berhasil login, lalu memanggil `verify-pickup` dengan grant edit-all dan kode benar dan menerima `404`.
- **Actual:** `Test timeout of 30000ms exceeded`. Snapshot halaman berhenti di `/admin/login` dengan pesan alert `"Email/username atau password salah"` untuk akun fixture `e2e-sec-null-mxlowzrk`, sehingga eksekusi belum pernah mencapai assertion `404`.
- **Bukti error-context:**
  - `playwright/results/default/rbac-security-pickup-verif-03213-grants-and-the-correct-code-admin/error-context.md` (serta `-retry1`, `-retry2`).
- **Diagnosis awal (belum tentu bug otorisasi `verify-pickup`):** Kegagalan terjadi di tahap autentikasi fixture `null` branch (pembuatan/hash/seed akun atau alur login admin). Harus diselidiki akar penolakan login tersebut sebelum menyimpulkan perilaku endpoint `verify-pickup`.

### 4. `e2e/store/provisional-stock.spec.ts:14` (FLAKY)
- **Nama test:** `store\provisional-stock.spec.ts >> product stock is presented as provisional until checkout`
- **Expected:** `expect(getByText('Ketersediaan stok dikonfirmasi saat pembayaran.')).toBeVisible()` cocok ke satu elemen unik yang terlihat.
- **Actual:** `Error: strict mode violation` — locator cocok ke 2 elemen `<p class="mt-1">Ketersediaan stok dikonfirmasi saat pembayaran.</p>` (`getByRole('main').getByText(...)` dan elemen kedua `.nth(1)` yang sempat `hidden`).
- **Bukti error-context:**
  - `playwright/results/default/provisional-stock-product--a674a--provisional-until-checkout-store/error-context.md`.
- **Diagnosis awal (belum tentu bug fungsional stok):** Perlu diverifikasi apakah elemen kedua berasal dari duplikasi DOM sementara selama streaming/hydration Next.js atau memang ada dua salinan teks yang dirender pada halaman produk.

### Audit 7 tes tidak jalan (`did not run`) dan 2 tes `skip`
- Pada run sesudah (`161` pass, `3` fail, `1` flaky, `2` skip, `7` tidak jalan), terdapat **7 tes yang tidak sempat dijalankan**.
- Wajib mengidentifikasi daftar pasti 7 tes tersebut dan penyebabnya (misalnya terblokir `test.describe.configure({ mode: "serial" })` akibat salah satu dari 3 kegagalan di atas), serta memastikan seluruhnya benar-benar berjalan dan lulus setelah akar masalah teratasi.

## Acceptance criteria

- [ ] **AC-T1 (`checkout.spec.ts:422`):** Akar masalah tidak munculnya harga coret pada `e2e/store/checkout.spec.ts:422` dibuktikan (produksi vs fixture/seed Markdown aktif) dan diperbaiki sehingga assertion harga bersih + harga coret lulus konsisten — gagal pada run 2026-12-13 karena `locator('.line-through').first()` tidak ditemukan (item `Wild Glide 38` tampil `Rp 950.000` tanpa bukti Markdown aktif).
- [ ] **AC-T2 (`orders-presentation.spec.ts:40`):** Akar masalah `Not an input element` pada `e2e/admin/orders-presentation.spec.ts:40` dibuktikan terhadap kontrak komponen Select `Status pesanan` dan diperbaiki tanpa melemahkan verifikasi konteks Pickup — gagal pada run 2026-12-13 karena `toHaveValue('ready_for_pickup')` dipanggil pada `combobox` yang menampilkan `"Siap Diambil"`.
- [ ] **AC-T3 (`rbac-security.spec.ts:601`):** Akar masalah penolakan login aktor fixture `null` branch (`Email/username atau password salah`) dibuktikan dan diperbaiki sehingga test mencapai dan memverifikasi assertion `verify-pickup` mengembalikan `404` — gagal pada run 2026-12-13 karena timeout 30s di halaman `/admin/login`.
- [ ] **AC-T4 (`provisional-stock.spec.ts:14`):** Akar masalah `strict mode violation` (2 elemen teks stok sementara) dibuktikan (streaming/hydration vs render ganda) dan diselesaikan secara deterministik tanpa flaky — flaky pada run 2026-12-13 karena `getByText('Ketersediaan stok dikonfirmasi saat pembayaran.')` cocok ke 2 elemen.
- [ ] **AC-T5 (Audit 7 tes tidak jalan):** Seluruh `7` tes yang berstatus tidak jalan teridentifikasi penyebabnya; setelah 3 fail di atas teratasi, seluruh tes yang sebelumnya terblokir benar-benar tereksekusi dan lulus pada run verifikasi.

## Irisan blueprint

N/A — tiket ini masih berstatus investigasi dan menunggu owner authorization; daftar file produksi/test yang akan diubah baru ditetapkan setelah diagnosis akar masalah disetujui.

`discovery:`
1. Apakah varian pada `e2e/store/checkout.spec.ts:422` seharusnya memang memiliki Markdown aktif pada seed DB disposable, atau fixture perlu memilih/menyiapkan produk bermarkdown?
2. Apakah kontrol `Status pesanan` pada `apps/admin/src/app/admin/orders/page.tsx` memang sengaja memakai Radix/shadcn Select (`combobox`) sehingga test perlu memverifikasi state combobox + URL/API?
3. Mengapa kredensial fixture `e2e-sec-null-*` ditolak oleh Better Auth admin saat login pada `e2e/admin/rbac-security.spec.ts:601`?
4. Dari mana elemen kedua `<p class="mt-1">Ketersediaan stok dikonfirmasi saat pembayaran.</p>` muncul pada `e2e/store/provisional-stock.spec.ts:14`?
5. Spec dan baris mana saja yang termasuk dalam `7` tes tidak jalan pada run E2E standar terakhir?

## Seam dan test pertama

- **Seam publik yang diuji:** Alur browser E2E pada 4 spec terkait (`e2e/store/checkout.spec.ts`, `e2e/admin/orders-presentation.spec.ts`, `e2e/admin/rbac-security.spec.ts`, `e2e/store/provisional-stock.spec.ts`) ditambah spec dari 7 tes yang sebelumnya tidak jalan.
- **Reproduksi aman (hanya setelah owner authorization):** Jalankan spec terfokus menggunakan DB disposable dan provider loopback/mock pada port standar terisolasi (`3200–3202`, `.next/standard`, `CI=true`, `E2E_PROVIDER_MOCKS=true`). **Jangan** jalankan terhadap DB development utama (`storefront`) dan **jangan** memanggil provider live (Jubelio, Midtrans, kurir, SMTP).
- **Prior art:** Investigasi sebelumnya di [`.scratch/test-fail/research/kegagalan-e2e-2026-12-13.md`](../../test-fail/research/kegagalan-e2e-2026-12-13.md).

## Batas keputusan

- **Jangan memulai perbaikan** sebelum `Owner authorization` diberikan secara eksplisit oleh pengguna.
- **Jangan melemahkan test (no test weakening):** dilarang menghapus assertion, melonggarkan ekspektasi perilaku bisnis, menambah `test.skip`, atau menutupi bug produksi/duplikasi DOM nyata dengan `.first()` tanpa pembuktian akar masalah.
- **Jangan langsung berasumsi bug produksi maupun bug test:** buktikan terlebih dahulu dari kode, fixture/seed DB disposable, dan `error-context.md`.
- **Jangan menggunakan provider live atau menyentuh DB development utama** saat reproduksi dan verifikasi.
- **Jangan mengubah file di `.scratch/test-fail/` lama**; gunakan hanya sebagai referensi.
- **Jangan membaca file screenshot `.png` Playwright**; gunakan hanya output Markdown (`error-context.md`) sesuai `AGENTS.md` §5.

## Verifikasi

- **Belum dijalankan** (menunggu owner authorization).
- Setelah otorisasi dan perbaikan: L0 (`verify:types:store` / `verify:types:admin` sesuai file yang diubah), L1/reproduksi terfokus pada 4 spec + tes yang sebelumnya tidak jalan pada DB disposable & provider loopback, lalu L2 (`npm run test:unit` bila menyentuh kode logika dan `npm run test:e2e` pada DB disposable + provider loopback).
- **Yang tidak diklaim:** tidak mencakup pengujian provider live, staging, atau UAT.

## Batas dan handoff

- Tiket ini tidak mencakup penyelesaian AC1/AC10/AC11 atau review drift migrasi `0059` milik Fase 5A (lihat [verifikasi Fase 5A](../../feedback-new/fase-5/ticket/verifikasi-export-pesanan.md)).
- Belum ada izin implementasi, subagent, commit, maupun push.
