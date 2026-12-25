import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const db = new PGlite();
const restaurantA = '10000000-0000-4000-8000-000000000001';
const restaurantB = '10000000-0000-4000-8000-000000000002';
const branchA = '20000000-0000-4000-8000-000000000001';
const branchB = '20000000-0000-4000-8000-000000000002';
const branchC = '20000000-0000-4000-8000-000000000003';
const categoryA = '30000000-0000-4000-8000-000000000001';
const categoryB = '30000000-0000-4000-8000-000000000002';
const tableA = '40000000-0000-4000-8000-000000000001';
const orderingTableA = '50000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  const migration = await readFile(
    new URL(
      '../../infrastructure/migrations/0001_foundation.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(migration);
  await db.exec(`
    CREATE ROLE dineflow_test_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA dineflow TO dineflow_test_runtime;
    GRANT SELECT, INSERT ON dineflow.menu_categories, dineflow.menu_items, dineflow.dining_sessions TO dineflow_test_runtime;
    INSERT INTO dineflow.restaurants (restaurant_id, mode, name) VALUES
      ('${restaurantA}', 'standalone', 'A'), ('${restaurantB}', 'smartdukaan', 'B');
    INSERT INTO dineflow.branches VALUES
      ('${restaurantA}', '${branchA}', 'A1', 'UTC'),
      ('${restaurantA}', '${branchB}', 'A2', 'UTC'),
      ('${restaurantB}', '${branchC}', 'B1', 'UTC');
    INSERT INTO dineflow.menu_categories (restaurant_id, branch_id, category_id, label) VALUES
      ('${restaurantA}', '${branchA}', '${categoryA}', 'A1'),
      ('${restaurantA}', '${branchB}', '${categoryB}', 'A2'),
      ('${restaurantB}', '${branchC}', '${categoryB}', 'B1');
    INSERT INTO dineflow.standalone_tables (restaurant_id, branch_id, standalone_table_id, label)
      VALUES ('${restaurantA}', '${branchA}', '${tableA}', 'Table 1');
    INSERT INTO dineflow.ordering_tables (restaurant_id, branch_id, table_id, mode, standalone_table_id)
      VALUES ('${restaurantA}', '${branchA}', '${orderingTableA}', 'standalone', '${tableA}');
  `);
});

afterAll(async () => {
  await db.close();
});

async function inBranch(
  restaurantId: string,
  branchId: string,
  action: () => Promise<void>,
) {
  await db.exec('BEGIN; SET LOCAL ROLE dineflow_test_runtime');
  try {
    await db.query(
      "SELECT set_config('dineflow.restaurant_id', $1, true), set_config('dineflow.branch_id', $2, true)",
      [restaurantId, branchId],
    );
    await action();
  } finally {
    await db.exec('ROLLBACK');
  }
}

it('isolates same-tenant branches and separate restaurants and fails closed after scope reset', async () => {
  await inBranch(restaurantA, branchA, async () => {
    const result = await db.query('SELECT label FROM dineflow.menu_categories');
    expect(result.rows).toEqual([{ label: 'A1' }]);
  });
  await inBranch(restaurantB, branchC, async () => {
    const result = await db.query('SELECT label FROM dineflow.menu_categories');
    expect(result.rows).toEqual([{ label: 'B1' }]);
  });
  await db.exec('BEGIN; SET LOCAL ROLE dineflow_test_runtime');
  try {
    expect(
      (await db.query('SELECT label FROM dineflow.menu_categories')).rows,
    ).toEqual([]);
  } finally {
    await db.exec('ROLLBACK');
  }
});

it('rejects writes into another branch under the restricted role', async () => {
  await inBranch(restaurantA, branchA, async () => {
    await expect(
      db.query(
        'INSERT INTO dineflow.menu_categories (restaurant_id, branch_id, label) VALUES ($1, $2, $3)',
        [restaurantA, branchB, 'out of scope'],
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

it('rejects a cross-branch foreign key even with a privileged writer', async () => {
  await expect(
    db.query(
      `INSERT INTO dineflow.menu_items (restaurant_id, branch_id, category_id, display_name, mode, standalone_item_id)
     VALUES ($1, $2, $3, 'test', 'standalone', gen_random_uuid())`,
      [restaurantA, branchA, categoryB],
    ),
  ).rejects.toMatchObject({
    code: '23503',
    constraint: 'menu_items_restaurant_id_branch_id_category_id_fkey',
  });
});

it('rejects a second open dining session for the same operational table', async () => {
  await inBranch(restaurantA, branchA, async () => {
    const statement = `INSERT INTO dineflow.dining_sessions (restaurant_id, branch_id, table_id, status, version, expires_at)
       VALUES ($1, $2, $3, 'active', 1, now() + interval '1 hour')`;
    const parameters = [restaurantA, branchA, orderingTableA];
    await db.query(statement, parameters);
    await expect(db.query(statement, parameters)).rejects.toMatchObject({
      code: '23505',
      constraint: 'dining_one_open_per_table',
    });
  });
});

it('rejects an operational table bound to a different authority than its restaurant', async () => {
  await expect(
    db.query(
      `INSERT INTO dineflow.ordering_tables (restaurant_id, branch_id, mode, standalone_table_id)
     VALUES ($1, $2, 'standalone', $3)`,
      [restaurantB, branchC, tableA],
    ),
  ).rejects.toMatchObject({
    code: '23503',
    constraint: 'ordering_tables_restaurant_id_mode_fkey',
  });
});

it('protects guest order idempotency with a durable unique key', async () => {
  await db.exec('BEGIN');
  try {
    const session = await db.query<{ session_id: string }>(
      `INSERT INTO dineflow.dining_sessions (restaurant_id, branch_id, table_id, status, version, expires_at)
       VALUES ($1, $2, $3, 'active', 1, now() + interval '1 hour') RETURNING session_id`,
      [restaurantA, branchA, orderingTableA],
    );
    const sessionId = session.rows[0]?.session_id;
    const guest = await db.query<{ guest_id: string }>(
      `INSERT INTO dineflow.dining_guests (restaurant_id, branch_id, session_id, credential_digest, expires_at)
       VALUES ($1, $2, $3, repeat('a', 64), now() + interval '1 hour') RETURNING guest_id`,
      [restaurantA, branchA, sessionId],
    );
    const guestId = guest.rows[0]?.guest_id;
    const order = `INSERT INTO dineflow.operational_orders
      (restaurant_id, branch_id, session_id, guest_id, status, version, idempotency_key, request_digest)
      VALUES ($1, $2, $3, $4, 'submitted', 1, 'request-000000001', repeat('b', 64))`;
    const parameters = [restaurantA, branchA, sessionId, guestId];
    await db.query(order, parameters);
    await expect(db.query(order, parameters)).rejects.toMatchObject({
      code: '23505',
    });
  } finally {
    await db.exec('ROLLBACK');
  }
});
