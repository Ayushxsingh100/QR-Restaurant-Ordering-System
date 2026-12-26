import {
  businessPolicy,
  policyDefaults,
  whiteLabel,
  whiteLabelDefaults,
  workspaceAppearance,
  workspaceDefaults,
} from '@dineflow/contracts';
import type { businessFeature } from '@dineflow/contracts';
import type { z } from 'zod';
import { fail, one, required, setFlag } from './runtime.ts';
import type { Sql } from './runtime.ts';

export async function businessSettings(db: Sql) {
  const row = await one<{
    policy: unknown;
    branding: unknown;
    appearance: unknown;
  }>(
    db,
    'SELECT policy,branding,appearance FROM dineflow.business_settings WHERE restaurant_id=dineflow.current_restaurant()',
  );
  return {
    policy: businessPolicy.parse(row?.policy ?? policyDefaults),
    branding: whiteLabel.parse(row?.branding ?? whiteLabelDefaults),
    appearance: workspaceAppearance.parse(row?.appearance ?? workspaceDefaults),
  };
}
export function saveSetting(
  db: Sql,
  field: 'policy' | 'branding' | 'appearance',
  data: object,
) {
  return db.query(
    `INSERT INTO dineflow.business_settings(restaurant_id,${field}) VALUES (dineflow.current_restaurant(),$1::jsonb)
    ON CONFLICT (restaurant_id) DO UPDATE SET ${field}=EXCLUDED.${field}`,
    [JSON.stringify(data)],
  );
}
export async function requireFeature(
  db: Sql,
  feature: z.output<typeof businessFeature>,
  enabled: boolean | undefined,
) {
  if (!enabled) return;
  const row = await one<{
    enabled: boolean;
    validUntil: Date | null;
    grace: number;
  }>(
    db,
    `
    SELECT e.enabled,e.valid_until AS "validUntil",COALESCE((s.policy->>'graceHours')::int,0) AS grace
    FROM dineflow.operational_entitlements e LEFT JOIN dineflow.business_settings s USING (restaurant_id)
    WHERE e.restaurant_id=dineflow.current_restaurant() AND e.feature=$1 AND e.source='phase-3-policy'`,
    [feature],
  );
  if (
    row &&
    (!row.enabled ||
      (row.validUntil &&
        new Date(row.validUntil).getTime() + row.grace * 3600000 <= Date.now()))
  )
    fail(
      409,
      'CAPABILITY_UNAVAILABLE',
      'The restaurant entitlement does not permit this operation',
    );
}
export async function inventory<T>(
  db: Sql,
  action: () => Promise<T>,
): Promise<T> {
  await setFlag(db, 'inventory', 'yes');
  await setFlag(db, 'directory', 'yes');
  const result = await action();
  await setFlag(db, 'directory', '');
  await setFlag(db, 'inventory', '');
  return result;
}
export async function currentUsage(db: Sql) {
  return inventory(db, async () =>
    required(
      await one<{
        branches: number;
        tables: number;
        staff: number;
        uploadBytes: number;
      }>(
        db,
        `
    SELECT (SELECT count(*)::int FROM dineflow.branches) AS branches,
      (SELECT count(*)::int FROM dineflow.ordering_tables) AS tables,
      (SELECT count(*)::int FROM dineflow.staff_profiles) AS staff,
      (SELECT COALESCE(sum(byte_length),0)::float8 FROM dineflow.media_assets) AS "uploadBytes"`,
      ),
    ),
  );
}
export async function limitGrowth(
  db: Sql,
  field: 'maxBranches' | 'maxTables' | 'maxStaff' | 'maxUploadMiB',
  enabled: boolean | undefined,
  bytes = 0,
) {
  if (!enabled) return;
  const column = {
    maxBranches: 'branches',
    maxTables: 'tables',
    maxStaff: 'staff',
    maxUploadMiB: 'uploadBytes',
  }[field] as keyof Awaited<ReturnType<typeof currentUsage>>;
  // The tenant row serializes all resource growth and policy changes across branches.
  await db.query(
    'SELECT restaurant_id FROM dineflow.restaurants WHERE restaurant_id=dineflow.current_restaurant() FOR UPDATE',
  );
  const { policy } = await businessSettings(db);
  const limit = policy[field];
  if (limit === null) return;
  const used = (await currentUsage(db))[column];
  if (
    field === 'maxUploadMiB'
      ? used + bytes > limit * 1024 * 1024
      : used >= limit
  )
    fail(
      409,
      'CAPABILITY_UNAVAILABLE',
      'The restaurant has reached its configured resource limit',
    );
}

export async function guardTenantStop(db: Sql) {
  const open = await inventory(db, () =>
    one(
      db,
      "SELECT order_id FROM dineflow.operational_orders WHERE status IN ('submitted','accepted','in_progress','ready') LIMIT 1",
    ),
  );
  if (open)
    fail(
      409,
      'CONFLICT',
      'Resolve unfinished orders before suspending or archiving the restaurant',
    );
}
