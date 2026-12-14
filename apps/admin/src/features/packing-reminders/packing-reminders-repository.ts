import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  db as appDb,
  packingReminderRuns,
  packingReminderRecipients,
  adminRoles,
  adminRoleGrants,
  users,
} from "@/db";
import type { Grant, Policy } from "@marketplace/db/src/rbac/policy";
import {
  PACKING_REMINDER_KIND,
  resolvePackingAccess,
  type PackingScope,
} from "./packing-reminder-access";

// =========================================================
// Repository hasil pengingat pengemasan (Fase 7 #6, scope B)
// =========================================================
// Persistence terfokus untuk job harian: klaim harian idempoten, daftar
// penerima beku, dan penyimpanan hasil bersyarat. Kontrak utama:
// - `claimDailyRun`: SATU transaksi — insert run (kunci unik day_key,
//   onConflictDoNothing) + insert baris penerima pending. Dua worker tidak
//   pernah membentuk daftar berbeda untuk hari yang sama; yang kalah klaim
//   membaca keadaan yang sudah ada.
// - `saveRecipientResults`: update BERSYARAT `status = 'pending'` sehingga
//   retry / worker kedua tidak pernah me-reset is_read/deleted_at ataupun
//   menimpa angka lama (kunci unik kind + day_key + admin_id).
// - `listPackingReminderCandidates`: enumerasi admin aktif + resolusi irisan
//   orders:view × notifications:view dari Current Policy DB (termasuk
//   System Owner). Dipakai saat klaim (membekukan daftar) dan saat penyimpanan
//   (recheck hak sebelum hasil disimpan).
//
// Repository tidak membuka jendela waktu dan tidak membuat keputusan jadwal;
// pemilik urutan, batas transaksi, dan logging adalah service job.

export type PackingRemindersDatabase = typeof appDb;
export type PackingRemindersTx = Parameters<
  Parameters<PackingRemindersDatabase["transaction"]>[0]
>[0];

export type PackingReminderRunRow = typeof packingReminderRuns.$inferSelect;
export type PackingReminderRecipientRow = typeof packingReminderRecipients.$inferSelect;

/** Admin aktif yang berhak menerima pengingat + cakupan servernya. */
export interface PackingReminderCandidate {
  adminId: string;
  scope: PackingScope;
}

/**
 * Enumerasi kandidat penerima dari Current Policy di DB: admin aktif dengan
 * role non-arsip, dihitung melalui `resolvePackingAccess` (irisan
 * orders:view × notifications:view; System Owner via bypass kode).
 * Dua query batch — tidak ada query per admin, tanpa PII (id saja).
 */
export async function listPackingReminderCandidates(
  tx: PackingRemindersTx
): Promise<PackingReminderCandidate[]> {
  const userRows = await tx
    .select({
      id: users.id,
      homeBranchId: users.branchId,
      roleId: adminRoles.id,
      roleKey: adminRoles.key,
      roleIsSystem: adminRoles.isSystem,
      roleArchivedAt: adminRoles.archivedAt,
    })
    .from(users)
    .innerJoin(adminRoles, eq(users.roleId, adminRoles.id))
    .where(eq(users.isActive, true));

  const roleIds = Array.from(new Set(userRows.map((row) => row.roleId)));
  const grantRows = roleIds.length
    ? await tx
        .select({
          roleId: adminRoleGrants.roleId,
          module: adminRoleGrants.module,
          action: adminRoleGrants.action,
          scope: adminRoleGrants.scope,
        })
        .from(adminRoleGrants)
        .where(inArray(adminRoleGrants.roleId, roleIds))
    : [];

  const grantsByRole = new Map<string, Grant[]>();
  for (const grant of grantRows) {
    const list = grantsByRole.get(grant.roleId) ?? [];
    list.push({
      module: grant.module as Grant["module"],
      action: grant.action as Grant["action"],
      scope: (grant.scope ?? "global") as Grant["scope"],
    });
    grantsByRole.set(grant.roleId, list);
  }

  const candidates: PackingReminderCandidate[] = [];
  for (const row of userRows) {
    const policy: Policy = {
      user: { isActive: true, homeBranchId: row.homeBranchId },
      role: {
        key: row.roleKey ?? "",
        isSystem: row.roleIsSystem,
        archived: row.roleArchivedAt !== null,
        grants: grantsByRole.get(row.roleId) ?? [],
      },
    };
    const scope = resolvePackingAccess(policy);
    if (scope) candidates.push({ adminId: row.id, scope });
  }
  return candidates;
}

export interface ClaimDailyRunInput {
  dayKey: string;
  /** Batas eksklusif orders.createdAt yang dibekukan (dari getPackingWindow). */
  windowBefore: Date;
  now: Date;
}

export interface ClaimDailyRunResult {
  /** True bila pemanggil yang membuat run hari ini (pemilik daftar beku). */
  claimed: boolean;
  run: PackingReminderRunRow;
  /** Penerima status pending, urut adminId stabil (hindari deadlock antar worker). */
  pending: PackingReminderRecipientRow[];
  recipientsTotal: number;
}

/**
 * Klaim pemeriksaan harian: atomik membentuk run + daftar penerima beku.
 * Konflik (hari sudah diklaim) tidak error — pemanggil melanjutkan sisa
 * pekerjaan penerima yang belum tuntas. Hari tanpa kandidat langsung
 * `completedAt` (pemeriksaan sukses, bukan kegagalan).
 */
export async function claimDailyRun(
  database: PackingRemindersDatabase,
  input: ClaimDailyRunInput
): Promise<ClaimDailyRunResult> {
  return database.transaction(async (tx) => {
    const inserted = await tx
      .insert(packingReminderRuns)
      .values({
        id: `packing-reminder:${input.dayKey}`,
        dayKey: input.dayKey,
        windowBefore: input.windowBefore,
        claimedAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoNothing({ target: packingReminderRuns.dayKey })
      .returning({ id: packingReminderRuns.id });
    const claimed = inserted.length > 0;

    if (claimed) {
      // Daftar penerima dibekukan bersama klaim dalam transaksi yang sama:
      // crash sebelum commit tidak meninggalkan daftar setengah terbentuk.
      const candidates = await listPackingReminderCandidates(tx);
      if (candidates.length > 0) {
        await tx
          .insert(packingReminderRecipients)
          .values(
            candidates.map((candidate) => ({
              id: `packing-reminder:${input.dayKey}:${candidate.adminId}`,
              kind: PACKING_REMINDER_KIND,
              dayKey: input.dayKey,
              adminId: candidate.adminId,
              scopeMode: candidate.scope.mode,
              scopeBranchId:
                candidate.scope.mode === "own" ? candidate.scope.branchId : null,
              status: "pending",
              createdAt: input.now,
              updatedAt: input.now,
            }))
          )
          .onConflictDoNothing({
            target: [
              packingReminderRecipients.kind,
              packingReminderRecipients.dayKey,
              packingReminderRecipients.adminId,
            ],
          });
      }
    }

    const runRows = await tx
      .select()
      .from(packingReminderRuns)
      .where(eq(packingReminderRuns.dayKey, input.dayKey))
      .limit(1);
    const run = runRows[0];

    const pending = await tx
      .select()
      .from(packingReminderRecipients)
      .where(
        and(
          eq(packingReminderRecipients.dayKey, input.dayKey),
          eq(packingReminderRecipients.status, "pending")
        )
      )
      .orderBy(asc(packingReminderRecipients.adminId));

    const totalRows = await tx
      .select({ value: sql<number>`count(*)` })
      .from(packingReminderRecipients)
      .where(eq(packingReminderRecipients.dayKey, input.dayKey));
    const recipientsTotal = Number(totalRows[0]?.value ?? 0);

    let completedAt = run.completedAt;
    if (pending.length === 0 && completedAt === null) {
      await tx
        .update(packingReminderRuns)
        .set({ completedAt: input.now, updatedAt: input.now })
        .where(
          and(
            eq(packingReminderRuns.dayKey, input.dayKey),
            isNull(packingReminderRuns.completedAt)
          )
        );
      completedAt = input.now;
    }

    return {
      claimed,
      run: { ...run, completedAt },
      pending,
      recipientsTotal,
    };
  });
}

/** Hasil atomik satu penerima pada satu pemeriksaan. */
export type RecipientResult =
  | {
      recipientId: string;
      adminId: string;
      outcome: { kind: "done"; scope: PackingScope; count: number };
    }
  | {
      recipientId: string;
      adminId: string;
      /** Hak tidak lagi berlaku saat recheck — tuntas tanpa pesan. */
      outcome: { kind: "skipped" };
    };

export interface SaveRecipientResultsInput {
  dayKey: string;
  checkedAt: Date;
  results: RecipientResult[];
}

/**
 * Simpan hasil penerima secara atomik-batch. Pembaruan bersyarat
 * `status = 'pending'` per baris: worker kedua/retry hanya memenangkan baris
 * yang benar-benar belum tuntas dan tidak pernah me-reset is_read/read_at/
 * deleted_at ataupun memperbarui angka lama. Mengembalikan hasil yang
 * benar-benar dimenangkan pemanggil (bukan sekadar input).
 */
export async function saveRecipientResults(
  tx: PackingRemindersTx,
  input: SaveRecipientResultsInput
): Promise<RecipientResult[]> {
  const won: RecipientResult[] = [];
  for (const result of input.results) {
    const set =
      result.outcome.kind === "done"
        ? {
            status: "done",
            count: result.outcome.count,
            scopeMode: result.outcome.scope.mode,
            scopeBranchId:
              result.outcome.scope.mode === "own"
                ? result.outcome.scope.branchId
                : null,
            checkedAt: input.checkedAt,
            updatedAt: input.checkedAt,
          }
        : {
            status: "skipped",
            checkedAt: input.checkedAt,
            updatedAt: input.checkedAt,
          };
    const updated = await tx
      .update(packingReminderRecipients)
      .set(set)
      .where(
        and(
          eq(packingReminderRecipients.id, result.recipientId),
          eq(packingReminderRecipients.dayKey, input.dayKey),
          eq(packingReminderRecipients.status, "pending")
        )
      )
      .returning({ id: packingReminderRecipients.id });
    if (updated.length > 0) won.push(result);
  }
  return won;
}

/** Jumlah penerima hari tersebut yang masih pending (progres retry). */
export async function countPendingRecipients(
  tx: PackingRemindersTx,
  dayKey: string
): Promise<number> {
  const rows = await tx
    .select({ value: sql<number>`count(*)` })
    .from(packingReminderRecipients)
    .where(
      and(
        eq(packingReminderRecipients.dayKey, dayKey),
        eq(packingReminderRecipients.status, "pending")
      )
    );
  return Number(rows[0]?.value ?? 0);
}

/** Tandai run harian tuntas (idempoten; tidak menimpa completedAt lama). */
export async function markRunCompleted(
  tx: PackingRemindersTx,
  dayKey: string,
  at: Date
): Promise<void> {
  await tx
    .update(packingReminderRuns)
    .set({ completedAt: at, updatedAt: at })
    .where(
      and(
        eq(packingReminderRuns.dayKey, dayKey),
        isNull(packingReminderRuns.completedAt)
      )
    );
}
