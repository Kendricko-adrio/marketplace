# Fase 6 — Target voucher berdasarkan brand atau produk (#8)

[Indeks dan status](../../index.md) · [Riset dan keputusan grilling](../research/target-voucher.md) · [Istilah domain](../../../../CONTEXT.md#product-pricing-and-promotions)

## Masalah dan tujuan

Alex ingin admin dapat memberikan voucher untuk brand atau produk tertentu. Saat ini editor mengatur benefit dan minimum, sedangkan perhitungan barang menggunakan seluruh subtotal setelah Markdown. Dalam keranjang campuran, barang di luar promo bisa membantu memenuhi minimum dan ikut menerima diskon. HQ perlu bisa membatasi keduanya tanpa memecah pembayaran per cabang.

**Hasil yang diharapkan:** admin menerbitkan satu promo dengan target yang jelas. Customer bisa memahami syaratnya di checkout. Daftar promo, simulasi, preview, pembayaran dan rincian order sepakat tentang barang mana yang mendapat diskon dan berapa nilainya.

**Persetujuan:** pengguna sudah mengonfirmasi rangkuman grilling dan pengujian dari editor sampai checkout. Rancangan teknis, detail UX dan AC di bawah diajukan untuk review lengkap. Persetujuan rangkuman bukan izin implementasi, perubahan DB, delegasi, atau penerbitan tiket.

## Cerita pengguna

1. Sebagai admin, saya ingin mempertahankan voucher untuk semua produk tanpa mengubah promo lama.
2. Sebagai admin, saya ingin memilih beberapa brand tanpa harus menambahkan setiap produk baru secara manual.
3. Sebagai admin, saya ingin mencari nama atau SKU, memfilter brand dan mencentang produk lintas halaman tanpa kehilangan pilihan.
4. Sebagai admin, saya ingin satu pilihan produk mencakup semua size dan warna, termasuk varian baru.
5. Sebagai admin, saya ingin memeriksa target di draft, simulasi, review terbit dan histori agar tidak salah memperluas promo.
6. Sebagai customer, saya ingin mengetahui barang yang memenuhi syarat dan nominal kekurangan tanpa keluar dari checkout.
7. Sebagai pengguna kode manual, saya ingin mengetahui mengapa kode yang sah tidak berlaku pada pilihan barang saya.
8. Sebagai customer lintas cabang, saya ingin pembelian barang target digabung dan kuota promo hanya terpakai sekali.
9. Sebagai customer, saya ingin melihat total baru dan menyetujui hilangnya promo sebelum membayar.
10. Sebagai tim operasional, saya ingin nilai per item dan cabang tetap sesuai transaksi asal sekalipun katalog atau promo kemudian berubah.

## Kontrak bisnis hasil grilling

### Target dan cakupan

| Mode | Barang yang memenuhi syarat |
|---|---|
| Semua produk | Semua barang terpilih dalam checkout. Pertahankan arti voucher lama. |
| Brand tertentu | Salah satu brand terpilih berdasarkan katalog terkini. Produk baru otomatis ikut. Produk yang pindah brand dievaluasi menurut brand baru. Produk tanpa brand tidak cocok. |
| Produk tertentu | Salah satu produk induk terpilih, termasuk semua varian lama dan baru. Pencarian SKU bukan pembatasan ke SKU tersebut. Perubahan brand tidak membatalkan kecocokan ID produk. |

- Tepat satu mode per promo. Tidak menggabungkan brand dan produk, tidak ada bobot ganda. Filter brand dalam pencarian produk **hanya menyaring hasil pencarian**, bukan menambah target brand.
- Berlaku pada potongan barang nominal dan persentase, untuk **Coupon publik** maupun **Manual Promo Code**. Tetap satu slot promo per Order Group. Markdown tetap lebih dahulu. Voucher ongkir tidak mendapat target atau perubahan syarat.
- Target pada promo berlaku untuk transaksi baru. Perubahan draft tidak mengubah promo live. Perubahan setelah order diterima tidak mengubah alokasi order itu.

### Hitungan yang wajib sama di seluruh alur

1. Ambil hanya item yang dipilih untuk checkout dan valid sesuai pemeriksaan existing. Tentukan produk dan brand di server. Nilai baris = harga satuan setelah Markdown × Qty. Jangan mengalikan Qty dua kali.
2. **Subtotal Target** = jumlah nilai baris yang cocok dari seluruh cabang. Tidak memasukkan item lain, ongkir, pajak atau biaya. Subtotal seluruh keranjang tetap dipakai untuk menghitung tagihan penuh, bukan untuk memenuhi syarat voucher bertarget.
3. Harus ada barang cocok. Bila subtotal target kurang dari minimum, kekurangan = minimum − subtotal target. Minimum nol bukan izin memakai voucher tanpa target cocok. Jangan membuat redemption bernilai nol.
4. Hitung satu benefit di tingkat grup: nominal dibatasi subtotal target, atau persentase dari subtotal target mengikuti pembulatan dan batas maksimum promo existing. Pertahankan kebijakan jadwal, identitas, kuota, budget dan batas per customer. Sisa nominal tidak berpindah ke barang lain atau penggunaan berikutnya.
5. Alokasikan **sekali ke baris target bernilai positif lintas semua cabang** secara proporsional dalam rupiah utuh. Pertahankan aturan sisa terbesar dan pemecah seri deterministik existing. Jumlahkan alokasi item menjadi nilai cabang. Jangan membulatkan diskon persentase per cabang terlebih dahulu. Item non-target dan cabang tanpa target mendapat Rp0 dari voucher barang.
6. Jumlah potongan item = jumlah potongan cabang = benefit grup. Tidak ada nilai bersih negatif. Seluruh item tetap dikirim ke perhitungan tagihan, PPN, ongkir, pembayaran dan dokumen provider sesuai kontrak existing. Satu redemption per grup; budget mengikuti nilai aktual, bukan plafon voucher. Pencarian, simulasi dan preview tidak mengonsumsi kuota.

### Contoh acuan untuk review dan tes

Semua angka adalah rupiah setelah Markdown kecuali disebutkan lain. Contoh tidak memasukkan ongkir dan pajak ke subtotal target.

| Kasus | Input | Hasil yang harus terlihat |
|---|---|---|
| Keranjang campur | Adidas 200.000 + Nike 300.000. Voucher Adidas 10%, minimum 400.000 | Kurang 200.000. Promo publik terlihat nonaktif, bukan diskon 50.000. |
| Lintas cabang | Jakarta: Adidas 150.000. Bandung: Adidas 250.000 + Nike 100.000. Minimum 400.000, diskon 10% | Target 400.000, diskon 40.000. Alokasi 15.000 / 25.000 / 0. Barang bersih seluruh grup 460.000. Satu penggunaan. |
| Nominal melebihi target | Voucher Adidas 100.000 tanpa minimum; Adidas 60.000 + Nike 200.000 | Diskon 60.000, Adidas bersih 0, Nike 200.000. Sisa 40.000 tidak dipakai. |
| Qty dan Markdown | Kaus target harga awal 150.000, setelah Markdown 100.000 × 2. Minimum 250.000 | Subtotal target 200.000, kurang 50.000. Bukan 300.000. |
| Plafon persentase | Diskon 20%, maksimum 30.000; target 200.000 + barang lain 100.000 | Potongan 30.000 seluruhnya ke target. |
| Sisa pembulatan | Dua baris target 100 dan 200, satu non-target 500, potongan nominal 2 | Alokasi 1 / 1 / 0. Urutan masukan berbeda tidak mengubah penerima. |
| Tidak ada target | Hanya Nike, promo Adidas tanpa minimum | Tidak tampil di daftar publik. Kode Adidas sah ditolak dengan alasan target. Tidak ada pemakaian. |
| Perubahan setelah preview | Adidas 400.000 turun menjadi 300.000, minimum 400.000 | Kurang 100.000, total dihitung ulang tanpa promo. Pembayaran menunggu keputusan customer. |

## Blueprint UX

### Admin — Diskon → Pengaturan → Target produk

Referensi: editor `apps/admin/src/app/admin/discounts/[id]/discount-settings-section.tsx` dan pola pencarian/pagination daftar `apps/admin/src/app/admin/products/page.tsx`. Pertahankan editor, tab, aksi simpan, simulasi dan terbit existing. Jangan membuat halaman promo baru.

- Untuk potongan barang, tampilkan **Target produk** setelah jenis potongan, sebelum **Minimum belanja**. Pilihan tunggal: “Semua produk”, “Brand tertentu”, “Produk tertentu”. Default voucher lama dan draft baru: Semua produk. Keterangan minimum terbatas: “Dihitung dari barang yang memenuhi syarat setelah harga coret, digabung dari semua cabang.”
- Mode brand: cari nama brand dan centang lebih dari satu. Mode produk: cari nama produk atau SKU dan saring menurut brand. Satu hasil per produk induk, tampilkan nama dan brand serta SKU yang cocok bila dicari. Teks bantu: “Semua ukuran dan warna produk ini termasuk.” Jangan menjadikan stok hari ini sebagai syarat keanggotaan promo.
- Rancangan picker: dialog dengan jumlah terpilih, daftar pilihan yang dapat ditinjau/dihapus, checkbox, pagination, **Terapkan pilihan** dan **Batal**. Perubahan kata kunci, filter atau halaman tidak menghapus centang. Batal tidak mengubah form. Terapkan mengubah draft lokal saja; simpan mengikuti alur editor. Tidak ada pilih semua hasil atau paste SKU massal.
- Pencarian dan filter di server, urutan nama lalu ID stabil, usulan 20 hasil per halaman. Cari/filter baru kembali ke halaman 1; abaikan respons lama. State picker lokal, tidak mengubah URL editor. Jangan mengganti hasil dengan filter hanya pada halaman aktif.
- Bila berganti mode atau beralih ke ongkir dengan pilihan tersimpan, minta konfirmasi sebelum membuang pilihan. Jangan diam-diam mengubah target kosong menjadi semua produk. Draft belum lengkap mengikuti kebijakan simpan existing; blokir simulasi/terbit bila target wajib belum valid.
- Review sebelum terbit memperlihatkan mode, jumlah dan nama target yang dapat diperluas, termasuk perubahan ke “Semua produk”. Histori membedakan target tiap revisi. Simulasi promo bertarget memakai varian katalog yang dapat dikenali dan harga simulasi setelah Markdown; tampilkan subtotal semua barang, subtotal target, kekurangan atau diskon. Simulasi bukan transaksi nyata.

### Store — checkout dan detail promo

Referensi: `apps/store/src/components/checkout/PromoSelectionDialog.tsx` dan `apps/store/src/app/checkout/page.tsx`. Pertahankan pilihan tunggal, ranking, pagination 10 promo, checkout pickup, delivery dan multi-cabang. Filter kelayakan target sebelum ranking dan pagination. Jangan menampilkan duplikat atau halaman kosong akibat penyaringan setelah pagination.

- Promo publik tanpa barang cocok tidak muncul. Bila ada barang cocok, tampilkan label cakupan, **Lihat target** dan kondisi minimum. Buka daftar nama brand atau produk di dalam detail, tanpa navigasi keluar atau menghilangkan pilihan. Aksi detail tetap aktif saat aksi pakai nonaktif. Daftar panjang dapat digulir dan tidak dipotong tanpa akses lanjutan.
- Kode manual tidak pernah masuk discovery publik. Hanya kode valid yang lolos pemeriksaan existing boleh menghasilkan keterangan ketidakcocokan target. Pertahankan pesan generik untuk kode tidak valid, rate limit, masking dan perlindungan log. Gagal mencoba promo pengganti tidak otomatis menghapus promo lama yang masih sah.
- Hitung ulang terhadap pilihan terkini sebelum pembayaran. Jika promo lama gugur, tampilkan alasan, kekurangan bila relevan, dan total baru tanpa diskon. Blokir bayar sampai promo valid lain dipilih atau pengguna menekan **Lanjut tanpa promo** dan server mengonfirmasi. Jangan menyamakan gangguan jaringan dengan promo gugur. Bila promo masih sah tetapi total naik, pertahankan persetujuan kenaikan total existing.

### Komponen dan state

| Elemen | Reuse dan tanggung jawab |
|---|---|
| Form dan picker admin | `packages/ui/src/components/ui/dialog.tsx`, `packages/ui/src/components/ui/checkbox.tsx`, `packages/ui/src/components/ui/input.tsx`, `packages/ui/src/components/ui/button.tsx`. Gunakan token dan feedback admin, bukan style terpisah. |
| Ringkasan dan histori | `apps/admin/src/app/admin/discounts/[id]/discount-review-dialog.tsx`, `apps/admin/src/app/admin/discounts/[id]/discount-history-list.tsx`, `apps/admin/src/app/admin/discounts/[id]/discount-simulation-panel.tsx`. |
| Promo checkout | Perluas dialog promo dan kartu promo checkout existing. Bedakan tombol detail dari tombol pakai, pertahankan fokus dan pilihan sebelumnya. |

| Kondisi | Copy dan aksi yang diusulkan |
|---|---|
| Picker awal / terisi | “Cari brand” atau “Cari nama produk atau SKU”; “3 produk dipilih” → “Tinjau pilihan”. |
| Memuat / tidak ada hasil | “Memuat pilihan...” / “Tidak ada hasil. Coba kata kunci atau filter lain.” Pilihan lama tetap ada. |
| Gagal memuat | “Pilihan gagal dimuat.” → “Coba lagi”. Jangan menghapus pilihan atau menerapkan hasil lama. |
| Target kosong / tidak tersedia | “Pilih minimal satu brand.” atau “Pilih minimal satu produk.” / “Sebagian target tidak tersedia. Periksa pilihan sebelum menerbitkan.” |
| Ganti mode | “Ganti target? Pilihan sebelumnya akan dihapus.” → “Ganti target” / “Batal”. |
| Akses / perubahan lokal | Tanpa izin edit: ringkasan hanya baca sesuai akses detail. Setelah menerapkan: “Perubahan belum disimpan.” Simpan sukses: “Draft tersimpan.” |
| Promo publik cocok / minimum kurang | “Khusus Adidas” → “Lihat target” dan “Pakai”; bila kurang: “Tambah Rp100.000 lagi untuk produk yang memenuhi syarat.” Nonaktifkan hanya aksi pakai. |
| Tidak ada promo / gagal memuat | “Tidak ada promo yang sesuai.” / “Promo gagal dimuat.” → “Coba lagi”. Input kode manual tetap sesuai aturan existing. |
| Kode sah tidak cocok | “Promo ini hanya berlaku untuk Adidas.” Untuk daftar panjang: “Promo ini hanya berlaku untuk produk tertentu.” → “Lihat target”. |
| Promo gugur / sedang diperiksa | “Promo tidak lagi berlaku.” + alasan dan total baru → “Pilih promo lain” / “Lanjut tanpa promo”. Selama “Memeriksa promo...” pembayaran nonaktif. |

Periksa 360×800, 768×1024 dan 1280×800. Di mobile, pencarian dan CTA tetap terjangkau, daftar scroll tanpa scroll horizontal halaman. Gunakan label checkbox yang membedakan produk, navigasi keyboard, fokus kembali ke pemicu, Escape setara Batal, pengumuman jumlah/hasil/error, dan alasan nonaktif yang terbaca tanpa mengandalkan warna. Bandingkan tampilan aktual dengan editor dan checkout sebelum perubahan.

## Blueprint teknis untuk review

### Data dan integritas revisi

- Satu kontrak `GoodsTarget` berupa salah satu dari `all`, `brands` dengan `brandIds`, atau `products` dengan `productIds`. Normalisasi ID unik dan urut stabil untuk review. Tolak campuran, mode asing, ID tidak sah, atau target barang pada ongkir. Tidak memakai nama, SKU, atau daftar varian sebagai kunci aturan.
- Usulan: draft versi 2 menyimpan aturan dalam konfigurasi draft. Revisi publik menyimpan aturan target immutable terpisah dari draft yang dapat diedit, misalnya kolom JSONB terstruktur pada `discount_offer_revision`. Simpan ID untuk evaluasi dan label saat terbit untuk histori. Jangan menyimpan daftar seluruh produk suatu brand. Revisi legacy yang teridentifikasi eksplisit dianggap `all`; target baru rusak, kosong atau hilang **tidak** boleh diperlakukan sebagai `all`.
- [Constraint saat ini](../../../../packages/db/src/schema/discounts.ts#L106) hanya menerima draft versi 1 dan maksimal 262.144 byte. Pertahankan batas tersebut, baca versi 1 secara kompatibel, perluas validasi versi 2 secara eksplisit. Uji round-trip editor lama, duplikasi/revisi, dan draft melebihi batas. Jangan memangkas daftar otomatis. Pastikan writer lama tidak menghapus target atau menerbitkan revisi bertarget sebagai general.
- Sertakan canonical target dalam diff, fingerprint review, histori, audit dan pemeriksaan versi/idempotensi publish. Validasi ulang referensi di server dalam transaksi publish. Target yang tidak dapat ditemukan tidak boleh memperluas jangkauan. Saat membaca checkout baru, gunakan ID produk/brand terkini; untuk order diterima, gunakan revisi dan alokasi transaksi tersimpan. Pertahankan batas snapshot dan decoder lama.
- Perubahan schema hanya di `packages/db/src/schema/`. Sinkronkan seed dan hasil generator migrasi; jangan mengedit SQL hasil generator. Persetujuan perubahan DB lokal terpisah: aplikasi baru yang membaca kolom sebelum schema tersedia bisa gagal, sementara pembaca lama dapat salah mendiskon semua barang. Urutan aman: perluas schema → semua pembaca mengenali aturan dan menolak data rusak → aktifkan penulisan/publish target. Jangan rollback ke pembaca lama selama promo terbatas aktif.

### Kontrak HTTP dan konsistensi checkout

| Permukaan | Kontrak yang diusulkan |
|---|---|
| `GET /api/admin/discounts/target-options` (baru) | `kind=brands` atau `products`, `search`, `brandId` khusus produk, `page`, `limit`. Hasil `items` berisi ID dan label seperlunya, `pagination` menghitung produk unik. Guard editor Diskon existing; tidak mengekspos harga internal, stok cabang, atau akses katalog lebih luas. Input salah 400, tanpa sesi 401, tidak berizin 403. |
| Draft, review, publish, simulasi admin existing | Perluas konfigurasi dan respons dengan target tervalidasi, ringkasan, diff dan hasil simulasi. Pertahankan optimistic concurrency dan hak publish. Jangan memperkenalkan endpoint publish alternatif. |
| `POST /api/discounts/available` | Untuk promo publik yang lolos discovery, tambahkan ringkasan target, nama target yang diizinkan, kekurangan dan alasan nonaktif. Jangan membocorkan kode manual atau katalog internal. Hitung `totalItems`, `totalPages` dan `selectedOfferUnavailable` setelah penyaringan. |
| `POST /api/checkout/preview` | Server mengevaluasi pilihan terkini dan mengembalikan pricing, alasan aman serta kebutuhan konfirmasi melalui mekanisme review existing. Ikat hasil pada revisi, item yang cocok dan nilai alokasinya. |
| `POST /api/checkout/place-order` | Validasi ulang sebelum penerimaan dan saat reservasi di transaksi yang konsisten. Tolak review basi lewat alur re-preview existing, termasuk ketika total sama tetapi penerima diskon berpindah. Retry order yang sudah diterima tetap idempoten. |

Baca barang terpilih beserta identitas katalog secara batch. Jangan menambah query per promo, item atau brand. Browser tidak menetapkan subtotal, daftar eligible atau nominal diskon. Kecocokan diikat ke identitas baris termasuk cabang, bukan hanya SKU. Pertahankan urutan baris saat memetakan alokasi ke snapshot. Terapkan mekanisme konsistensi existing agar perubahan katalog antara preview dan commit tidak mengesahkan promo basi. Validasi status promo dan kapasitas tetap di server. Log terstruktur pada route/service dengan logger module-scope, `info` saat sukses, `error` dengan konteks aman saat gagal. Jangan mencatat kode literal, request body, token atau identitas customer.

### Peta file dan titik uji

Path relatif root. Nama baru adalah usulan, bukan klaim bahwa implementasi sudah ada. Ikuti [struktur backend proyek](../../../../docs/architecture/code-organization.md): route tipis, service per operasi, query pada repository, satu evaluator domain bersama untuk mencegah perbedaan perhitungan.

| Path dan tindakan | Layer dan kontrak | Titik uji publik |
|---|---|---|
| `packages/db/src/discount-target.ts` (baru) | Domain: `resolveGoodsTarget(target: GoodsTarget, lines: readonly TargetLine[]): TargetResult` → identitas baris cocok dan subtotal target setelah Markdown. | Contoh lintas cabang, produk tanpa brand, varian baru, target kosong. |
| `packages/db/src/discount-draft.ts`, `packages/db/src/schema/discounts.ts`, `packages/db/src/seed.ts` | Data: perluas `DiscountDraftConfiguration`, `parseDiscountDraftConfiguration(input)` dan `validateDiscountDraftForPublish(configuration)`; kontrak revisi dan seed legacy/terbatas. | Parser, constraint DB, publish lalu baca revisi. |
| `packages/db/src/discount-pricing.ts`, `packages/db/src/discount-eligibility.ts` | Pricing: `evaluatePricing(input)` dan pemeriksaan minimum menggunakan basis target untuk benefit barang saja. Alokasikan ke target tanpa membuang item lain dari snapshot. | Unit nilai, cap, PPN dan regresi semua produk/ongkir. |
| `apps/admin/src/app/api/admin/discounts/target-options/route.ts` (baru) | Route `GET(request)` → guard, validasi, log dan respons picker. | HTTP izin dan input. |
| `apps/admin/src/features/discounts/list-discount-targets-service.ts`, `apps/admin/src/features/discounts/discount-targets-repository.ts` (baru) | Service `listDiscountTargets(input: TargetQuery): Promise<TargetPage>`; repository `readTargetPage(query)` dan `resolveTargetIds(selection)` untuk pencarian, label dan validasi batch. | DB hasil unik, nama/SKU, filter, pagination stabil. |
| `apps/admin/src/features/discounts/discount-editor-contracts.ts`, `apps/admin/src/features/discounts/discount-configuration-repository.ts`, `apps/admin/src/features/discounts/save-discount-configuration-service.ts` | Kontrak editor dan penyimpanan: DTO target kanonis, simpan draft tanpa mengubah revisi live. | Buka ulang draft, konflik versi dan data legacy. |
| `apps/admin/src/features/discounts/review-discount-configuration-service.ts`, `apps/admin/src/features/discounts/publish-discount-configuration-service.ts`, `apps/admin/src/features/discounts/simulate-discount-configuration-service.ts` | Service: perluas review dan `publishDiscountConfiguration(input, actorUserId)`; simulasi memakai identitas katalog tepercaya dan evaluator yang sama. | Fingerprint berubah, konflik publish, hasil simulasi. |
| `apps/admin/src/app/admin/discounts/[id]/discount-editor-client.tsx`, `apps/admin/src/app/admin/discounts/[id]/discount-editor-state.ts`, `apps/admin/src/app/admin/discounts/[id]/discount-settings-section.tsx`, `apps/admin/src/app/admin/discounts/[id]/discount-target-picker.tsx` (terakhir baru) | UI: `DiscountTargetPicker({ value, onApply, onCancel })`, state sementara dan dirty form. Komponen review, histori dan simulasi pada peta UX ikut diperbarui. | Playwright editor → simpan → buka ulang → publish. |
| `apps/store/src/features/discounts/discount-target-repository.ts` (baru), `apps/store/src/lib/discount-availability.ts`, `apps/store/src/lib/discount-selection.ts` | Repository `readTargetLineFacts(db, lineKeys)`; `readAvailablePromoCandidates`, `evaluateSelectedPublicOffer` dan `evaluateSelectedManualCode` memakai fakta target server yang sama. | Public/manual, keranjang campur, tanpa kecocokan. |
| `apps/store/src/features/discounts/available-promos-service.ts`, `apps/store/src/features/discounts/promo-picker-contract.ts`, `apps/store/src/features/discounts/promo-ranking.ts` | Discovery: `readAvailablePromoPage(input)` dan `rankAvailablePromos(input)` menghitung manfaat aktual dari item target sebelum paging. | Ranking, minimum, halaman kedua, pilihan lama. |
| `apps/store/src/lib/multi-branch-pricing.ts`, `apps/store/src/lib/offer-pricing.ts` | Pricing: `calculateMultiBranchPricing(input)` dan `applyOfferBenefitToPricing` memisahkan basis diskon dari subtotal tagihan. | Kesetaraan satu/multi-cabang, pembulatan, baris nol. |
| `apps/store/src/app/api/checkout/preview/route.ts`, `apps/store/src/features/checkout/preview-target-promo-service.ts` (baru), `apps/store/src/lib/checkout-review.ts` | Route mendelegasikan evaluasi untuk satu dan banyak cabang ke `previewTargetPromo(input): Promise<PromoReviewResult>`; ikat konteks review ke alokasi. | Preview HTTP, invalidasi dan review basi. |
| `apps/store/src/features/checkout/place-checkout-service.ts`, `apps/store/src/features/checkout/place-order-promo.ts`, `apps/store/src/lib/discount-reservation.ts` | Checkout: `evaluatePromoSelection(input)` dan reservasi memeriksa ulang target, minimum, total dan alokasi grup sebelum commit. Periksa jalur legacy yang masih dapat dipanggil. | Place-order nyata di DB uji; replay, pergantian brand, satu redemption. |
| `apps/store/src/components/checkout/PromoSelectionDialog.tsx`, `apps/store/src/app/checkout/page.tsx` | UI: tampilkan target dan kekurangan, pertahankan pilihan serta proses konfirmasi ketika promo gugur. | Browser keyboard, mobile dan review pembayaran. |

## Kriteria penerimaan dan pengujian

Keluaran yang diuji adalah perilaku melalui editor, respons publik, rincian pembayaran dan transaksi tersimpan. Gunakan nilai acuan di atas, bukan hasil hitung fungsi yang diuji. Mock UI saja bukan bukti jumlah alokasi, otorisasi atau pemakaian kuota.

| ID | Perilaku yang harus terbukti | Bukti yang diperlukan |
|---|---|---|
| AC1 | Admin memilih tepat satu mode, dapat mencentang beberapa brand atau produk, dan tidak dapat menerbitkan daftar kosong/campuran. Tanpa izin tidak bisa mengubah target. | Browser dan HTTP langsung. |
| AC2 | Cari nama/SKU, filter brand, pagination, kembali ke halaman sebelumnya, batal dan retry tidak menggandakan produk atau menghilangkan pilihan. SKU memilih semua varian. | Browser admin dan fixture DB multi-SKU. |
| AC3 | Simpan dan buka ulang, simulasi, review, publish dan histori konsisten. Revisi lama tidak berubah. Review basi tidak dapat diterbitkan. | Integrasi admin dan DB. |
| AC4 | Produk dan varian baru, brand berubah, brand kosong dan ID produk tetap menghasilkan kecocokan sesuai mode. Order diterima tidak berubah. | Fixture katalog sebelum/sesudah perubahan. |
| AC5 | Minimum dan potongan hanya menghitung barang target setelah Markdown × Qty; nominal, persentase, plafon dan sisa rupiah sesuai contoh. | Unit dan output preview dibandingkan dengan angka acuan. |
| AC6 | Lintas cabang menghasilkan 15.000 / 25.000 / 0; cabang tanpa target tidak menerima potongan. Jumlah item, cabang, grup, nilai provider dan budget konsisten. | Integrasi preview → place-order → baca snapshot/alokasi DB. |
| AC7 | Promo publik tanpa kecocokan tersembunyi sebelum ranking/pagination; minimum kurang nonaktif, selisih tepat, daftar target terbaca tanpa meninggalkan checkout. | HTTP dan browser dengan >10 promo. |
| AC8 | Kode manual valid tunduk pada aturan target yang sama; penolakan aman, tidak bocor di daftar publik/log, tidak menggugurkan promo valid sebelumnya. | API dan browser positif/negatif. |
| AC9 | Setelah perubahan keranjang atau katalog, promo gugur menahan pembayaran hingga pilihan baru atau konfirmasi. Review basi ditolak walau nominal sama. | Browser dan request place-order langsung. |
| AC10 | Preview/simulasi tidak memakan kuota. Retry dan konkurensi tidak membuat dua redemption atau melampaui kapasitas. | DB uji dengan retry dan batas kuota satu. |
| AC11 | Voucher lama, semua produk, ongkir, pickup/delivery, Markdown, satu slot promo dan transaksi lama tetap kompatibel. Target rusak tidak meluas otomatis. | Regresi unit, DB dan checkout. |
| AC12 | Editor dan checkout konsisten dengan halaman acuan untuk loading, gagal, empty, tanpa izin, keyboard, fokus dan tiga viewport. | Playwright dan review UI aktual. |

### Urutan implementasi setelah persetujuan

1. Alur utuh minimum: admin menerbitkan voucher publik satu brand → customer checkout satu cabang dengan dua brand → hanya target mendapat potongan dan order tersimpan benar. Sertakan kompatibilitas data lama, otorisasi dan isolasi dari ongkir sejak awal.
2. Perluas alur ke multi-pilih produk/brand, semua varian, perubahan katalog, histori, simulasi, dan kode manual. Verifikasi hasil ranking dan detail promo.
3. Verifikasi end-to-end lintas cabang, invalidasi, pembulatan, retry dan aksesibilitas. Tidak mengaktifkan publish terbatas untuk pengguna riil sebelum seluruh jalur checkout mendukungnya.

**Titik uji dan gate:** TDD RED → GREEN di seam publik. Kandidat tes fokus: `packages/db/src/discount-draft.test.ts`, `packages/db/src/discount-pricing.test.ts`, `packages/db/src/discount-target.test.ts` (baru), `apps/admin/src/features/discounts/discount-configuration.db.test.ts`, `apps/store/src/lib/multi-branch-pricing.test.ts`, `apps/store/src/features/discounts/promo-ranking.test.ts`, `apps/store/src/lib/checkout-review.test.ts` dan `apps/store/src/features/checkout/target-promo.db.test.ts` (baru). Jalankan tes DB pada DB uji terisolasi, tanpa mengubah DB pengguna. Gunakan `npm run verify:unit:slice --` diikuti path eksplisit yang relevan, serta `npm run verify:types:admin` dan `npm run verify:types:store` sesuai dampak.

Pada gate akhir: `npm run test:unit`, integrasi DB, review tampilan aktual dan `npm run verify:batch:e2e -- e2e/admin/discounts-admin-mock.spec.ts e2e/store/discounts-coupon-mock.spec.ts e2e/store/multi-branch-checkout-mock.spec.ts`. Perluas spec tersebut dan periksa discovery `playwright.mock.config.ts`. Tambahkan alur non-mock `e2e/store/target-voucher.spec.ts` dengan fixture admin/store terisolasi untuk membuktikan hasil publish sampai order. `npm run test:e2e` memerlukan izin terpisah. Rekam AC → bukti per baris, termasuk batas pengujian yang belum terpenuhi.

## Batas scope dan pemeriksaan tersisa

**Di luar scope:** campuran brand + produk, pengecualian produk dalam brand, target SKU/size/warna/kategori/cabang, impor massal SKU, targeting ongkir, katalog baru dari checkout, stacking promo, perubahan rumus pajak, refund, penghitungan ulang transaksi lama dan perubahan Fase 5.

**Pemeriksaan teknis sebelum coding:**

- Pastikan desain penyimpanan cocok dengan constraint revisi, proses publish, pembaca lama, payload audit dan batas snapshot. Cek kebutuhan penyesuaian `packages/db/src/backfill-discount-drafts.ts` tanpa menjalankan backfill otomatis.
- Periksa pencarian katalog dan izin akses minimum picker, ketersediaan label target yang aman untuk customer serta ukuran daftar pada volume nyata. Jika perlu batas jumlah baru atau perubahan permission, minta keputusan terlebih dahulu.
- [Simulasi sekarang](../../../../apps/admin/src/features/discounts/simulate-discount-configuration-service.ts#L105) menerima harga dan ID varian masukan. Pastikan promo terbatas memakai varian yang dapat dicocokkan ke katalog, bukan ID contoh. Jangan mengubah arti simulasi promo umum secara diam-diam.
- Audit semua jalur yang masih aktif, termasuk `apps/store/src/features/checkout/place-order-legacy-service.ts`, validasi snapshot, alokasi nol dan konsistensi transaksi. Bila asumsi teknis tidak terpenuhi dan mengubah UX atau aturan bisnis, hentikan bagian itu untuk review.
- Tahap ini hanya dokumen, tanpa penggunaan API eksternal. Sebelum implementasi muat skill terkait, verifikasi API paket lewat Context7 dan catat checkpoint per slice. Jangan menjalankan schema sync, deployment atau perubahan remote tanpa persetujuan terpisah.

## Checklist penutupan

- [ ] AC1–AC12 memiliki bukti terverifikasi termasuk UI aktual dan integrasi checkout.
- [ ] Perbarui `docs/features/discount-administration.md`, `docs/features/discount-redemption.md`, `docs/api-reference.md`, `docs/README.md` dan dokumentasi deployment jika relevan.
- [ ] Simpan spec dan bukti verifikasi; perbarui `../../index.md` dengan tanggal serta hasil akhir.
