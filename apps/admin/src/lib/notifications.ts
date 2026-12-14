import { db, notifications, branches, orders, clients } from "@/db";
import { eq, and, desc, asc, sql, gt, type SQL } from "drizzle-orm";
import {
  branchScopeFromAuthorization,
  type BranchAuthorization,
  type BranchPredicateScope,
} from "@/lib/rbac/branch-scope";
import {
  countPersonalReminders,
  clearReadPersonalReminders,
  markAllPersonalRemindersRead,
  readPersonalReminders,
  updatePersonalReminder,
  type PackingReminderItem,
  type PersonalFeedViewer,
} from "@/features/packing-reminders/personal-reminder-feed-repository";

export type NotificationScope = BranchPredicateScope;

/**
 * Map the unified guard's successful `notifications` authorization into the
 * query scope. Own-branch scope is pinned to the server-pinned Home Branch;
 * a missing Home Branch returns `null` (fail closed — the route turns this
 * into a 403 denial instead of widening to all-branch).
 */
export function notificationScopeFromAuthorization(
  authorization: BranchAuthorization
): NotificationScope | null {
  return branchScopeFromAuthorization(authorization);
}

export function buildScopeCondition(
  scope: NotificationScope
) {
  if (scope.mode === "all") {
    return undefined;
  }
  return eq(notifications.branchId, scope.branchId);
}

/** Instance DB app; test DB disposable disuntikkan lewat parameter. */
export type NotificationsDatabase = typeof db;

/**
 * Viewer feed pribadi (opsional): identitas penerima pengingat pengemasan +
 * cakupan terkini. Null/tanpa viewer berarti perilaku lama — hanya
 * notifikasi order biasa.
 */
export type { PersonalFeedViewer };

export async function getUnreadCount(
  scope: NotificationScope,
  viewer?: PersonalFeedViewer | null,
  database: NotificationsDatabase = db
): Promise<number> {
  const scopeCondition = buildScopeCondition(scope);
  const whereClause = scopeCondition
    ? and(scopeCondition, eq(notifications.isRead, false))
    : eq(notifications.isRead, false);

  const rows = await database
    .select({ value: sql<number>`count(*)` })
    .from(notifications)
    .where(whereClause);

  const orderUnread = Number(rows[0]?.value ?? 0);
  if (!viewer || !viewer.packingScope) return orderUnread;

  // Badge mencatat PESAN, bukan jumlah pekerjaan: satu pengingat = +1.
  const reminderUnread = await countPersonalReminders(database, viewer, {
    isRead: "unread",
  });
  return orderUnread + reminderUnread;
}

export async function getDbNow(): Promise<Date> {
  const result = await db.execute(sql`SELECT now() AS now`);
  const row = result.rows[0] as { now: string } | undefined;
  return row ? new Date(row.now) : new Date();
}

/** Normalisasi nilai kolom: hanya dua cara pemenuhan yang sah. Nilai lain
 * (legacy/unknown) menjadi null dan TIDAK ditebak menjadi pickup. */
function normalizeFulfillmentMethod(
  value: string | null | undefined
): "pickup" | "delivery" | null {
  return value === "pickup" || value === "delivery" ? value : null;
}

export interface OrderNotificationItem {
  id: string;
  type: string;
  orderId: string;
  branchId: string;
  title: string;
  message: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
  branch: { id: string; name: string; city: string } | null;
  order: {
    id: string;
    total: string;
    status: string;
    paymentStatus: string;
    customerName: string | null;
    /** Cara pemenuhan order (spec penyelarasan status/notifikasi/email). */
    fulfillmentMethod: "pickup" | "delivery" | null;
  } | null;
}

/**
 * Item feed campuran: notifikasi order biasa ATAU pengingat pengemasan pribadi
 * (discriminated union pada `type`). Pengingat tidak membawa orderId/branchId
 * — kolom yang tidak berlaku dirender "—" oleh UI, bukan detail order palsu.
 */
export type NotificationListItem = OrderNotificationItem | PackingReminderItem;

/**
 * Murni: gabungkan notifikasi order dan pengingat pribadi SEBELUM sorting —
 * terbaru dahulu dengan ID stabil saat waktu sama (AC8: timestamp sama tidak
 * menyebabkan pesan hilang/berganda antarhalaman). Stempel feed pengingat
 * adalah waktu pemeriksaan (checkedAt), sehingga watermark poll dan urutan
 * campuran konsisten.
 */
export function mergeNotificationFeed(
  orderItems: OrderNotificationItem[],
  reminderItems: PackingReminderItem[]
): NotificationListItem[] {
  return [...orderItems, ...reminderItems].sort((a, b) => {
    // Perbandingan codepoint (bukan localeCompare): deterministik dan
    // konsisten dengan urutan ID PostgreSQL pada query jendela sumber.
    if (a.createdAt !== b.createdAt) {
      return a.createdAt < b.createdAt ? 1 : -1;
    }
    if (a.id !== b.id) {
      return a.id < b.id ? -1 : 1;
    }
    return 0;
  });
}

// Fetch a single notification by id WITH the same joins as listNotifications
// (order total/status/paymentStatus, customer name, branch name/city). Used by
// the real-time poll wakeup path so freshly-emitted notifications arrive with
// their related columns populated instead of just the bare notification row
// (which only carries orderId — leaving Order/Cabang/Status columns empty).
export async function getNotificationItem(
  id: string,
  database: NotificationsDatabase = db
): Promise<OrderNotificationItem | null> {
  const rows = await database
    .select({
      notification: notifications,
      branch: {
        id: branches.id,
        name: branches.name,
        city: branches.city,
      },
      order: {
        id: orders.id,
        total: orders.total,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        fulfillmentMethod: orders.fulfillmentMethod,
      },
      customerName: clients.name,
    })
    .from(notifications)
    .leftJoin(branches, eq(notifications.branchId, branches.id))
    .leftJoin(orders, eq(notifications.orderId, orders.id))
    .leftJoin(clients, eq(orders.userId, clients.id))
    .where(eq(notifications.id, id))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.notification.id,
    type: row.notification.type,
    orderId: row.notification.orderId,
    branchId: row.notification.branchId,
    title: row.notification.title,
    message: row.notification.message,
    isRead: row.notification.isRead,
    readAt: row.notification.readAt?.toISOString() ?? null,
    createdAt: row.notification.createdAt.toISOString(),
    updatedAt: row.notification.updatedAt.toISOString(),
    branch: row.branch?.id
      ? {
          id: row.branch.id!,
          name: row.branch.name!,
          city: row.branch.city!,
        }
      : null,
    order: row.order?.id
      ? {
          id: row.order.id,
          total: row.order.total,
          status: row.order.status,
          paymentStatus: row.order.paymentStatus,
          customerName: row.customerName,
          fulfillmentMethod: normalizeFulfillmentMethod(
            row.order.fulfillmentMethod
          ),
        }
      : null,
  };
}

export interface ListNotificationsOptions {
  isRead?: "all" | "read" | "unread";
  page?: number;
  limit?: number;
  since?: Date;
  /**
   * Viewer feed pribadi. Dengan cakupan pengingat yang valid, hasil pribadi
   * digabung SEBELUM sorting, filter baca dan pagination; tanpa viewer
   * perilaku identik implementasi lama (hanya notifikasi order).
   */
  viewer?: PersonalFeedViewer | null;
}

export async function listNotifications(
  scope: NotificationScope,
  options: ListNotificationsOptions = {},
  database: NotificationsDatabase = db
): Promise<{ items: NotificationListItem[]; total: number }> {
  const {
    isRead = "all",
    page = 1,
    limit = 20,
    since,
    viewer,
  } = options;

  const packingViewer = viewer && viewer.packingScope ? viewer : null;
  const offset = (Math.max(1, page) - 1) * limit;

  const scopeCondition = buildScopeCondition(scope);
  const readCondition =
    isRead === "read"
      ? eq(notifications.isRead, true)
      : isRead === "unread"
      ? eq(notifications.isRead, false)
      : undefined;
  const sinceCondition = since ? gt(notifications.createdAt, since) : undefined;

  const conditions: SQL[] = [
    scopeCondition,
    readCondition,
    sinceCondition,
  ].filter((c): c is SQL => Boolean(c));
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  // Feed campuran: jendela union halaman saat ini diambil dari tiap sumber
  // (top offset+limit), digabung, diurutkan, lalu diiris — halaman P union
  // top-(P·limit) selalu termuat dalam union jendela kedua sumber.
  const windowSize = packingViewer ? offset + limit : limit;
  const windowOffset = packingViewer ? 0 : offset;

  const rows = await database
    .select({
      notification: notifications,
      branch: {
        id: branches.id,
        name: branches.name,
        city: branches.city,
      },
      order: {
        id: orders.id,
        total: orders.total,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        fulfillmentMethod: orders.fulfillmentMethod,
      },
      customerName: clients.name,
    })
    .from(notifications)
    .leftJoin(branches, eq(notifications.branchId, branches.id))
    .leftJoin(orders, eq(notifications.orderId, orders.id))
    .leftJoin(clients, eq(orders.userId, clients.id))
    .where(whereClause)
    // ID stabil saat waktu sama: pagination campuran tidak boleh
    // kehilangan/menggandakan entri yang berbagi timestamp (AC8).
    .orderBy(desc(notifications.createdAt), asc(notifications.id))
    .limit(windowSize)
    .offset(windowOffset);

  const orderItems: OrderNotificationItem[] = rows.map((row) => ({
    id: row.notification.id,
    type: row.notification.type,
    orderId: row.notification.orderId,
    branchId: row.notification.branchId,
    title: row.notification.title,
    message: row.notification.message,
    isRead: row.notification.isRead,
    readAt: row.notification.readAt?.toISOString() ?? null,
    createdAt: row.notification.createdAt.toISOString(),
    updatedAt: row.notification.updatedAt.toISOString(),
    branch: row.branch?.id
      ? {
          id: row.branch.id!,
          name: row.branch.name!,
          city: row.branch.city!,
        }
      : null,
    order: row.order?.id
      ? {
          id: row.order.id,
          total: row.order.total,
          status: row.order.status,
          paymentStatus: row.order.paymentStatus,
          customerName: row.customerName,
          fulfillmentMethod: normalizeFulfillmentMethod(
            row.order.fulfillmentMethod
          ),
        }
      : null,
  }));

  let items: NotificationListItem[];
  let reminderTotal = 0;
  if (packingViewer) {
    const reminderItems = await readPersonalReminders(
      database,
      packingViewer,
      { isRead, since, limit: windowSize }
    );
    items = mergeNotificationFeed(orderItems, reminderItems).slice(
      offset,
      offset + limit
    );
    reminderTotal = await countPersonalReminders(database, packingViewer, {
      isRead,
      since,
    });
  } else {
    items = orderItems;
  }

  const totalRows = await database
    .select({ value: sql<number>`count(*)` })
    .from(notifications)
    .where(whereClause);

  return {
    items,
    total: Number(totalRows[0]?.value ?? 0) + reminderTotal,
  };
}

export async function markAllRead(
  scope: NotificationScope,
  viewer?: PersonalFeedViewer | null,
  database: NotificationsDatabase = db
): Promise<number> {
  const scopeCondition = buildScopeCondition(scope);
  const whereClause = scopeCondition
    ? and(scopeCondition, eq(notifications.isRead, false))
    : eq(notifications.isRead, false);

  const result = await database
    .update(notifications)
    .set({
      isRead: true,
      readAt: new Date(),
      updatedAt: new Date(),
    })
    .where(whereClause)
    .returning({ id: notifications.id });

  const orderUpdated = result.length;
  if (!viewer || !viewer.packingScope) return orderUpdated;

  // Buka lonceng / aksi massal menandai pengingat pribadi pemanggil saja.
  const reminderUpdated = await markAllPersonalRemindersRead(database, viewer);
  return orderUpdated + reminderUpdated;
}

export async function markRead(
  id: string,
  scope: NotificationScope,
  viewer?: PersonalFeedViewer | null,
  database: NotificationsDatabase = db
): Promise<boolean> {
  const scopeCondition = buildScopeCondition(scope);
  const whereClause = scopeCondition
    ? and(eq(notifications.id, id), scopeCondition)
    : eq(notifications.id, id);

  const result = await database
    .update(notifications)
    .set({ isRead: true, readAt: new Date(), updatedAt: new Date() })
    .where(whereClause)
    .returning({ id: notifications.id });

  if (result.length > 0) return true;

  // ID feed pengingat pribadi (`packing-reminder:<dayKey>:<adminId>` tidak
  // pernah ada di tabel notification) → mutasi milik pemanggil di tabel
  // hasil; baris orang lain / di luar cakupan memengaruhi nol baris → false.
  if (viewer && viewer.packingScope) {
    return updatePersonalReminder(database, viewer, id, "read");
  }
  return false;
}

export async function deleteNotification(
  id: string,
  scope: NotificationScope,
  viewer?: PersonalFeedViewer | null,
  database: NotificationsDatabase = db
): Promise<boolean> {
  const scopeCondition = buildScopeCondition(scope);
  const whereClause = scopeCondition
    ? and(eq(notifications.id, id), scopeCondition)
    : eq(notifications.id, id);

  const result = await database
    .delete(notifications)
    .where(whereClause)
    .returning({ id: notifications.id });

  if (result.length > 0) return true;

  // Hapus lunak pengingat pribadi — bukti idempotensi job tetap tersimpan.
  if (viewer && viewer.packingScope) {
    return updatePersonalReminder(database, viewer, id, "delete");
  }
  return false;
}

export async function clearReadNotifications(
  scope: NotificationScope,
  viewer?: PersonalFeedViewer | null,
  database: NotificationsDatabase = db
): Promise<number> {
  const scopeCondition = buildScopeCondition(scope);
  const whereClause = scopeCondition
    ? and(scopeCondition, eq(notifications.isRead, true))
    : eq(notifications.isRead, true);

  const result = await database
    .delete(notifications)
    .where(whereClause)
    .returning({ id: notifications.id });

  const orderDeleted = result.length;
  if (!viewer || !viewer.packingScope) return orderDeleted;

  const reminderDeleted = await clearReadPersonalReminders(database, viewer);
  return orderDeleted + reminderDeleted;
}
