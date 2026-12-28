import { randomInt } from 'node:crypto';
import { createQrToken, digestQrToken } from '@dineflow/qr-engine';
import type { diningSession, table } from '@dineflow/contracts';
import type { z } from 'zod';
import {
  authorized,
  parameter,
  requireDiningPermission,
  throttle,
} from './request.ts';
import type { Handlers } from './request.ts';
import {
  audit,
  bearer,
  fail,
  one,
  paginate,
  required,
  setFlag,
  setScope,
  timestamp,
} from './runtime.ts';
import type { Actor, Runtime, Sql } from './runtime.ts';
import { digest, equals, mac, newSecret, seal, unseal } from './secrets.ts';
import { categoriesIn, itemsIn, menuClock, requireStandalone } from './menu.ts';
import { readRestaurant } from './organization.ts';
import { logoUrl, mediaUrl } from './media.ts';
import { publicTheme } from './themes.ts';
import { limitGrowth, requireFeature } from './business-policy.ts';

type Table = z.output<typeof table>;
type Dining = z.output<typeof diningSession>;
type DiningRow = {
  id: string;
  status: 'active' | 'closed';
  expiresAt: Date;
  pinRequired: boolean;
};
type QrLink = { restaurantId: string; branchId: string; tableId: string };
type GuestLink = { restaurantId: string; branchId: string; sessionId: string };

const tableFields = `SELECT t.table_id AS id,s.label,s.seats,t.disabled_at IS NULL AS active,s.available,s.sort_order AS "sortOrder",
  CASE WHEN s.floor_x IS NULL THEN NULL ELSE jsonb_build_object('x',s.floor_x,'y',s.floor_y) END AS floor
  FROM dineflow.ordering_tables t JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)`;
const diningFields =
  'session_id AS id,status,expires_at AS "expiresAt",pin_mac IS NOT NULL AS "pinRequired"';

function shapeDining(row: DiningRow): Dining {
  return { ...row, expiresAt: timestamp(row.expiresAt) };
}

async function lockTable(db: Sql, tableId: string, active = true) {
  return required(
    await one<{ standalone_table_id: string; active: boolean }>(
      db,
      `
    SELECT standalone_table_id,disabled_at IS NULL AS active FROM dineflow.ordering_tables
    WHERE table_id=$1 AND mode='standalone' AND (NOT $2 OR disabled_at IS NULL) FOR UPDATE`,
      [tableId, active],
    ),
    'Table unavailable',
  );
}

export function qrResult(runtime: Runtime, value: string) {
  const url = new URL(runtime.publicUrl);
  url.hash = `qr=${value}`;
  return { token: value, url: url.href };
}

async function issueQr(runtime: Runtime, db: Sql, tableId: string) {
  const issued = createQrToken();
  await db.query(
    `INSERT INTO dineflow.qr_tokens (restaurant_id,branch_id,table_id,token_digest,encrypted_token)
    VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3)`,
    [tableId, issued.digest, seal(runtime.key, `qr:${tableId}`, issued.token)],
  );
  return qrResult(runtime, issued.token);
}

async function revoke(db: Sql, tableId: string) {
  await db.query(
    'UPDATE dineflow.qr_tokens SET revoked_at=now() WHERE table_id=$1 AND revoked_at IS NULL',
    [tableId],
  );
}

export async function lookupQr(runtime: Runtime, value: string) {
  const hashed = digestQrToken(value);
  const link = await runtime.lookup(async (db) => {
    await setFlag(db, 'lookup_digest', hashed);
    return one<QrLink>(
      db,
      `SELECT restaurant_id AS "restaurantId",branch_id AS "branchId",table_id AS "tableId"
      FROM dineflow.qr_tokens WHERE token_digest=$1`,
      [hashed],
    );
  });
  return { link: required(link, 'Table unavailable'), hashed };
}

export async function publicTable(
  db: Sql,
  link: QrLink,
  hashed: string,
  lock: boolean,
) {
  await setScope(db, link);
  if (lock) await lockTable(db, link.tableId);
  return required(
    await one<{
      table: string;
      branch: string;
      timezone: string;
      available: boolean;
    }>(
      db,
      `
    SELECT s.label AS "table", b.name AS branch,b.timezone,s.available FROM dineflow.qr_tokens q
    JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
    JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)
    JOIN dineflow.branches b USING (restaurant_id,branch_id)
    JOIN dineflow.restaurants r USING (restaurant_id)
    WHERE q.table_id=$1 AND q.token_digest=$2 AND q.revoked_at IS NULL
      AND (q.expires_at IS NULL OR q.expires_at>now()) AND t.disabled_at IS NULL AND b.active AND r.status='active'`,
      [link.tableId, hashed],
    ),
    'Table unavailable',
  );
}

async function openSession(db: Sql, tableId: string) {
  return one<{
    id: string;
    expiresAt: Date;
    pinMac: string | null;
    pinExpiresAt: Date | null;
  }>(
    db,
    `
    SELECT session_id AS id,expires_at AS "expiresAt",pin_mac AS "pinMac",pin_expires_at AS "pinExpiresAt"
    FROM dineflow.dining_sessions WHERE table_id=$1 AND status='active' AND expires_at>now()`,
    [tableId],
  );
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function localClock(timezone: string) {
  const local = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts();
  const field = (name: string) =>
    local.find(({ type }) => type === name)?.value ?? '';
  return {
    day: weekdays.indexOf(field('weekday')),
    time: `${field('hour')}:${field('minute')}`,
  };
}

export function restaurantIsOpen(
  hours: Awaited<ReturnType<typeof readRestaurant>>['hours'],
  timezone: string,
) {
  const clock = localClock(timezone);
  return (
    !hours.length ||
    hours.some(
      ({ day, opens, closes }) =>
        day === clock.day && opens <= clock.time && clock.time < closes,
    )
  );
}

async function protectUnfinished(db: Sql, sessionId: string) {
  await db.query(
    'SELECT session_id FROM dineflow.dining_sessions WHERE session_id=$1 FOR UPDATE',
    [sessionId],
  );
  const pending = await one(
    db,
    "SELECT order_id FROM dineflow.operational_orders WHERE session_id=$1 AND status IN ('submitted','accepted','in_progress','ready') LIMIT 1",
    [sessionId],
  );
  if (pending)
    fail(
      409,
      'CONFLICT',
      'This table has unfinished orders. Serve or resolve them before closing.',
    );
}

export async function closeDiningSession(
  db: Sql,
  actor: Actor,
  sessionId: string,
  ordering: boolean,
  exception?: string,
) {
  requireStandalone((await readRestaurant(db)).mode);
  const current = required(
    await one<{ table_id: string }>(
      db,
      'SELECT table_id FROM dineflow.dining_sessions WHERE session_id=$1',
      [sessionId],
    ),
  );
  await lockTable(db, current.table_id, false);
  if (ordering && !exception) await protectUnfinished(db, sessionId);
  const updated = await one<DiningRow>(
    db,
    `UPDATE dineflow.dining_sessions SET status='closed',version=version+1${exception ? ',close_reason=$2' : ''}
     WHERE session_id=$1 AND status IN ('opening','active','closing') RETURNING ${diningFields}`,
    exception ? [sessionId, exception] : [sessionId],
  );
  if (updated) {
    await db.query(
      'UPDATE dineflow.dining_guests SET revoked_at=now() WHERE session_id=$1 AND revoked_at IS NULL',
      [sessionId],
    );
    await audit(
      db,
      actor,
      exception ? 'dining.closed_exception' : 'dining.closed',
      sessionId,
    );
    return { ...shapeDining(updated), status: 'closed' as const };
  }
  const closed = await one<DiningRow>(
    db,
    `SELECT ${diningFields} FROM dineflow.dining_sessions WHERE session_id=$1 AND status='closed'`,
    [sessionId],
  );
  if (!closed)
    fail(409, 'SESSION_CLOSED', 'Dining session is closed or unavailable');
  return { ...shapeDining(closed), status: 'closed' as const };
}

export const diningHandlers: Handlers<
  | 'listTables'
  | 'createTable'
  | 'updateTable'
  | 'getQr'
  | 'rotateQr'
  | 'revokeQr'
  | 'openDining'
  | 'closeDining'
  | 'publicMenu'
  | 'joinDining'
  | 'guestSession'
> = {
  listTables(ctx) {
    return authorized(ctx, async ({ db }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const { rows } = await db.query<Table>(
        `${tableFields}
        WHERE ($1::uuid IS NULL OR t.table_id>$1) ORDER BY t.table_id LIMIT $2`,
        [ctx.query.cursor ?? null, ctx.query.limit + 1],
      );
      return paginate(rows, ctx.query.limit);
    });
  },
  createTable(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      await requireFeature(db, 'qr', ctx.runtime.business);
      await limitGrowth(db, 'maxTables', ctx.runtime.business);
      const body = ctx.body;
      const source = required(
        await one<{ id: string }>(
          db,
          `INSERT INTO dineflow.standalone_tables
        (restaurant_id,branch_id,label,seats,available,sort_order,floor_x,floor_y)
        VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5,$6) RETURNING standalone_table_id AS id`,
          [
            body.label,
            body.seats,
            body.available,
            body.sortOrder,
            body.floor?.x ?? null,
            body.floor?.y ?? null,
          ],
        ),
      );
      const { id } = required(
        await one<{ id: string }>(
          db,
          `INSERT INTO dineflow.ordering_tables
        (restaurant_id,branch_id,mode,standalone_table_id,disabled_at)
        VALUES (dineflow.current_restaurant(),dineflow.current_branch(),'standalone',$1,CASE WHEN $2 THEN NULL ELSE now() END)
        RETURNING table_id AS id`,
          [source.id, body.active],
        ),
      );
      await issueQr(ctx.runtime, db, id);
      await audit(db, actor, 'table.created', id);
      return { id, ...body };
    });
  },
  updateTable(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const id = parameter(ctx, 'tableId');
      const source = await lockTable(db, id, false);
      const body = ctx.body;
      if (!body.active && ctx.runtime.ordering) {
        const sessions = await db.query<{ id: string }>(
          "SELECT session_id AS id FROM dineflow.dining_sessions WHERE table_id=$1 AND status IN ('opening','active','closing')",
          [id],
        );
        for (const session of sessions.rows)
          await protectUnfinished(db, session.id);
      }
      await db.query(
        `UPDATE dineflow.standalone_tables SET label=$1,seats=$2,available=$3,sort_order=$4,floor_x=$5,floor_y=$6
        WHERE standalone_table_id=$7`,
        [
          body.label,
          body.seats,
          body.available,
          body.sortOrder,
          body.floor?.x ?? null,
          body.floor?.y ?? null,
          source.standalone_table_id,
        ],
      );
      await db.query(
        'UPDATE dineflow.ordering_tables SET disabled_at=CASE WHEN $2 THEN NULL ELSE COALESCE(disabled_at,now()) END WHERE table_id=$1',
        [id, body.active],
      );
      if (!body.active) {
        await db.query(
          `UPDATE dineflow.dining_guests SET revoked_at=now() WHERE revoked_at IS NULL AND session_id IN
          (SELECT session_id FROM dineflow.dining_sessions WHERE table_id=$1 AND status IN ('opening','active','closing'))`,
          [id],
        );
        await db.query(
          "UPDATE dineflow.dining_sessions SET status='closed',version=version+1 WHERE table_id=$1 AND status IN ('opening','active','closing')",
          [id],
        );
      }
      await audit(db, actor, 'table.updated', id);
      return { id, ...body };
    });
  },
  getQr(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      await requireFeature(db, 'qr', ctx.runtime.business);
      const id = parameter(ctx, 'tableId');
      const row = required(
        await one<{ encrypted_token: string }>(
          db,
          `
        SELECT q.encrypted_token FROM dineflow.qr_tokens q JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
        WHERE q.table_id=$1 AND q.revoked_at IS NULL AND (q.expires_at IS NULL OR q.expires_at>now())
          AND q.encrypted_token IS NOT NULL AND t.disabled_at IS NULL`,
          [id],
        ),
        'No retrievable QR is active for this table',
      );
      await audit(db, actor, 'table.qr_retrieved', id);
      return qrResult(
        ctx.runtime,
        unseal(ctx.runtime.key, `qr:${id}`, row.encrypted_token),
      );
    });
  },
  rotateQr(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      await requireFeature(db, 'qr', ctx.runtime.business);
      const id = parameter(ctx, 'tableId');
      await lockTable(db, id);
      await revoke(db, id);
      const issued = await issueQr(ctx.runtime, db, id);
      await audit(db, actor, 'table.qr_rotated', id);
      return issued;
    });
  },
  revokeQr(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const id = parameter(ctx, 'tableId');
      await lockTable(db, id, false);
      await revoke(db, id);
      await audit(db, actor, 'table.qr_revoked', id);
      return { ok: true };
    });
  },
  openDining(ctx) {
    return authorized(ctx, async (auth) => {
      requireDiningPermission(auth);
      const { db, actor } = auth;
      const restaurant = await readRestaurant(db);
      requireStandalone(restaurant.mode);
      if (
        ctx.runtime.automation &&
        !restaurantIsOpen(restaurant.hours, restaurant.timezone)
      )
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'The restaurant is outside its configured opening hours',
        );
      await requireFeature(db, 'guest', ctx.runtime.business);
      const tableId = parameter(ctx, 'tableId');
      required(
        await one(
          db,
          'SELECT 1 FROM dineflow.branches WHERE branch_id=dineflow.current_branch() AND active FOR SHARE',
        ),
        'Branch unavailable',
      );
      const source = await lockTable(db, tableId);
      const table = required(
        await one<{ available: boolean }>(
          db,
          'SELECT available FROM dineflow.standalone_tables WHERE standalone_table_id=$1',
          [source.standalone_table_id],
        ),
      );
      if (!table.available)
        fail(409, 'CONFLICT', 'The table is not operationally available');
      await db.query(
        `UPDATE dineflow.dining_sessions SET status='closed',version=version+1
        WHERE table_id=$1 AND expires_at<=now() AND status IN ('opening','active','closing')`,
        [tableId],
      );
      if (await openSession(db, tableId))
        fail(
          409,
          'CONFLICT',
          'A dining session is already active for this table',
        );
      const pin = ctx.body.requirePin
        ? randomInt(1_000_000).toString().padStart(6, '0')
        : null;
      const session = required(
        await one<DiningRow>(
          db,
          `INSERT INTO dineflow.dining_sessions
        (restaurant_id,branch_id,table_id,status,version,expires_at,pin_mac,pin_expires_at)
        VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,'active',1,now()+$2*interval '1 minute',$3,
          CASE WHEN $3::text IS NULL THEN NULL ELSE now()+LEAST($2,15)*interval '1 minute' END)
        RETURNING ${diningFields}`,
          [
            tableId,
            ctx.body.durationMinutes,
            pin ? mac(ctx.runtime.key, `join:${tableId}`, pin) : null,
          ],
        ),
      );
      await audit(db, actor, 'dining.opened', session.id);
      return { ...shapeDining(session), joinPin: pin };
    });
  },
  closeDining(ctx) {
    return authorized(ctx, async (auth) => {
      requireDiningPermission(auth);
      const { db, actor } = auth;
      return closeDiningSession(
        db,
        actor,
        parameter(ctx, 'sessionId'),
        Boolean(ctx.runtime.ordering),
      );
    });
  },
  async publicMenu({ runtime, body }) {
    const { link, hashed } = await lookupQr(runtime, body.qrToken);
    return runtime.run(async (db) => {
      const resolved = await publicTable(db, link, hashed, false);
      const restaurant = await readRestaurant(db);
      requireStandalone(restaurant.mode);
      const { revision } = await menuClock(db, false);
      if (body.revision !== undefined && body.revision !== revision)
        fail(
          409,
          'STALE_REVISION',
          'The menu changed. Restart from the first page',
        );
      const session = await openSession(db, link.tableId);
      const clock = localClock(resolved.timezone);
      const items = await itemsIn(
        db,
        body.cursor,
        body.limit,
        clock,
        runtime.business,
      );
      const theme = await publicTheme(db, runtime.business);
      const { displayName, tagline, logoMediaId } = restaurant.branding;
      return {
        restaurant: {
          slug: restaurant.slug,
          name: restaurant.name,
          currency: restaurant.currency,
          language: restaurant.language,
          branding: {
            displayName,
            tagline,
            logoUrl: await logoUrl(runtime, db, link, logoMediaId),
          },
        },
        branch: { name: resolved.branch },
        table: { label: resolved.table },
        theme,
        guest: {
          canJoin: Boolean(
            resolved.available &&
            session &&
            (!session.pinMac ||
              (session.pinExpiresAt &&
                new Date(session.pinExpiresAt).getTime() > Date.now())),
          ),
          pinRequired: Boolean(session?.pinMac),
        },
        menu: {
          revision,
          categories: (
            await categoriesIn(db, true, runtime.business ? clock : undefined)
          ).map(({ id, name, sortOrder }) => ({ id, name, sortOrder })),
          nextCursor: items.nextCursor,
          items: items.items.map(
            ({
              id,
              categoryId,
              name,
              description,
              priceMinor,
              diet,
              allergens,
              variants,
              modifierGroups,
              imageId,
            }) => ({
              id,
              categoryId,
              name,
              description,
              priceMinor,
              diet,
              allergens,
              variants,
              modifierGroups,
              imageUrl: mediaUrl(runtime, link, imageId),
            }),
          ),
        },
      };
    });
  },
  async joinDining({ runtime, body }) {
    const { link, hashed } = await lookupQr(runtime, body.qrToken);
    await throttle(runtime, 'guest-join', link.tableId, 20, 300);
    return runtime.run(async (db) => {
      const table = await publicTable(db, link, hashed, true);
      if (!table.available)
        fail(409, 'CONFLICT', 'Ordering is paused for this table');
      await requireFeature(db, 'guest', runtime.business);
      requireStandalone((await readRestaurant(db)).mode);
      const session = await openSession(db, link.tableId);
      if (!session)
        fail(409, 'SESSION_CLOSED', 'No active dining session is available');
      if (
        session.pinMac &&
        (!body.pin ||
          !session.pinExpiresAt ||
          new Date(session.pinExpiresAt).getTime() <= Date.now() ||
          !equals(
            session.pinMac,
            mac(runtime.key, `join:${link.tableId}`, body.pin),
          ))
      )
        fail(
          401,
          'INVALID_JOIN',
          'The joining verification is invalid or expired',
        );
      const total = await one<{ count: number }>(
        db,
        'SELECT count(*)::int AS count FROM dineflow.dining_guests WHERE session_id=$1 AND revoked_at IS NULL AND expires_at>now()',
        [session.id],
      );
      if ((total?.count ?? 0) >= 24)
        fail(
          409,
          'CONFLICT',
          'This dining session has reached its guest limit',
        );

      const guestToken = newSecret();
      const saved = required(
        await one<{ expires_at: Date }>(
          db,
          `INSERT INTO dineflow.dining_guests
        (restaurant_id,branch_id,session_id,credential_digest,expires_at)
        VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3)
        RETURNING expires_at`,
          [session.id, digest(guestToken), session.expiresAt],
        ),
      );
      return { guestToken, expiresAt: timestamp(saved.expires_at) };
    });
  },
  async guestSession({ runtime, authorization }) {
    const hashed = digest(bearer(authorization));
    const link = await runtime.lookup(async (db) => {
      await setFlag(db, 'lookup_digest', hashed);
      return one<GuestLink>(
        db,
        `SELECT restaurant_id AS "restaurantId",branch_id AS "branchId",session_id AS "sessionId"
        FROM dineflow.dining_guests WHERE credential_digest=$1`,
        [hashed],
      );
    });
    if (!link)
      fail(409, 'SESSION_CLOSED', 'The guest session is closed or expired');
    return runtime.run(async (db) => {
      await setScope(db, link);
      const guest = await one<{ expires_at: Date; label: string }>(
        db,
        `
        SELECT LEAST(g.expires_at,d.expires_at) AS expires_at,s.label
        FROM dineflow.dining_guests g
        JOIN dineflow.dining_sessions d USING (restaurant_id,branch_id,session_id)
        JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
        JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)
        JOIN dineflow.branches b USING (restaurant_id,branch_id)
        JOIN dineflow.restaurants r USING (restaurant_id)
        WHERE g.credential_digest=$1 AND d.session_id=$2 AND g.revoked_at IS NULL AND g.expires_at>now()
          AND d.status='active' AND d.expires_at>now() AND t.disabled_at IS NULL AND b.active AND r.status='active'`,
        [hashed, link.sessionId],
      );
      if (!guest)
        fail(409, 'SESSION_CLOSED', 'The guest session is closed or expired');
      return {
        expiresAt: timestamp(guest.expires_at),
        tableLabel: guest.label,
      };
    });
  },
};
