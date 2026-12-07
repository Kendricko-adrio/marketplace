# Spesifikasi Fase 4 — PPN 0% Default & Penyembunyian Baris PPN di UI Customer (#2)

> **Status:** Done (2026-12-07 — diimplementasikan oleh agent AGY `t1v` dan telah direview serta diverifikasi oleh koordinator `t1s`).
> **Fitur induk:** `storefront-user-feedback` ([index.md](../index.md))
> **Sumber riset & triage:** [feedback-triage-2026-12-07.md](../research/feedback-triage-2026-12-07.md), [ppn-dan-multi-cabang.md](../fase-4/research/ppn-dan-multi-cabang.md)
> **Kontrak terkait:** [jubelio-sales-order-tax-spec.md](../../jubelio-sales-api-switching/plan/jubelio-sales-order-tax-spec.md)

---

## Pernyataan Masalah (Problem Statement)

Harga barang pada katalog ADFSport sudah memperhitungkan PPN, namun sistem storefront saat ini masih memakai konfigurasi default PPN `11%` yang ditambahkan di atas subtotal barang saat checkout. Akibatnya, customer melihat tambahan baris `PPN (11%)` pada halaman keranjang (`/cart`), halaman checkout (`/checkout`), dan detail pesanan (`/account/orders/[id]`), serta membayar lebih tinggi daripada harga yang diharapkan.

Selain itu, walaupun `tax.ppnRatePercent` dapat diubah menjadi `0` di `system_config`, terdapat tiga kendala yang harus ditangani secara serempak:
1. Seeder database lokal masih menanam `tax.ppnRatePercent = "11"` dan `jubelio.salesTaxId = "-2"` (PPN 11%). Jika hanya `tax.ppnRatePercent` yang diubah menjadi `"0"` tanpa menyelaraskan `jubelio.salesTaxId` ke ID *No Tax* (`0%`), preflight pajak checkout akan memblokir transaksi dengan HTTP `503` (`tax_rate_mismatch`).
2. Nilai cadangan (*fallback*) di UI (`/cart`, `/checkout`) dan backend (`DEFAULT_PPN_RATE_PERCENT`) masih `"11"`, sehingga baris `PPN (11%)` berisiko sempat muncul saat loading atau aktif kembali jika row konfigurasi tidak ditemukan.
3. UI customer di `/cart`, `/checkout`, dan `/account/orders/[id]` selalu merender baris `PPN (...)` sekalipun rate dan nominal PPN-nya `0`.

---

## Solusi (Solution)

Menjadikan `0%` sebagai konfigurasi PPN default pada seeder dan nilai cadangan (*fallback*) storefront, menyelaraskan `jubelio.salesTaxId` di seeder ke ID *No Tax* (`"1"`, rate `0%` pada tenant seed) agar lolos preflight pajak Jubelio, serta menyembunyikan baris PPN pada seluruh tampilan rincian harga customer (`/cart`, `/checkout`, `/account/orders/[id]`) apabila rate dan nominal PPN bernilai `0` — tanpa mengubah tampilan order historis yang memiliki PPN `> 0` dan tanpa mengubah tampilan Admin.

---

## User Stories

1. Sebagai **customer**, saya ingin total belanja di halaman keranjang (`/cart`) tidak menambahkan PPN lagi ketika toko menerapkan PPN `0%`, agar harga yang saya lihat sesuai dengan harga produk di katalog.
2. Sebagai **customer**, saya ingin baris `PPN (0%)` tidak muncul di ringkasan harga halaman keranjang (`/cart`) ketika PPN bernilai `0`, agar tampilan ringkasan belanja tetap bersih dan tidak membingungkan.
3. Sebagai **customer**, saya ingin baris `PPN (11%)` tidak sempat berkedip saat halaman keranjang (`/cart`) sedang memuat data dari server, agar tidak menimbulkan kesan ada biaya pajak tambahan.
4. Sebagai **customer**, saya ingin total pembayaran di halaman checkout (`/checkout`) untuk metode pickup maupun delivery hanya menjumlahkan subtotal barang (setelah diskon) dan ongkos kirim (setelah subsidi) tanpa tambahan PPN ketika konfigurasi PPN adalah `0%`, agar tagihan akhir sesuai ekspektasi.
5. Sebagai **customer**, saya ingin baris `PPN (0%)` tidak muncul di kartu *Rincian Pembayaran* halaman checkout (`/checkout`) ketika PPN bernilai `0`, agar rincian biaya hanya menampilkan komponen biaya yang benar-benar dikenakan.
6. Sebagai **customer**, saya ingin baris `PPN (11%)` tidak sempat berkedip di halaman checkout (`/checkout`) sebelum data keranjang/quote selesai dimuat, agar pengalaman checkout terasa stabil dan konsisten.
7. Sebagai **customer**, saya ingin halaman detail pesanan (`/account/orders/[id]`) untuk pesanan baru dengan PPN `0%` tidak menampilkan baris `PPN (0%)`, agar struk/ringkasan pembayaran konsisten dengan halaman checkout.
8. Sebagai **customer**, saya ingin halaman detail pesanan (`/account/orders/[id]`) untuk pesanan historis lama yang dulu dikenakan PPN `11%` (`ppnAmount > 0`) tetap menampilkan baris `PPN (11%)` beserta nominalnya, agar histori pembayaran saya tetap akurat dan dapat diaudit.
9. Sebagai **customer**, saya ingin tetap dapat menyelesaikan checkout (pickup dan delivery) sampai pembayaran tanpa terblokir error konfigurasi pajak ketika `tax.ppnRatePercent = "0"` dan `jubelio.salesTaxId` mengarah ke *No Tax* (`0%`) di Jubelio.
10. Sebagai **developer / QA**, saya ingin menjalankan `npm run db:reset && npm run db:seed` dan langsung mendapatkan pasangan konfigurasi `system_config` yang konsisten (`tax.ppnRatePercent = "0"` dan `jubelio.salesTaxId = "1"`), agar environment lokal siap diuji untuk alur checkout PPN `0%` tanpa edit DB manual.
11. Sebagai **staf operasional / Admin User**, saya ingin baris PPN di dashboard Admin (detail pesanan dan simulasi diskon) tetap ditampilkan meskipun nilainya `0%` / `Rp 0`, agar transparansi operasional dan audit pajak tetap terjaga.
12. Sebagai **staf operasional**, saya ingin sistem tetap bersifat *fail-closed* apabila di suatu environment terjadi ketidakcocokan antara `tax.ppnRatePercent` dan master pajak `jubelio.salesTaxId` di Jubelio, agar tidak ada Sales Order yang tercatat dengan pajak keliru secara diam-diam.

---

## Keputusan Implementasi (Implementation Decisions)

1. **Pasangan konfigurasi `system_config` pada seeder:**
   - `tax.ppnRatePercent` di seeder diubah dari `"11"` menjadi `"0"`.
   - `jubelio.salesTaxId` di seeder diubah dari `"-2"` (PPN 11%) menjadi `"1"` (*No Tax* `0%` pada tenant seed/riset) beserta pembaruan deskripsinya agar konsisten dengan preflight pajak checkout (`prepareCheckoutTax`).
   - Tidak ada perubahan pada guard *fail-closed* `prepareCheckoutTax` maupun kontrak `provider3`; dukungan rate `0` (termasuk pengecualian wajib `tax_out` saat `rateScaled === 0`) sudah tersedia di codebase.
2. **Angka cadangan (*fallback*) default `0%`:**
   - Konstanta default PPN pada modul pricing storefront diubah dari `"11"` menjadi `"0"`, sehingga `getPpnRatePercent()` dan `resolvePpnRate()` jatuh ke `"0"` bila konfigurasi DB belum tersedia atau invalid.
   - Fallback state UI pada halaman `/cart` dan `/checkout` saat `cart?.ppnRatePercent` belum tersedia diubah dari `11` menjadi `0`.
3. **Aturan tunggal tampil/sembunyi baris PPN di UI customer:**
   - Menyediakan pure helper bersama (mis. `shouldDisplayPpnLine(ppnRatePercent, ppnAmount)`) pada modul pricing storefront.
   - Baris PPN **disembunyikan** bila nilai numerik `ppnRatePercent <= 0` **dan** `ppnAmount <= 0` (termasuk `"0"`, `"0.00"`, `0`, `null`/`undefined`/invalid yang terhitung `0`).
   - Baris PPN **tetap ditampilkan** bila `ppnAmount > 0` atau `ppnRatePercent > 0` (melindungi tampilan order historis lama maupun skenario jika suatu saat toko mengaktifkan PPN kembali).
   - Aturan ini diterapkan seragam di 3 permukaan customer: `/cart`, `/checkout`, dan `/account/orders/[id]` (`OrderPaymentSummary`).
   - Template email order (`delivery-email-templates.ts`) sudah memiliki guard `Number.parseFloat(order.ppnAmount) > 0`, sehingga tidak perlu diubah perilakunya.
4. **Sisi Admin tidak diubah:**
   - Detail order Admin dan simulasi diskon Admin tetap menampilkan baris PPN apa adanya (`PPN 0%` / `Rp 0`) untuk kebutuhan operasional/audit.
5. **Tanpa perubahan schema database:**
   - Tidak ada perubahan tabel/kolom di `packages/db/src/schema/` dan tidak diperlukan `db:push` / migrasi baru.

---

## Blueprint Teknis (File-Level Technical Blueprint)

| File Path | Layer | Tanggung Jawab | Exported Contract / Perubahan | Test Seam |
|---|---|---|---|---|
| `packages/db/src/seed-system-config.ts` | DB Seed Config | Menyediakan baris seed `jubelio.salesTaxId` default untuk environment lokal/demo | `jubelioSalesTaxSystemConfigSeedRows`: `value: "1"` (No Tax 0% pada tenant seed) + deskripsi diperbarui | `packages/db/src/seed-system-config.test.ts` |
| `packages/db/src/seed.ts` | DB Seeder | Menyemai `system_config` key `tax.ppnRatePercent` default | Nilai seed `tax.ppnRatePercent` diubah dari `"11"` → `"0"` (baris historis demo order tetap valid sesuai datanya) | Verifikasi seeder / grep & unit check |
| `apps/store/src/lib/order-pricing.ts` | Store Domain / Pure Helper | Perhitungan pricing legacy/preview & aturan tampilan PPN customer | `DEFAULT_PPN_RATE_PERCENT = "0"`; tambah pure export `shouldDisplayPpnLine(ppnRate: string \| number \| null \| undefined, ppnAmount: string \| number \| null \| undefined): boolean` | `apps/store/src/lib/order-pricing.test.ts` |
| `apps/store/src/app/cart/page.tsx` | Store UI Page | Ringkasan harga keranjang belanja | Fallback `cart?.ppnRatePercent ?? 0`; render baris `PPN (...)` secara kondisional dengan `shouldDisplayPpnLine(selectedPricing.ppnRatePercent, selectedPricing.ppnAmount)` | Playwright E2E mock spec baru (`e2e/store/ppn-zero-display-mock.spec.ts`) |
| `apps/store/src/app/checkout/page.tsx` | Store UI Page | Kartu *Rincian Pembayaran* checkout | Fallback `cart?.ppnRatePercent ?? 0`; render baris `PPN (...)` secara kondisional dengan `shouldDisplayPpnLine(pricing.ppnRatePercent, pricing.ppnAmount)` | Playwright E2E mock spec baru (`e2e/store/ppn-zero-display-mock.spec.ts`) |
| `apps/store/src/components/orders/OrderPaymentSummary.tsx` | Store UI Component | Ringkasan pembayaran pada `/account/orders/[id]` | Render baris `PPN (...)` secara kondisional dengan `shouldDisplayPpnLine(order.ppnRate, order.ppnAmount)` (mengikuti pola kondisional `serviceFee` di baris tepat di bawahnya) | Playwright E2E mock spec baru (`e2e/store/ppn-zero-display-mock.spec.ts`) |
| `apps/store/src/lib/order-pricing.test.ts` & test terkait default PPN | Unit Tests | Memverifikasi `DEFAULT_PPN_RATE_PERCENT = "0"`, `shouldDisplayPpnLine`, dan konsistensi `resolvePpnRate` | Update ekspektasi default `"0"` + tambah test case `shouldDisplayPpnLine` (`0`/`0.00` → `false`, `11`/`11000` → `true`, edge cases) | `npm run verify:unit:slice` |
| `packages/db/src/seed-system-config.test.ts` | Unit Tests | Memverifikasi seed `jubelio.salesTaxId` = `"1"` (No Tax 0%) | Update ekspektasi nilai seed `"1"` | `npm run verify:unit:slice` |
| `e2e/store/ppn-zero-display-mock.spec.ts` | E2E Mock Spec | Verifikasi perilaku UI end-to-end untuk `/cart`, `/checkout`, dan `/account/orders/[id]` | Skenario PPN `0%` (baris PPN tidak tampil, total tanpa PPN) dan skenario PPN `11%` / order historis (baris PPN tetap tampil) | `npm run verify:batch:e2e` |

*(Catatan: jika ada unit test existing lain yang mengasumsikan `DEFAULT_PPN_RATE_PERCENT === "11"` seperti `apps/store/src/lib/config.test.ts`, akan diidentifikasi dan diselaraskan pada tahap implementasi.)*

---

## Blueprint UX (UX Blueprint)

- **Halaman referensi & pola existing:**
  - Mengikuti pola kondisional yang sudah ada pada [OrderPaymentSummary.tsx](file:///C:/Users/USER/Documents/1.%20Project%20Okcir/5.%20marketplace/marketplace/apps/store/src/components/orders/OrderPaymentSummary.tsx#L147-L153) dan [checkout/page.tsx](file:///C:/Users/USER/Documents/1.%20Project%20Okcir/5.%20marketplace/marketplace/apps/store/src/app/checkout/page.tsx#L2310-L2315) untuk *Biaya Layanan* (`serviceFee`), yaitu **tidak merender baris biaya ketika nilainya nol**.
- **Component reuse map:**
  - Tidak membuat komponen visual baru; mempertahankan komponen, spacing, typography, dan token warna existing di `cart/page.tsx`, `checkout/page.tsx`, dan `OrderPaymentSummary.tsx`.
- **State matrix & final copy:**

| Permukaan | Kondisi | Tampilan Baris PPN | Copy & Perilaku |
|---|---|---|---|
| `/cart` (Ringkasan Belanja) | Loading awal (`cart` belum tiba) | **Tersembunyi** | Fallback `0%`, tidak ada kedipan `PPN (11%)` |
| `/cart` (Ringkasan Belanja) | `ppnRatePercent = 0`, `ppnAmount = "0.00"` | **Tersembunyi** | Hanya tampil `Subtotal (... barang)` → `Total Bayar` (= subtotal) |
| `/cart` (Ringkasan Belanja) | `ppnRatePercent > 0` atau `ppnAmount > 0` | **Tampil** | `PPN (11%)` — `Rp ...` (existing) |
| `/checkout` (*Rincian Pembayaran*) | Loading awal / `ppnRatePercent = 0` & `ppnAmount = 0` | **Tersembunyi** | Hanya tampil `Subtotal`, `Diskon promo` (jika > 0), `Ongkos Kirim`, `Subsidi ongkir` (jika > 0), `Total Bayar` |
| `/checkout` (*Rincian Pembayaran*) | `ppnRatePercent > 0` atau `ppnAmount > 0` | **Tampil** | `PPN (11%)` — `Rp ...` (existing) |
| `/account/orders/[id]` (`OrderPaymentSummary`) | Order baru dengan `ppnRate = "0"` & `ppnAmount = "0.00"` | **Tersembunyi** | Hanya tampil `Subtotal`, `Diskon promo` (jika > 0), `Ongkos Kirim`, `Total` |
| `/account/orders/[id]` (`OrderPaymentSummary`) | Order historis lama dengan `ppnRate = "11"` & `ppnAmount > 0` | **Tampil** | `PPN (11%)` — `Rp ...` (existing, tidak mengubah histori) |

- **Viewport & Accessibility:**
  - Tidak menambah elemen interaktif baru; penghilangan baris PPN menjaga struktur heading, separator, dan kontras existing tetap rapi baik di viewport mobile (`375px`) maupun desktop (`1280px`).

---

## Keputusan Pengujian (Testing Decisions)

### Prinsip Pengujian
- Menguji **perilaku eksternal** pada public seam (nilai output fungsi pricing/helper, nilai baris seed yang diekspor, serta teks yang benar-benar tampil/tidak tampil di browser melalui Playwright), bukan detail internal implementasi.
- Mengikuti alur `tdd` (RED → GREEN per slice) dan verification ladder `AGENTS.md` (L0 typecheck → L1 unit slice → L2 full unit + E2E mock di akhir).

### Prior Art di Codebase
- Unit test pricing: `apps/store/src/lib/order-pricing.test.ts`
- Unit test seeder system config: `packages/db/src/seed-system-config.test.ts`
- E2E mock storefront: `e2e/store/storefront-catalog-phase1-mock.spec.ts`, `e2e/store/checkout-review-mock.spec.ts`, `e2e/store/checkout-result-status-mock.spec.ts`

### Acceptance Criteria (AC)
- **AC-1:** Seeder `packages/db/src/seed.ts` menyemai `tax.ppnRatePercent = "0"` dan `packages/db/src/seed-system-config.ts` menyemai `jubelio.salesTaxId = "1"` (No Tax 0% pada tenant seed).
- **AC-2:** `DEFAULT_PPN_RATE_PERCENT` di `apps/store/src/lib/order-pricing.ts` bernilai `"0"`, dan `shouldDisplayPpnLine` mengembalikan `false` saat rate & nominal `0` serta `true` saat salah satunya `> 0`.
- **AC-3:** Pada halaman `/cart`, saat `ppnRatePercent = 0`, baris `PPN` tidak dirender dan `Total Bayar` sama dengan subtotal barang (tanpa kedipan `PPN (11%)` saat loading).
- **AC-4:** Pada halaman `/checkout`, saat `ppnRatePercent = 0`, baris `PPN` tidak dirender di *Rincian Pembayaran* dan total bayar tidak menambahkan PPN.
- **AC-5:** Pada halaman `/account/orders/[id]` (`OrderPaymentSummary`), order dengan `ppnRate = "0"` & `ppnAmount = "0"` menyembunyikan baris `PPN`, sedangkan order historis dengan `ppnRate = "11"` & `ppnAmount > 0` tetap menampilkan baris `PPN (11%)`.
- **AC-6:** Tampilan PPN di `apps/admin` tidak berubah; `verify:types:store`, `lint:store`, full `test:unit`, dan E2E mock spec `ppn-zero-display-mock.spec.ts` lulus seluruhnya.

---

## Di Luar Cakupan (Out of Scope)

- **Poin #3 — Checkout multi-cabang:** dipisahkan sepenuhnya ke [Fase 5 — Multi-Cabang](../fase-5/research/multi-cabang.md).
- **Perhitungan pajak *tax-inclusive* (back-calculation DPP + PPN):** tidak dilakukan karena pendekatan yang dipilih adalah `tax.ppnRatePercent = "0"` + *No Tax* di Jubelio.
- **Perubahan tampilan PPN di Admin (`apps/admin`):** baris PPN di Admin tetap ditampilkan untuk audit/operasional.
- **Perubahan schema DB atau migrasi:** tidak ada kolom/tabel yang ditambah atau diubah.
- **Update manual database staging/production:** dilakukan terpisah secara operasional oleh tim ops/user.

---

## Catatan Tambahan (Further Notes)

- **Langkah operasional untuk environment existing (lokal/staging/production) yang tidak menjalankan `db:reset && db:seed`:**
  1. Verifikasi ID *No Tax* (`rate = 0`) pada master `GET /taxes/` tenant Jubelio target (pada tenant seed/riset: `1`).
  2. Update dua baris di tabel `system_config`:
     - `tax.ppnRatePercent` → `"0"`
     - `jubelio.salesTaxId` → `"1"` *(sesuaikan dengan hasil verifikasi tenant target)*
  3. Restart `apps/store` agar cache in-memory `getPpnRatePercent()` memuat nilai `"0"` terbaru.
