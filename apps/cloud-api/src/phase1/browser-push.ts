import type { FastifyInstance } from 'fastify';
import { pushSubscription } from '@dineflow/contracts';
import webPush from 'web-push';
import { z } from 'zod';
import { readFeed } from './notification-feed.ts';
import { authorized, scopeOf } from './request.ts';
import type { Handlers } from './request.ts';
import { fail, one, setFlag, setScope } from './runtime.ts';
import type { Runtime } from './runtime.ts';
import { seal, unseal } from './secrets.ts';

export const notificationWorker = `
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('DineFlow QR', {
    body: 'You have a new restaurant operations update.',
    tag: 'dineflow-operations'
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL('/', self.location.origin).href));
});`;

const vapid = z.strictObject({
  subject: z.email().transform((email) => 'mailto:' + email),
  publicKey: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
  privateKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

function settings(env: NodeJS.ProcessEnv) {
  if (env.DINEFLOW_WEB_PUSH_ENABLED !== 'yes') return undefined;
  const config = vapid.safeParse({
    subject: env.DINEFLOW_WEB_PUSH_CONTACT,
    publicKey: env.DINEFLOW_WEB_PUSH_PUBLIC_KEY,
    privateKey: env.DINEFLOW_WEB_PUSH_PRIVATE_KEY,
  });
  return config.success ? config.data : undefined;
}

export function permittedPushEndpoint(endpoint: string) {
  const url = URL.parse(endpoint);
  return Boolean(
    url &&
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    !url.hash &&
    ((url.hostname === 'fcm.googleapis.com' &&
      url.pathname.startsWith('/fcm/send/')) ||
      (url.hostname === 'updates.push.services.mozilla.com' &&
        url.pathname.startsWith('/wpush/')) ||
      (url.hostname === 'web.push.apple.com' && url.pathname.length > 1)),
  );
}

export const pushHandlers: Handlers<
  'staffPushConfig' | 'saveStaffPush' | 'removeStaffPush'
> = {
  staffPushConfig(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await setFlag(db, 'notification_recipient', actor.id);
      const registered = await one(
        db,
        'SELECT 1 FROM dineflow.push_subscriptions WHERE expires_at>now()',
      );
      return {
        publicKey: settings(process.env)?.publicKey ?? null,
        subscribed: Boolean(registered),
      };
    });
  },
  saveStaffPush(ctx) {
    return authorized(ctx, async (auth) => {
      const { db, actor } = auth;
      const scope = scopeOf(auth);
      if (!settings(process.env))
        fail(409, 'CAPABILITY_UNAVAILABLE', 'Browser push is disabled');
      if (!permittedPushEndpoint(ctx.body.endpoint))
        fail(400, 'INVALID_INPUT', 'This browser push service is unavailable');
      await setFlag(db, 'notification_recipient', actor.id);
      const encrypted = seal(
        ctx.runtime.key,
        scope.branchId + ':push:' + actor.id,
        JSON.stringify(ctx.body),
      );
      await db.query(
        `
        INSERT INTO dineflow.push_subscriptions(restaurant_id,branch_id,recipient,sealed_subscription)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2)
        ON CONFLICT(restaurant_id,branch_id,recipient) DO UPDATE SET
        sealed_subscription=excluded.sealed_subscription,expires_at=now()+interval '30 days',cursor_at=now(),due_at=now()
      `,
        [actor.id, encrypted],
      );
      return { ok: true };
    });
  },
  removeStaffPush(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await setFlag(db, 'notification_recipient', actor.id);
      await db.query(
        'DELETE FROM dineflow.push_subscriptions WHERE recipient=$1',
        [actor.id],
      );
      return { ok: true };
    });
  },
};

export function registerBrowserPush(
  app: FastifyInstance,
  runtime: Runtime,
  env: NodeJS.ProcessEnv,
) {
  const config = settings(env);
  if (!runtime.automation || !config) return;
  let busy = false;
  async function processBatch() {
    if (busy) return;
    busy = true;
    try {
      const tasks = await runtime.run(async (db) => {
        await setFlag(db, 'push_worker', 'yes');
        await db.query(`DELETE FROM dineflow.push_subscriptions WHERE ctid IN (
          SELECT ctid FROM dineflow.push_subscriptions WHERE expires_at<=now() LIMIT 100
        )`);
        const { rows } = await db.query<{
          restaurantId: string;
          branchId: string;
          recipient: string;
          sealed: string;
          cursor: Date;
        }>(`
          WITH due AS (
            SELECT restaurant_id,branch_id,recipient FROM dineflow.push_subscriptions
            WHERE due_at<=now() AND expires_at>now() ORDER BY due_at LIMIT 12 FOR UPDATE SKIP LOCKED
          ) UPDATE dineflow.push_subscriptions p SET due_at=now()+interval '2 minutes' FROM due
          WHERE (p.restaurant_id,p.branch_id,p.recipient)=(due.restaurant_id,due.branch_id,due.recipient)
          RETURNING p.restaurant_id AS "restaurantId",p.branch_id AS "branchId",p.recipient,
            p.sealed_subscription AS sealed,p.cursor_at AS cursor`);
        return rows;
      });
      await Promise.all(
        tasks.map(async (row) => {
          const now = new Date();
          const next = await runtime.run(async (db) => {
            await setScope(db, row);
            await setFlag(db, 'notification_recipient', row.recipient);
            if (
              !(await one(
                db,
                `
            SELECT 1 FROM dineflow.staff_memberships m
            JOIN dineflow.staff_profiles p USING(restaurant_id,staff_id)
            JOIN dineflow.identities i ON i.identity_id::text=p.identity_subject
            JOIN dineflow.restaurants r USING(restaurant_id)
            JOIN dineflow.branches b USING(restaurant_id,branch_id)
            WHERE i.identity_id=$1 AND i.active AND m.disabled_at IS NULL AND r.status='active' AND b.active
          `,
                [row.recipient],
              ))
            ) {
              await db.query(
                'DELETE FROM dineflow.push_subscriptions WHERE recipient=$1 AND sealed_subscription=$2',
                [row.recipient, row.sealed],
              );
              return false;
            }
            const { feed } = await readFeed(db, row.recipient, false);
            const unseen = feed.items.some(
              (item) =>
                !item.read && new Date(item.createdAt) > new Date(row.cursor),
            );
            // Claim the notification window before egress. In-app data remains
            // available even if optional delivery is interrupted.
            const claimed = await one(
              db,
              `
            UPDATE dineflow.push_subscriptions SET cursor_at=$3
            WHERE recipient=$1 AND sealed_subscription=$2 AND cursor_at=$4 AND expires_at>now()
            RETURNING recipient`,
              [row.recipient, row.sealed, now, row.cursor],
            );
            return Boolean(claimed && unseen);
          });
          if (!next) return;
          const sub = pushSubscription.parse(
            JSON.parse(
              unseal(
                runtime.key,
                row.branchId + ':push:' + row.recipient,
                row.sealed,
              ),
            ),
          );
          if (!permittedPushEndpoint(sub.endpoint)) return;
          try {
            await webPush.sendNotification(
              sub,
              JSON.stringify({ kind: 'operations' }),
              {
                TTL: 120,
                topic: 'dineflow-operations',
                timeout: 5000,
                vapidDetails: config,
              },
            );
          } catch (error) {
            if (
              typeof error === 'object' &&
              error !== null &&
              'statusCode' in error &&
              (error.statusCode === 410 || error.statusCode === 404)
            ) {
              await runtime.run(async (db) => {
                await setScope(db, row);
                await setFlag(db, 'notification_recipient', row.recipient);
                await db.query(
                  'DELETE FROM dineflow.push_subscriptions WHERE recipient=$1 AND sealed_subscription=$2',
                  [row.recipient, row.sealed],
                );
              });
            }
          }
        }),
      );
    } catch {
      // Browser push is optional and errors may contain a subscription URL.
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(() => void processBatch(), 60000);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
}
