# Admin Real-Time Notifications

## Purpose
Notify branch admin staff immediately when a customer successfully pays for an order, so they can prepare the pickup. Notifications are also visible to HQ staff for all branches.

## What triggers a notification
Only the **paid order** lifecycle event creates a notification today:

- Pickup: `fulfillPaidOrder()` in `apps/store/src/lib/order-finalize.ts` flips
  the order to `paymentStatus = paid` and `status = ready_for_pickup` and inserts
  one row into `notifications` for the order's `branchId`.
- Delivery: the verified financial gate (`settleJubelioSalesOrder`) records the
  `delivery_ready` communication fact; the projection service materialises
  exactly ONE notification from it (`apps/store/src/features/order-communications`).
  Title `Order dibayar — siap diproses`, message
  `Order #{nomor-ringkas} sudah dibayar dan siap disiapkan untuk pengiriman.`
  The exactly-once guarantee is the event checkpoint
  `order_communication_event.notification_created_at`, so repeated webhooks,
  sweep runs, restarts and parallel processing never create a second row, and an
  admin deleting the notification does not recreate it.

This guarantees exactly one notification per paid order even if the Midtrans
webhook is retried.

## Jenis Order column (pickup vs delivery)

The notifications list and the real-time item DTO carry
`order.fulfillmentMethod: "pickup" | "delivery" | null` (same projection in
both paths). The page renders a non-interactive outline badge (`Pickup` /
`Delivery`) in the **Jenis Order** column; an unknown/legacy value renders `—`
and is never guessed as pickup. There is no new type filter. The row action
follows the method: delivery → **Buka order** (`/admin/orders/{id}`), pickup →
the existing **Verifikasi pickup** (`?verify=1`). Access control, Branch Scope,
read/delete/mute and pagination behave exactly as before.

## Data model

Table: `notifications` (owned by `packages/db/src/schema/notifications.ts`).
Created by migration `0009_tan_sheva_callister.sql` (DB table name:
`notification`, exported as `notifications`).

| Column | Notes |
|---|---|
| `id` | UUID primary key |
| `type` | `"order_paid"` (extensible for future event types) |
| `orderId` | FK to `orders.id`, cascade delete |
| `branchId` | FK to `branches.id`, cascade delete |
| `title` | Short title shown in the bell dropdown and page |
| `message` | Optional longer message |
| `isRead` | Boolean; `false` when inserted |
| `readAt` | Set when marked as read |
| `createdAt` / `updatedAt` | `timestamptz` per project convention |

Indexes:
- `idx_notifications_branch_unread_created` on `(branchId, isRead, createdAt)` for fast unread count + catch-up queries.
- `idx_notifications_order_id` for debugging / duplicate suppression.

## Transport: long polling

The user chose **long polling** as the primary real-time transport. Why not WebSocket / SSE:

- No need for bidirectional communication.
- Simpler to debug and more compatible with older proxies/firewalls than SSE.
- Order-paid events are low-frequency; a reconnect every ~25 seconds is acceptable.

### How it works

1. The admin UI opens `GET /api/admin/notifications/poll`.
2. First request has no `since` param; the server returns the current unread count and a `serverNow` watermark.
3. The client immediately reconnects with `?since={serverNow}`.
4. If new notifications exist, they are returned immediately.
5. Otherwise the server holds the request for up to ~25s. If a matching notification is inserted, the pending request wakes and returns it.
6. The client reconnects immediately after every response.

### Broadcasting

`apps/admin/src/lib/notification-broadcaster.ts` keeps an in-memory map of pending long-poll resolvers keyed by branch scope (`branch:{branchId}` and `hq`).

To make real-time work even when the storefront and admin apps run in separate processes (which is the case during local `npm run dev:all` as well as in many production deployments), we use **Postgres `LISTEN/NOTIFY`**:

1. When `claimAndFinalizePaidOrder` inserts a notification row, it also executes `pg_notify('new_notification', JSON.stringify({ id: notificationId }))`.
2. The admin app opens a dedicated `PoolClient` and runs `LISTEN new_notification` on startup.
3. On every `notification` event it fetches the row by id and calls `emitNotification()`, waking any pending long-poll request whose scope matches the row's `branchId` (and all HQ listeners).

This works across multiple Next.js app instances as long as they share the same PostgreSQL database. If you ever move away from Postgres or need fan-out across datacenters, the broadcaster interface is small enough to swap the `LISTEN/NOTIFY` client for Redis Pub/Sub without touching the rest of the code.

## RBAC / scope

- Branch admin (`role = "admin"`, `branchId` set) → sees only notifications for that branch.
- HQ (`role = "hq"` or `branchId` null) → sees all branches.

The `notifications` module was added to the RBAC permission matrix (`packages/db/src/schema/permissions.ts` and `apps/admin/src/lib/permissions-shared.ts`). Default seeded permissions for the `admin` role:

- `canView: true`
- `canEdit: true` (mark as read)
- `canDelete: true` (delete / clear read)

HQ is an implicit superuser.

## UI surfaces

### 1. Notification bell (`NotificationBell`)

- Located in the top-right header on every admin page.
- Shows an exact unread count badge.
- Opens a popover listing the latest 10 notifications.
- Plays a short UI chime on every new event (unless muted).
- **Opening the bell marks all in-scope notifications as read** (product decision).
- Per-row delete is available inside the dropdown.
- Mute state is persisted in `localStorage`.

### 2. Halaman `/admin/notifications`

- Daftar lengkap dengan filter status baca (`Semua` / `Belum Dibaca` / `Sudah Dibaca`) dan pagination.
- Menampilkan kolom cabang untuk HQ; disembunyikan untuk branch admin.
- **Membuka halaman tidak lagi menandai semua notifikasi sebagai dibaca secara otomatis** (keputusan A5 & G8 — `NotificationBell` di top bar tetap menandai semua dibaca saat dibuka). Notifikasi ditandai dibaca saat operator mengklik item/tautan pesanan, mengklik tombol tandai dibaca per baris (`markRead(id)` menyinkronkan `unreadCount`), atau mengklik **Tandai Semua Dibaca**.
- Aksi per baris:
  - Tandai dibaca
  - Buka pesanan (`ExternalLink`) untuk delivery / Verifikasi pickup (`PackageCheck`, link ke detail pesanan dengan `?verify=1`) untuk pickup
  - Hapus
- Aksi massal:
  - Tandai Semua Dibaca (nonaktif bila `unreadCount === 0`)
  - Hapus Dibaca (dilindungi `ConfirmDialog` sebelum menghapus permanen + feedback toast)
- Menggunakan `NotificationProvider` yang sama dengan lonceng top bar sehingga pembaruan real-time dan `unreadCount` tetap sinkron.

### 3. Sidebar

A "Notifikasi" link was added to `AdminSidebar` under `/admin/notifications`.

## Sound

- Plays the bundled `/sounds/notification.mp3` asset (located at `apps/admin/public/sounds/notification.mp3`).
- A single reusable `HTMLAudioElement` is created lazily on first play so repeat notifications replay in full without piling up elements or re-fetching the file.
- Volume is set to a soft `0.35` so the chime is gentle rather than startling.
- To change the sound, replace `apps/admin/public/sounds/notification.mp3` with your own file (keep the same name, or update the path in `apps/admin/src/providers/notification-provider.tsx`).
- Browsers require a user gesture before audio can play; the first click on any admin UI unlocks playback.
- Mute/unmute toggle is in the bell popover.

## Operational notes

- **No auto-expire by default**: notifications stay in the DB until manually deleted.
- **Hard deletes**: deleting a notification removes the row permanently.
- **Document title**: changes to `(N) Admin Dashboard` when unread count > 0.

## Files changed / added

- `packages/db/src/schema/notifications.ts` — new table
- `packages/db/src/schema/index.ts` — export
- `packages/db/src/schema/permissions.ts` — add `notifications` module
- `packages/db/src/seed.ts` — delete + seed sample notifications
- `apps/store/src/lib/order-finalize.ts` — insert notification on paid order
- `apps/admin/src/lib/notification-broadcaster.ts` — in-memory long-poll wake bus
- `apps/admin/src/lib/notifications.ts` — DB helpers + scope logic
- `apps/admin/src/lib/permissions-shared.ts` — HQ/module labels
- `apps/admin/src/providers/notification-provider.tsx` — long-poll loop + sound + state
- `apps/admin/src/components/NotificationBell.tsx` — bell UI
- `apps/admin/src/components/AdminSidebar.tsx` — add sidebar link
- `apps/admin/src/app/admin/layout.tsx` — wire provider + bell
- `apps/admin/src/app/admin/notifications/layout.tsx` — permission gate
- `apps/admin/src/app/admin/notifications/page.tsx` — full notifications page
- `apps/admin/src/app/api/admin/notifications/*` — API routes
- `docs/api-reference.md` — endpoint docs
- `docs/features/notifications.md` — this document
