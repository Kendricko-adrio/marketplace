import { NextRequest, NextResponse } from "next/server";
import {
  notificationScopeFromAuthorization,
  listNotifications,
  getUnreadCount,
  getDbNow,
  type NotificationScope,
} from "@/lib/notifications";
import { waitForNotification } from "@/lib/notification-broadcaster";
import { createModuleLogger, withRequestContext } from "@/lib/logger";
import { guard, type PolicyContext } from "@/lib/rbac/guard";
import {
  loadPolicy,
  authorizeLoaded,
  toPolicy,
} from "@/lib/rbac/resolver";
import { branchScopeFromAuthorization } from "@/lib/rbac/branch-scope";
import {
  personalFeedViewerFromPolicy,
  type PersonalFeedViewer,
} from "@/features/packing-reminders/personal-reminder-feed-repository";

export const dynamic = "force-dynamic";

/**
 * Module logger untuk route ini: dibuat sekali di module scope, sedangkan
 * `requestId` dibaca dari scope HTTP yang aktif setiap kali log ditulis.
 */
const log = createModuleLogger("admin-notifications-poll");

/**
 * Proyeksi teknis statis untuk field `error`: pesan asli dari DB/driver tidak
 * pernah masuk log.
 */
class NotificationsPollLogError extends Error {
  constructor() {
    super("notifications poll gagal");
    this.name = "NotificationsPollLogError";
  }
}

interface FreshViewer {
  scope: NotificationScope;
  viewer: PersonalFeedViewer;
}

/**
 * Resolusi ulang akses SETELAH penantian long-poll (bukan hanya saat mulai
 * menunggu): grant yang dicabut/dipersempit di tengah poll tidak membocorkan
 * payload atau jumlah lama (AC6). Null → akses tidak lagi berlaku (fail
 * closed; handler memetakan 403 DENIED).
 */
async function resolveFreshViewer(userId: string): Promise<FreshViewer | null> {
  const loaded = await loadPolicy(userId);
  if (!loaded) return null;
  const authorization = authorizeLoaded(loaded, "notifications", "view");
  if (!authorization.allowed) return null;
  const scope = branchScopeFromAuthorization(authorization);
  if (!scope) return null;
  return {
    scope,
    viewer: personalFeedViewerFromPolicy(userId, toPolicy(loaded)),
  };
}

/** Jumlah item snapshot otoritatif terbaru — cermin MAX_RECENT provider. */
const RECENT_SNAPSHOT_LIMIT = 10;

// GET /api/admin/notifications/poll?since={ISO8601}   [notifications:view]
// Long-polling endpoint for real-time notifications.
//
// Behavior:
//   - Every response carries an AUTHORITATIVE snapshot: `recent` (top mixed
//     feed — notifikasi order + pengingat pribadi, otorisasi terkini) and
//     `unreadCount`. Klien mengganti state loncengnya dengan snapshot ini,
//     sehingga komit yang tertunda di antara dua poll, item terhapus di
//     sesi lain, >20 kedatangan ber-timestamp sama (jendela catch-up terbatas
//     20), maupun perubahan hak selalu konvergen pada respons berikutnya —
//     tanpa bunyi ganda (bunyi hanya dari `data` yang belum pernah dikirim).
//   - If `since` is omitted, returns immediately with the snapshot and an
//     empty `data` list, plus `serverNow` so the client can reconnect
//     without losing events.
//   - If `since` is provided and feed items exist with createdAt > since
//     (notifikasi order maupun pengingat pribadi), they are returned
//     immediately in `data`.
//   - Otherwise the request waits up to ~25s for a new notification scoped to
//     this admin's policy branch scope. Setelah penantian, hak diperiksa ulang
//     (loadPolicy) dan respons dibangun dari pembacaan ulang yang terotorisasi
//     sejak watermark — sinyal broadcaster hanya memicu pembacaan ulang,
//     sehingga pengingat pribadi yang tersimpan selama penantian ikut
//     tertangkap dan payload pribadi tidak pernah menyebar lewat kanal
//     cabang/HQ. Akses yang tidak lagi berlaku → 403 DENIED (fail closed).
async function pollNotifications(request: NextRequest): Promise<Response> {
  const guardResult = await guard("notifications", "view");
  if (!guardResult.ok) return guardResult.response;
  const { ctx } = guardResult;

  const scope = resolveScope(ctx);
  if (!scope) {
    return NextResponse.json(
      { success: false, error: "Forbidden", code: "DENIED" },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const sinceParam = searchParams.get("since");
    const since = sinceParam ? new Date(sinceParam) : undefined;
    const viewer = personalFeedViewerFromPolicy(
      ctx.user.id,
      toPolicy(ctx.policy)
    );

    // If no `since`, just give the client the authoritative snapshot: the
    // top mixed feed items (recent) and the current unread count, plus a
    // fresh server timestamp. This avoids shipping every historical row to
    // the bell while still repopulating it after a late login.
    if (!since) {
      const recent = await listNotifications(scope, {
        page: 1,
        limit: RECENT_SNAPSHOT_LIMIT,
        viewer,
      });
      const unreadCount = await getUnreadCount(scope, viewer);
      const serverNow = await getDbNow();
      log.info(
        `notifications.poll.initial (recentCount ${recent.items.length}, unreadCount ${unreadCount}, outcome success)`
      );
      return NextResponse.json({
        success: true,
        data: [],
        recent: recent.items,
        unreadCount,
        serverNow: serverNow.toISOString(),
      });
    }

    // Catch up: any feed items inserted while this client was disconnected —
    // notifikasi order (createdAt) maupun pengingat pribadi (waktu pemeriksaan;
    // stempel feed keduanya dibandingkan terhadap watermark yang sama).
    const catchUp = await listNotifications(scope, {
      since,
      page: 1,
      limit: 20,
      viewer,
    });

    if (catchUp.items.length > 0) {
      // Snapshot otoritatif diambil tanpa filter since — bersama unread dan
      // watermark (serverNow SETELAH seluruh query) agar respons berikutnya
      // selalu konvergen ke keadaan server.
      const recent = await listNotifications(scope, {
        page: 1,
        limit: RECENT_SNAPSHOT_LIMIT,
        viewer,
      });
      const unreadCount = await getUnreadCount(scope, viewer);
      // IMPORTANT: return the DB's current time (not the latest item's
      // createdAt) as the watermark. The client sends this back as `since`,
      // and the next catch-up compares feed timestamps against it. Because
      // serverNow is captured AFTER the items exist, it is strictly greater
      // than any delivered item's timestamp — so they are excluded next
      // round and the watermark always advances forward. Using the item's own
      // timestamp as the watermark would stick the watermark at that item
      // (truncated to ms by toISOString while the DB stores microseconds) and
      // re-deliver it forever — a hot loop. Item di luar jendela catch-up
      // (mis. >20 kedatangan ber-timestamp sama) tetap terwakili oleh snapshot
      // `recent` dan jumlah `unreadCount` yang otoritatif.
      const serverNow = await getDbNow();
      log.info(
        `notifications.poll.catch_up (count ${catchUp.items.length}, recentCount ${recent.items.length}, unreadCount ${unreadCount}, outcome success)`
      );
      return NextResponse.json({
        success: true,
        data: catchUp.items,
        recent: recent.items,
        unreadCount,
        serverNow: serverNow.toISOString(),
      });
    }

    // Wait for a signal (order notification via LISTEN/NOTIFY, or timeout).
    // The signal only triggers an authorized re-read below — it carries no
    // personal payload across users.
    await waitForNotification(scope, 25000);

    // Hak terkini SAAT respons dikirim, bukan saat mulai menunggu: muat ulang
    // Current Policy setelah penantian. Pembacaan ulang dari watermark yang
    // sama juga menjaring pengingat pribadi yang tersimpan selama penantian
    // (job harian tidak memancarkan NOTIFY kanal cabang/HQ).
    const fresh = await resolveFreshViewer(ctx.user.id);
    if (!fresh) {
      log.warn(
        `notifications.poll akses tidak berlaku lagi (userId ${ctx.user.id}, outcome denied)`
      );
      return NextResponse.json(
        { success: false, error: "Forbidden", code: "DENIED" },
        { status: 403 }
      );
    }

    const wakeup = await listNotifications(fresh.scope, {
      since,
      page: 1,
      limit: 20,
      viewer: fresh.viewer,
    });
    // Snapshot otoritatif dengan hak TERKINI — termasuk saat akses menyempit
    // di tengah penantian: item di luar cakupan baru hilang dari snapshot,
    // bukan dibiarkan stale di klien.
    const recent = await listNotifications(fresh.scope, {
      page: 1,
      limit: RECENT_SNAPSHOT_LIMIT,
      viewer: fresh.viewer,
    });
    const unreadCount = await getUnreadCount(fresh.scope, fresh.viewer);
    const serverNow = await getDbNow();
    log.info(
      `notifications.poll.wakeup (hasData ${wakeup.items.length > 0}, recentCount ${recent.items.length}, unreadCount ${unreadCount}, outcome success)`
    );

    return NextResponse.json({
      success: true,
      data: wakeup.items,
      recent: recent.items,
      unreadCount,
      serverNow: serverNow.toISOString(),
    });
  } catch {
    // Nilai yang tertangkap tidak pernah masuk log: bisa memuat SQL/nilai baris.
    log.error(
      "notifications.poll gagal (outcome error)",
      new NotificationsPollLogError()
    );
    return NextResponse.json(
      { success: false, error: "Failed to poll notifications" },
      { status: 500 }
    );
  }
}

function resolveScope(ctx: PolicyContext): NotificationScope | null {
  const scope = notificationScopeFromAuthorization(ctx.authorization);
  if (!scope) {
    log.warn(
      `notifications.poll scope tidak dapat ditentukan (userId ${ctx.user.id}, reason missing_home_branch, outcome denied)`
    );
  }
  return scope;
}

/**
 * Long-poll tetap di bawah satu request scope: handler ini TIDAK melakukan
 * streaming (menunggu `waitForNotification` lalu `NextResponse.json`), jadi
 * scope selesai sebelum response dikirim dan `x-request-id` tetap konsisten
 * untuk seluruh event poll pada request yang sama.
 */
export const GET = withRequestContext(
  pollNotifications,
  "admin-notifications-poll"
);
