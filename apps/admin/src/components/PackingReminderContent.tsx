import type { PackingReminderItem } from "@/features/packing-reminders/personal-reminder-feed-repository";

// =========================================================
// Konten pesan pengingat pengemasan (Fase 7 #6, scope C)
// =========================================================
// Satu sumber copy untuk lonceng dan halaman riwayat Notifikasi: judul,
// jumlah Branch Order saat pemeriksaan (tetap — AC9), cakupan, dan waktu
// pemeriksaan WIB. Tujuan daftar (PACKING_REMINDER_LIST_URL dari modul
// packing-window) dipasang oleh permukaan pemanggil, bukan komponen ini,
// sehingga aksi "Lihat pesanan" mengikuti pola aksi tiap permukaan.

/** Zona waktu tampilan pesan pengingat — WIB sesuai spec. */
const WIB_TIME_ZONE = "Asia/Jakarta";

/**
 * Format waktu pemeriksaan pesan pengingat: "14 Des 2026, 08.00 WIB".
 * Selalu WIB eksplisit, tidak bergantung timezone host/browser.
 */
export function formatPackingCheckedAt(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: WIB_TIME_ZONE,
  });
  const time = date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: WIB_TIME_ZONE,
  });
  return `${day}, ${time} WIB`;
}

/** Judul pesan pengingat pengemasan. */
export function packingReminderTitle(): string {
  return "Pengingat pengemasan";
}

/** Isi pesan: jumlah Branch Order saat pemeriksaan, bukan jumlah daftar terkini. */
export function packingReminderMessage(count: number): string {
  return `Ada ${count} pesanan delivery yang belum dikemas.`;
}

interface PackingReminderContentProps {
  item: PackingReminderItem;
  /**
   * Tampilkan jam pemeriksaan inline (lonceng). Halaman riwayat sudah
   * menampilkan jam pada kolom Waktu sehingga tidak mengulanginya di sini
   * (satu informasi dijelaskan satu kali).
   */
  showCheckedAt?: boolean;
  /**
   * Batasi isi pesan dua baris (default, dipakai lonceng). Halaman riwayat
   * memilih `false` agar pesan pengingat selalu utuh — copy lengkap yang
   * wrap mengikuti lebar kolom, bukan terpotong "..." pada lebar sempit
   * (AC11).
   */
  clampMessage?: boolean;
}

export function PackingReminderContent({
  item,
  showCheckedAt = true,
  clampMessage = true,
}: PackingReminderContentProps) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium">{packingReminderTitle()}</p>
      <p
        className={
          clampMessage
            ? "mt-0.5 line-clamp-2 text-xs text-muted-foreground"
            : "mt-0.5 text-xs text-muted-foreground"
        }
      >
        {packingReminderMessage(item.count)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {`Cakupan: ${item.scopeLabel}`}
        {showCheckedAt
          ? ` · Diperiksa ${formatPackingCheckedAt(item.checkedAt)}`
          : ""}
      </p>
    </div>
  );
}
