import type { OrderingOperation, serviceView } from '@dineflow/contracts';
import type { z } from 'zod';
import { audit, fail, one, paginate, required, timestamp } from './runtime.ts';
import type { Sql } from './runtime.ts';
import { authorized, parameter, requireDiningPermission } from './request.ts';
import type { Handlers } from './request.ts';
import { requireStandalone } from './menu.ts';
import { readRestaurant } from './organization.ts';
import { withGuest } from './guest-context.ts';
import { orderFrom, readOrders } from './order-records.ts';
import { orderCommands } from './order-commands.ts';
import { closeDiningSession } from './dining.ts';
import { requireFeature } from './business-policy.ts';

type Service = z.output<typeof serviceView>;
type ServiceRow = Omit<Service, 'createdAt' | 'updatedAt'> & {
  createdAt: Date;
  updatedAt: Date;
};
const serviceQuery = `SELECT q.request_id AS id,d.table_id AS "tableId", s.label AS "tableLabel",
    q.kind,q.status,q.created_at AS "createdAt",q.updated_at AS "updatedAt"
  FROM dineflow.service_requests q JOIN dineflow.dining_sessions d USING (restaurant_id,branch_id,session_id)
  JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
  JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)`;
const serviceShape = (row: ServiceRow) => ({
  ...row,
  createdAt: timestamp(row.createdAt),
  updatedAt: timestamp(row.updatedAt),
});

async function serviceReceipt(db: Sql, id: string) {
  return serviceShape(
    required(
      await one<ServiceRow>(db, serviceQuery + ' WHERE q.request_id=$1', [id]),
      'Service request unavailable',
    ),
  );
}

export const orderingHandlers: Handlers<OrderingOperation> = {
  ...orderCommands,
  guestOrders(ctx) {
    return withGuest(ctx, false, async ({ db, sessionId, guestId }) => {
      const { cursor, limit } = ctx.query;
      const rows = await db.query<{ id: string }>(
        `SELECT order_id AS id FROM dineflow.operational_orders
        WHERE session_id=$1 AND guest_id=$2 AND ($3::uuid IS NULL OR (created_at,order_id) <
          (SELECT created_at,order_id FROM dineflow.operational_orders WHERE session_id=$1 AND guest_id=$2 AND order_id=$3))
        ORDER BY created_at DESC,order_id DESC LIMIT $4`,
        [sessionId, guestId, cursor ?? null, limit + 1],
      );
      const page = paginate(rows.rows, limit);
      return {
        items: await readOrders(
          db,
          page.items.map((item) => item.id),
        ),
        nextCursor: page.nextCursor,
      };
    });
  },
  requestService(ctx) {
    return withGuest(ctx, true, async ({ db, sessionId, guestId }) => {
      const { kind } = ctx.body;
      const existing = await one<{ id: string }>(
        db,
        `SELECT request_id AS id FROM dineflow.service_requests
        WHERE session_id=$1 AND guest_id=$2 AND kind=$3 AND status IN ('requested','acknowledged') FOR UPDATE`,
        [sessionId, guestId, kind],
      );
      if (existing) return serviceReceipt(db, existing.id);
      const created = required(
        await one<{ id: string }>(
          db,
          `INSERT INTO dineflow.service_requests(restaurant_id,branch_id,session_id,guest_id,kind,status)
         VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,'requested') RETURNING request_id AS id`,
          [sessionId, guestId, kind],
        ),
      );
      return serviceReceipt(db, created.id);
    });
  },
  guestService(ctx) {
    return withGuest(ctx, false, async ({ db, sessionId, guestId }) => {
      const { rows } = await db.query<ServiceRow>(
        serviceQuery +
          ' WHERE q.session_id=$1 AND q.guest_id=$2 ORDER BY q.created_at DESC LIMIT 30',
        [sessionId, guestId],
      );
      return { items: rows.map(serviceShape) };
    });
  },
  submitFeedback(ctx) {
    return withGuest(ctx, true, async ({ db, sessionId, guestId }) => {
      await requireFeature(db, 'feedback', ctx.runtime.business);
      if (
        !(await one(
          db,
          "SELECT order_id FROM dineflow.operational_orders WHERE guest_id=$1 AND session_id=$2 AND status='completed' LIMIT 1",
          [guestId, sessionId],
        ))
      )
        fail(
          409,
          'CONFLICT',
          'Feedback is available after your order is served',
        );
      const row = await one(
        db,
        `INSERT INTO dineflow.feedback(restaurant_id,branch_id,session_id,guest_id,rating,comment)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4)
        ON CONFLICT (restaurant_id,branch_id,session_id,guest_id) DO NOTHING RETURNING feedback_id`,
        [sessionId, guestId, ctx.body.rating, ctx.body.comment],
      );
      if (!row)
        fail(
          409,
          'CONFLICT',
          'Feedback has already been recorded for this session',
        );
      return { ok: true };
    });
  },
  staffOrders(ctx) {
    return authorized(ctx, async ({ db }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const { cursor, limit, status, tableId, from, until, view, station } =
        ctx.query;
      if (from && until && new Date(from) > new Date(until))
        fail(400, 'INVALID_INPUT', 'The date range is reversed');
      const { rows } = await db.query<{ id: string }>(
        `SELECT o.order_id AS id ${orderFrom}
        WHERE ($1::uuid IS NULL OR (o.created_at,o.order_id) <
          (SELECT created_at,order_id FROM dineflow.operational_orders WHERE order_id=$1))
        AND ($2::text IS NULL OR o.status=$2)
        AND ($3::uuid IS NULL OR d.table_id=$3)
        AND ($4::timestamptz IS NULL OR o.created_at >= $4)
        AND ($5::timestamptz IS NULL OR o.created_at < $5)
        AND ($6::text='history' OR o.status IN ('submitted','accepted','in_progress','ready'))
        AND ($7::text IS NULL OR EXISTS (SELECT 1 FROM dineflow.kitchen_tickets k WHERE k.order_id=o.order_id AND k.station=$7))
        ORDER BY o.created_at DESC,o.order_id DESC LIMIT $8`,
        [
          cursor ?? null,
          status ?? null,
          tableId ?? null,
          from ?? null,
          until ?? null,
          view,
          station ?? null,
          limit + 1,
        ],
      );
      const page = paginate(rows, limit);
      return {
        items: await readOrders(
          db,
          page.items.map((item) => item.id),
        ),
        nextCursor: page.nextCursor,
      };
    });
  },
  roomTables(ctx) {
    return authorized(ctx, async (auth) => {
      requireDiningPermission(auth);
      const { db } = auth;
      const { currency, mode } = await readRestaurant(db);
      requireStandalone(mode);
      type TableState = z.output<
        (typeof import('@dineflow/contracts').orderingEndpoints)['roomTables']['response']
      >['items'][number];
      type Row = Omit<TableState, 'session'> & {
        sessionId: string | null;
        expiresAt: Date | null;
        orderCount: number;
        unfinished: number;
        orderedMinor: string;
      };
      const { cursor, limit } = ctx.query;
      const { rows } = await db.query<Row>(
        `SELECT t.table_id AS id,s.label,t.disabled_at IS NULL AS active,s.available,s.seats,
        d.session_id AS "sessionId",d.expires_at AS "expiresAt",c.count AS "orderCount",c.pending AS unfinished,c.total AS "orderedMinor"
        FROM dineflow.ordering_tables t JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)
        LEFT JOIN dineflow.dining_sessions d ON d.restaurant_id=t.restaurant_id AND d.branch_id=t.branch_id AND d.table_id=t.table_id
          AND d.status='active' AND d.expires_at>now() AND t.disabled_at IS NULL
        CROSS JOIN LATERAL (SELECT count(*)::int AS count,
          count(*) FILTER (WHERE status IN ('submitted','accepted','in_progress','ready'))::int AS pending,
          COALESCE(sum(ordered_minor) FILTER (WHERE status NOT IN ('cancelled','rejected')),0)::text AS total
          FROM dineflow.operational_orders WHERE session_id=d.session_id) c
        WHERE ($1::uuid IS NULL OR t.table_id>$1) ORDER BY t.table_id LIMIT $2`,
        [cursor ?? null, limit + 1],
      );
      return paginate(
        rows.map(
          ({
            sessionId,
            expiresAt,
            orderCount,
            unfinished,
            orderedMinor,
            ...table
          }) => ({
            ...table,
            session:
              sessionId && expiresAt
                ? {
                    id: sessionId,
                    expiresAt: timestamp(expiresAt),
                    orderCount,
                    unfinished,
                    orderedMinor: Number(orderedMinor),
                    currency,
                  }
                : null,
          }),
        ),
        limit,
      );
    });
  },
  roomSummary(ctx) {
    return authorized(ctx, async ({ db, role }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const counts = required(
        await one<{
          activeTables: number;
          incomingOrders: number;
          readyOrders: number;
          ordersToday: number;
          averagePreparationSeconds: number | null;
        }>(
          db,
          `WITH boundary AS (
          SELECT date_trunc('day', now() AT TIME ZONE timezone) AT TIME ZONE timezone AS starts
          FROM dineflow.branches WHERE branch_id=dineflow.current_branch()
        )
        SELECT (SELECT count(*)::int FROM dineflow.dining_sessions WHERE status='active' AND expires_at>now()) AS "activeTables",
          (SELECT count(*)::int FROM dineflow.operational_orders WHERE status='submitted') AS "incomingOrders",
          (SELECT count(*)::int FROM dineflow.operational_orders WHERE status='ready') AS "readyOrders",
          (SELECT count(*)::int FROM dineflow.operational_orders,boundary WHERE created_at>=starts) AS "ordersToday",
          (SELECT round(avg(extract(epoch FROM (h.created_at-o.created_at))))::int
           FROM dineflow.order_status_history h JOIN dineflow.operational_orders o USING (restaurant_id,branch_id,order_id),boundary
           WHERE h.status='ready' AND NOT EXISTS (
             SELECT 1 FROM dineflow.order_status_history u
             WHERE u.order_id=h.order_id AND u.restaurant_id=h.restaurant_id AND u.branch_id=h.branch_id
               AND u.order_version>h.order_version AND u.reason='kitchen_undo' AND u.status<>'ready'
           ) AND h.created_at>=starts) AS "averagePreparationSeconds"`,
        ),
      );
      if (!role) fail(403, 'FORBIDDEN', 'A staff role is required');
      return { ...counts, role };
    });
  },
  staffService(ctx) {
    return authorized(ctx, async (auth) => {
      requireDiningPermission(auth);
      const { db } = auth;
      requireStandalone((await readRestaurant(db)).mode);
      const { cursor, limit } = ctx.query;
      const { rows } = await db.query<ServiceRow>(
        serviceQuery +
          " WHERE ($1::uuid IS NULL OR q.request_id>$1) AND q.status IN ('requested','acknowledged') ORDER BY q.request_id LIMIT $2",
        [cursor ?? null, limit + 1],
      );
      return paginate(rows.map(serviceShape), limit);
    });
  },
  serviceAction(ctx) {
    return authorized(ctx, async (auth) => {
      requireDiningPermission(auth);
      const { db, actor } = auth;
      requireStandalone((await readRestaurant(db)).mode);
      const id = parameter(ctx, 'requestId');
      const current = required(
        await one<{ status: Service['status'] }>(
          db,
          'SELECT status FROM dineflow.service_requests WHERE request_id=$1 FOR UPDATE',
          [id],
        ),
        'Service request unavailable',
      );
      const action = ctx.body.action;
      const next = action === 'acknowledge' ? 'acknowledged' : 'fulfilled';
      if (current.status === next || current.status === 'fulfilled')
        return serviceReceipt(db, id);
      if (
        current.status !==
        (action === 'acknowledge' ? 'requested' : 'acknowledged')
      )
        fail(
          409,
          'CONFLICT',
          'This service request cannot move to that status',
        );
      await db.query(
        `UPDATE dineflow.service_requests SET status=$2,updated_at=now()
        ${ctx.runtime.business ? ",acknowledged_at=CASE WHEN $2='acknowledged' THEN now() ELSE acknowledged_at END" : ''}
        WHERE request_id=$1`,
        [id, next],
      );
      await audit(db, actor, 'service.' + next, id);
      return serviceReceipt(db, id);
    });
  },
  closeDiningException(ctx) {
    return authorized(ctx, ({ db, actor }) =>
      closeDiningSession(
        db,
        actor,
        parameter(ctx, 'sessionId'),
        true,
        ctx.body.reason,
      ),
    );
  },
  setItemStation(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      requireStandalone((await readRestaurant(db)).mode);
      await requireFeature(db, 'menu', ctx.runtime.business);
      const id = parameter(ctx, 'itemId');
      const { station } = ctx.body;
      required(
        await one(
          db,
          `UPDATE dineflow.standalone_items s SET kitchen_station=$2
        FROM dineflow.menu_items m WHERE m.menu_item_id=$1 AND m.archived_at IS NULL
        AND (s.restaurant_id,s.branch_id,s.standalone_item_id)=(m.restaurant_id,m.branch_id,m.standalone_item_id)
        RETURNING s.standalone_item_id`,
          [id, station],
        ),
        'Menu item unavailable',
      );
      await audit(db, actor, 'menu.station_changed', id);
      return { station };
    });
  },
};
