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

## Pengingat pengemasan harian (Fase 7 #6)

Selain notifikasi order realtime di atas, feed admin memuat **pengingat pengemasan**: ringkasan pribadi hasil pemeriksaan harian. Setiap hari kalender pukul **08.00 Asia/Jakarta (WIB)**, termasuk akhir pekan, job cron menghitung pesanan delivery yang pada waktu pemeriksaan cocok dengan **Perlu dikerjakan → Siapkan barang** dan dibuat **sebelum 00.00 WIB hari pemeriksaan** (batas eksklusif `orders.createdAt`, tanpa batas bawah — bukan waktu lunas, waktu verifikasi, `updatedAt` atau umur 24 jam). Satuan hitungan adalah **Branch Order** unik per cabang: HQ menerima satu angka gabungan lintas cabang, admin cabang hanya angka cabangnya.

Ini pengingat operasional, bukan penilaian keterlambatan. Pengecualian identik dengan daftar kerja: pickup, hari ini, belum lunas, belum terverifikasi, terblokir, batal, sudah dikemas, sudah booking, dikirim atau selesai tidak dihitung. Angka pada pesan adalah kondisi **saat pemeriksaan** dan tidak berubah; daftar tujuan klik selalu dihitung ulang dari kondisi terkini menurut tanggal klik WIB.

### Pemicu dan idempotensi

- Endpoint mesin `POST /api/cron/packing-reminders` (header `X-Cron-Secret`, autentikasi terpisah — sesi admin tidak membuka trigger). Wrapper: `deployment/common/cron/packing-reminders.sh`; contoh jadwal `deployment/staging/packing-reminders.cron` dan `deployment/production/packing-reminders.cron` (pemicu tiap menit; job no-op di luar jendela). Endpoint tidak menerima tanggal/jumlah/pengguna/cabang dari pemanggil.
- Sebelum 08.00 WIB job tidak berjalan; hari yang sudah lengkap menjadi no-op **tanpa memindai ulang order**; kegagalan/resp hilang diulang aman dalam hari WIB yang sama dan hanya memproses penerima yang belum tuntas. Tidak ada susulan untuk tanggal yang sudah lewat; pemeriksaan sukses dengan nol bukan kegagalan.
- Satu pesan per admin per hari (kunci unik `kind + day_key + admin_id`). Hasil **nol tetap disimpan** sebagai bukti pemeriksaan tuntas, tetapi tidak pernah muncul di feed/badge. Pesanan tersisa diingatkan lagi esok hari.

### Data model

Dua tabel baru (migration `0061_secret_thunderbolt.sql`, schema `packages/db/src/schema/packing-reminders.ts`) — sengaja terpisah dari tabel `notifications` yang mewajibkan satu order dan satu cabang, karena ringkasan HQ lintas cabang tidak punya order pemilik tunggal dan status baca/hapus harus pribadi per admin:

- `packing_reminder_run` — satu baris per hari kalender WIB (`day_key` UNIQUE mencegah dua worker membentuk daftar penerima berbeda); membekukan `window_before` (00.00 WIB) dan menandai `completed_at`.
- `packing_reminder_recipient` — hasil per (jenis, `day_key`, `admin_id`) dengan kunci unik; `status` `pending → done | skipped` monoton (pembaruan bersyarat `status = 'pending'` membuat retry tidak me-reset status baca/hapus atau menimpa angka lama); `count`, `checked_at`, `is_read`/`read_at` pribadi, `deleted_at` lunak (hapus dari tampilan tanpa menghilangkan bukti idempotensi).

Seeder menyertakan baris contoh inert agar `db:reset && db:seed` menghasilkan DB yang bisa diuji.

### RBAC dan cakupan

Penerima = irisan grant **`orders:view` dan `notifications:view`** berdasarkan cakupan server (module `apps/admin/src/features/packing-reminders/packing-reminder-access.ts`); hak mengemas tidak disyaratkan. Kedua grant all_branches → satu ringkasan gabungan (`scope.mode = "all"`); salah satu own_branch → ringkasan cabang dengan Home Branch yang dipin server (Home Branch hilang → fail closed, tidak pernah melebar ke all). System Owner mengikuti bypass `authorize`. Feed, badge, poll dan mutasi memvalidasi ulang hak terkini dari Current Policy — akses yang dicabut menyembunyikan pesan dan angka lama tanpa membocorkannya.

### Permukaan UI

Feed bersifat **campuran**: hasil pribadi digabung dengan notifikasi order **sebelum** sorting terbaru, filter baca dan pagination (union `NotificationListItem`; tipe item `packing_reminder`, id deterministik `packing-reminder:<dayKey>:<adminId>` yang tidak bertabrakan dengan UUID notifikasi).

- **Lonceng**: judul `Pengingat pengemasan`, isi `Ada N pesanan delivery yang belum dikemas.`, keterangan `Diperiksa <tanggal>, <jam> WIB`, aksi utama **Lihat pesanan** (copy dari `apps/admin/src/components/PackingReminderContent.tsx` — satu sumber untuk lonceng dan riwayat). Satu pesan menambah badge satu, bukan satu per pesanan.
- **Riwayat `/admin/notifications`**: baris ringkasan (bukan detail order palsu) dengan cakupan asal (nama cabang / `Semua cabang` / `—`); mengikuti filter baca dan pagination existing. Pada lebar < xl, jam WIB dan aksi **Lihat pesanan** tampil di sel pertama baris pengingat (satu CTA/jam yang dapat diakses pada setiap lebar) dan header halaman menumpuk sampai xl agar judul tidak terampatkan oleh kelompok aksi.
- **Klik** (dari lonceng maupun riwayat): membuka `PACKING_REMINDER_LIST_URL` = Pesanan → Delivery → Perlu dikerjakan → Siapkan barang dengan filter `reminder=packing` di halaman 1. Daftar memakai batas eksklusif `orders.createdAt < 00.00 WIB` **tanggal klik**, bukan tanggal pesan — klik pesan lama tetap relevan. UI menampilkan keterangan bahwa jumlah bisa berubah sejak pengingat dikirim, dan aksi **Hapus filter pengingat** melepas batas khusus secara terlihat.
- **Baca/hapus pribadi**: membuka lonceng menandai item milik sendiri dibaca; hapus pengingat bersifat soft delete dan hanya memengaruhi akun sendiri — rekan satu cabang tidak terpengaruh. Kontrak HTTP mutasi existing tidak berubah (lihat [API reference](../api-reference.md)).

### Catatan operasional tambahan

- **Urutan rollout**: schema (migration `0061`) harus diterapkan **sebelum** versi aplikasi pembaca feed aktif — halaman notifikasi/admin yang membaca tabel baru sebelum schema tersedia akan mengembalikan error 500 pada feed. Sinkronisasi DB dev, akses remote dan aktivasi cron memerlukan izin tersendiri; sampai cron diaktifkan, tidak ada pengingat yang terkirim.
- **Menghentikan pengiriman**: komentari/nonaktifkan baris cron — hasil harian yang sudah tersimpan tidak dihapus oleh job ataupun pemicu berikutnya, dan notifikasi order biasa tidak terpengaruh.
- **Runbook lengkap** (pemasangan, retry aman, monitoring, stop): lihat [deployment README](../deployment-docs/README.md) bagian *Pengingat pengemasan*.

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
- `packages/db/src/schema/packing-reminders.ts` — tabel `packing_reminder_run` + `packing_reminder_recipient` (Fase 7 #6, migration `0061`)
- `apps/admin/src/features/packing-reminders/*` — `packing-window.ts`, `run-packing-reminders-service.ts`, `packing-reminders-repository.ts`, `packing-reminder-access.ts`, `personal-reminder-feed-repository.ts`, `packing-reminder-feed-types.ts` (Fase 7 #6)
- `apps/admin/src/app/api/cron/packing-reminders/route.ts` — endpoint mesin harian (Fase 7 #6)
- `apps/admin/src/components/PackingReminderContent.tsx` — copy pesan pengingat (Fase 7 #6)
- `deployment/common/cron/packing-reminders.sh` + `deployment/{staging,production}/packing-reminders.cron` — wrapper dan contoh jadwal (Fase 7 #6)
- `docs/api-reference.md` — endpoint docs
- `docs/features/notifications.md` — this document
