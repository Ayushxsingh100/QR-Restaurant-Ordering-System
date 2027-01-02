import type { orderView, itemStatus, orderStatus } from '@dineflow/contracts';
import type { z } from 'zod';
import { photoSigner } from './photos.ts';
import { one, required, timestamp } from './runtime.ts';
import type { Sql } from './runtime.ts';

export type Order = z.output<typeof orderView>;
export type Status = z.output<typeof orderStatus>;
export type ItemState = z.output<typeof itemStatus>;
type OrderRow = Omit<
  Order,
  'createdAt' | 'updatedAt' | 'lines' | 'totalMinor'
> & {
  createdAt: Date;
  updatedAt: Date;
  totalMinor: string;
};

const orderColumns = `o.order_id AS id,'DF-' || upper(left(replace(o.order_id::text,'-',''),12)) AS reference,
  o.status,o.version,o.created_at AS "createdAt",o.updated_at AS "updatedAt",o.priority,
  COALESCE(o.order_currency,r.currency) AS currency,o.ordered_minor::text AS "totalMinor",
  d.table_id AS "tableId",COALESCE(t.label,'Table unavailable') AS "tableLabel"`;
export const orderFrom = `FROM dineflow.operational_orders o
  JOIN dineflow.dining_sessions d USING (restaurant_id,branch_id,session_id)
  JOIN dineflow.ordering_tables ot USING (restaurant_id,branch_id,table_id)
  LEFT JOIN dineflow.standalone_tables t USING (restaurant_id,branch_id,standalone_table_id)
  JOIN dineflow.restaurants r USING (restaurant_id)`;

export async function readOrders(db: Sql, ids: string[]): Promise<Order[]> {
  if (!ids.length) return [];
  const heads = await db.query<OrderRow>(
    `SELECT ${orderColumns} ${orderFrom} WHERE o.order_id=ANY($1::uuid[])`,
    [ids],
  );
  const items = await db.query<
    Omit<Order['lines'][number], 'updatedAt' | 'lineMinor'> & {
      orderId: string;
      updatedAt: Date;
      imageId: string | null;
    }
  >(
    `SELECT i.order_id AS "orderId",i.order_item_id AS id,i.display_name_snapshot AS name,i.quantity,
            i.unit_price_minor_snapshot::float8 AS "unitMinor",COALESCE(i.options_snapshot->'choices','[]') AS choices,
            i.instructions,COALESCE(k.status,'queued') AS status,COALESCE(k.updated_at,o.created_at) AS "updatedAt",
            COALESCE(t.station,'Kitchen') AS station,p.image_id AS "imageId"
     FROM dineflow.order_items i JOIN dineflow.operational_orders o USING (restaurant_id,branch_id,order_id)
     LEFT JOIN dineflow.kitchen_items k USING (restaurant_id,branch_id,order_id,order_item_id)
     LEFT JOIN dineflow.kitchen_tickets t USING (restaurant_id,branch_id,ticket_id,order_id)
     LEFT JOIN dineflow.menu_items m ON m.restaurant_id=i.restaurant_id AND m.branch_id=i.branch_id
          AND m.menu_item_id=i.menu_item_id
     LEFT JOIN dineflow.standalone_items p ON p.restaurant_id=m.restaurant_id AND p.branch_id=m.branch_id
          AND p.standalone_item_id=m.standalone_item_id
     WHERE i.order_id=ANY($1::uuid[]) ORDER BY i.order_id,i.line_number,i.order_item_id`,
    [ids],
  );
  const lines = new Map<string, Order['lines']>();
  const sign = await photoSigner(db);
  for (const { orderId, updatedAt, imageId, ...item } of items.rows) {
    const group = lines.get(orderId) ?? [];
    group.push({
      ...item,
      updatedAt: timestamp(updatedAt),
      lineMinor: item.unitMinor * item.quantity,
      ...(sign ? { imageUrl: sign(imageId) } : {}),
    });
    lines.set(orderId, group);
  }
  const byId = new Map(heads.rows.map((o) => [o.id, o]));
  return ids.flatMap((id) => {
    const o = byId.get(id);
    return o
      ? [
          {
            ...o,
            createdAt: timestamp(o.createdAt),
            updatedAt: timestamp(o.updatedAt),
            totalMinor: Number(o.totalMinor),
            lines: lines.get(id) ?? [],
          },
        ]
      : [];
  });
}

export async function readOrder(db: Sql, id: string) {
  return required((await readOrders(db, [id]))[0], 'Order unavailable');
}

export function lockOrder(db: Sql, id: string) {
  return one<{ status: Status; version: number }>(
    db,
    'SELECT status,version FROM dineflow.operational_orders WHERE order_id=$1 FOR UPDATE',
    [id],
  );
}

export function history(
  db: Sql,
  id: string,
  version: number,
  status: Status,
  actor: string,
  reason: string | null = null,
) {
  return db.query(
    `INSERT INTO dineflow.order_status_history(restaurant_id,branch_id,order_id,order_version,status,actor_ref,reason)
     VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5)`,
    [id, version, status, actor, reason],
  );
}
