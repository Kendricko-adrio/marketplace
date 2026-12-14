import { NextRequest, NextResponse } from "next/server";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { runPackingReminders } from "@/features/packing-reminders/run-packing-reminders-service";

// =========================================================
// Cron pengingat pengemasan (Fase 7 #6, scope B) — HTTP adapter tipis.
// =========================================================
//   curl -X POST -H "X-Cron-Secret: $CRON_SECRET" \
//     https://<admin-host>/api/cron/packing-reminders
//
// Pemicu mesin tiap menit (deployment/common/cron/packing-reminders.sh):
// sebelum 08.00 WIB job no-op, sesudah hasil harian lengkap job no-op, dan
// penyusulan dalam hari WIB yang sama hanya memproses penerima yang belum
// tuntas. Autentikasi mesin terpisah — sesi admin TIDAK membuka trigger ini.
//
// Route hanya: cek secret, tolak parameter query dan body input asing
// (endpoint tidak menerima tanggal/jumlah/pengguna/cabang dari pemanggil),
// panggil satu service, petakan hasil agregat tanpa PII. Tidak ada query.
// Respons 200 untuk semua hasil terencana (not_due/no_op/processed/partial/
// day_changed); 5xx hanya bila sebagian belum tersimpan akibat error — retry
// aman. Unexpected failure di-log sekali di sini dengan proyeksi statis
// (nilai error mentah bisa membawa free text/kredensial) lalu di-map 503.

const log = createModuleLogger("packing-reminders-cron");

/** Proyeksi statis untuk log error — tidak pernah mengekspor nilai catch. */
class CronRouteLogError extends Error {
  constructor() {
    super("packing reminders run gagal diselesaikan");
    this.name = "CronRouteLogError";
  }
}

async function runPackingRemindersCron(request: NextRequest): Promise<Response> {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    log.error(
      "pengingat pengemasan cron unavailable — CRON_SECRET is not configured"
    );
    return NextResponse.json(
      { success: false, error: "Cron not configured" },
      { status: 503 }
    );
  }
  const provided = request.headers.get("x-cron-secret");
  if (!provided || provided !== expected) {
    log.warn("pengingat pengemasan cron unauthorized");
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  const hasQueryParams = Array.from(request.nextUrl.searchParams.keys()).length > 0;
  if (hasQueryParams) {
    log.warn("pengingat pengemasan cron menolak parameter query");
    return NextResponse.json(
      { success: false, error: "Query parameters are not accepted" },
      { status: 400 }
    );
  }

  // Tolak body input asing: endpoint mesin tidak menerima payload apa pun;
  // body dengan isi apa pun selain kosong ditolak.
  const rawBody = await request.text();
  if (rawBody.trim().length > 0) {
    log.warn("pengingat pengemasan cron menolak body request");
    return NextResponse.json(
      { success: false, error: "Request body is not accepted" },
      { status: 400 }
    );
  }

  try {
    const summary = await runPackingReminders(new Date());
    return NextResponse.json({ success: true, ...summary });
  } catch {
    log.error("pengingat pengemasan run failed", new CronRouteLogError());
    return NextResponse.json(
      { success: false, error: "Packing reminders unavailable" },
      { status: 503 }
    );
  }
}

/** HTTP entry: wrapper menambahkan `x-request-id` kanonik. */
export const POST = withRequestContext(
  runPackingRemindersCron,
  "packing-reminders-cron"
);
