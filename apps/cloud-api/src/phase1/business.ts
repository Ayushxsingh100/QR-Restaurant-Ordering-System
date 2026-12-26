import { businessFeature } from '@dineflow/contracts';
import type { BusinessOperation, businessEndpoints } from '@dineflow/contracts';
import type { z } from 'zod';
import { authorized, parameter, scopeOf } from './request.ts';
import type { Handlers } from './request.ts';
import {
  audit,
  fail,
  identityAudit,
  one,
  paginate,
  required,
  setFlag,
  setScope,
  timestamp,
} from './runtime.ts';
import type { Sql } from './runtime.ts';
import {
  businessSettings,
  currentUsage,
  guardTenantStop,
  requireFeature,
  saveSetting,
} from './business-policy.ts';
import { makeReport, orderCsv, orderTotals } from './business-reports.ts';
import {
  eligibleThemes,
  pickRelease,
  presentationFor,
  readPlatform,
  safeVisual,
  visualHandlers,
} from './visual-themes.ts';
import { allocateInvite, readRestaurant } from './organization.ts';
import { lookupQr, publicTable, qrResult } from './dining.ts';
import { logoUrl } from './media.ts';
import release from '../../../../package.json' with { type: 'json' };
import { unseal } from './secrets.ts';
import { menuClock, requireStandalone } from './menu.ts';

type Tenant = z.output<
  typeof businessEndpoints.founderTenant.response
>['tenant'];
type Feedback = z.output<
  typeof businessEndpoints.businessFeedback.response
>['items'][number];
type Grant = z.output<typeof businessEndpoints.grantSupport.response>;
type GrantRow = Omit<Grant, 'createdAt' | 'expiresAt' | 'revokedAt'> & {
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
};
const grantProjection = `g.grant_id AS id,g.branch_id AS "branchId",b.name AS branch,g.reason,g.created_at AS "createdAt",
  g.expires_at AS "expiresAt",g.revoked_at AS "revokedAt"`;
const grantFrom =
  'FROM dineflow.support_grants g JOIN dineflow.branches b USING(restaurant_id,branch_id)';
function grantShape(row: GrantRow): Grant {
  return {
    ...row,
    createdAt: timestamp(row.createdAt),
    expiresAt: timestamp(row.expiresAt),
    revokedAt: row.revokedAt ? timestamp(row.revokedAt) : null,
  };
}
const tenantProjection = `r.restaurant_id AS id,r.name,r.slug,r.mode,r.status,r.customization,r.archived_at IS NOT NULL AS archived,
  (SELECT count(*)::int FROM dineflow.branches b WHERE b.restaurant_id=r.restaurant_id) AS branches`;
async function tenantScope(db: Sql, restaurantId: string) {
  await db.query("SELECT set_config('dineflow.restaurant_id',$1,true)", [
    restaurantId,
  ]);
  required(
    await one(
      db,
      'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=$1',
      [restaurantId],
    ),
    'Restaurant unavailable',
  );
}
async function verifiedBranch(db: Sql, restaurantId: string, branchId: string) {
  await setScope(db, { restaurantId, branchId });
  required(
    await one(
      db,
      'SELECT branch_id FROM dineflow.branches WHERE restaurant_id=$1 AND branch_id=$2',
      [restaurantId, branchId],
    ),
    'Branch unavailable',
  );
}
async function grants(db: Sql) {
  const { rows } = await db.query<GrantRow>(
    `SELECT ${grantProjection} ${grantFrom} ORDER BY g.created_at DESC LIMIT 30`,
  );
  return rows.map(grantShape);
}

export const businessHandlers: Handlers<BusinessOperation> = {
  ...visualHandlers,
  listKitchenStations(ctx) {
    return authorized(ctx, async ({ db }) =>
      required(
        await one<{ names: string[] }>(
          db,
          'SELECT kitchen_stations AS names FROM dineflow.branches WHERE branch_id=dineflow.current_branch()',
        ),
        'Branch unavailable',
      ),
    );
  },
  setKitchenStations(ctx) {
    return authorized(ctx, async (auth) => {
      const { db, actor } = auth;
      requireStandalone((await readRestaurant(db)).mode);
      await requireFeature(db, 'menu', true);
      const { branchId } = scopeOf(auth);
      await db.query(
        'UPDATE dineflow.branches SET kitchen_stations=$1::jsonb WHERE branch_id=dineflow.current_branch()',
        [JSON.stringify(ctx.body.names)],
      );
      await audit(db, actor, 'kitchen.stations_changed', branchId);
      return ctx.body;
    });
  },
  businessSummary(ctx) {
    return authorized(ctx, ({ db }) => makeReport(db));
  },
  businessAnalytics(ctx) {
    return authorized(ctx, async ({ db }) => {
      await requireFeature(db, 'analytics', true);
      return makeReport(db, ctx.query);
    });
  },
  branchComparison(ctx) {
    return authorized(ctx, async (auth) => {
      const { db, staffId } = auth;
      const { restaurantId } = scopeOf(auth);
      await setFlag(db, 'directory', 'yes');
      await setFlag(db, 'inventory', 'yes');
      const { rows } = await db.query<{ id: string; name: string }>(
        `SELECT b.branch_id AS id,b.name FROM dineflow.branches b
        JOIN dineflow.staff_memberships m USING(restaurant_id,branch_id)
        WHERE b.restaurant_id=$1 AND m.staff_id=$2 AND m.role='owner' AND m.disabled_at IS NULL ORDER BY b.name LIMIT 50`,
        [restaurantId, staffId],
      );
      await setFlag(db, 'inventory', '');
      await setFlag(db, 'directory', '');
      await requireFeature(db, 'analytics', true);
      const { currency } = await readRestaurant(db);
      const items = [];
      for (const branch of rows) {
        await setScope(db, { restaurantId, branchId: branch.id });
        items.push({
          ...branch,
          ...(await orderTotals(db, ctx.query)),
          currency,
        });
      }
      return { items };
    });
  },
  operationalExport(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'analytics', true);
      const report = await orderCsv(db, ctx.query);
      await audit(
        db,
        actor,
        'operations.csv_export',
        ctx.query.from + '/' + ctx.query.to,
      );
      return report;
    });
  },
  businessFeedback(ctx) {
    return authorized(ctx, async ({ db }) => {
      const { cursor, limit, review } = ctx.query;
      const { rows } = await db.query<
        Omit<Feedback, 'createdAt'> & { createdAt: Date }
      >(
        `
        SELECT f.feedback_id AS id,s.label AS "table",f.rating,f.comment,f.created_at AS "createdAt",f.reviewed_at IS NOT NULL AS reviewed,f.review_note AS note
        FROM dineflow.feedback f JOIN dineflow.dining_sessions d USING(restaurant_id,branch_id,session_id)
        JOIN dineflow.ordering_tables t USING(restaurant_id,branch_id,table_id) JOIN dineflow.standalone_tables s USING(restaurant_id,branch_id,standalone_table_id)
        WHERE ($1::uuid IS NULL OR (f.created_at,f.feedback_id)<(SELECT created_at,feedback_id FROM dineflow.feedback WHERE feedback_id=$1))
        AND ($2='all' OR (f.reviewed_at IS NULL)=($2='pending'))
        ORDER BY f.created_at DESC,f.feedback_id DESC LIMIT $3`,
        [cursor ?? null, review, limit + 1],
      );
      return paginate(
        rows.map((row) => ({ ...row, createdAt: timestamp(row.createdAt) })),
        limit,
      );
    });
  },
  reviewFeedback(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const id = parameter(ctx, 'feedbackId');
      required(
        await one(
          db,
          `UPDATE dineflow.feedback SET review_note=$2,reviewed_at=CASE WHEN $3 THEN now() ELSE NULL END
        WHERE feedback_id=$1 RETURNING feedback_id`,
          [id, ctx.body.note, ctx.body.reviewed],
        ),
        'Feedback unavailable',
      );
      await audit(db, actor, 'feedback.reviewed', id);
      return { ok: true };
    });
  },
  floorLayout(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const { id, x, y } = ctx.body;
      required(
        await one(
          db,
          `UPDATE dineflow.standalone_tables s SET floor_x=$2,floor_y=$3 FROM dineflow.ordering_tables t
        WHERE t.table_id=$1 AND (s.restaurant_id,s.branch_id,s.standalone_table_id)=(t.restaurant_id,t.branch_id,t.standalone_table_id)
        RETURNING s.standalone_table_id`,
          [id, x, y],
        ),
        'Table unavailable',
      );
      await audit(db, actor, 'table.position_changed', id);
      return { ok: true };
    });
  },
  bulkQr(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'qr', true);
      const { rows } = await db.query<{
        id: string;
        label: string;
        secret: string | null;
      }>(
        `SELECT t.table_id AS id,s.label,q.encrypted_token AS secret
        FROM dineflow.ordering_tables t JOIN dineflow.standalone_tables s USING(restaurant_id,branch_id,standalone_table_id)
        LEFT JOIN dineflow.qr_tokens q ON q.restaurant_id=t.restaurant_id AND q.branch_id=t.branch_id AND q.table_id=t.table_id
        AND q.revoked_at IS NULL AND (q.expires_at IS NULL OR q.expires_at>now()) AND t.disabled_at IS NULL
        WHERE t.table_id=ANY($1::uuid[]) ORDER BY s.sort_order,s.label`,
        [ctx.body.ids],
      );
      const cards = [];
      for (const { id, label, secret } of rows) {
        if (secret) await audit(db, actor, 'table.qr_bulk_retrieved', id);
        cards.push({
          id,
          label,
          url: secret
            ? qrResult(ctx.runtime, unseal(ctx.runtime.key, 'qr:' + id, secret))
                .url
            : null,
        });
      }
      return { cards };
    });
  },
  menuBatch(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      await requireFeature(db, 'menu', true);
      const { kind, changes } = ctx.body;
      if (new Set(changes.map((item) => item.id)).size !== changes.length)
        fail(400, 'INVALID_INPUT', 'Each menu record must occur exactly once');
      await menuClock(db, true);
      const payload = JSON.stringify(changes);
      const recordset =
        'jsonb_to_recordset($1::jsonb) AS c(id uuid,"order" int,available boolean)';
      const { rows } = await db.query(
        kind === 'category'
          ? `UPDATE dineflow.menu_categories m SET sort_order=COALESCE(c."order",m.sort_order),visible=COALESCE(c.available,m.visible)
         FROM ${recordset} WHERE m.category_id=c.id AND m.archived_at IS NULL RETURNING m.category_id`
          : `UPDATE dineflow.menu_items m SET sort_order=COALESCE(c."order",m.sort_order)
         FROM ${recordset} WHERE m.menu_item_id=c.id AND m.archived_at IS NULL RETURNING m.menu_item_id`,
        [payload],
      );
      if (rows.length !== changes.length)
        fail(
          404,
          'NOT_FOUND',
          'Some menu records are outside the active branch',
        );
      if (kind === 'item')
        await db.query(
          `UPDATE dineflow.standalone_items s SET available=c.available
        FROM ${recordset} JOIN dineflow.menu_items m ON m.menu_item_id=c.id
        WHERE c.available IS NOT NULL AND (s.restaurant_id,s.branch_id,s.standalone_item_id)=(m.restaurant_id,m.branch_id,m.standalone_item_id)`,
          [payload],
        );
      await audit(
        db,
        actor,
        'menu.batch_' + kind,
        changes.map((entry) => entry.id).join(','),
      );
      return { ok: true };
    });
  },
  appearanceSettings(ctx) {
    return authorized(ctx, async ({ db }) => ({
      appearance: (await businessSettings(db)).appearance,
    }));
  },
  categorySchedule(ctx) {
    return authorized(ctx, async ({ db }) =>
      required(
        await one<z.output<typeof businessEndpoints.categorySchedule.response>>(
          db,
          'SELECT weekly_hours AS windows FROM dineflow.menu_categories WHERE category_id=$1 AND archived_at IS NULL',
          [parameter(ctx, 'categoryId')],
        ),
      ),
    );
  },
  updateCategorySchedule(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await requireFeature(db, 'menu', true);
      await menuClock(db, true);
      const categoryId = parameter(ctx, 'categoryId');
      required(
        await one(
          db,
          'UPDATE dineflow.menu_categories SET weekly_hours=$2::jsonb WHERE category_id=$1 AND archived_at IS NULL RETURNING category_id',
          [categoryId, JSON.stringify(ctx.body.windows)],
        ),
        'Category unavailable',
      );
      await audit(db, actor, 'category.schedule_updated', categoryId);
      return { ok: true };
    });
  },
  restaurantBrand(ctx) {
    return authorized(ctx, async (auth) => {
      const { db } = auth;
      const { restaurantId } = scopeOf(auth);
      const { appearance, branding, policy } = await businessSettings(db);
      const current = await one<{
        themeId: string;
        version: string;
        revision: number;
      }>(
        db,
        `SELECT theme_id AS "themeId",version::text,assignment_revision AS revision
        FROM dineflow.restaurant_theme_assignments WHERE restaurant_id=$1`,
        [restaurantId],
      );
      const editable = (await readRestaurant(db)).customization === 'branding';
      return {
        appearance,
        branding,
        editable,
        hideAllowed: policy.hidePlatformAllowed,
        themes: policy.delegateThemes
          ? await eligibleThemes(db, restaurantId)
          : [],
        assignment: current
          ? { themeId: current.themeId, version: current.version }
          : null,
        revision: current?.revision ?? 0,
      };
    });
  },
  updateRestaurantBrand(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const { appearance, branding } = ctx.body;
      if (branding) {
        if ((await readRestaurant(db)).customization !== 'branding')
          fail(
            403,
            'FORBIDDEN',
            'Brand customization requires founder delegation',
          );
        const { policy } = await businessSettings(db);
        if (branding.hidePlatform && !policy.hidePlatformAllowed)
          fail(
            403,
            'FORBIDDEN',
            'Platform branding visibility requires founder permission',
          );
        if (branding.bannerMediaId)
          required(
            await one(
              db,
              'SELECT media_id FROM dineflow.media_assets WHERE media_id=$1',
              [branding.bannerMediaId],
            ),
            'Banner image unavailable',
          );
        await saveSetting(db, 'branding', branding);
      }
      await saveSetting(db, 'appearance', appearance);
      await audit(
        db,
        actor,
        'restaurant.appearance_updated',
        'business-settings',
      );
      return { ok: true };
    });
  },
  selectRestaurantTheme(ctx) {
    return authorized(ctx, async (auth) => {
      const { db, actor } = auth;
      const { restaurantId } = scopeOf(auth);
      await db.query(
        'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=$1 FOR UPDATE',
        [restaurantId],
      );
      if (!(await businessSettings(db)).policy.delegateThemes)
        fail(403, 'FORBIDDEN', 'Founder theme delegation is required');
      const { themeId, version, revision } = ctx.body;
      const release = await pickRelease(db, { themeId, version }, restaurantId);
      const current = await one<{ revision: number }>(
        db,
        'SELECT assignment_revision AS revision FROM dineflow.restaurant_theme_assignments WHERE restaurant_id=$1',
        [restaurantId],
      );
      if ((current?.revision ?? 0) !== revision)
        fail(409, 'STALE_REVISION', 'Theme assignment changed');
      await db.query(
        `INSERT INTO dineflow.restaurant_theme_assignments(restaurant_id,theme_id,version,configuration,assignment_revision)
        VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT(restaurant_id) DO UPDATE
        SET theme_id=EXCLUDED.theme_id,version=EXCLUDED.version,configuration=EXCLUDED.configuration,assignment_revision=EXCLUDED.assignment_revision,updated_at=now()`,
        [
          restaurantId,
          themeId,
          version,
          JSON.stringify(release.config),
          revision + 1,
        ],
      );
      await audit(
        db,
        actor,
        'restaurant.theme_selected',
        themeId + '@' + version,
      );
      return { ok: true };
    });
  },
  supportGrants(ctx) {
    return authorized(ctx, async ({ db }) => ({ items: await grants(db) }));
  },
  grantSupport(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const row = required(
        await one<{ id: string }>(
          db,
          `INSERT INTO dineflow.support_grants(restaurant_id,branch_id,reason,granted_by,expires_at)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,now()+$3*interval '1 minute') RETURNING grant_id AS id`,
          [ctx.body.reason, actor.id, ctx.body.minutes],
        ),
      );
      await audit(db, actor, 'support.granted', row.id);
      return grantShape(
        required(
          await one<GrantRow>(
            db,
            `SELECT ${grantProjection} ${grantFrom} WHERE g.grant_id=$1`,
            [row.id],
          ),
        ),
      );
    });
  },
  revokeSupport(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const grant = parameter(ctx, 'grantId');
      required(
        await one(
          db,
          'UPDATE dineflow.support_grants SET revoked_at=COALESCE(revoked_at,now()) WHERE grant_id=$1 RETURNING grant_id',
          [grant],
        ),
      );
      await audit(db, actor, 'support.revoked', grant);
      return { ok: true };
    });
  },
  founderDirectory(ctx) {
    return authorized(ctx, async ({ db }) => {
      await setFlag(db, 'platform_directory', 'yes');
      const { cursor, search, status, limit } = ctx.query;
      const { rows } = await db.query<Tenant>(
        `SELECT ${tenantProjection} FROM dineflow.restaurants r
        WHERE ($1::uuid IS NULL OR r.restaurant_id>$1) AND ($2::text IS NULL OR r.name ILIKE '%'||$2||'%' OR r.slug ILIKE '%'||$2||'%')
        AND ($3::text IS NULL OR CASE WHEN r.archived_at IS NOT NULL THEN 'archived' ELSE r.status END=$3)
        ORDER BY r.restaurant_id LIMIT $4`,
        [cursor ?? null, search ?? null, status ?? null, limit + 1],
      );
      return paginate(rows, limit);
    });
  },
  async founderDashboard(ctx) {
    const [capacity, backup] = await Promise.all([
      ctx.runtime.capacity?.().catch(() => undefined),
      ctx.runtime.backupStatus?.().catch(() => undefined),
    ]);
    return authorized(ctx, async ({ db }) => {
      await setFlag(db, 'platform_directory', 'yes');
      const counts = required(
        await one<{
          restaurants: number;
          active: number;
          archived: number;
          branches: number;
        }>(
          db,
          `SELECT count(*)::int AS restaurants,
        count(*) FILTER (WHERE status='active')::int AS active,count(*) FILTER (WHERE archived_at IS NOT NULL)::int AS archived,
        (SELECT count(*)::int FROM dineflow.branches) AS branches FROM dineflow.restaurants`,
        ),
      );
      const platform = await readPlatform(db);
      const percent = Math.max(
        capacity?.database.percent ?? 0,
        capacity?.storage.percent ?? 0,
      );
      const warning = [...platform.warningThresholds]
        .sort((a, b) => Number(b) - Number(a))
        .find((level) => percent >= Number(level));
      return {
        ...counts,
        release: 'DineFlow QR ' + release.version + ' · API v1',
        database: 'reachable',
        uptimeSeconds: Math.floor(process.uptime()),
        databaseBytes: capacity?.database.bytes ?? null,
        databasePercent: capacity?.database.percent ?? null,
        storagePercent: capacity?.storage.percent ?? null,
        capacityWarning: warning ?? null,
        ...(backup ? { backup } : {}),
        platform,
      };
    });
  },
  founderTenant(ctx) {
    return authorized(ctx, async ({ db }) => {
      const id = parameter(ctx, 'restaurantId');
      await tenantScope(db, id);
      await setFlag(db, 'directory', 'yes');
      const tenant = required(
        await one<Tenant>(
          db,
          `SELECT ${tenantProjection} FROM dineflow.restaurants r WHERE r.restaurant_id=$1`,
          [id],
        ),
      );
      const { rows: branches } = await db.query<{
        id: string;
        name: string;
        active: boolean;
      }>(
        'SELECT branch_id AS id,name,active FROM dineflow.branches ORDER BY name LIMIT 50',
      );
      const support = await grants(db);
      return {
        tenant,
        policy: (await businessSettings(db)).policy,
        usage: await currentUsage(db),
        branches,
        grants: support,
      };
    });
  },
  founderBranches(ctx) {
    return authorized(ctx, async ({ db }) => {
      await tenantScope(db, parameter(ctx, 'restaurantId'));
      await setFlag(db, 'directory', 'yes');
      const { cursor, limit } = ctx.query;
      const { rows } = await db.query<{
        id: string;
        name: string;
        active: boolean;
      }>(
        `SELECT branch_id AS id,name,active FROM dineflow.branches
        WHERE ($1::uuid IS NULL OR branch_id>$1) ORDER BY branch_id LIMIT $2`,
        [cursor ?? null, limit + 1],
      );
      return paginate(rows, limit);
    });
  },
  putBusinessPolicy(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const id = parameter(ctx, 'restaurantId');
      await tenantScope(db, id);
      await db.query(
        'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=$1 FOR UPDATE',
        [id],
      );
      const policy = ctx.body;
      await saveSetting(db, 'policy', policy);
      await db.query(
        `INSERT INTO dineflow.operational_entitlements(restaurant_id,feature,enabled,valid_until,source)
        SELECT $1,feature,feature=ANY($3::text[]),$4,'phase-3-policy' FROM unnest($2::text[]) feature
        ON CONFLICT(restaurant_id,feature) DO UPDATE SET enabled=EXCLUDED.enabled,valid_until=EXCLUDED.valid_until,source=EXCLUDED.source`,
        [id, businessFeature.options, policy.features, policy.validUntil],
      );
      await db.query(
        `INSERT INTO dineflow.feature_flags(restaurant_id,flag,enabled)
        SELECT $1,feature,feature=ANY($3::text[]) FROM unnest($2::text[]) feature
        ON CONFLICT(restaurant_id,flag) DO UPDATE SET enabled=EXCLUDED.enabled`,
        [id, businessFeature.options, policy.features],
      );
      await identityAudit(db, actor.id, 'tenant.entitlements_updated', id);
      return policy;
    });
  },
  setTenantArchive(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const id = parameter(ctx, 'restaurantId');
      await tenantScope(db, id);
      const current = required(
        await one<{ slug: string }>(
          db,
          'SELECT slug FROM dineflow.restaurants WHERE restaurant_id=$1 FOR UPDATE',
          [id],
        ),
      );
      if (ctx.body.slug !== current.slug)
        fail(400, 'INVALID_INPUT', 'The restaurant slug did not match');
      if (ctx.body.archived) await guardTenantStop(db);
      await db.query(
        "UPDATE dineflow.restaurants SET status='suspended',archived_at=CASE WHEN $2 THEN COALESCE(archived_at,now()) ELSE NULL END WHERE restaurant_id=$1",
        [id, ctx.body.archived],
      );
      await identityAudit(
        db,
        actor.id,
        ctx.body.archived ? 'tenant.archived' : 'tenant.restored',
        id + '/' + ctx.body.reason,
      );
      return { ok: true };
    });
  },
  provisionOwner(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      await verifiedBranch(
        db,
        parameter(ctx, 'restaurantId'),
        parameter(ctx, 'branchId'),
      );
      const invitation = await allocateInvite(
        db,
        { ...ctx.body, role: 'owner' },
        true,
      );
      await audit(db, actor, 'owner.invited', invitation.staffId);
      return invitation.receipt;
    });
  },
  branchOwners(ctx) {
    return authorized(ctx, async ({ db }) => {
      await verifiedBranch(
        db,
        parameter(ctx, 'restaurantId'),
        parameter(ctx, 'branchId'),
      );
      const { cursor, limit } = ctx.query;
      const { rows } = await db.query<{
        id: string;
        name: string;
        email: string;
        active: boolean;
      }>(
        `SELECT m.staff_id AS id,p.display_name AS name,i.email,
        (m.disabled_at IS NULL AND i.active) AS active FROM dineflow.staff_memberships m
        JOIN dineflow.staff_profiles p USING(restaurant_id,staff_id) JOIN dineflow.identities i ON i.identity_id::text=p.identity_subject
        WHERE m.role='owner' AND ($1::uuid IS NULL OR m.staff_id>$1) ORDER BY m.staff_id LIMIT $2`,
        [cursor ?? null, limit + 1],
      );
      return paginate(rows, limit);
    });
  },
  branchOwnerAccess(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const restaurant = parameter(ctx, 'restaurantId');
      await verifiedBranch(db, restaurant, parameter(ctx, 'branchId'));
      await db.query(
        'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=$1 FOR UPDATE',
        [restaurant],
      );
      const staff = parameter(ctx, 'staffId');
      const row = required(
        await one<{ enabled: boolean; established: boolean }>(
          db,
          `SELECT m.disabled_at IS NULL AS enabled,(i.active AND i.password_hash IS NOT NULL) AS established
        FROM dineflow.staff_memberships m JOIN dineflow.staff_profiles p USING(restaurant_id,staff_id) JOIN dineflow.identities i ON i.identity_id::text=p.identity_subject
        WHERE m.staff_id=$1 AND m.role='owner' FOR UPDATE OF m`,
          [staff],
        ),
        'Owner unavailable',
      );
      if (ctx.body.active && !row.established)
        fail(
          409,
          'CONFLICT',
          'The owner must accept their invitation before activation',
        );
      if (
        !ctx.body.active &&
        row.enabled &&
        !(await one(
          db,
          `SELECT 1 FROM dineflow.staff_memberships m JOIN dineflow.staff_profiles p USING(restaurant_id,staff_id)
        JOIN dineflow.identities i ON i.identity_id::text=p.identity_subject WHERE m.role='owner' AND m.disabled_at IS NULL
        AND m.staff_id<>$1 AND i.active AND i.password_hash IS NOT NULL LIMIT 1`,
          [staff],
        ))
      )
        fail(409, 'CONFLICT', 'Keep at least one active owner in the branch');
      if (!ctx.body.active)
        await db.query(
          "UPDATE dineflow.staff_invitations SET consumed_at=now() WHERE staff_id=$1 AND role='owner' AND consumed_at IS NULL",
          [staff],
        );
      await db.query(
        "UPDATE dineflow.staff_memberships SET disabled_at=CASE WHEN $2 THEN NULL ELSE COALESCE(disabled_at,now()) END WHERE staff_id=$1 AND role='owner'",
        [staff, ctx.body.active],
      );
      await audit(
        db,
        actor,
        ctx.body.active ? 'owner.activated' : 'owner.disabled',
        staff,
      );
      return { ok: true };
    });
  },
  clearThemeAssignment(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const restaurant = parameter(ctx, 'restaurantId');
      const { branchId, revision } = ctx.body;
      if (branchId) await verifiedBranch(db, restaurant, branchId);
      else await tenantScope(db, restaurant);
      await db.query(
        'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=$1 FOR UPDATE',
        [restaurant],
      );
      const table = branchId
        ? 'branch_theme_assignments'
        : 'restaurant_theme_assignments';
      const scope = branchId
        ? 'restaurant_id=dineflow.current_restaurant() AND branch_id=dineflow.current_branch()'
        : 'restaurant_id=dineflow.current_restaurant()';
      const row = await one<{ revision: number }>(
        db,
        `SELECT assignment_revision AS revision FROM dineflow.${table} WHERE ${scope}`,
      );
      if ((row?.revision ?? 0) !== revision)
        fail(409, 'STALE_REVISION', 'The theme assignment changed');
      if (row) await db.query(`DELETE FROM dineflow.${table} WHERE ${scope}`);
      await identityAudit(
        db,
        actor.id,
        'theme.assignment_cleared',
        restaurant + '/' + (branchId ?? 'default'),
      );
      return { ok: true };
    });
  },
  founderAudit(ctx) {
    return authorized(ctx, async ({ db }) => {
      await setFlag(db, 'platform_directory', 'yes');
      const { cursor, search, restaurantId, limit } = ctx.query;
      const { rows } = await db.query<{
        id: string;
        at: Date;
        actor: string | null;
        action: string;
        target: string | null;
      }>(
        `
        SELECT * FROM (
          SELECT audit_id AS id,created_at AS at,actor_id::text AS actor,action,target
          FROM dineflow.identity_audit WHERE ($3::uuid IS NULL OR split_part(target,'/',1)=$3::text)
          UNION ALL SELECT audit_id,created_at,actor_ref,action,target_ref FROM dineflow.audit_log
          WHERE ($3::uuid IS NULL OR restaurant_id=$3)
        ) log WHERE ($1::uuid IS NULL OR id<$1) AND ($2::text IS NULL OR action ILIKE '%'||$2||'%' OR target ILIKE '%'||$2||'%')
        ORDER BY id DESC LIMIT $4`,
        [cursor ?? null, search ?? null, restaurantId ?? null, limit + 1],
      );
      return paginate(
        rows.map((row) => ({ ...row, at: timestamp(row.at) })),
        limit,
      );
    });
  },
  founderSupport(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const restaurantId = parameter(ctx, 'restaurantId');
      const branchId = parameter(ctx, 'branchId');
      const grantId = parameter(ctx, 'grantId');
      await verifiedBranch(db, restaurantId, branchId);
      if (
        !(await one(
          db,
          `SELECT grant_id FROM dineflow.support_grants WHERE grant_id=$1 AND branch_id=$2 AND revoked_at IS NULL AND expires_at>now() FOR SHARE`,
          [grantId, branchId],
        ))
      )
        fail(403, 'FORBIDDEN', 'An unexpired owner support grant is required');
      const report = await makeReport(db, ctx.body);
      await identityAudit(
        db,
        actor.id,
        'support.report_accessed',
        restaurantId + '/' + branchId + '/' + grantId,
      );
      return report;
    });
  },
  platformSettings(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const { defaultTheme } = ctx.body;
      if (defaultTheme) await pickRelease(db, defaultTheme, undefined);
      await db.query(
        `INSERT INTO dineflow.platform_settings(singleton,configuration) VALUES(true,$1::jsonb)
        ON CONFLICT(singleton) DO UPDATE SET configuration=EXCLUDED.configuration`,
        [JSON.stringify(ctx.body)],
      );
      await identityAudit(
        db,
        actor.id,
        'platform.settings_changed',
        'platform',
      );
      return ctx.body;
    });
  },
  async publicPresentation(ctx) {
    const { link, hashed } = await lookupQr(ctx.runtime, ctx.body.qrToken);
    return ctx.runtime.run(async (db) => {
      await publicTable(db, link, hashed, false);
      const { policy, branding } = await businessSettings(db);
      const theme = await presentationFor(db);
      const profile = await readRestaurant(db);
      return {
        theme: safeVisual(theme?.visual),
        branding: {
          ...branding,
          hidePlatform: branding.hidePlatform && policy.hidePlatformAllowed,
        },
        bannerUrl: await logoUrl(ctx.runtime, db, link, branding.bannerMediaId),
        contactEmail: profile.contactEmail,
        contactPhone: profile.contactPhone,
        platformName: (await readPlatform(db)).name,
      };
    });
  },
};
