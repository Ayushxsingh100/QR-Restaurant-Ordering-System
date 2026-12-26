import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  orderView,
  orderingEndpoints,
  phase1Endpoints,
} from '../../../packages/contracts/src/index.ts';

export type Order = ReturnType<typeof orderView.parse>;
export type Tables = ReturnType<
  typeof orderingEndpoints.roomTables.response.parse
>;
export type Menu = ReturnType<typeof phase1Endpoints.listMenu.response.parse>;
export type Scope = { restaurantId: string; branchId: string };
export type KitchenAction = 'prepare' | 'ready';

export type Pending = {
  id: string;
  orderId: string;
  itemId: string;
  action: KitchenAction;
  version: number;
  status: 'pending' | 'confirmed' | 'conflict' | 'discarded';
  note: string;
};

export class EdgeStore {
  private readonly db: DatabaseSync;
  readonly scope: Scope;
  constructor(path: string, scope: Scope) {
    this.scope = scope;
    this.db = new DatabaseSync(path);
    try {
      this.db.exec(`
        PRAGMA busy_timeout=3000;
        PRAGMA journal_mode=WAL;
        PRAGMA synchronous=FULL;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS venue (
          singleton INTEGER PRIMARY KEY CHECK(singleton=1), scope TEXT NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS snapshot (
          name TEXT PRIMARY KEY, payload TEXT NOT NULL, observed TEXT NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS outbox (
          seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "orderId" TEXT NOT NULL, "itemId" TEXT NOT NULL,
          action TEXT NOT NULL CHECK(action IN ('prepare','ready')), version INTEGER NOT NULL CHECK(version>0),
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','conflict','discarded')),
          note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL
        ) STRICT;
        CREATE INDEX IF NOT EXISTS outbox_status ON outbox(status,seq);
        CREATE TABLE IF NOT EXISTS inbox (
          operation_id TEXT PRIMARY KEY, order_version INTEGER NOT NULL, received TEXT NOT NULL,
          FOREIGN KEY(operation_id) REFERENCES outbox(id)
        ) STRICT;
      `);
      const branch = JSON.stringify([scope.restaurantId, scope.branchId]);
      this.db
        .prepare('INSERT OR IGNORE INTO venue(singleton,scope) VALUES(1,?)')
        .run(branch);
      if (this.db.prepare('SELECT scope FROM venue').get()?.scope !== branch)
        throw new Error('This edge database belongs to a different branch');
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  private atomic<T>(run: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  snapshot(orders: Order[], tables: Tables, menu?: Menu) {
    this.atomic(() => {
      const store = this.db
        .prepare(`INSERT INTO snapshot(name,payload,observed) VALUES(?,?,?)
        ON CONFLICT(name) DO UPDATE SET payload=excluded.payload,observed=excluded.observed`);
      const now = new Date().toISOString();
      store.run(
        'orders',
        JSON.stringify(orders.map((order) => orderView.parse(order))),
        now,
      );
      store.run(
        'tables',
        JSON.stringify(orderingEndpoints.roomTables.response.parse(tables)),
        now,
      );
      if (menu)
        store.run(
          'menu',
          JSON.stringify(phase1Endpoints.listMenu.response.parse(menu)),
          now,
        );
      // Retain reconciliation conflicts until a staff member explicitly discards them.
      this.db.exec(`DELETE FROM inbox WHERE operation_id IN (
        SELECT id FROM outbox WHERE status IN ('confirmed','discarded') AND created<datetime('now','-30 days') LIMIT 100
      );
      DELETE FROM outbox WHERE id IN (
        SELECT id FROM outbox WHERE status IN ('confirmed','discarded') AND created<datetime('now','-30 days') LIMIT 100
      );`);
    });
  }
  orders(): { orders: Order[]; observed: string | null } {
    const row = this.db
      .prepare("SELECT payload,observed FROM snapshot WHERE name='orders'")
      .get();
    return row
      ? {
          orders: (JSON.parse(String(row.payload)) as unknown[]).map((order) =>
            orderView.parse(order),
          ),
          observed: String(row.observed),
        }
      : { orders: [], observed: null };
  }
  state() {
    const { orders, observed } = this.orders();
    const menu = this.db
      .prepare("SELECT observed FROM snapshot WHERE name='menu'")
      .get();
    const tables = this.db
      .prepare("SELECT observed FROM snapshot WHERE name='tables'")
      .get();
    const counts = this.db
      .prepare(
        `SELECT
      count(*) FILTER(WHERE status='pending') AS pending,
      count(*) FILTER(WHERE status='conflict') AS conflicts FROM outbox`,
      )
      .get();
    return {
      authority: 'upstream_only' as const,
      orders: orders.length,
      observed,
      menuObserved: menu?.observed ?? null,
      tablesObserved: tables?.observed ?? null,
      pending: Number(counts?.pending ?? 0),
      conflicts: Number(counts?.conflicts ?? 0),
    };
  }
  history(): Pending[] {
    return this.db
      .prepare(
        `SELECT id,"orderId","itemId",action,version,status,note FROM outbox
      ORDER BY CASE status WHEN 'conflict' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,seq DESC LIMIT 100`,
      )
      .all() as unknown as Pending[];
  }
  queue(orderId: string, itemId: string, action: KitchenAction) {
    return this.atomic(() => {
      if (
        (this.db
          .prepare(
            "SELECT count(*) AS n FROM outbox WHERE status IN ('pending','conflict')",
          )
          .get()?.n as number) >= 500
      )
        throw new Error('Pending operation limit reached');
      const snapshot = this.orders();
      if (
        !snapshot.observed ||
        Date.now() - Date.parse(snapshot.observed) > 86400000
      )
        throw new Error('The kitchen snapshot is expired');
      const order = snapshot.orders.find((entry) => entry.id === orderId);
      const item = order?.lines.find((entry) => entry.id === itemId);
      if (
        !order ||
        !item ||
        !['accepted', 'in_progress', 'ready'].includes(order.status)
      )
        throw new Error('Only previously accepted kitchen items can be staged');
      if (
        this.db
          .prepare(
            `SELECT id FROM outbox WHERE "orderId"=? AND status='conflict' LIMIT 1`,
          )
          .get(orderId)
      )
        throw new Error(
          'Resolve the conflicting operations before staging this ticket',
        );
      const latest = this.db
        .prepare(
          `SELECT action,version FROM outbox
        WHERE "orderId"=? AND "itemId"=? AND status='pending' ORDER BY seq DESC LIMIT 1`,
        )
        .get(orderId, itemId);
      const state = latest
        ? latest.action === 'prepare'
          ? 'preparing'
          : 'ready'
        : item.status;
      if (
        (action === 'prepare' && state !== 'queued') ||
        (action === 'ready' && state !== 'preparing')
      )
        throw new Error('This item cannot be staged in the requested state');
      const after = this.db
        .prepare(
          `SELECT max(version) AS highest FROM outbox
        WHERE "orderId"=? AND status IN ('pending','confirmed')`,
        )
        .get(orderId)?.highest;
      const version = Math.max(order.version, Number(after ?? 0) + 1);
      const id = randomUUID();
      this.db
        .prepare(
          `INSERT INTO outbox(id,"orderId","itemId",action,version,created)
        VALUES(?,?,?,?,?,?)`,
        )
        .run(id, orderId, itemId, action, version, new Date().toISOString());
      return id;
    });
  }
  due(): Pending | undefined {
    return this.db
      .prepare(
        `SELECT p.id,p."orderId",p."itemId",p.action,p.version,p.status,p.note FROM outbox p
      WHERE p.status='pending' AND NOT EXISTS (
        SELECT 1 FROM outbox earlier WHERE earlier."orderId"=p."orderId" AND earlier.status='conflict'
      ) ORDER BY p.seq LIMIT 1`,
      )
      .get() as Pending | undefined;
  }
  confirm(id: string, result: Order) {
    this.atomic(() => {
      const row = this.db
        .prepare(
          'SELECT "orderId","itemId",action,version,status FROM outbox WHERE id=?',
        )
        .get(id);
      if (!row) throw new Error('No pending operation exists for the receipt');
      const line = result.lines.find((item) => item.id === row?.itemId);
      if (
        row?.orderId !== result.id ||
        row.status !== 'pending' ||
        result.version !== Number(row.version) + 1 ||
        line?.status !== (row.action === 'prepare' ? 'preparing' : 'ready')
      )
        throw new Error('Receipt does not match a pending operation');
      this.db
        .prepare(
          'INSERT INTO inbox(operation_id,order_version,received) VALUES(?,?,?)',
        )
        .run(id, result.version, new Date().toISOString());
      this.db
        .prepare("UPDATE outbox SET status='confirmed' WHERE id=?")
        .run(id);
      const snapshot = this.orders();
      if (snapshot.observed) {
        const orders = snapshot.orders.map((order) =>
          order.id === result.id && result.version >= order.version
            ? result
            : order,
        );
        this.db
          .prepare("UPDATE snapshot SET payload=? WHERE name='orders'")
          .run(JSON.stringify(orders));
      }
    });
  }
  conflict(id: string, note: string) {
    this.db
      .prepare(
        "UPDATE outbox SET status='conflict',note=? WHERE id=? AND status='pending'",
      )
      .run(note, id);
  }
  discard(orderId: string) {
    this.atomic(() => {
      if (
        !this.db
          .prepare(
            `SELECT 1 FROM outbox WHERE "orderId"=? AND status='conflict'`,
          )
          .get(orderId)
      )
        throw new Error('This order has no reconciliation conflict');
      this.db
        .prepare(
          `UPDATE outbox SET status='discarded',note='Discarded locally after staff review'
        WHERE "orderId"=? AND status IN ('pending','conflict')`,
        )
        .run(orderId);
    });
  }
}
