# Export Excel Pesanan untuk HQ (Fase 5A)

> Status: **Done administratif implementasi (keputusan pengguna 2026-12-13) — verifikasi parsial**.
> Dokumen ini mengacu pada spesifikasi yang disetujui
> (`.scratch/feedback-new/fase-5/plan/export-excel-pesanan-hq.md`, AC1–AC12) dan
> bukti di `.scratch/feedback-new/fase-5/ticket/verifikasi-export-pesanan.md`.
> **AC2–AC9 dan AC12 berstatus Verified** (typecheck store/admin lulus, unit
> final 2.773 lulus / 39 skip, DB test terisolasi, mock E2E 16/16 dengan
> download nyata grup/parsial & snapshot, review UX 3 viewport lulus, benchmark
> 3 stream kecil + abort lulus). **AC1** (siklus grant/revoke end-to-end),
> **AC10** (cek pembukaan di aplikasi spreadsheet nyata), **AC11** (benchmark
> peak RAM/CPU volume besar), dan review drift migrasi `0059` masih
> **Pending**; jangan memperlakukan dokumen ini sebagai klaim bahwa seluruh AC
> sudah Verified.

## Ringkasan dan pembagian kerja

HQ membutuhkan data mentah pesanan yang pernah lunas di `/admin/orders` untuk
menelusuri pembayaran hingga level produk, cabang, Markdown, voucher, dan
ongkir tanpa membuka setiap halaman daftar.

- **Satu sheet `Pesanan`**, satu baris per `order_item`, mencakup seluruh
  halaman hasil filter backend yang lolos bukti pernah lunas.
- **Tidak ada** sheet ringkasan, form periode kedua, atau rumus pembagian
  keuntungan; HQ membuat rekap sendiri.
- **Pembagian kerja server vs browser (AC11):**
  - **Server** (`GET /api/admin/orders/export`) memvalidasi izin dan filter,
    membaca satu snapshot konsisten secara bertahap (`REPEATABLE READ READ
    ONLY`), dan mengirim baris final sebagai stream NDJSON dengan pull
    backpressure. Server tidak membentuk, menampung, atau menyimpan buffer
    workbook `.xlsx`.
  - **Browser** memuat Web Worker (`order-export.worker.ts`) hanya saat tombol
    **Export Excel** ditekan. Worker membaca dan memvalidasi stream NDJSON,
    membentuk arsip `.xlsx` secara streaming menggunakan `fflate` (`Zip` +
    `ZipDeflate` level 1 dengan flush XML bertahap ~64 KiB), lalu memindahkan
    `ArrayBuffer` (`Transferable`) ke main thread untuk unduhan lokal
    `pesanan-YYYYMMDD-HHmm.xlsx`. Halaman daftar tetap responsif selama proses
    berjalan.

## Aturan level nilai dan penjumlahan (SUM) (AC4, AC5, AC6, AC8)

- **Granularitas baris:** tepat satu baris per `order_item`. Item dengan Qty 2
  tetap satu baris bernilai Qty `2`, bukan dipecah menjadi dua baris. Item yang
  berbeda tidak digabung meskipun SKU sama. Join voucher, sesi pembayaran, atau
  pengiriman tidak boleh menggandakan baris item.
- **Pengurutan stabil:** grup diurutkan menurut waktu order terbaru dalam grup
  yang masuk hasil (menurun), dengan ID grup atau ID order tunggal sebagai
  pembeda stabil; di dalam grup, order diurutkan berdasarkan `createdAt`
  menurun lalu `id`; di dalam order, item diurutkan berdasarkan waktu item lalu
  `id`. Order tanpa grup tampil tanpa ID grup fiktif.
- **Penempatan nominal sekali saja:**
  - Kolom identitas/deskriptif (nomor order, tanggal, cabang, ID grup, cakupan
    grup, status, metode, identitas promo tersamar, atribut pemenuhan) diulang
    pada baris item terkait.
  - **Nominal level item** (`M–R`) muncul pada setiap baris item.
  - **Nominal level order** (`D`, `W–AA`, `AE–AI`) hanya ditulis pada **baris
    pertama order**. Baris item berikutnya dalam order yang sama dibiarkan
    **kosong** (`null`, bukan `0`).
  - **Nominal level grup** (`G` — `Total Bayar Grup`) hanya ditulis pada
    **baris pertama grup yang ikut export**. Order lain atau item lain dalam
    grup yang sama dibiarkan **kosong** (`null`, bukan `0`).
  - State `lastOrderId` dan `lastGroupId` dipertahankan lintas batch sehingga
    item lanjutan pada batch berikutnya tidak pernah mengulang nominal order
    maupun grup (AC12).

### Contoh SUM dan grup parsial

Misalkan Grup `G1` berisi Order `A` (Jakarta, Rp300.000: Kaus Qty 2 + Celana
Qty 1) dan Order `B` (Bandung, Rp200.000: Sepatu Qty 1), dengan `A` muncul
lebih dulu:

| Order | Cabang | Total Bayar Order (`D`) | Total Bayar Grup (`G`) | Produk | Qty |
|---|---|---:|---:|---|---:|
| A | Jakarta | 300.000 | 500.000 | Kaus | 2 |
| A | Jakarta | *(kosong)* | *(kosong)* | Celana | 1 |
| B | Bandung | 200.000 | *(kosong)* | Sepatu | 1 |

- `SUM(D)` = Rp500.000 dan `SUM(G)` = Rp500.000.
- **Jangan menjumlahkan `Total Bayar Order` dengan `Total Bayar Grup`** karena
  keduanya mewakili uang yang sama pada level agregasi berbeda.
- **Grup parsial:** bila filter hanya memilih cabang Bandung, baris Order `B`
  memuat `Total Bayar Order` = Rp200.000, `Total Bayar Grup` = Rp500.000 (nilai
  grup penuh untuk referensi HQ), dan `Cakupan Grup` = `"Sebagian order grup
  masuk filter"` pada seluruh baris grup yang ikut. Item cabang Jakarta tidak
  disisipkan. `Total Bayar Grup` pada kondisi parsial **bukan** pendapatan
  cabang Bandung.
- **Peringatan filter ulang di Excel:** jika pengguna menerapkan filter kolom
  item/produk langsung di aplikasi spreadsheet, baris pertama order atau grup
  yang memegang nominal dapat tersembunyi. Karena itu, hasil `SUM` setelah
  filter item di Excel **tidak** mewakili total semua order terkait.

### Nol, kosong, tidak berlaku, dan data legacy (AC8)

- **Kosong (`null`):** dipakai untuk pengulangan nominal order/grup, field yang
  tidak berlaku (misalnya kurir/layanan pada pickup, atau ID grup pada order
  tunggal), serta data historis yang tidak terekam.
- **Nol numerik (`0`):** hanya ditulis bila nilai memang diketahui nol.
- **Data historis hilang:** dibiarkan kosong disertai keterangan spesifik pada
  kolom `Catatan` (misalnya harga normal tidak terekam). Nilai historis tidak
  pernah diganti dengan harga katalog, tarif kurir, atau promo hari ini.
- Konflik pada snapshot harga yang membuat total utama tidak dapat dipercaya
  menggagalkan export secara eksplisit, bukan menulis angka palsu.

## Kontrak 39 kolom (`A–AM`)

Urutan kolom `A–AM` tetap pada sheet tunggal `Pesanan`:

| Kolom | Header | Level & arti |
|---|---|---|
| `A` | `Nomor Order` | Teks. ID order lengkap sesuai admin (nol awal terjaga). |
| `B` | `Tanggal Order (WIB)` | Tanggal/waktu (`yyyy-mm-dd hh:mm:ss`, WIB / UTC+7) dari `orders.createdAt`. |
| `C` | `Cabang` | Teks. Nama cabang transaksi. |
| `D` | `Total Bayar Order` | Rupiah, **level order (sekali)**. Total bayar order cabang, bukan nominal grup. |
| `E` | `Status Pembayaran` | Teks. Label status pembayaran aktual. |
| `F` | `ID Grup` | Teks. ID `order_group` jika bagian dari grup; kosong jika order tunggal. |
| `G` | `Total Bayar Grup` | Rupiah, **level grup (sekali pada baris pertama grup yang ikut)**. Total grup asli; kosong jika tanpa grup. |
| `H` | `Cakupan Grup` | Teks. `"Lengkap"`, `"Sebagian order grup masuk filter"`, atau kosong jika tanpa grup. |
| `I` | `Status Pesanan` | Teks. Label status pesanan aktual (termasuk bila batal setelah lunas). |
| `J` | `Produk` | Teks. Nama produk historis dari item transaksi. |
| `K` | `Varian` | Teks. `variantInfo` dipertahankan utuh (tidak menebak size/warna). |
| `L` | `Qty` | Integer. Jumlah unit dalam baris item. |
| `M` | `Harga Normal Satuan` | Rupiah, level item. Dari `sourceUnitPrice` historis. |
| `N` | `Markdown Item` | Rupiah, level item. Potongan Markdown **seluruh baris** sesuai kontrak berversi. |
| `O` | `Harga Satuan Setelah Markdown` | Rupiah, level item. Harga efektif satuan. |
| `P` | `Subtotal Item` | Rupiah, level item. Harga efektif satuan × Qty sebelum voucher barang. |
| `Q` | `Alokasi Voucher Barang Item` | Rupiah, level item. Alokasi diskon voucher barang untuk baris item. |
| `R` | `Nilai Bersih Item` | Rupiah, level item. Nilai bersih baris setelah alokasi voucher barang. |
| `S` | `Voucher Barang` | Teks. Kode tersamar (`maskPromoCode`) untuk promo manual, atau `"Promo publik"`. |
| `T` | `ID Kode Barang` | Teks. `codeId` promo barang manual bila ada; kosong untuk promo publik. |
| `U` | `Voucher Ongkir` | Teks. Kode tersamar (`maskPromoCode`) untuk promo ongkir manual, atau `"Promo publik"`. |
| `V` | `ID Kode Ongkir` | Teks. `codeId` promo ongkir manual bila ada; kosong untuk promo publik. |
| `W` | `Harga Normal Barang Order` | Rupiah, **level order (sekali)**. Total harga normal barang order sebelum Markdown. |
| `X` | `Markdown Order` | Rupiah, **level order (sekali)**. Total potongan Markdown order. |
| `Y` | `Subtotal Order` | Rupiah, **level order (sekali)**. Subtotal barang order setelah Markdown. |
| `Z` | `Diskon Voucher Barang Order` | Rupiah, **level order (sekali)**. Total diskon voucher barang pada order. |
| `AA` | `Barang Bersih Order` | Rupiah, **level order (sekali)**. Nilai akhir barang setelah voucher barang (tanpa mengurangi alokasi item lagi). |
| `AB` | `Pemenuhan` | Teks. Label metode pemenuhan (pengiriman / ambil di toko). |
| `AC` | `Kurir` | Teks. Kurir pengiriman dari transaksi; kosong untuk pickup. |
| `AD` | `Layanan` | Teks. Nama layanan kurir dari transaksi; kosong untuk pickup. |
| `AE` | `Ongkir Asli` | Rupiah, **level order (sekali)**. Dari `shippingBeforeSubsidy`. |
| `AF` | `Subsidi Ongkir` | Rupiah, **level order (sekali)**. Dari `shippingSubsidy`. |
| `AG` | `Ongkir Dibayar` | Rupiah, **level order (sekali)**. Dari `shippingCost` customer (bukan tagihan kurir internal). |
| `AH` | `PPN` | Rupiah, **level order (sekali)**. Nilai PPN tersimpan pada order. |
| `AI` | `Biaya Layanan` | Rupiah, **level order (sekali)**. Biaya layanan tersimpan pada order. |
| `AJ` | `Metode Pembayaran` | Teks. Metode pembayaran order/grup. |
| `AK` | `Tanggal Pembayaran (WIB)` | Tanggal/waktu (`yyyy-mm-dd hh:mm:ss`, WIB / UTC+7). **Pada implementasi saat ini selalu kosong (`null`)** karena schema belum menyimpan timestamp pembayaran pertama yang otoritatif (`lastVerifiedAt`, `updatedAt`, `paymentStartedAt` tidak dipakai), disertai catatan `"Tanggal pembayaran tidak terekam"` di kolom `AM`. |
| `AL` | `ID Item` | Teks. ID unik `order_item` untuk membedakan baris. |
| `AM` | `Catatan` | Teks terbungkus (`wrapText`). Referensi promo publik, alasan data legacy kosong, tanpa PII. |

**Format workbook (AC10):**
- Baris 1 adalah header unik dengan freeze pane pada baris 1 dan kolom `A–C`
  (`xSplit="3" ySplit="1"`, `topLeftCell="D2"`), serta `autoFilter` pada
  `A1:AM<baris-terakhir>`.
- Nilai numerik tetap bertipe angka dengan pemisah ribuan (`#,##0`,
  `#,##0.00`, atau `#,##0.####`) sesuai presisi decimal string tanpa konversi
  IEEE-754 `Number` yang membulatkan.
- Semua kolom teks (termasuk ID, kode, nama produk, catatan) ditulis memakai
  `t="inlineStr"` sehingga nol awal terjaga dan awalan `=`, `+`, `-`, `@` tetap
  teks literal (bukan formula).
- Tidak ada merged cells, formula, macro, external link, atau sheet
  tersembunyi.

## Filter, paritas daftar, bukti pernah lunas, dan zona waktu (AC2, AC3)

- **Sumber filter:** menggunakan query yang sudah diterapkan pada tab aktif
  `/admin/orders` (**Pengiriman** `fulfillment=delivery`, **Ambil di Toko**
  `fulfillment=pickup`, atau **Semua** tanpa `fulfillment`). Halaman Tindak
  lanjut yang terpisah tidak memiliki tombol export.
- **Parameter query yang didukung:** `fulfillment`, `queue`, `stage`, `status`,
  `issues`, `branchId`, `search`, `from`, `to`, `pickupFrom`, `pickupTo`.
  `page` dan `limit` diabaikan agar seluruh halaman hasil backend terekspor.
- **Validasi ketat (`parseOrderListFilters(..., "export")`):** menolak parameter
  asing, parameter duplikat, nilai kosong/NUL, kombinasi filter lintas tab
  (mis. `status`/`pickupFrom`/`pickupTo` pada tab `delivery`, atau
  `queue`/`stage` pada non-`delivery`), tanggal tidak valid, atau rentang
  terbalik (`from > to` / `pickupFrom > pickupTo`) dengan `400 INVALID_FILTER`.
  Filter yang gagal dipahami tidak pernah memperluas hasil.
- **Periode dan batas tanggal:**
  - Filter periode order selalu mengikuti `orders.createdAt`, **bukan** tanggal
    pembayaran. Contoh: dibuat 13 Desember 23.50 WIB, dibayar 14 Desember 00.10
    WIB → setelah lunas tetap masuk periode 13 Desember.
  - Export mempertahankan paritas predikat tanggal masing-masing daftar
    existing: tab `delivery` memakai batas akhir `to` **eksklusif**
    (`apps/admin/src/lib/delivery-work-list.ts`), sedangkan daftar umum dan
    `pickup` memakai batas akhir `to` **inklusif** `+1 hari`
    (`apps/admin/src/features/orders/list-orders-repository.ts`). Penyeragaman
    batas tanggal daftar bukan bagian Fase 5A.
- **Zona waktu:**
  - Kolom tanggal pada workbook (`Tanggal Order (WIB)` dan
    `Tanggal Pembayaran (WIB)`) dikonversi dari timestamp ISO UTC ke Excel
    serial date berzona **WIB (`Asia/Jakarta`, UTC+7 tetap tanpa DST)** dan
    didokumentasikan eksplisit di header.
  - Nama file `pesanan-YYYYMMDD-HHmm.xlsx` dibentuk di browser dari
    `generatedAt` pada event `meta` menggunakan waktu lokal browser.
- **Irisan bukti pernah lunas (AC3):**
  - Export adalah **irisan** hasil filter daftar dengan bukti pernah lunas
    (`orders.paymentStatus = 'paid'`, atau `order_group.paymentStatus = 'paid'`
    yang sah untuk order itu, atau `order_payment_session.state = 'paid'` yang
    terhubung ke order/grup yang benar).
  - Status pengiriman, keberadaan `midtransTransactionId` saja, atau status
    batal tidak pernah dipakai sebagai bukti lunas.
  - Order yang pernah lunas lalu dibatalkan tetap ikut bila lolos filter; status
    pesanan aktual tetap ditampilkan, tanpa menyatakan status pengembalian dana.
  - `lastVerifiedAt`, `updatedAt`, dan `paymentStartedAt` tidak dipakai sebagai
    tanggal pembayaran; tidak ada pemanggilan provider pembayaran per transaksi.
    Karena schema belum menyimpan timestamp pembayaran pertama tersendiri, kolom
    `AK` (`Tanggal Pembayaran (WIB)`) saat ini selalu bernilai `null` dan
    kolom `AM` (`Catatan`) selalu menambahkan `"Tanggal pembayaran tidak
    terekam"`.

## Privasi dan keamanan (AC7)

- **Tanpa PII customer:** nama, alamat, email, nomor telepon customer, kode
  pickup, token, URL pembayaran, dan payload provider tidak pernah dikirim pada
  stream NDJSON, ditulis ke workbook/metadata, maupun dicatat di log.
- **Privasi kode promo:** mengikuti aturan di
  [`docs/features/discount-redemption.md`](discount-redemption.md), export
  hanya memuat kode tersamar (`maskPromoCode`) dan `codeId` untuk promo manual
  — termasuk jika pengunduh juga memiliki izin editor promo. `voucherId` lama
  tidak pernah ditulis sebagai kode literal.
- **Header keamanan HTTP:** semua respons memakai `Cache-Control: private,
  no-store`; respons stream menambahkan `X-Content-Type-Options: nosniff`.
- **Logging aman:** route memakai logger module-scope `admin-orders-export`
  yang hanya mencatat `userId`, `items`, `orders`, `durationMs`, dan `outcome`
  (`info` pada hasil normal/kosong/batal/kapasitas; `warn` pada penolakan izin
  atau filter; `error` dengan pesan proyeksi statis saat gagal). Kata kunci
  pencarian, isi baris, PII, dan kode promo tidak pernah masuk log.

## Protokol NDJSON, konsistensi snapshot, dan limit (AC9, AC11, AC12)

### Protokol `application/x-ndjson` (v1)

Endpoint `GET /api/admin/orders/export` melakukan preflight satu baris sebelum
mengirim header `200`:

- **Sebelum stream dimulai:**
  - `204 No Content` — tidak ada pesanan pernah lunas yang cocok (tanpa file
    kosong).
  - `400 INVALID_FILTER` — parameter filter tidak valid / tidak sesuai tab.
  - `401 UNAUTHENTICATED` / `403 NO_ACCESS` / `403 DENIED` — akses ditolak.
  - `422 CAPACITY_EXCEEDED` — kapasitas terlampaui saat preflight.
  - `499` — request dibatalkan sebelum stream dimulai.
  - `500 INTERNAL` — kegagalan internal sebelum stream.
- **Saat stream (`200 application/x-ndjson; charset=utf-8`):** setiap baris
  adalah satu objek JSON:
  1. `{"type":"meta","version":1,"generatedAt":"<ISO-8601>","totalItems?":<number>}`
  2. `{"type":"row","seq":<1..N>,"row":[<39 nilai string|null>]}` — nilai ID dan
     uang dikirim sebagai `string` (atau `null`), tidak pernah dikonversi ke
     `Number`.
  3. `{"type":"end","items":<N>,"orders":<M>}` — dikirim hanya setelah seluruh
     pembacaan selesai normal.
  4. `{"type":"error","code":"capacity"|"internal"}` — event terminal bila
     terjadi kegagalan setelah `200` terkirim (tanpa `end`).

**Validasi ketat di Web Worker:** worker memverifikasi `meta.version === 1`,
urutan `seq` berurutan mulai 1, panjang 39 kolom, kecocokan jumlah item dengan
`end.items`, dan tidak ada data setelah `end`. Stream yang terpotong di tengah
baris, putus tanpa `end`, jumlah tidak cocok, atau menerima event `error`
**tidak pernah** memicu download parsial.

### Konsistensi snapshot dan pembatalan

- Pembacaan berjalan dalam satu transaksi PostgreSQL
  `REPEATABLE READ READ ONLY` sehingga keanggotaan order, bukti lunas, anggota
  grup lengkap, rincian item, dan total konsisten terhadap satu snapshot meski
  ada perubahan transaksi di tengah export (AC12).
- Repository memakai kanal rendezvous satu slot (`batchSize` default 200,
  maksimum 1000) yang didorong oleh `ReadableStream` `pull` (`highWaterMark: 0`)
  agar antrean memori di server tetap terbatas.
- Pembatalan dari tombol **Batalkan** atau putusnya koneksi membatalkan
  `AbortController` / `request.signal`, menghentikan worker, memanggil
  `iterator.return()`, serta menyelesaikan transaksi agar koneksi pool DB
  segera dilepas.

### Limit kapasitas

- **Batas baris satu sheet XLSX:** `MAX_EXPORT_ITEMS = 1_048_575` item data
  (1 baris dipakai untuk header; total maksimum Excel 1.048.576 baris).
- **Batas arsip ZIP non-ZIP64 (ZIP32):** `MAX_ZIP32_BYTES = 0xfffffffe` byte
  per entry uncompressed maupun total arsip di generator `fflate`.
- Melebihi kapasitas menggagalkan export secara eksplisit (`422` sebelum stream
  atau event `error: "capacity"` saat stream, pesan UI *"Data terlalu banyak
  untuk satu sheet. Persempit filter lalu coba lagi."*), **tidak pernah**
  memotong hasil diam-diam.
- **Catatan discovery/benchmark:** batas kapasitas aman operasional di bawah
  batas format di atas (peak RAM server & browser, CPU, ukuran transfer, waktu
  tunggu, ekspor bersamaan, buffering proxy, dan dampak snapshot pada pool DB)
  masih perlu diukur melalui benchmark sebelum menentukan apakah perlu batas
  produk tambahan.

## Izin akses (RBAC) dan status migrasi DB (AC1)

- **Modul baru:** `order_exports` (Global Module, hanya action `view`, scope
  `global`; label UI: *"Export Excel Pesanan"*).
- **Syarat akses (`canExportOrders`):**
  - **System Owner** (`system_owner`) tetap berhak melalui bypass code-owned.
  - **HQ** (`hq`) dan **custom role** (misalnya Finance) hanya berhak jika
    memiliki **keduanya**: `orders:view:all_branches` **dan**
    `order_exports:view:global`.
  - **Admin cabang** (`admin`) tidak memenuhi syarat dan ditolak.
  - Tidak ada auto-grant melalui migrasi maupun seed; System Owner mengaktifkan
    grant secara manual per role. Kombinasi grant `order_exports:view` tanpa
    `orders:view:all_branches` ditolak pada editor role maupun API.
  - Otorisasi dicek di server pada setiap request melalui
    `guard("order_exports", "view")` + `canExportOrders(ctx.policy)`. Jika izin
    dicabut, request berikutnya mendapat `403` dan browser memicu revalidasi
    policy (`POLICY_REVALIDATE_EVENT`).
- **Status migrasi `0059` (tertahan review karena drift):**
  - Definisi schema di `packages/db/src/schema/rbac.ts` telah menambahkan
    klausa `order_exports` (`action = 'view'`, `scope = 'global' or scope is
    null`) ke CHECK constraint `admin_role_grant_module_scope_shape_check`.
  - Namun, file migrasi hasil generator
    `packages/db/drizzle/0059_reflective_captain_midlands.sql` **tertahan
    review karena mengandung schema drift**: selain mengubah constraint
    `admin_role_grant_module_scope_shape_check`, file tersebut ikut membawa
    perubahan `order_group`, `checkout_attempt`, `discount_redemption`,
    `order_communication_event`, `order_email_job`, `order_payment_session`,
    dan `jubelio_sales_operation` dari drift snapshot sebelumnya.
  - Tanpa penerapan constraint `admin_role_grant_module_scope_shape_check` yang
    bersih pada database target, penyimpanan grant `order_exports:view` akan
    ditolak oleh CHECK constraint database. Sinkronisasi DB lokal maupun
    deployment memerlukan review migrasi dan persetujuan eksplisit terpisah.

## Keadaan UI (AC9, AC10)

Tombol **Export Excel** (`apps/admin/src/app/admin/orders/order-export-button.tsx`)
berada di area aksi daftar `/admin/orders` (bukan per baris), hanya muncul bila
`canExportOrders(policy)` bernilai benar, dan tidak mengubah query URL, filter,
urutan tabel, halaman, atau posisi scroll.

- **Siap:** tombol `"Export Excel"` dengan keterangan *"Semua halaman sesuai
  filter, hanya pesanan yang pernah lunas."* Nonaktif saat daftar sedang
  memuat, gagal, atau kosong.
- **Berjalan:** `"Menyiapkan data pesanan..."` → `"Mengambil data pesanan...
  <n> item"` (atau `<n> / <total> item (<persen>%)` jika `totalItems` tersedia)
  → `"Membuat file Excel..."`. Filter saat klik mengikat file meski pengguna
  mengubah daftar. Klik ganda dicegah; tombol `"Batalkan"` tersedia hingga
  sebelum unduhan.
- **Selesai / kosong / batal / error:**
  - Berhasil: `"File Excel siap diunduh."` (tidak mengklaim file tersimpan di
    perangkat).
  - Kosong (`204`): `"Tidak ada pesanan yang pernah lunas untuk filter ini."`
  - Dibatalkan: `"Export dibatalkan."`
  - Izin berubah (`401`/`403`): `"Anda tidak memiliki izin export pesanan."`
  - Filter invalid (`400`): `"Periksa filter pesanan."`
  - Kapasitas (`422` / `capacity`): `"Data terlalu banyak untuk satu sheet.
    Persempit filter lalu coba lagi."`
  - Gagal lain (jaringan, protokol, worker, `500`): `"Excel gagal dibuat. Coba
    lagi."` tanpa file parsial.

## Peta file implementasi dan rencana verifikasi

- **Route & service:** `apps/admin/src/app/api/admin/orders/export/route.ts`,
  `apps/admin/src/features/orders/export-orders-service.ts`,
  `apps/admin/src/features/orders/order-list-filters.ts`
- **Repository & mapper:**
  `apps/admin/src/features/orders/order-export-repository.ts`,
  `apps/admin/src/features/orders/order-export-mapper.ts`,
  `apps/admin/src/features/orders/order-export-contract.ts`
- **Worker, workbook & client UI:**
  `apps/admin/src/features/orders/order-export-protocol.ts`,
  `apps/admin/src/features/orders/order-export.worker.ts`,
  `apps/admin/src/features/orders/order-export-workbook.ts`,
  `apps/admin/src/features/orders/order-export-workbook-ooxml.ts`,
  `apps/admin/src/features/orders/order-export-workbook-schema.ts`,
  `apps/admin/src/features/orders/order-export-client.ts`,
  `apps/admin/src/app/admin/orders/order-export-button.tsx`,
  `apps/admin/src/app/admin/orders/page.tsx`
- **RBAC & schema:** `packages/db/src/rbac/catalog.ts`,
  `packages/db/src/schema/rbac.ts`,
  `apps/admin/src/lib/rbac/order-export-access.ts`,
  `apps/admin/src/lib/rbac/grant-matrix.ts`,
  `apps/admin/src/lib/rbac/roles-planner.ts`
- **Ringkasan status verifikasi (per 2026-12-13, lihat `.scratch/feedback-new/fase-5/ticket/verifikasi-export-pesanan.md`):**
  - **Sudah lulus:** typecheck store/admin, unit test final (`2.773` lulus / `39`
    skip), DB test terisolasi, mock E2E `e2e/admin/order-export-mock.spec.ts`
    (`16/16` termasuk download nyata grup/parsial & snapshot), review UX 3
    viewport (`360×800`, `768×1024`, `1280×800`), serta benchmark 3 stream kecil
    + abort (**AC2–AC9, AC12 Verified**).
  - **Masih Pending:** siklus grant/revoke end-to-end (**AC1** — akses owner,
    `401`/`403`, editor UI, dan `roles-api` sudah lulus), pemeriksaan pembukaan
    file `.xlsx` di aplikasi spreadsheet nyata (**AC10**), pengukuran peak
    RAM/CPU pada volume besar dan konkurensi (**AC11**), serta penyelesaian
    review schema drift migrasi `0059`.
