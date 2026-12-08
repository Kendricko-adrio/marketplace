# 02 — Keranjang Multi-Cabang (`/cart` & `validate-checkout`)

Label: ready-for-agent
Type: task
Status: resolved
Assignee: worker-ticket-02
Blocked by: none
Parent: [Implementation map](map.md)
Spec: [Spesifikasi Fase 5 — Checkout Lintas Cabang / Multi-Cabang](../plan/checkout-multi-cabang-spec.md)
Acceptance IDs: AC-01
Owner authorization: none

## Perilaku yang dibangun

Customer dapat memilih barang dari dua atau lebih cabang sekaligus di halaman `/cart` (secara manual maupun melalui kontrol *"Pilih semua"*), melihat ringkasan jumlah barang & cabang beserta subtotal per cabang di sidebar *Ringkasan Belanja*, dan memvalidasi ketersediaan cabang serta stok live Jubelio lintas cabang sebelum lanjut ke `/checkout`. Bila salah satu cabang nonaktif atau stok berubah, customer ditahan di `/cart` dengan dialog penyesuaian yang dikelompokkan per nama cabang.

**Demo path:** Buka `/cart` yang berisi barang dari 2 cabang → klik *"Pilih semua"* → sidebar menampilkan `X barang · 2 cabang` dan subtotal → klik `Checkout` → `POST /api/cart/validate-checkout` memverifikasi kedua cabang (atau menampilkan dialog penyesuaian dikelompokkan per cabang bila stok kurang/cabang nonaktif) → navigasi ke `/checkout` dengan `checkoutSelectedItemIds` berisi item lintas cabang.

## Acceptance criteria

- [ ] Di `/cart`, mencentang item dari Cabang B saat item Cabang A terpilih tidak lagi menampilkan toast error `"Tidak bisa checkout barang di branch yang berbeda."` dan kedua item terpilih bersamaan — gagal di commit awal karena `toggleItem` & `toggleBranchGroup` memblokir beda cabang.
- [ ] Kontrol *"Pilih semua"* tampil di atas daftar cabang bila ada ≥2 cabang dan mencentang/menghapus seluruh item lintas cabang — gagal di commit awal karena kontrol belum ada.
- [ ] Sidebar *Ringkasan Belanja* menghapus copy pembatasan satu cabang dan menampilkan `X barang · Y cabang` serta subtotal per cabang/gabungan — gagal di commit awal karena sidebar masih menampilkan copy satu cabang dan daftar flat tanpa jumlah cabang.
- [ ] `POST /api/cart/validate-checkout` menerima `selectedItemIds` lintas cabang, memeriksa seluruh cabang aktif & terhubung Jubelio serta menjalankan `verifyAndAdjustCheckoutStock` per cabang; bila ada cabang nonaktif atau stok berubah, mengembalikan payload terkelompok per cabang sehingga dialog di `/cart` menampilkan penyesuaian per cabang — gagal di commit awal karena route menolak `branchIds.size > 1` dengan HTTP 400.

## Irisan blueprint

| Path | Aksi | Tanggung jawab (1–3 baris) | Layer | Seam test |
|---|---|---|---|---|
| `apps/store/src/app/api/cart/validate-checkout/route.ts` | modify | Validasi multi-cabang (cek semua cabang aktif + mapping Jubelio + live stock per cabang; kembalikan hasil nonaktif/penyesuaian dikelompokkan per cabang) | `route.ts` | `apps/store/src/app/api/cart/validate-checkout/route.test.ts` |
| `apps/store/src/app/cart/page.tsx` | modify | Lepas blokir lintas cabang, tambah *"Pilih semua"*, perbarui ringkasan sidebar & dialog penyesuaian per cabang | Komponen UI | `e2e/store/multi-branch-checkout-mock.spec.ts` |

Kontrak export:
- `POST /api/cart/validate-checkout`: response `BRANCH_INACTIVE` mendukung `inactiveBranches: Array<{ branchId: string; branchName: string | null; removedItemCount: number }>` (mempertahankan field lama `branchName`/`removedItemCount` untuk kompatibilitas) dan `CHECKOUT_STOCK_ADJUSTED` menyertakan `branchId` + `branchName` pada tiap item `adjustments`.

`discovery:` Cek apakah `apps/store/src/app/api/cart/validate-checkout/route.test.ts` sudah ada; jika belum, buat baru mengikuti pola route unit test store.

## Seam dan test pertama

- **Seam publik yang diuji:** HTTP handler `POST /api/cart/validate-checkout` dan perilaku UI `/cart`.
- **Test RED pertama:** `apps/store/src/app/api/cart/validate-checkout/route.test.ts` — request dengan item dari 2 cabang aktif mengembalikan HTTP 200 `{ success: true }`, dan skenario 1 dari 2 cabang stok berubah mengembalikan 409 `CHECKOUT_STOCK_ADJUSTED` dengan `branchName`.
- **Prior art:** `apps/store/src/app/api/brands/route.test.ts` (atau route tests di `apps/store/src/app/api/`).

## Batas keputusan

- Jangan menerapkan batas keras jumlah cabang per checkout (keputusan D9).
- Jangan mengubah perilaku halaman `/checkout` di tiket ini (milik tiket 03).
- Jangan melanggar aturan `ux-design` (copy ringkas, aksesibilitas checkbox/dialog, konsistensi token).
- Rujukan otoritas: [checkout-multi-cabang-spec.md](../plan/checkout-multi-cabang-spec.md) §4.6, §6.2; [ui-multi-cabang.md](../research/ui-multi-cabang.md) §2.1.

## Verifikasi

- L0: `npm run verify:types:store`.
- L1: `npm run verify:unit:slice -- apps/store/src/app/api/cart/validate-checkout/route.test.ts`.
- Author skenario `/cart` di `e2e/store/multi-branch-checkout-mock.spec.ts` (eksekusi E2E final & UX review browser di tiket 06 / final gate).

## Batas dan handoff

- Navigasi dari `/cart` ke `/checkout` membawa item lintas cabang; penanganan UI multi-cabang di `/checkout` diserahkan ke tiket 03.

## Answer — 2026-12-07

### Ringkasan Perubahan
- **`POST /api/cart/validate-checkout` (`apps/store/src/app/api/cart/validate-checkout/route.ts`):**
  - Menghapus blokir `branchIds.size > 1` sehingga `selectedItemIds` lintas cabang diterima tanpa batas keras jumlah cabang.
  - Mengelompokkan item terpilih per `branchId`, memeriksa status aktif seluruh cabang dalam satu query, dan bila ada cabang nonaktif menghapus seluruh item cabang tersebut dari keranjang serta mengembalikan `BRANCH_INACTIVE` dengan `inactiveBranches: Array<{ branchId, branchName, removedItemCount }>` (tetap mempertahankan `branchName` & `removedItemCount` untuk kompatibilitas).
  - Memeriksa mapping Jubelio (`jubelioLocationId` & `jubelioItemId`) seluruh cabang/item dan menjalankan `verifyAndAdjustCheckoutStock` per cabang secara paralel (`Promise.all`); menyertakan `branchId` dan `branchName` pada setiap entry `adjustments` saat `CHECKOUT_STOCK_ADJUSTED` (409).
  - Menjaga structured logging `info`/`warn`/`error` via `createModuleLogger("cart-validate-checkout")` + `withRequestContext`.
- **UI `/cart` (`apps/store/src/app/cart/page.tsx`):**
  - Menghapus blokir lintas cabang di `toggleItem`, `toggleBranchGroup`, `handleCheckout`, dan tombol `Checkout`.
  - Menambahkan kontrol checkbox **"Pilih semua"** di atas daftar cabang ketika `branchGroups.length >= 2`.
  - Memperbarui sidebar *Ringkasan Belanja*: copy idle sesuai spec (§6.2), menampilkan ringkasan `X barang · Y cabang` dan subtotal per cabang saat ≥2 cabang terpilih + Total Bayar.
  - Memperbarui `inactiveBranchDialog` dan `insufficientStockDialog` agar mengelompokkan daftar penyesuaian/cabang nonaktif per nama cabang.
- **E2E Mock Spec (`e2e/store/multi-branch-checkout-mock.spec.ts`):**
  - Menulis skenario awal `/cart` multi-cabang (*Pilih semua*, ringkasan `2 barang · 2 cabang`, navigasi ke `/checkout` dengan `checkoutSelectedItemIds` lintas cabang, dan dialog `CHECKOUT_STOCK_ADJUSTED` terkelompok per nama cabang). Eksekusi E2E ditunda ke final gate / tiket 06.

### Daftar File
- `apps/store/src/app/api/cart/validate-checkout/route.ts` (modified)
- `apps/store/src/app/api/cart/validate-checkout/route.test.ts` (created)
- `apps/store/src/app/cart/page.tsx` (modified)
- `e2e/store/multi-branch-checkout-mock.spec.ts` (created)
- `.scratch/storefront-user-feedback/fase-5/ticket/02-keranjang-multi-cabang.md` (modified)

### Context7 Checkpoint
- `/drizzle-team/drizzle-orm-docs` — konfirmasi pola `inArray` pada `select().from(...).where(inArray(...))` dan `delete(...).where(and(eq(...), inArray(...)))`.
- `/vercel/next.js` — konfirmasi signature `NextRequest`/`NextResponse` App Router route handler.

### Hasil Verifikasi (L0 / L1)
- `npm run verify:types:store` — **LULUS** (exit code 0).
- `npm run verify:unit:slice -- apps/store/src/app/api/cart/validate-checkout/route.test.ts` — **LULUS** (5/5 passed; TDD RED → GREEN terverifikasi).
- `npm run lint:store` — **LULUS** (0 errors, 6 pre-existing warnings di file lain).
- E2E (`e2e/store/multi-branch-checkout-mock.spec.ts`) & UX rendered browser review: **Pending** (sesuai batas tiket, dijalankan pada final gate / tiket 06).
