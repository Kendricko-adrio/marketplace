# Fase 5 — Research UI/UX Checkout Multi-Cabang (#3)

> **Status:** Research UI Selesai (2026-12-07) — menunggu keputusan UX sebelum penyusunan spesifikasi (`to-spec`) & UX Blueprint.
> **Referensi arsitektur & keputusan:** [multi-cabang.md](multi-cabang.md) (hasil `/grill-with-docs` §7).
> **Pedoman UX wajib:** `.agents/skills/ux-design/SKILL.md` (konsistensi komponen & token existing, hierarki berbasis tugas/status, copy ringkas, `StatusBadge` semantik, dan komposisi mobile).

---

## 1. Ringkasan Permukaan UI yang Terdampak

Dengan arsitektur **Wrapper `Order Group` di atas `Branch Order` (`orders`)**, perubahan UI terfokus pada **6 permukaan** (5 di `apps/store`, 1 penambahan ringan di `apps/admin`):

| # | Halaman / Surface | File Eksisting | Tingkat Perubahan |
|---|---|---|---|
| 1 | **Keranjang (`/cart`)** | `apps/store/src/app/cart/page.tsx` | Rendah–Sedang (lepas blokir lintas cabang, ringkasan multi-cabang, dialog validasi per cabang) |
| 2 | **Checkout (`/checkout`)** | `apps/store/src/app/checkout/page.tsx`, `apps/store/src/components/checkout/DeliveryQuotePanel.tsx` | **Tinggi** (fulfillment per cabang, 1 alamat bersama untuk Delivery, kurir/pickup per cabang, review gabungan) |
| 3 | **Hasil Pembayaran (`/checkout/result`)** | `apps/store/src/app/checkout/result/page.tsx` | Rendah (baca DTO `Order Group` + status `paid-blocked` bila ≥1 cabang tertahan) |
| 4 | **Riwayat Pesanan (`/account?tab=orders`)** | `apps/store/src/app/account/page.tsx` | Sedang (1 kartu per `Order Group` dengan ringkasan status tiap cabang) |
| 5 | **Detail Transaksi (`/account/orders/[id]`)** | `apps/store/src/app/account/orders/[id]/page.tsx` | Sedang–Tinggi (1 ringkasan bayar/invoice + kartu pemenuhan independen per cabang) |
| 6 | **Detail Order Admin (`/admin/orders/[id]`)** | `apps/admin/src/app/admin/orders/[id]/page.tsx` | Sangat Rendah (hanya untuk `all_branches`: badge & tautan cabang lain dalam `Order Group` yang sama; `own_branch` tidak berubah) |

---

## 2. Audit Kondisi Eksisting & Rancangan Usulan Per Halaman

### 2.1. `/cart` — Keranjang Belanja (`apps/store/src/app/cart/page.tsx`)
- **Kondisi eksisting:**
  - Item sudah dikelompokkan per cabang (`branchGroups`, baris 163–184) dengan checkbox di header cabang (`toggleBranchGroup`) dan per item (`toggleItem`).
  - Blokir lintas cabang ada di baris 236–237 dan 269–270 (`toast.error("Tidak bisa checkout barang di branch yang berbeda.")`).
  - Sidebar kanan (`Ringkasan Belanja`) menampilkan daftar flat `selectedItems`, subtotal, PPN (bila tampil), dan CTA `Checkout`.
  - Dialog validasi (`inactiveBranchDialog`, `insufficientStockDialog`) saat ini mengasumsikan hanya 1 cabang yang divalidasi.
- **Perubahan UI yang disarankan:**
  1. **Seleksi bebas lintas cabang:** Hapus blokir lintas cabang di `toggleItem` & `toggleBranchGroup`. Tambahkan 1 baris **"Pilih semua"** di atas daftar cabang bila ada ≥2 cabang agar customer tidak perlu mencentang satu per satu.
  2. **Sidebar Ringkasan Belanja:**
     - Hapus kalimat *"Barang yang di-checkout harus dari cabang yang sama"* pada state kosong (baris 646–648).
     - Saat ≥1 item terpilih, tampilkan ringkasan kompak: jumlah barang & cabang (mis. `3 barang · 2 cabang`), subtotal per cabang (atau langsung subtotal gabungan bila 1 cabang), dan 1 primary CTA `Checkout`.
  3. **Dialog validasi stok/cabang nonaktif (keputusan D9):**
     - Jika ada ≥1 cabang nonaktif atau stok berubah saat klik `Checkout`, tetap tahan di `/cart` dan kelompokkan daftar barang bermasalah **per nama cabang** di dalam dialog existing (`Dialog`) agar customer langsung paham cabang mana yang disesuaikan sebelum klik `Checkout` lagi.

### 2.2. `/checkout` — Halaman Checkout (`apps/store/src/app/checkout/page.tsx`)
- **Kondisi eksisting:**
  - 2 langkah (`Step 1: Cara Pengiriman`, `Step 2: Bayar & Pesan`), lebar `max-w-3xl`.
  - Step 1 saat ini hanya punya 1 daftar barang, 1 toggle global `Ambil di cabang` vs `Kirim ke alamat`, 1 `DeliveryQuotePanel` (menggabungkan *Address Book Picker* + *Courier Service List* dalam 1 komponen), 1 form jadwal pickup, dan form kontak.
  - Step 2 menampilkan daftar barang, 1 blok Detail Pengiriman/Pengambilan, Kontak Pemesan, 1 `PromoSelector` + `PromoSelectionDialog`, ringkasan total, dan tombol bayar.
- **Rekomendasi pemecahan komponen (Reuse Maksimal):**
  - Pecah `DeliveryQuotePanel` (`apps/store/src/components/checkout/DeliveryQuotePanel.tsx`) secara bersih menjadi 2 komponen terpisah sambil mempertahankan `CheckoutAddressCard` & `CheckoutAddressDialog`:
    1. **`SharedDeliveryAddressSection`**: pemilih alamat buku alamat + kartu alamat + modal Tambah/Ubah alamat (muncul **sekali** di Step 1 hanya bila ≥1 cabang memilih *Kirim ke alamat*).
    2. **`BranchCourierSelector`**: daftar layanan kurir + filter kategori + pagination + refresh ongkir khusus 1 cabang (dipakai di dalam setiap kartu cabang yang memilih *Kirim ke alamat*).
- **Susunan Step 1 ("Cara Pengiriman") yang disarankan:**
  1. **Blok Alamat Pengiriman Bersama** *(muncul otomatis bila ≥1 cabang memilih Delivery; untuk checkout 1 cabang Delivery, alurnya tetap terasa identik dengan sekarang)*:
     - Menampilkan alamat tujuan yang berlaku untuk semua cabang Delivery. Mengubah alamat otomatis me-refresh quote ongkir semua cabang Delivery (menghapus pilihan kurir lama yang stale).
  2. **Daftar Kartu Per Cabang** (1 kartu = 1 cabang):
     - **Header kartu:** Ikon `MapPin` + Nama Cabang · Kota + jumlah barang & subtotal cabang + **indikator kesiapan** (mis. badge netral/progress `"Perlu pilih kurir"` / `"Perlu pilih jadwal"` atau teks hijau `"Siap"` — pakai `StatusBadge` / tone semantik).
     - **Daftar barang ringkas** milik cabang tersebut.
     - **Toggle metode per cabang** (reuse 2 tombol `Ambil di cabang (Gratis)` vs `Kirim ke alamat` dari baris 1717–1746).
     - **Kontrol sesuai metode terpilih:**
       - *Pickup:* Tanggal & Jam Pickup khusus cabang ini (mengikuti `operatingHours` cabang tersebut) + alamat cabang.
       - *Delivery:* `BranchCourierSelector` khusus cabang ini (jika alamat bersama belum dipilih, tampilkan pesan terarah *"Pilih alamat pengiriman di atas untuk melihat ongkir"* bukan error merah).
  3. **Blok Kontak Pemesan** (1 blok untuk seluruh transaksi — telepon & email).
  4. **Tombol Lanjut (`Lanjut ke Pembayaran`):** Aktif hanya bila seluruh cabang sudah memiliki metode & jadwal/kurir valid, tidak ada quote pending, dan kontak valid. Jika disabled, tampilkan 1 baris alasan kontekstual singkat (mis. *"Lengkapi pilihan kurir pada 1 cabang untuk melanjutkan"* sesuai `ux-design` §4E).
- **Susunan Step 2 ("Bayar & Pesan") yang disarankan:**
  1. **Ringkasan Pesanan Per Cabang:** Tiap cabang menjadi 1 section/kartu ringkas berisi daftar barang cabang, metode fulfillment (Pickup + estimasi jadwal ATAU Delivery + nama kurir & estimasi), subtotal barang cabang, dan ongkir cabang.
  2. **Alamat Pengiriman** *(muncul sekali bila ada ≥1 cabang Delivery)* & **Kontak Pemesan** (1 blok).
  3. **1 Slot Promo (`PromoSelector` + `PromoSelectionDialog` existing):** Tidak perlu diubah strukturnya; tetap 1 slot di level `Order Group`, menampilkan nama promo dan total potongan gabungan.
  4. **Ringkasan Pembayaran Gabungan:**
     - Subtotal barang (semua cabang)
     - Diskon barang *(bila ada)*
     - Total ongkos kirim *(bila ada cabang Delivery)*
     - Subsidi ongkir *(bila ada)*
     - PPN *(mengikuti aturan `shouldDisplayPpnLine` Fase 4)*
     - **Total Bayar** (1 nominal = Midtrans `gross_amount`) + 1 primary CTA `Bayar Sekarang`.

### 2.3. `/checkout/result` — Hasil Pembayaran (`apps/store/src/app/checkout/result/page.tsx`)
- Membaca `?order_id=` (yang untuk transaksi baru berisi `orderGroupId`, dan tetap kompatibel untuk `orderId` lama).
- Presentasi tetap ringkas dengan 1 status dominan:
  - `paid`: semua cabang lunas & tidak ada yang tertahan.
  - `paid-blocked`: pembayaran lunas, tetapi ≥1 cabang masih `fulfillmentBlockedReason` (*"Pembayaran diterima, sebagian pesanan sedang diverifikasi. Tidak perlu membayar ulang."*).
  - `pending` / `failed` / `cancelled`: status level pembayaran `Order Group`.
- CTA utama mengarah ke halaman detail transaksi gabungan.

### 2.4. `/account?tab=orders` — Riwayat Pesanan Customer (`apps/store/src/app/account/page.tsx`)
- **Perubahan:** 1 `Card` mewakili 1 `Order Group` (order legacy `order_group_id IS NULL` tampil sebagai 1 kartu seperti sekarang).
- **Anatomi kartu multi-cabang (desktop & mobile):**
  - **Header:** Tanggal transaksi + ID singkat (`orderGroup.id`) + **1 `StatusBadge` utama** (diturunkan dari pembayaran & progres cabang: mis. `Menunggu Pembayaran` [waiting/orange], `Diproses` [progress/amber], `Sebagian Selesai` [info/blue], `Selesai` [success/emerald], `Pembayaran Gagal` [failure/red]).
  - **Body (ringkasan per cabang):**
    - Untuk 1 cabang: sama seperti sekarang (thumbnail item pertama + nama + `+N barang lainnya` + nama cabang).
    - Untuk ≥2 cabang: daftar baris ringkas per cabang (maks tampil semua cabang dengan layout ringan, bukan card di dalam card): **Nama Cabang** · `N barang` · `StatusBadge` status cabang itu (mis. Cabang A: `Siap Diambil`, Cabang B: `Dalam Pengiriman`).
  - **Footer:** Total Bayar Gabungan + tombol sekunder `Lihat Detail` (atau tombol primary `Bayar Sekarang` jika `pending_payment`).

### 2.5. `/account/orders/[id]` — Detail Transaksi Gabungan Customer (`apps/store/src/app/account/orders/[id]/page.tsx`)
- **Prinsip hierarki berdasarkan tugas & status (`ux-design` §3):**
  - **State `pending_payment`:**
    - Prioritaskan **1 banner status menunggu pembayaran** + batas waktu + **1 primary CTA `Bayar Sekarang`** (dan `Periksa Status`) + ringkasan total pembayaran.
    - Di bawahnya, tampilkan daftar barang dikelompokkan per cabang secara ringkas **tanpa** panel tracking kosong atau kotak kode pickup.
  - **State `paid` / aktif / selesai:**
    - **Header:** Kembali ke riwayat + ID Transaksi + Tanggal + `StatusBadge` ringkasan transaksi.
    - **Kolom Utama (kiri pada desktop, atas pada mobile):** Daftar **Kartu Pemenuhan Per Cabang** (1 kartu = 1 `Branch Order`):
      - Header cabang: Nama Cabang · Metode (`Ambil di cabang` / `Pengiriman`) · `StatusBadge` cabang tersebut.
      - Blok aksi/info kontekstual cabang:
        - Jika **Pickup & `ready_for_pickup`**: **Kode Pickup** + tombol `Salin` + alamat & estimasi pickup cabang (reuse komponen kode pickup existing).
        - Jika **Delivery**: Nama kurir, No. Resi + tombol `Salin` / link lacak, timeline pengiriman (hanya event `applied`), dan link POD bila ada (reuse komponen tracking existing).
        - Jika cabang ini `fulfillmentBlockedReason`: banner amber *"Sedang diverifikasi toko — pembayaran sudah diterima"*, tanpa memblokir cabang lain!
      - Daftar barang milik cabang tersebut + subtotal barang & ongkir cabang.
    - **Sidebar (kanan pada desktop, bawah/setelah status pada mobile):**
      - **1 Kartu Ringkasan Pembayaran / Invoice Gabungan:** Metode bayar Midtrans, subtotal semua barang, diskon promo (nama promo + kode bila manual), total ongkir, subsidi ongkir, PPN (bila tampil), **Total Bayar**.
      - **1 Kartu Alamat Pengiriman** *(muncul sekali bila ada ≥1 cabang Delivery)* + **Kontak Pemesan**.
  - **Backward compatibility:** Jika `[id]` adalah `orderId` legacy (`order_group_id IS NULL`), tampilkan sebagai transaksi 1 cabang dengan struktur yang sama.

### 2.6. `/admin/orders/[id]` — Detail Order Admin (`apps/admin/src/app/admin/orders/[id]/page.tsx`)
- **Admin Cabang (`own_branch`):** **0 perubahan UI** — tetap hanya melihat & memproses `Branch Order` milik Home Branch-nya.
- **Admin Pusat (`all_branches`):**
  - Bila order merupakan bagian dari `Order Group` dengan ≥2 cabang, tampilkan **1 section ringkas** (pakai `Card` / banner netral sesuai pola halaman detail admin):
    - Label: `Transaksi Gabungan` + ID `orderGroupId` + Total Bayar Midtrans Gabungan.
    - Daftar cabang lain dalam transaksi yang sama: Nama Cabang, `StatusBadge` status cabang, nominal `Branch Order`, dan link klikable ke `/admin/orders/[siblingOrderId]`.

---

## 3. Keputusan UX yang Memerlukan Konfirmasi User

Sesuai `ux-design` §3, warna/token/spacing/komponen mengikuti design system existing (`StatusBadge`, `Card`, `Dialog`, `Button`, `CheckoutAddressCard`, `PromoSelector`). Hanya **3 keputusan alur & struktur informasi** berikut yang memerlukan konfirmasi user sebelum masuk ke penulisan spec:

1. **Posisi Blok Alamat Pengiriman Bersama di Step 1 `/checkout`:**
   - **Opsi 1 (Rekomendasi):** Letakkan **Blok Alamat Pengiriman Bersama di bagian atas** (muncul otomatis saat ≥1 cabang memilih Delivery), lalu di bawahnya daftar kartu per cabang (pilih Pickup/Delivery + jadwal/kurir). Alamat langsung terlihat sebelum pilih kurir, dan perubahan alamat otomatis me-refresh ongkir semua cabang Delivery.
   - **Opsi 2:** Daftar kartu per cabang dulu di atas, lalu Blok Alamat Pengiriman di bawah sebelum tombol Lanjut.
2. **Tampilan Alokasi Diskon pada UI Customer (Step 2 `/checkout` & Detail Transaksi):**
   - **Opsi 1 (Rekomendasi):** Tampilkan **total potongan promo di Ringkasan Pembayaran Gabungan** saja (kartu tiap cabang cukup menampilkan subtotal barang + ongkir cabang agar UI customer tetap bersih dan mudah dipindai; angka alokasi diskon proporsional per cabang tetap tercatat di DB & terlihat di Admin).
   - **Opsi 2:** Tampilkan juga nominal alokasi diskon proporsional di dalam masing-masing kartu cabang pada UI customer.
3. **URL Route Detail Transaksi Customer:**
   - **Opsi 1 (Rekomendasi):** Pertahankan route **`/account/orders/[id]`** agar bisa menerima `orderGroupId` (transaksi baru) sekaligus `orderId` lama (order legacy tanpa `order_group_id`) — tidak menambah route baru dan tidak memutus link/bookmark lama.
   - **Opsi 2:** Buat route terpisah `/account/transactions/[groupId]` khusus untuk `Order Group`.
