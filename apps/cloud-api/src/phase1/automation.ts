import { technicalAlertKind } from '@dineflow/contracts';
import type { AutomationOperation, Scope } from '@dineflow/contracts';
import {
  localClock,
  lookupQr,
  publicTable,
  restaurantIsOpen,
} from './dining.ts';
import { mediaUrl } from './media.ts';
import { categoriesIn, itemsIn, requireStandalone } from './menu.ts';
import { readAutomation, notificationHandlers } from './notification-feed.ts';
import { integrationHandlers } from './integration-settings.ts';
import { pushHandlers } from './browser-push.ts';
import { readRestaurant } from './organization.ts';
import { authorized, parameter } from './request.ts';
import type { Handlers } from './request.ts';
import {
  audit,
  fail,
  identityAudit,
  one,
  required,
  setFlag,
  setScope,
  timestamp,
} from './runtime.ts';
import type { Sql } from './runtime.ts';

function displayId(db: Sql) {
  return one<{ id: string }>(
    db,
    'SELECT display_id AS id FROM dineflow.menu_displays WHERE enabled',
  );
}
async function publicDisplayUrl(db: Sql, base: URL) {
  const display = await displayId(db);
  if (!display) return null;
  const url = new URL(base.href);
  url.searchParams.set('display', display.id);
  url.hash = '';
  return url.href;
}

async function demo(db: Sql) {
  const row = await one<{ enabled: boolean }>(
    db,
    'SELECT enabled FROM dineflow.automation_demo',
  );
  return { enabled: row?.enabled ?? false };
}

export const automationHandlers: Handlers<AutomationOperation> = {
  ...notificationHandlers,
  ...integrationHandlers,
  ...pushHandlers,
  branchAutomation(ctx) {
    return authorized(ctx, async ({ db }) => ({
      settings: await readAutomation(db),
      displayUrl: await publicDisplayUrl(db, ctx.runtime.publicUrl),
    }));
  },
  saveAutomation(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const input = ctx.body;
      const ids = [
        ...new Set([
          ...input.featured,
          ...input.recommendations.flatMap(({ item, addOn }) => [item, addOn]),
        ]),
      ];
      const { rows } = await db.query<{ id: string }>(dbQuery, [ids]);
      if (
        ids.length !== rows.length ||
        input.recommendations.some(({ item, addOn }) => item === addOn)
      )
        fail(
          400,
          'INVALID_INPUT',
          'Choose valid branch menu items with distinct add-ons',
        );
      await db.query(
        `
        INSERT INTO dineflow.branch_automation(restaurant_id,branch_id,settings)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1::jsonb)
        ON CONFLICT(restaurant_id,branch_id) DO UPDATE SET settings=excluded.settings`,
        [JSON.stringify(input)],
      );
      await db.query(
        `
        INSERT INTO dineflow.menu_displays(restaurant_id,branch_id,enabled)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1)
        ON CONFLICT(restaurant_id,branch_id) DO UPDATE SET enabled=excluded.enabled`,
        [input.displayEnabled],
      );
      await audit(
        db,
        actor,
        'automation.settings_saved',
        parameter(ctx, 'branchId'),
      );
      return { ok: true };
    });
  },
  async publicAutomation({ runtime, body }) {
    const { link, hashed } = await lookupQr(runtime, body.qrToken);
    return runtime.run(async (db) => {
      await publicTable(db, link, hashed, false);
      const settings = await readAutomation(db);
      const { rows } = await db.query<{ id: string }>(`
        SELECT i.menu_item_id AS id FROM dineflow.order_items i
        JOIN dineflow.operational_orders o USING(restaurant_id,branch_id,order_id)
        WHERE o.created_at>now()-interval '30 days'
          AND o.status IN ('accepted','in_progress','ready','completed')
        GROUP BY i.menu_item_id ORDER BY sum(i.quantity) DESC,i.menu_item_id LIMIT 8`);
      return {
        whatsapp: settings.whatsapp,
        message: settings.message,
        displayUrl: await publicDisplayUrl(db, runtime.publicUrl),
        suggestions: {
          featured: settings.featured,
          recommendations: settings.recommendations,
        },
        popular: rows.map((row) => row.id),
      };
    });
  },
  async digitalMenu(ctx) {
    const id = parameter(ctx, 'displayId');
    const { runtime } = ctx;
    const scope = required(
      await runtime.lookup(async (db) => {
        await setFlag(db, 'lookup_digest', id);
        return one<Scope>(
          db,
          `SELECT restaurant_id AS "restaurantId",branch_id AS "branchId"
        FROM dineflow.menu_displays WHERE display_id=$1 AND enabled`,
          [id],
        );
      }),
      'Menu display unavailable',
    );
    return runtime.run(async (db) => {
      await setScope(db, scope);
      if ((await displayId(db))?.id !== id)
        fail(404, 'NOT_FOUND', 'Menu display unavailable');
      const restaurant = await readRestaurant(db);
      const branch = required(
        await one<{ name: string; timezone: string }>(
          db,
          'SELECT name,timezone FROM dineflow.branches WHERE active',
        ),
      );
      if (restaurant.status !== 'active')
        fail(404, 'NOT_FOUND', 'Menu display unavailable');
      requireStandalone(restaurant.mode);
      const clock = localClock(branch.timezone);
      const categories = await categoriesIn(db, true, clock);
      const catalog = await itemsIn(db, undefined, 50, clock, true);
      const settings = await readAutomation(db);
      const names = new Map(categories.map((row) => [row.id, row.name]));
      return {
        restaurant: restaurant.branding.displayName,
        branch: branch.name,
        currency: restaurant.currency,
        language: restaurant.language,
        open: restaurantIsOpen(restaurant.hours, restaurant.timezone),
        featured: settings.featured,
        contact: { whatsapp: settings.whatsapp, message: settings.message },
        items: catalog.items.map((item) => ({
          id: item.id,
          category: names.get(item.categoryId) ?? '',
          name: item.name,
          priceMinor: item.priceMinor,
          imageUrl: mediaUrl(runtime, scope, item.imageId),
        })),
      };
    });
  },
  founderDemo(ctx) {
    return authorized(ctx, ({ db }) => demo(db));
  },
  saveFounderDemo(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await db.query(
        `INSERT INTO dineflow.automation_demo(singleton,enabled) VALUES(true,$1)
        ON CONFLICT(singleton) DO UPDATE SET enabled=excluded.enabled`,
        [ctx.body.enabled],
      );
      await identityAudit(db, actor.id, 'automation.demo_settings_changed');
      return { ok: true };
    });
  },
  publicDemo({ runtime }) {
    return runtime.run(demo);
  },
  technicalAlerts(ctx) {
    return authorized(ctx, async ({ db }) => {
      const { rows } = await db.query<{
        kind: string;
        count: number;
        seenAt: Date;
        sentAt: Date | null;
      }>(`
        SELECT kind,count,last_seen_at AS "seenAt",delivered_at AS "sentAt" FROM dineflow.technical_alerts
        ORDER BY last_seen_at DESC LIMIT 5`);
      return {
        items: rows.map((row) => ({
          ...row,
          kind: technicalAlertKind.parse(row.kind),
          seenAt: timestamp(row.seenAt),
          sentAt: row.sentAt ? timestamp(row.sentAt) : null,
        })),
      };
    });
  },
};
const dbQuery =
  'SELECT menu_item_id AS id FROM dineflow.menu_items WHERE archived_at IS NULL AND menu_item_id=ANY($1::uuid[])';
