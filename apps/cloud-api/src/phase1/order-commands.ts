import { idempotencyKeySchema } from '@dineflow/contracts';
import { canTransition } from '@dineflow/order-engine';
import type { Context, Handlers } from './request.ts';
import { authorized, parameter } from './request.ts';
import { audit, fail, one, required } from './runtime.ts';
import type { Actor, Sql } from './runtime.ts';
import { withGuest } from './guest-context.ts';
import type { GuestContext } from './guest-context.ts';
import { menuClock, orderableItems, requireStandalone } from './menu.ts';
import { readRestaurant } from './organization.ts';
import { localClock } from './dining.ts';
import { digest } from './secrets.ts';
import { requireFeature } from './business-policy.ts';
import { history, lockOrder, readOrder } from './order-records.ts';
import type { Status, ItemState } from './order-records.ts';

import {
  authorizeOrderChange,
  captureReversal,
  findReceipt,
  saveReceipt,
  undoKitchenOperations,
} from './kitchen-undo.ts';

async function priceCart(
  { db, currency }: GuestContext,
  lines: Context<'orderQuote'>['body']['lines'],
  scheduled?: boolean,
) {
  const clock = await menuClock(db, false);
  const ids = [...new Set(lines.map((line) => line.itemId))];
  const items = await orderableItems(
    db,
    ids,
    localClock(clock.timezone),
    scheduled,
  );
  const priced = lines.map((line) => {
    const item = items.find((candidate) => candidate.id === line.itemId);
    if (!item) fail(409, 'CONFLICT', 'A selected item is no longer available');
    const variant = item.variants.find(
      (choice) => choice.id === line.variantId,
    );
    if (line.variantId && !variant)
      fail(409, 'CONFLICT', 'A selected variant is no longer available');
    const ids = new Set(line.optionIds);
    const choices = item.modifierGroups.flatMap((group) => {
      const selected = group.options.filter((option) => ids.has(option.id));
      if (selected.length < group.minimum || selected.length > group.maximum)
        fail(
          409,
          'CONFLICT',
          'A modifier selection no longer meets its limits',
        );
      return selected;
    });
    if (ids.size !== line.optionIds.length || choices.length !== ids.size)
      fail(
        409,
        'CONFLICT',
        'A selected modifier is invalid or no longer available',
      );
    const unitMinor =
      item.priceMinor +
      (variant?.priceDeltaMinor ?? 0) +
      choices.reduce((sum, choice) => sum + choice.priceDeltaMinor, 0);
    return {
      name: item.name,
      quantity: line.quantity,
      unitMinor,
      lineMinor: unitMinor * line.quantity,
      choices: [
        ...(variant ? [variant.name] : []),
        ...choices.map((option) => option.name),
      ],
      instructions: line.instructions,
    };
  });
  return {
    currency,
    revision: clock.revision,
    lines: priced,
    totalMinor: priced.reduce((sum, line) => sum + line.lineMinor, 0),
  };
}

async function updateOrder(
  db: Sql,
  actor: Actor,
  id: string,
  version: number,
  from: Status,
  to: Status,
  action: string,
  reason?: string,
) {
  if (to !== from && !canTransition('operationalOrder', from, to))
    fail(409, 'CONFLICT', 'The order cannot move to that status');
  await db.query(
    'UPDATE dineflow.operational_orders SET status=$2,version=version+1,updated_at=now() WHERE order_id=$1',
    [id, to],
  );
  if (from !== to)
    await history(db, id, version + 1, to, actor.id, reason ?? null);
  await audit(db, actor, 'order.' + action, id);
  return readOrder(db, id);
}

export const orderCommands: Handlers<
  | 'orderQuote'
  | 'orderSubmission'
  | 'orderAction'
  | 'kitchenTicketProcessing'
  | 'kitchenUndo'
> = {
  orderQuote(ctx) {
    return withGuest(ctx, false, async (guest) => {
      if (!guest.orderingAvailable)
        fail(409, 'CONFLICT', 'Ordering is paused for this table');
      await requireFeature(guest.db, 'orders', ctx.runtime.business);
      return priceCart(guest, ctx.body.lines, ctx.runtime.business);
    });
  },
  orderSubmission(ctx) {
    const key = idempotencyKeySchema.safeParse(ctx.idempotencyKey);
    if (!key.success)
      fail(400, 'INVALID_INPUT', 'A valid Idempotency-Key is required');
    return withGuest(ctx, true, async (guest) => {
      const { db, sessionId, guestId } = guest;
      const fingerprint = digest(JSON.stringify(ctx.body));
      const prior = await one<{ id: string; fingerprint: string }>(
        db,
        'SELECT order_id AS id,request_digest AS fingerprint FROM dineflow.operational_orders WHERE session_id=$1 AND guest_id=$2 AND idempotency_key=$3',
        [sessionId, guestId, key.data],
      );
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          fail(
            409,
            'CONFLICT',
            'This order key was used with different details',
          );
        return readOrder(db, prior.id);
      }
      if (!guest.orderingAvailable)
        fail(409, 'CONFLICT', 'Ordering is paused for this table');
      await requireFeature(db, 'orders', ctx.runtime.business);
      const priced = await priceCart(
        guest,
        ctx.body.lines,
        ctx.runtime.business,
      );
      if (
        priced.revision !== ctx.body.revision ||
        priced.totalMinor !== ctx.body.expectedTotalMinor
      )
        fail(
          409,
          'STALE_REVISION',
          'The menu or price changed. Review your order again.',
        );
      const order = required(
        await one<{ id: string }>(
          db,
          `INSERT INTO dineflow.operational_orders(restaurant_id,branch_id,session_id,guest_id,status,version,idempotency_key,request_digest,ordered_minor,order_currency)
         VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,'submitted',1,$3,$4,$5,$6) RETURNING order_id AS id`,
          [
            sessionId,
            guestId,
            key.data,
            fingerprint,
            priced.totalMinor,
            priced.currency,
          ],
        ),
      );
      const stations = await db.query<{ id: string; station: string }>(
        `SELECT m.menu_item_id AS id,COALESCE(s.kitchen_station,c.label) AS station
        FROM dineflow.menu_items m JOIN dineflow.standalone_items s USING (restaurant_id,branch_id,standalone_item_id)
        JOIN dineflow.menu_categories c USING (restaurant_id,branch_id,category_id)
        WHERE m.menu_item_id=ANY($1::uuid[])`,
        [ctx.body.lines.map((line) => line.itemId)],
      );
      const tickets = new Map<string, string>();
      for (const [index, line] of ctx.body.lines.entries()) {
        const snapshot = required(priced.lines[index]);
        const { station } = required(
          stations.rows.find((row) => row.id === line.itemId),
        );
        let ticket = tickets.get(station);
        if (!ticket) {
          ticket = required(
            await one<{ id: string }>(
              db,
              `INSERT INTO dineflow.kitchen_tickets(restaurant_id,branch_id,order_id,station)
             VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2) RETURNING ticket_id AS id`,
              [order.id, station],
            ),
          ).id;
          tickets.set(station, ticket);
        }
        const item = required(
          await one<{ id: string }>(
            db,
            `INSERT INTO dineflow.order_items(restaurant_id,branch_id,order_id,menu_item_id,display_name_snapshot,quantity,unit_price_minor_snapshot,currency,options_snapshot,line_number,instructions)
           VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) RETURNING order_item_id AS id`,
            [
              order.id,
              line.itemId,
              snapshot.name,
              line.quantity,
              snapshot.unitMinor,
              priced.currency,
              JSON.stringify({
                variantId: line.variantId,
                optionIds: line.optionIds,
                choices: snapshot.choices,
              }),
              index,
              line.instructions,
            ],
          ),
        );
        await db.query(
          `INSERT INTO dineflow.kitchen_items(restaurant_id,branch_id,ticket_id,order_id,order_item_id,status,version)
         VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,'queued',1)`,
          [ticket, order.id, item.id],
        );
      }
      await history(db, order.id, 1, 'submitted', guestId);
      await db.query(
        `INSERT INTO dineflow.audit_log(restaurant_id,branch_id,actor_ref,action,target_ref)
        VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,'order.submitted',$2)`,
        [guestId, order.id],
      );
      return readOrder(db, order.id);
    });
  },
  orderAction(ctx) {
    return authorized(ctx, async ({ db, actor, role }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const { action, version, reason } = ctx.body;
      authorizeOrderChange(role, action);
      const id = parameter(ctx, 'orderId');
      const current = required(await lockOrder(db, id), 'Order unavailable');
      const operation = ctx.idempotencyKey;
      const reversible =
        action === 'accept' || action === 'reject' || action === 'serve';
      const fingerprint = digest(JSON.stringify([action, version, reason]));
      if (operation) {
        if (
          !reversible ||
          !ctx.runtime.releaseStorage ||
          !idempotencyKeySchema.safeParse(operation).success
        )
          fail(
            400,
            'INVALID_INPUT',
            'A reversible kitchen action requires a valid operation key',
          );
        const prior = await findReceipt(db, id, operation, actor, fingerprint);
        if (prior) return prior;
      }
      if (current.version !== version)
        fail(409, 'STALE_REVISION', 'Refresh this order before updating it');
      if (action === 'priority') {
        if (['rejected', 'cancelled', 'completed'].includes(current.status))
          fail(409, 'CONFLICT', 'The order is finished');
        await db.query(
          'UPDATE dineflow.operational_orders SET priority=NOT priority WHERE order_id=$1',
          [id],
        );
        return updateOrder(
          db,
          actor,
          id,
          version,
          current.status,
          current.status,
          action,
        );
      }
      const next = {
        accept: 'accepted',
        reject: 'rejected',
        cancel: 'cancelled',
        serve: 'completed',
      }[action] as Status;
      if (!canTransition('operationalOrder', current.status, next))
        fail(409, 'CONFLICT', 'The order cannot move to that status');
      const snapshot =
        operation && reversible
          ? await captureReversal(db, id, current, action, ctx.runtime.business)
          : undefined;
      if (action === 'reject' || action === 'cancel') {
        if (!reason) fail(400, 'INVALID_INPUT', 'A reason is required');
        await db.query(
          "UPDATE dineflow.kitchen_items SET status='voided',version=version+1,updated_at=now() WHERE order_id=$1 AND status IN ('queued','preparing','ready')",
          [id],
        );
      }
      if (action === 'serve')
        await db.query(
          "UPDATE dineflow.kitchen_items SET status='served',version=version+1,updated_at=now() WHERE order_id=$1 AND status='ready'",
          [id],
        );
      const result = await updateOrder(
        db,
        actor,
        id,
        version,
        current.status,
        next,
        action,
        reason,
      );
      if (operation && snapshot)
        await saveReceipt(
          db,
          id,
          operation,
          actor,
          fingerprint,
          result,
          snapshot,
        );
      return result;
    });
  },
  kitchenUndo(ctx) {
    return authorized(ctx, async ({ db, actor, role }) => {
      requireStandalone((await readRestaurant(db)).mode);
      if (!ctx.runtime.releaseStorage)
        fail(409, 'CAPABILITY_UNAVAILABLE', 'Kitchen undo is unavailable');
      return undoKitchenOperations(
        db,
        actor,
        role,
        parameter(ctx, 'orderId'),
        ctx.body.version,
        ctx.body.operations,
        ctx.runtime.business,
      );
    });
  },

  kitchenTicketProcessing(ctx) {
    return authorized(ctx, async ({ db, actor, role }) => {
      requireStandalone((await readRestaurant(db)).mode);
      const { action, version } = ctx.body;
      authorizeOrderChange(role, action);
      const id = parameter(ctx, 'orderId');
      const item = parameter(ctx, 'orderItemId');
      const order = required(await lockOrder(db, id), 'Order unavailable');
      const operation = ctx.idempotencyKey;
      if (
        operation &&
        (!ctx.runtime.releaseStorage ||
          !idempotencyKeySchema.safeParse(operation).success)
      )
        fail(
          400,
          'INVALID_INPUT',
          'Kitchen retry requires an enabled idempotency store and a valid key',
        );
      const fingerprint = digest(JSON.stringify([item, action, version]));
      if (operation) {
        const prior = await findReceipt(db, id, operation, actor, fingerprint);
        if (prior) return prior;
      }
      if (order.version !== version)
        fail(409, 'STALE_REVISION', 'Refresh this order before updating it');
      if (!['accepted', 'in_progress', 'ready'].includes(order.status))
        fail(
          409,
          'CONFLICT',
          'Accept an active order before processing its items',
        );
      const current = required(
        await one<{ status: ItemState }>(
          db,
          'SELECT status FROM dineflow.kitchen_items WHERE order_id=$1 AND order_item_id=$2',
          [id, item],
        ),
        'Order item unavailable',
      );
      const status = { prepare: 'preparing', ready: 'ready', serve: 'served' }[
        action
      ] as ItemState;
      if (!canTransition('kitchenItem', current.status, status))
        fail(409, 'CONFLICT', 'The item cannot move to that status');
      const snapshot = operation
        ? await captureReversal(
            db,
            id,
            order,
            action,
            ctx.runtime.business,
            item,
          )
        : undefined;
      await db.query(
        `UPDATE dineflow.kitchen_items SET status=$3,version=version+1,updated_at=now()
        ${ctx.runtime.business ? ",preparation_started_at=CASE WHEN $3='preparing' THEN now() ELSE preparation_started_at END,first_ready_at=CASE WHEN $3='ready' THEN now() ELSE first_ready_at END" : ''}
        WHERE order_id=$1 AND order_item_id=$2`,
        [id, item, status],
      );
      const counts = required(
        await one<{ prepping: boolean; unserved: boolean }>(
          db,
          "SELECT bool_or(status IN ('queued','preparing')) AS prepping,bool_or(status='ready') AS unserved FROM dineflow.kitchen_items WHERE order_id=$1",
          [id],
        ),
      );
      const next =
        order.status === 'accepted'
          ? 'in_progress'
          : order.status === 'in_progress' && !counts.prepping
            ? 'ready'
            : order.status === 'ready' && !counts.unserved
              ? 'completed'
              : order.status;
      await audit(db, actor, 'kitchen_item.' + action, item);
      const result = await updateOrder(
        db,
        actor,
        id,
        version,
        order.status,
        next,
        'item_' + action,
      );
      if (operation && snapshot)
        await saveReceipt(
          db,
          id,
          operation,
          actor,
          fingerprint,
          result,
          snapshot,
        );
      return result;
    });
  },
};
