import { technicalAlertKind } from '@dineflow/contracts';
import type { AutomationOperation } from '@dineflow/contracts';
import { lookupQr, publicTable } from './dining.ts';
import { readAutomation, notificationHandlers } from './notification-feed.ts';
import { integrationHandlers } from './integration-settings.ts';
import { pushHandlers } from './browser-push.ts';
import { authorized, parameter } from './request.ts';
import type { Handlers } from './request.ts';
import { audit, fail, identityAudit, one, timestamp } from './runtime.ts';
import type { Sql } from './runtime.ts';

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
      settings: {
        ...(await readAutomation(db)),
        displayEnabled: false,
        recommendations: [],
      },
      displayUrl: null,
    }));
  },
  saveAutomation(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const input = { ...ctx.body, displayEnabled: false, recommendations: [] };
      const ids = [...new Set(input.featured)];
      const { rows } = await db.query<{ id: string }>(dbQuery, [ids]);
      if (ids.length !== rows.length)
        fail(400, 'INVALID_INPUT', 'Choose valid branch menu items');
      await db.query(
        `
        INSERT INTO dineflow.branch_automation(restaurant_id,branch_id,settings)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1::jsonb)
        ON CONFLICT(restaurant_id,branch_id) DO UPDATE SET settings=excluded.settings`,
        [JSON.stringify(input)],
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
      return {
        whatsapp: settings.whatsapp,
        message: settings.message,
        displayUrl: null,
        suggestions: {
          featured: settings.featured,
          recommendations: [],
        },
        popular: [],
      };
    });
  },
  async digitalMenu() {
    return fail(404, 'NOT_FOUND', 'Menu display has been retired');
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
