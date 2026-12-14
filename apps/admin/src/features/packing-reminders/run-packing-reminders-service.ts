import { db } from "@/db";
import { createModuleLogger } from "@/lib/logger";
import { getPackingWindow } from "./packing-window";
import { countPackingOrdersByBranch } from "@/features/orders/count-packing-orders-repository";
import {
  claimDailyRun,
  countPendingRecipients,
  listPackingReminderCandidates,
  markRunCompleted,
  saveRecipientResults,
  type PackingRemindersDatabase,
  type RecipientResult,
} from "./packing-reminders-repository";

// =========================================================
// Service operasi `runPackingReminders` — satu operasi: pemeriksaan
// pengemasan harian (Fase 7 #6, scope B, AC1–AC6).
// =========================================================
// Urutan dan keputusan (maintainable-code: service tidak menulis SQL):
// 1. Jendela WIB dari satu waktu acuan (`getPackingWindow(now)`): sebelum
//    08.00 WIB tidak ada pekerjaan (AC1), tanpa bergantung pada browser.
// 2. Klaim harian atomik + daftar penerima BEKU (kunci unik day_key). Hari
//    yang sudah lengkap menjadi no-op TANPA memindai ulang order.
// 3. Satu transaksi repeatable read per batch: re-check pergantian tanggal
//    SEBELUM commit (pekerjaan hari lama dihentikan, tanpa susulan lintas
//    hari), satu agregat bersama `countPackingOrdersByBranch` (AC3), recheck
//    hak tiap penerima dari Current Policy (AC6), lalu simpan hasil
//    bersyarat per penerima (AC4/AC5 — retry parsial dan dua worker aman).
// 4. Hasil nol tetap disimpan sebagai pemeriksaan yang tuntas — keputusan
//    menampilkannya milik feed, bukan job.
//
// Unexpected failure TIDAK ditangkap di sini: route cron adalah pemilik log
// error dan memetakan 5xx (maintainable-code §6.2). Retry pemicu berikutnya
// hanya memproses penerima yang belum tuntas.

const log = createModuleLogger("packing-reminders-run");

/** Batas penerima per pemicu (pemicu tiap menit melanjutkan sisa batch). */
const DEFAULT_BATCH_LIMIT = 200;

export type PackingRemindersRunKind =
  | "not_due" // sebelum 08.00 WIB — tidak ada pekerjaan
  | "no_op" // hari sudah lengkap / tanpa kandidat — tanpa scan ulang order
  | "processed" // batch tuntas dan hari lengkap
  | "partial" // ada penerima tersisa untuk pemicu berikutnya
  | "day_changed"; // tanggal WIB berganti sebelum commit — dihentikan

export interface PackingRemindersRunSummary {
  kind: PackingRemindersRunKind;
  /** Hari kalender WIB yang dievaluasi ("YYYY-MM-DD"). */
  dayKey: string;
  /** Total penerima beku hari tersebut. */
  recipientsTotal: number;
  /** Hasil yang dimenangkan pass ini (nol + positif + dilewati). */
  processed: number;
  positive: number;
  zero: number;
  skipped: number;
  /** Penerima yang masih pending setelah pass ini. */
  remaining: number;
  /** True bila seluruh penerima hari tersebut sudah tuntas. */
  completed: boolean;
  /** Waktu pemeriksaan aktual pass ini (ISO), null bila tidak ada pass. */
  checkedAt: string | null;
  durationMs: number;
}

export interface RunPackingRemindersOptions {
  /** Koneksi DB (default instance app; test mengirim DB disposable). */
  database?: PackingRemindersDatabase;
  /**
   * Jam untuk re-check pergantian tanggal sebelum commit. Default waktu
   * server riil; test mengirim jam terkontrol agar deterministik.
   */
  clock?: () => Date;
  /** Batas penerima per pass (default 200). */
  limit?: number;
}

/** Abort terkendali: tanggal WIB berganti sebelum commit batch. */
class PackingDayChangedError extends Error {
  constructor(dayKey: string) {
    super(`packing reminders day ${dayKey} rolled over before commit`);
    this.name = "PackingDayChangedError";
  }
}

function emptySummary(
  kind: PackingRemindersRunKind,
  dayKey: string,
  durationMs: number
): PackingRemindersRunSummary {
  return {
    kind,
    dayKey,
    recipientsTotal: 0,
    processed: 0,
    positive: 0,
    zero: 0,
    skipped: 0,
    remaining: 0,
    completed: false,
    checkedAt: null,
    durationMs,
  };
}

function sumCounts(counts: Map<string, number>): number {
  let total = 0;
  for (const value of counts.values()) total += value;
  return total;
}

export async function runPackingReminders(
  now: Date,
  options: RunPackingRemindersOptions = {}
): Promise<PackingRemindersRunSummary> {
  const startedAtMs = Date.now();
  const database = options.database ?? db;
  const clock = options.clock ?? (() => new Date());
  const limit = options.limit ?? DEFAULT_BATCH_LIMIT;
  const window = getPackingWindow(now);

  if (!window.runDue) {
    log.info(
      `pengingat pengemasan ${window.dayKey}: jendela 08.00 WIB belum terbuka, tidak ada pekerjaan`
    );
    return emptySummary("not_due", window.dayKey, Date.now() - startedAtMs);
  }

  const claim = await claimDailyRun(database, {
    dayKey: window.dayKey,
    windowBefore: window.before,
    now,
  });

  if (claim.pending.length === 0) {
    log.info(
      `pengingat pengemasan ${window.dayKey}: sudah lengkap tanpa penerima tertunda, pemicu no-op`
    );
    return {
      ...emptySummary("no_op", window.dayKey, Date.now() - startedAtMs),
      recipientsTotal: claim.recipientsTotal,
      completed: claim.run.completedAt !== null,
    };
  }

  const batch = claim.pending.slice(0, limit);

  try {
    const pass = await database.transaction(
      async (tx) => {
        // Satu instant clock untuk re-check tanggal dan waktu pemeriksaan
        // aktual pass ini (spec: kondisi dan jam aktual saat pemulihan).
        const recheckedAt = clock();
        if (getPackingWindow(recheckedAt).dayKey !== window.dayKey) {
          throw new PackingDayChangedError(window.dayKey);
        }

        // Satu agregat bersama untuk seluruh penerima pass ini (AC3).
        const counts = await countPackingOrdersByBranch(tx, window.before);

        // Recheck hak tiap penerima sebelum menyimpan (AC6); kandidat yang
        // hilang dari Current Policy menjadi skipped, bukan gagal.
        const candidates = await listPackingReminderCandidates(tx);
        const scopeByAdmin = new Map(
          candidates.map((candidate) => [candidate.adminId, candidate.scope])
        );

        const results: RecipientResult[] = batch.map((recipient) => {
          const scope = scopeByAdmin.get(recipient.adminId) ?? null;
          if (!scope) {
            return {
              recipientId: recipient.id,
              adminId: recipient.adminId,
              outcome: { kind: "skipped" },
            };
          }
          const count =
            scope.mode === "all"
              ? sumCounts(counts)
              : counts.get(scope.branchId) ?? 0;
          return {
            recipientId: recipient.id,
            adminId: recipient.adminId,
            outcome: { kind: "done", scope, count },
          };
        });

        const won = await saveRecipientResults(tx, {
          dayKey: window.dayKey,
          checkedAt: recheckedAt,
          results,
        });
        const remaining = await countPendingRecipients(tx, window.dayKey);
        if (remaining === 0) {
          await markRunCompleted(tx, window.dayKey, recheckedAt);
        }

        // Periksa clock SEKALI LAGI setelah seluruh writes, sebelum transaksi
        // kembali. Batch yang menyeberang tengah malam WIB di tengah jalan
        // di-rollback penuh - tidak pernah ada hasil yang ter-commit untuk
        // hari kalender yang sudah lewat (tanpa susulan lintas hari).
        const commitBoundary = clock();
        if (getPackingWindow(commitBoundary).dayKey !== window.dayKey) {
          throw new PackingDayChangedError(window.dayKey);
        }

        let positive = 0;
        let zero = 0;
        let skipped = 0;
        for (const result of won) {
          if (result.outcome.kind === "skipped") skipped += 1;
          else if (result.outcome.count > 0) positive += 1;
          else zero += 1;
        }
        return { won, remaining, positive, zero, skipped, checkedAt: recheckedAt };
      },
      { isolationLevel: "repeatable read" }
    );

    const completed = pass.remaining === 0;
    const summary: PackingRemindersRunSummary = {
      kind: completed ? "processed" : "partial",
      dayKey: window.dayKey,
      recipientsTotal: claim.recipientsTotal,
      processed: pass.won.length,
      positive: pass.positive,
      zero: pass.zero,
      skipped: pass.skipped,
      remaining: pass.remaining,
      completed,
      checkedAt: pass.checkedAt.toISOString(),
      durationMs: Date.now() - startedAtMs,
    };
    log.info(
      `pengingat pengemasan ${window.dayKey} selesai: penerima ${summary.recipientsTotal}, diproses ${summary.processed}, positif ${summary.positive}, nol ${summary.zero}, dilewati ${summary.skipped}, sisa ${summary.remaining}, durasi ${summary.durationMs}ms`
    );
    return summary;
  } catch (error) {
    if (error instanceof PackingDayChangedError) {
      // Expected outcome (AC5): hentikan pekerjaan hari lama, tanpa susulan
      // lintas hari — hari baru diklaim pemicu berikutnya pada waktunya.
      log.warn(
        `pengingat pengemasan ${window.dayKey}: tanggal WIB berganti sebelum commit, pekerjaan hari lama dihentikan`
      );
      return {
        ...emptySummary("day_changed", window.dayKey, Date.now() - startedAtMs),
        recipientsTotal: claim.recipientsTotal,
      };
    }
    throw error;
  }
}
