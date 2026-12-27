import { itemStatus, orderStatus, orderView } from '@dineflow/contracts';
import { z } from 'zod';
import { history, lockOrder, readOrder } from './order-records.ts';
import type { Order, Status } from './order-records.ts';
import { audit, fail, one, required } from './runtime.ts';
import type { Actor, Role, Sql } from './runtime.ts';

const originalLine = z.object({
  id: z.uuid(),
  status: itemStatus,
  updated: z.string(),
  started: z.string().nullable(),
  ready: z.string().nullable(),
});
const reversal = z.object({
  action: z.enum(['accept', 'reject', 'serve', 'prepare', 'ready']),
  beforeStatus: orderStatus,
  beforeVersion: z.number().int(),
  lines: z.array(originalLine),
});
const receipt = z.object({ result: orderView, reversal });
type Reversal = z.output<typeof reversal>;

export function authorizeOrderChange(role: Role | undefined, action: string) {
  const management = role === 'owner' || role === 'manager';
  const permitted =
    management ||
    (action === 'serve'
      ? role === 'waiter'
      : action !== 'cancel' && action !== 'priority' && role === 'kitchen');
  if (!permitted)
    fail(403, 'FORBIDDEN', 'Your role cannot perform this operation');
}

export async function captureReversal(
  db: Sql,
  orderId: string,
  current: { status: Status; version: number },
  action: Reversal['action'],
  business: boolean | undefined,
  itemId?: string,
): Promise<Reversal> {
  const { rows } =
    action === 'accept'
      ? { rows: [] }
      : await db.query<z.output<typeof originalLine>>(
          `SELECT order_item_id AS id,status,updated_at::text AS updated,
      ${business ? 'preparation_started_at::text AS started,first_ready_at::text AS ready' : 'NULL AS started,NULL AS ready'}
      FROM dineflow.kitchen_items
      WHERE order_id=$1 AND ($2::uuid IS NULL OR order_item_id=$2)`,
          [orderId, itemId ?? null],
        );
  return {
    action,
    beforeStatus: current.status,
    beforeVersion: current.version,
    lines: rows,
  };
}

export async function findReceipt(
  db: Sql,
  orderId: string,
  operation: string,
  actor: Actor,
  fingerprint: string,
) {
  const prior = await one<{
    actor: string;
    fingerprint: string;
    response: unknown;
  }>(
    db,
    `SELECT actor_id AS actor,request_digest AS fingerprint,response
      FROM dineflow.kitchen_operation_receipts WHERE order_id=$1 AND operation_id=$2`,
    [orderId, operation],
  );
  if (!prior) return;
  if (prior.actor !== actor.id || prior.fingerprint !== fingerprint)
    fail(
      409,
      'CONFLICT',
      'This kitchen operation key was used with different details or credentials',
    );
  const wrapped = receipt.safeParse(prior.response);
  return wrapped.success
    ? wrapped.data.result
    : orderView.parse(prior.response);
}

export async function saveReceipt(
  db: Sql,
  id: string,
  operation: string,
  actor: Actor,
  fingerprint: string,
  result: Order,
  snapshot: Reversal,
) {
  await db.query(
    `INSERT INTO dineflow.kitchen_operation_receipts(restaurant_id,branch_id,order_id,operation_id,actor_id,request_digest,response)
      VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5::jsonb)`,
    [
      id,
      operation,
      actor.id,
      fingerprint,
      JSON.stringify({ result, reversal: snapshot }),
    ],
  );
}

export async function undoKitchenOperations(
  db: Sql,
  actor: Actor,
  role: Role | undefined,
  id: string,
  version: number,
  operations: string[],
  business: boolean | undefined,
) {
  const session = required(
    await one<{ active: boolean }>(
      db,
      `SELECT d.status='active' AND d.expires_at>now() AS active
      FROM dineflow.operational_orders o JOIN dineflow.dining_sessions d USING (restaurant_id,branch_id,session_id)
      WHERE o.order_id=$1 FOR UPDATE OF d`,
      [id],
    ),
    'Order unavailable',
  );
  if (!session.active)
    fail(409, 'CONFLICT', 'The dining session is no longer open');
  const current = required(await lockOrder(db, id), 'Order unavailable');
  if (current.version !== version)
    fail(409, 'STALE_REVISION', 'This order changed after your action');
  const { rows } = await db.query<{ response: unknown }>(
    `SELECT response FROM dineflow.kitchen_operation_receipts
     WHERE order_id=$1 AND operation_id=ANY($2::text[]) AND actor_id=$3
       AND created_at >= now() - interval '90 seconds'`,
    [id, operations, actor.id],
  );
  const snapshots = rows
    .flatMap(({ response }) => {
      const parsed = receipt.safeParse(response);
      return parsed.success ? [parsed.data.reversal] : [];
    })
    .sort((a, b) => a.beforeVersion - b.beforeVersion);
  const first = snapshots[0];
  if (
    !first ||
    snapshots.length !== operations.length ||
    first.beforeVersion + snapshots.length !== version ||
    snapshots.some(
      (snapshot, index) =>
        snapshot.beforeVersion !== first.beforeVersion + index,
    )
  )
    fail(409, 'CONFLICT', 'This action is no longer available to undo');
  for (const { action } of snapshots) authorizeOrderChange(role, action);
  const originalLines = new Map<string, z.output<typeof originalLine>>();
  for (const { lines } of snapshots)
    for (const line of lines)
      if (!originalLines.has(line.id)) originalLines.set(line.id, line);
  if (originalLines.size)
    await db.query(
      `UPDATE dineflow.kitchen_items AS k SET status=x.status,version=k.version+1,updated_at=x.updated
        ${business ? ',preparation_started_at=x.started,first_ready_at=x.ready' : ''}
        FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,status text,updated timestamptz,started timestamptz,ready timestamptz)
        WHERE k.order_id=$1 AND k.order_item_id=x.id`,
      [id, JSON.stringify([...originalLines.values()])],
    );
  await db.query(
    'UPDATE dineflow.operational_orders SET status=$2,version=version+1,updated_at=now() WHERE order_id=$1',
    [id, first.beforeStatus],
  );
  if (current.status !== first.beforeStatus)
    await history(
      db,
      id,
      version + 1,
      first.beforeStatus,
      actor.id,
      'kitchen_undo',
    );
  await audit(db, actor, 'order.kitchen_undo', id);
  return readOrder(db, id);
}
