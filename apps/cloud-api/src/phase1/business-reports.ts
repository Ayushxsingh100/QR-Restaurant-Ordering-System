import type { businessEndpoints } from '@dineflow/contracts';
import type { z } from 'zod';
import type { Sql } from './runtime.ts';
import { photoSigner } from './photos.ts';
import { fail, one, required, timestamp } from './runtime.ts';
import { readRestaurant } from './organization.ts';

type Report = z.output<typeof businessEndpoints.businessAnalytics.response>;
type Bounds = { from: Date; to: Date; timezone: string };
export type Range = { from: string; to: string };

export async function bounds(db: Sql, range?: Range): Promise<Bounds> {
  if (range) {
    const days = (Date.parse(range.to) - Date.parse(range.from)) / 86400000;
    if (!Number.isFinite(days) || days < 0 || days > 365)
      fail(400, 'INVALID_INPUT', 'Choose a date range of at most 366 days');
  }
  return required(
    await one<Bounds>(
      db,
      `SELECT timezone,
    (COALESCE($1::date,(now() AT TIME ZONE timezone)::date)::timestamp AT TIME ZONE timezone) AS "from",
    ((COALESCE($2::date,(now() AT TIME ZONE timezone)::date)+1)::timestamp AT TIME ZONE timezone) AS "to"
    FROM dineflow.branches WHERE branch_id=dineflow.current_branch()`,
      [range?.from ?? null, range?.to ?? null],
    ),
  );
}

export async function orderTotals(db: Sql, range?: Range) {
  const { from, to } = await bounds(db, range);
  return required(
    await one<{ orders: number; orderedMinor: number }>(
      db,
      `SELECT count(*)::int AS orders,
    COALESCE(sum(ordered_minor) FILTER (WHERE status NOT IN ('cancelled','rejected')),0)::float8 AS "orderedMinor"
    FROM dineflow.operational_orders WHERE created_at >= $1 AND created_at < $2`,
      [from, to],
    ),
  );
}

export async function makeReport(db: Sql, range?: Range): Promise<Report> {
  const { from, to, timezone } = await bounds(db, range);
  const { currency } = await readRestaurant(db);
  const args = [from, to];
  const base = required(
    await one<
      Pick<
        Report,
        | 'orders'
        | 'orderedMinor'
        | 'averageOrderMinor'
        | 'completed'
        | 'cancelled'
        | 'rejected'
        | 'pending'
        | 'activeTables'
        | 'averagePrepSeconds'
      >
    >(
      db,
      `
    SELECT count(*)::int AS orders,
      COALESCE(sum(ordered_minor) FILTER (WHERE status NOT IN ('cancelled','rejected')),0)::float8 AS "orderedMinor",
      COALESCE(round(avg(ordered_minor) FILTER (WHERE status NOT IN ('cancelled','rejected'))),0)::float8 AS "averageOrderMinor",
      count(*) FILTER (WHERE status='completed')::int AS completed,
      count(*) FILTER (WHERE status='cancelled')::int AS cancelled,
      count(*) FILTER (WHERE status='rejected')::int AS rejected,
      (SELECT count(*)::int FROM dineflow.operational_orders WHERE status IN ('submitted','accepted','in_progress','ready')) AS pending,
      (SELECT count(*)::int FROM dineflow.dining_sessions WHERE status='active' AND expires_at>now()) AS "activeTables",
      (SELECT round(avg(extract(epoch FROM (h.created_at-o.created_at))))::int
       FROM dineflow.order_status_history h JOIN dineflow.operational_orders o USING (restaurant_id,branch_id,order_id)
       WHERE h.status='ready' AND NOT EXISTS (
             SELECT 1 FROM dineflow.order_status_history u
             WHERE u.order_id=h.order_id AND u.restaurant_id=h.restaurant_id AND u.branch_id=h.branch_id
               AND u.order_version>h.order_version AND u.reason='kitchen_undo' AND u.status<>'ready'
           ) AND o.created_at >= $1 AND o.created_at < $2) AS "averagePrepSeconds"
    FROM dineflow.operational_orders WHERE created_at >= $1 AND created_at < $2`,
      args,
    ),
  );
  const days = await db.query<Report['days'][number]>(
    `SELECT to_char(created_at AT TIME ZONE $3,'YYYY-MM-DD') AS date,count(*)::int AS orders,
    COALESCE(sum(ordered_minor) FILTER (WHERE status NOT IN ('cancelled','rejected')),0)::float8 AS "orderedMinor"
    FROM dineflow.operational_orders WHERE created_at >= $1 AND created_at < $2 GROUP BY 1 ORDER BY 1`,
    [...args, timezone],
  );
  const hours = await db.query<Report['hours'][number]>(
    `SELECT extract(hour FROM created_at AT TIME ZONE $3)::int AS hour,count(*)::int AS orders
    FROM dineflow.operational_orders WHERE created_at >= $1 AND created_at < $2 GROUP BY 1 ORDER BY 1`,
    [...args, timezone],
  );
  const lineStats = `SELECT %s AS label,sum(i.quantity)::float8 AS quantity,sum(i.quantity*i.unit_price_minor_snapshot)::float8 AS "orderedMinor"%extra
    FROM dineflow.order_items i JOIN dineflow.operational_orders o USING (restaurant_id,branch_id,order_id) %joins
    WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status NOT IN ('cancelled','rejected')
    GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 20`;
  const sign = await photoSigner(db);
  // The photo belongs to the menu item that was ordered, never a lookalike.
  const ranked = await db.query<
    Report['items'][number] & { imageId?: string | null }
  >(
    lineStats
      .replace('%s', 'i.display_name_snapshot')
      .replace('%extra', ',max(p.image_id::text) AS "imageId"')
      .replace(
        '%joins',
        'LEFT JOIN dineflow.menu_items m ON m.restaurant_id=i.restaurant_id AND m.branch_id=i.branch_id AND m.menu_item_id=i.menu_item_id LEFT JOIN dineflow.standalone_items p ON p.restaurant_id=m.restaurant_id AND p.branch_id=m.branch_id AND p.standalone_item_id=m.standalone_item_id',
      ),
    args,
  );
  const items = ranked.rows.map(({ imageId, ...row }) =>
    sign ? { ...row, imageUrl: sign(imageId ?? null) } : row,
  );
  const categories = await db.query<Report['categories'][number]>(
    lineStats
      .replace('%s', 'c.label')
      .replace('%extra', '')
      .replace(
        '%joins',
        'JOIN dineflow.menu_items m USING (restaurant_id,branch_id,menu_item_id) JOIN dineflow.menu_categories c USING (restaurant_id,branch_id,category_id)',
      ),
    args,
  );
  const stations = await db.query<Report['stations'][number]>(
    `
    SELECT t.station AS label,count(DISTINCT i.order_item_id)::int AS items,
      round(avg(extract(epoch FROM (i.first_ready_at-i.preparation_started_at))))::int AS "averageSeconds"
    FROM dineflow.kitchen_items i JOIN dineflow.kitchen_tickets t USING (restaurant_id,branch_id,ticket_id,order_id)
    WHERE t.created_at >= $1 AND t.created_at < $2 AND i.status<>'voided'
    GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 30`,
    args,
  );
  const tables = await db.query<Report['tables'][number]>(
    `
    SELECT s.label,count(*)::int AS sessions,
      floor(sum(greatest(0,extract(epoch FROM (
        least(d.expires_at,COALESCE(a.closed,now()),$2::timestamptz)-greatest(d.created_at,$1::timestamptz)
      ))))/60)::float8 AS "occupiedMinutes"
    FROM dineflow.dining_sessions d JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
    JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)
    LEFT JOIN LATERAL (SELECT min(created_at) AS closed FROM dineflow.audit_log WHERE target_ref=d.session_id::text
      AND action IN ('dining.closed','dining.closed_exception')) a ON true
    WHERE d.created_at < $2 AND least(d.expires_at,COALESCE(a.closed,now())) >= $1 AND d.status<>'cancelled'
    GROUP BY s.label ORDER BY "occupiedMinutes" DESC,s.label LIMIT 30`,
    args,
  );
  const service = required(
    await one<Report['service']>(
      db,
      `
    SELECT count(*)::int AS requests,round(avg(extract(epoch FROM (acknowledged_at-created_at))))::int AS "averageResponseSeconds"
    FROM dineflow.service_requests WHERE created_at >= $1 AND created_at < $2`,
      args,
    ),
  );
  const feedback = required(
    await one<Report['feedback']>(
      db,
      `
    SELECT count(*)::int AS count,round(avg(rating),2)::float8 AS average
    FROM dineflow.feedback WHERE created_at >= $1 AND created_at < $2`,
      args,
    ),
  );
  return {
    ...base,
    currency,
    days: days.rows,
    hours: hours.rows,
    items,
    categories: categories.rows,
    stations: stations.rows,
    tables: tables.rows,
    service,
    feedback,
  };
}

function csv(value: unknown) {
  const str = String(value ?? '');
  const safe =
    /^[\s]*[=+@-]/u.test(str) || /^[\r\n\t]/u.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function orderCsv(db: Sql, range: Range) {
  const { from, to } = await bounds(db, range);
  const result = await db.query<{
    reference: string;
    created_at: Date;
    table: string;
    status: string;
    amount: string;
    currency: string;
  }>(
    `
    SELECT 'DF-' || upper(left(replace(o.order_id::text,'-',''),12)) AS reference,o.created_at,
      s.label AS table,o.status,o.ordered_minor::text AS amount,COALESCE(o.order_currency,r.currency) AS currency
    FROM dineflow.operational_orders o JOIN dineflow.dining_sessions d USING (restaurant_id,branch_id,session_id)
    JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
    JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)
    JOIN dineflow.restaurants r USING (restaurant_id)
    WHERE o.created_at >= $1 AND o.created_at < $2 ORDER BY o.created_at DESC,o.order_id DESC LIMIT 1001`,
    [from, to],
  );
  return {
    csv: [
      'Reference,Created UTC,Table,Status,Operational ordered minor units,Currency',
      ...result.rows
        .slice(0, 1000)
        .map((row) =>
          [
            row.reference,
            timestamp(row.created_at),
            row.table,
            row.status,
            row.amount,
            row.currency,
          ]
            .map(csv)
            .join(','),
        ),
    ].join('\r\n'),
    truncated: result.rows.length > 1000,
  };
}
