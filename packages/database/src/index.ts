import type { Pool, PoolClient } from 'pg';
import { scopeSchema } from '@dineflow/contracts';
import type { Scope } from '@dineflow/contracts';

export async function withTenantTransaction<T>(
  pool: Pool,
  verifiedScope: Scope,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const scope = scopeSchema.parse(verifiedScope);
  const client = await pool.connect();
  let discard = false;

  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('dineflow.restaurant_id', $1, true), set_config('dineflow.branch_id', $2, true)",
      [scope.restaurantId, scope.branchId],
    );
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
