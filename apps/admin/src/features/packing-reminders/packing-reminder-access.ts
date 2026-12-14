import { authorize, type Policy } from "@marketplace/db/src/rbac/policy";

// =========================================================
// Akses pengingat pengemasan (Fase 7 #6, scope B) — irisan RBAC murni
// =========================================================
// Satu-satunya kebijakan penerima pengingat: admin aktif mendapat ringkasan
// pribadi bila ia memiliki KEDUA grant `orders:view` dan `notifications:view`
// (spec: "irisan orders:view dan notifications:view, berdasarkan cakupan
// server"). Modul ini murni — dipakai job harian untuk membentuk daftar
// penerima, dan (worker feed berikutnya) untuk memvalidasi ulang hak saat
// list/badge/poll/catch-up, sehingga kedua sisi tidak pernah berbeda pola.
//
// Cakupan hasil = irisan (yang menyempit menang):
// - kedua grant all_branches → { mode: "all" } (HQ/System Owner: satu angka
//   gabungan lintas cabang);
// - salah satu own_branch → { mode: "own", branchId } dengan Home Branch yang
//   dipin server — dua-duanya memakai Home Branch user yang sama, jadi tidak
//   ada konflik pin;
// - Home Branch hilang pada scope own → null (fail closed, tidak pernah
//   melebar ke all);
// - salah satu grant hilang, user nonaktif, atau role terarsip → null.
//
// System Owner mengikuti bypass kode `authorize` (tanpa baris grant) dan
// mendapat cakupan default cabang → semua cabang.
//
// "Tidak mensyaratkan hak mengemas" — hanya view; orders:edit tidak diperiksa.

/** Cakupan asal pengingat yang disimpan bersama hasil pemeriksaan. */
export type PackingScope = { mode: "all" } | { mode: "own"; branchId: string };

/**
 * Nilai `kind` baris hasil pengingat pengemasan — bagian kunci unik
 * (jenis, tanggalWib, adminId) dan label tipe feed yang dipakai worker feed.
 */
export const PACKING_REMINDER_KIND = "packing";

/**
 * Resolusi akses penerima pengingat pengemasan dari Current Policy murni.
 * Mengembalikan null bila admin tidak berhak menerima pengingat sama sekali.
 */
export function resolvePackingAccess(policy: Policy): PackingScope | null {
  const orders = authorize(policy, "orders", "view");
  if (!orders.allowed) return null;

  const notifications = authorize(policy, "notifications", "view");
  if (!notifications.allowed) return null;

  // Kedua modul adalah branch module: scope hasil hanya "own_branch" atau
  // "all_branches". Irisan: satu sisi own sudah membatasi kedua sisi.
  if (orders.scope === "own_branch" || notifications.scope === "own_branch") {
    // Kedua pin own_branch berasal dari Home Branch server yang sama; ambil
    // pin mana pun yang tersedia dan gagal tertutup bila keduanya hilang.
    const branchId = orders.homeBranchId ?? notifications.homeBranchId;
    if (!branchId) return null;
    return { mode: "own", branchId };
  }

  return { mode: "all" };
}
