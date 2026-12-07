# Fase 3 — Penyederhanaan Onboarding Customer (#6)

> **Status:** Skipped / Ditutup tanpa perubahan kode (2026-12-07 — asumsi user sebelumnya bahwa Google OAuth otomatis mengirim `birthDate` tidak berlaku karena butuh *Sensitive Scope* + approval Google dan datanya tidak selalu tersedia; form `/onboarding` dipertahankan).
> **Tingkat kesulitan:** Rendah (perubahan kode ringan, tetapi butuh keputusan bisnis/client terlebih dahulu).
> **Sumber triage asal:** [feedback-triage-2026-12-07.md](../../research/feedback-triage-2026-12-07.md).

## Cakupan Fase 3

### Poin #6 — Onboarding langsung menanyakan umur / tanggal lahir (`birthDate`)
- **Masukan user:** `pas login keknya gaperlu lngsng tny umur brp deh ? kan link ke google anggepan udah pakai age di google ?`
- **Temuan codebase:**
  - `apps/store/src/app/onboarding/actions.ts:13-28` dan `apps/store/src/components/onboarding/identity-form.tsx:91-111` mewajibkan `birthDate` (usia minimal 13 tahun) bersama `phone` dan `gender`.
  - Kolom `clients.birth_date` (`packages/db/src/schema/auth.ts:18`) sudah nullable dan hanya dibaca untuk tampilan daftar/detail customer di `apps/admin/src/app/admin/customers/`. Tidak ada fitur promo/checkout/validasi lain yang bergantung pada `birthDate`.
  - Konfigurasi Google OAuth default (`apps/store/src/lib/auth.ts:129-134`) tidak mengembalikan tanggal lahir; mengambilnya dari Google People API memerlukan *Sensitive Scope* (`user.birthday.read`) yang tidak disarankan karena proses review Google OAuth dan data tidak selalu tersedia.
- **Open items (menunggu konfirmasi client):**
  1. Apakah `birthDate` dihapus total dari `/onboarding` (cukup `phone` dan `gender`) atau dijadikan opsional?
  2. Apakah `birthDate` tetap perlu disediakan sebagai field opsional di halaman profil akun (`/account`) untuk kebutuhan mendatang (mis. promo ulang tahun)?
