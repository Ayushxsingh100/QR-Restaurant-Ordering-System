import type { Scope } from '@dineflow/contracts';
import { requireStandalone } from './menu.ts';
import { setFlag, setScope, bearer, fail, one } from './runtime.ts';
import type { Runtime, Sql } from './runtime.ts';
import { digest } from './secrets.ts';

type Link = Scope & { sessionId: string };
export type GuestContext = {
  db: Sql;
  sessionId: string;
  guestId: string;
  tableId: string;
  currency: string;
  orderingAvailable: boolean;
};

export async function withGuest<T>(
  ctx: { runtime: Runtime; authorization: string | undefined },
  write: boolean,
  action: (guest: GuestContext) => Promise<T>,
) {
  const { runtime } = ctx;
  const hashed = digest(bearer(ctx.authorization));
  const link = await runtime.lookup(async (db) => {
    await setFlag(db, 'lookup_digest', hashed);
    return one<Link>(
      db,
      `SELECT restaurant_id AS "restaurantId", branch_id AS "branchId",session_id AS "sessionId"
       FROM dineflow.dining_guests WHERE credential_digest=$1`,
      [hashed],
    );
  });
  if (!link)
    fail(409, 'SESSION_CLOSED', 'The guest session is closed or expired');
  return runtime.run(async (db) => {
    await setScope(db, link);
    const guest = await one<{
      guestId: string;
      tableId: string;
      currency: string;
      mode: 'standalone' | 'smartdukaan';
      orderingAvailable: boolean;
    }>(
      db,
      `SELECT g.guest_id AS "guestId", d.table_id AS "tableId", r.currency, r.mode, s.available AS "orderingAvailable"
       FROM dineflow.dining_guests g JOIN dineflow.dining_sessions d USING (restaurant_id,branch_id,session_id)
       JOIN dineflow.ordering_tables t USING (restaurant_id,branch_id,table_id)
       JOIN dineflow.standalone_tables s USING (restaurant_id,branch_id,standalone_table_id)
       JOIN dineflow.branches b USING (restaurant_id,branch_id)
       JOIN dineflow.restaurants r USING (restaurant_id)
       WHERE g.credential_digest=$1 AND d.session_id=$2 AND g.revoked_at IS NULL
         AND g.expires_at>now() AND d.status='active' AND d.expires_at>now()
         AND t.disabled_at IS NULL AND b.active AND r.status='active'
       ${write ? 'FOR UPDATE OF d FOR SHARE OF r,s' : ''}`,
      [hashed, link.sessionId],
    );
    if (!guest)
      fail(409, 'SESSION_CLOSED', 'The guest session is closed or expired');
    requireStandalone(guest.mode);
    return action({
      db,
      sessionId: link.sessionId,
      guestId: guest.guestId,
      tableId: guest.tableId,
      currency: guest.currency,
      orderingAvailable: guest.orderingAvailable,
    });
  });
}
