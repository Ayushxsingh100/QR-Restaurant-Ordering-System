import { automationDefaults, automationSettings } from '@dineflow/contracts';
import type { automationEndpoints } from '@dineflow/contracts';
import type { z } from 'zod';
import { authorized } from './request.ts';
import type { Handlers } from './request.ts';
import { withGuest } from './guest-context.ts';
import { fail, one, setFlag, timestamp } from './runtime.ts';
import type { Sql } from './runtime.ts';

type Feed = z.output<typeof automationEndpoints.staffNotifications.response>;
type Notice = Feed['items'][number];
type Kind = Notice['kind'];

export async function readAutomation(db: Sql) {
  const stored = await one<{ settings: unknown }>(
    db,
    'SELECT settings FROM dineflow.branch_automation',
  );
  return automationSettings.parse(stored?.settings ?? automationDefaults);
}

export async function readFeed(db: Sql, recipient: string, guest: boolean) {
  await setFlag(db, 'notification_recipient', recipient);
  const settings = await readAutomation(db);
  const { muted = [] } =
    (await one<{ muted: Kind[] }>(
      db,
      'SELECT muted FROM dineflow.notification_preferences',
    )) ?? {};
  const { rows } = await db.query<
    Omit<Notice, 'createdAt'> & { createdAt: Date }
  >(
    `
    WITH notices AS (
      SELECT 'order:'||h.order_id||':'||h.order_version AS id,
        CASE h.status WHEN 'submitted' THEN 'new_order' WHEN 'ready' THEN 'kitchen_ready' ELSE 'order_update' END AS kind,
        h.order_id AS reference,h.status,h.created_at
      FROM dineflow.order_status_history h JOIN dineflow.operational_orders o USING (restaurant_id,branch_id,order_id)
      WHERE (NOT $2::boolean OR o.guest_id=$1::uuid) AND h.created_at>now()-$3::int*interval '1 day'
      UNION ALL
      SELECT 'service:'||request_id||':new','service_request',request_id,'requested',created_at
      FROM dineflow.service_requests WHERE NOT $2 AND created_at>now()-$3::int*interval '1 day'
      UNION ALL
      SELECT 'service:'||request_id||':overdue','service_overdue',request_id,status,
        created_at+$4::int*interval '1 minute'
      FROM dineflow.service_requests WHERE NOT $2 AND $4>0 AND status IN ('requested','acknowledged')
        AND created_at BETWEEN now()-$3::int*interval '1 day' AND now()-$4::int*interval '1 minute'
      UNION ALL
      SELECT 'kitchen:'||t.ticket_id||':overdue','kitchen_overdue',t.order_id,o.status,
        t.created_at+$5::int*interval '1 minute'
      FROM dineflow.kitchen_tickets t JOIN dineflow.operational_orders o USING (restaurant_id,branch_id,order_id)
      WHERE NOT $2 AND $5>0 AND t.created_at BETWEEN now()-$3::int*interval '1 day' AND now()-$5::int*interval '1 minute'
        AND o.status IN ('accepted','in_progress') AND EXISTS (
          SELECT 1 FROM dineflow.kitchen_items k WHERE k.ticket_id=t.ticket_id AND k.status IN ('queued','preparing')
        )
    ) SELECT n.id,n.kind,n.reference,n.status,n.created_at AS "createdAt",
        r.notification_key IS NOT NULL AS read
      FROM notices n LEFT JOIN dineflow.notification_reads r ON r.notification_key=n.id AND r.expires_at>now()
      WHERE NOT (n.kind=ANY($6::text[])) ORDER BY n.created_at DESC,n.id LIMIT 40
    `,
    [
      recipient,
      guest,
      settings.retentionDays,
      settings.serviceMinutes,
      settings.kitchenMinutes,
      muted,
    ],
  );
  return {
    feed: {
      items: rows.map((row) => ({
        ...row,
        createdAt: timestamp(row.createdAt),
      })),
      muted,
    },
    retentionDays: settings.retentionDays,
  };
}

async function mark(db: Sql, recipient: string, guest: boolean, key: string) {
  const { feed, retentionDays } = await readFeed(db, recipient, guest);
  if (!feed.items.some((notice) => notice.id === key))
    fail(404, 'NOT_FOUND', 'Notification unavailable');
  await db.query(`
    DELETE FROM dineflow.notification_reads WHERE notification_key IN (
      SELECT notification_key FROM dineflow.notification_reads WHERE expires_at<=now() LIMIT 100
    )`);
  await db.query(
    `
    INSERT INTO dineflow.notification_reads(restaurant_id,branch_id,recipient,notification_key,expires_at)
    VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,now()+$3::int*interval '1 day')
    ON CONFLICT DO NOTHING`,
    [recipient, key, retentionDays],
  );
  return { ok: true as const };
}

async function preferences(db: Sql, recipient: string, muted: Kind[]) {
  await setFlag(db, 'notification_recipient', recipient);
  await db.query(
    `
    INSERT INTO dineflow.notification_preferences(restaurant_id,branch_id,recipient,muted)
    VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2::text[])
    ON CONFLICT(restaurant_id,branch_id,recipient) DO UPDATE SET muted=excluded.muted`,
    [recipient, [...new Set(muted)]],
  );
  return { ok: true as const };
}

export const notificationHandlers: Handlers<
  | 'staffNotifications'
  | 'staffReadNotification'
  | 'staffNotificationPreferences'
  | 'guestNotifications'
  | 'guestReadNotification'
  | 'guestNotificationPreferences'
> = {
  staffNotifications(ctx) {
    return authorized(
      ctx,
      async ({ db, actor }) => (await readFeed(db, actor.id, false)).feed,
    );
  },
  staffReadNotification(ctx) {
    return authorized(ctx, ({ db, actor }) =>
      mark(db, actor.id, false, ctx.body.id),
    );
  },
  staffNotificationPreferences(ctx) {
    return authorized(ctx, ({ db, actor }) =>
      preferences(db, actor.id, ctx.body.muted),
    );
  },
  guestNotifications(ctx) {
    return withGuest(
      ctx,
      false,
      async ({ db, guestId }) => (await readFeed(db, guestId, true)).feed,
    );
  },
  guestReadNotification(ctx) {
    return withGuest(ctx, false, ({ db, guestId }) =>
      mark(db, guestId, true, ctx.body.id),
    );
  },
  guestNotificationPreferences(ctx) {
    return withGuest(ctx, false, ({ db, guestId }) =>
      preferences(db, guestId, ctx.body.muted),
    );
  },
};
