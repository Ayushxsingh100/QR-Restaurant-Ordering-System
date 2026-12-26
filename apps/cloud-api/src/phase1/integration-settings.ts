import { providerCapabilities } from '@dineflow/contracts';
import type { providerSetup, automationEndpoints } from '@dineflow/contracts';
import type { z } from 'zod';
import { authorized, parameter } from './request.ts';
import type { Handlers } from './request.ts';
import {
  audit,
  fail,
  identityAudit,
  one,
  required,
  setScope,
  timestamp,
} from './runtime.ts';
import type { Actor, Runtime, Sql } from './runtime.ts';
import { guardTenantStop, inventory } from './business-policy.ts';
import { seal } from './secrets.ts';

type Setup = z.output<typeof providerSetup>;
type Provider = z.output<typeof automationEndpoints.ownerIntegration.response>;

async function projection(db: Sql): Promise<Provider> {
  const { mode } = required(
    await one<{ mode: Provider['mode'] }>(
      db,
      'SELECT mode FROM dineflow.restaurants',
    ),
  );
  const record = await one<{
    organizationRef: string;
    branchRef: string;
    enabled: boolean;
    checkedAt: Date | null;
  }>(
    db,
    `SELECT organization_ref AS "organizationRef",branch_ref AS "branchRef",enabled,last_checked_at AS "checkedAt" FROM dineflow.provider_setup`,
  );
  const sync = await one<{ lastSync: Date }>(
    db,
    `SELECT max(updated_at) AS "lastSync" FROM dineflow.sync_checkpoints WHERE stream='catalogue'`,
  );
  const { rows } = await db.query<
    Omit<Provider['operations'][number], 'updatedAt'> & { updatedAt: Date }
  >(`
    SELECT message_id AS id,operation,status AS delivery,provider_state AS "providerState",
      attempts,updated_at AS "updatedAt"
    FROM dineflow.integration_outbox ORDER BY updated_at DESC,message_id LIMIT 25`);
  return {
    mode,
    configuration: record
      ? {
          organizationRef: record.organizationRef,
          branchRef: record.branchRef,
          enabled: record.enabled,
          credentialReferenceConfigured: true,
        }
      : null,
    checkedAt: record?.checkedAt ? timestamp(record.checkedAt) : null,
    health: !record
      ? 'not_configured'
      : record.enabled
        ? 'unverified'
        : 'disabled',
    capabilities: providerCapabilities.map((capability) => ({
      capability,
      status: 'unverified',
    })),
    lastSync: sync?.lastSync ? timestamp(sync.lastSync) : null,
    operations: rows.map((row) => ({
      ...row,
      updatedAt: timestamp(row.updatedAt),
    })),
  };
}

async function save(
  db: Sql,
  actor: Actor,
  runtime: Runtime,
  branchId: string,
  config: Setup,
) {
  const current = await one<{ enabled: boolean }>(
    db,
    'SELECT enabled FROM dineflow.provider_setup FOR UPDATE',
  );
  if (current?.enabled && !config.enabled) await requireDrained(db);
  await db.query(
    `
    INSERT INTO dineflow.provider_setup(restaurant_id,branch_id,organization_ref,branch_ref,secret_alias,enabled)
    VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4)
    ON CONFLICT(restaurant_id,branch_id) DO UPDATE SET
      organization_ref=excluded.organization_ref,branch_ref=excluded.branch_ref,
      secret_alias=excluded.secret_alias,enabled=excluded.enabled,last_checked_at=NULL
    `,
    [
      config.organizationRef,
      config.branchRef,
      seal(runtime.key, 'provider-alias:' + branchId, config.secretAlias),
      config.enabled,
    ],
  );
  await audit(db, actor, 'integration.configuration_saved', branchId);
  return projection(db);
}

async function check(db: Sql, actor: Actor, branchId: string) {
  required(
    await one(
      db,
      'UPDATE dineflow.provider_setup SET last_checked_at=now() RETURNING branch_id',
    ),
    'Configure the provider first',
  );
  await audit(db, actor, 'integration.contract_unverified', branchId);
  return projection(db);
}

async function requireDrained(db: Sql) {
  await guardTenantStop(db);
  const busy = await inventory(db, () =>
    one(
      db,
      `
    SELECT 1 WHERE
      EXISTS(SELECT 1 FROM dineflow.dining_sessions WHERE status IN ('opening','active','closing') AND expires_at>now())
      OR EXISTS(SELECT 1 FROM dineflow.integration_outbox WHERE status IN ('pending','processing','retry_wait') OR provider_state IN ('pending','reconciliation_required'))
      OR EXISTS(SELECT 1 FROM dineflow.external_charge_references WHERE status IN ('pending','confirmed'))
      OR EXISTS(SELECT 1 FROM dineflow.external_invoice_references WHERE status='pending')
      OR EXISTS(SELECT 1 FROM dineflow.external_payment_references WHERE status='pending')`,
    ),
  );
  if (busy)
    fail(
      409,
      'CONFLICT',
      'Resolve open sessions and outstanding provider records first',
    );
}

async function founderBranch(db: Sql, restaurantId: string, branchId: string) {
  await setScope(db, { restaurantId, branchId });
  required(
    await one(
      db,
      'SELECT branch_id FROM dineflow.branches WHERE branch_id=$1',
      [branchId],
    ),
    'Branch unavailable',
  );
}

export const integrationHandlers: Handlers<
  | 'ownerIntegration'
  | 'saveOwnerIntegration'
  | 'checkOwnerIntegration'
  | 'founderIntegration'
  | 'saveFounderIntegration'
  | 'checkFounderIntegration'
  | 'changeOperatingMode'
> = {
  ownerIntegration(ctx) {
    return authorized(ctx, ({ db }) => projection(db));
  },
  saveOwnerIntegration(ctx) {
    return authorized(ctx, ({ db, actor }) =>
      save(db, actor, ctx.runtime, parameter(ctx, 'branchId'), ctx.body),
    );
  },
  checkOwnerIntegration(ctx) {
    return authorized(ctx, ({ db, actor }) =>
      check(db, actor, parameter(ctx, 'branchId')),
    );
  },
  founderIntegration(ctx) {
    return authorized(ctx, async ({ db }) => {
      await founderBranch(
        db,
        parameter(ctx, 'restaurantId'),
        parameter(ctx, 'branchId'),
      );
      return projection(db);
    });
  },
  saveFounderIntegration(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const branchId = parameter(ctx, 'branchId');
      await founderBranch(db, parameter(ctx, 'restaurantId'), branchId);
      return save(db, actor, ctx.runtime, branchId, ctx.body);
    });
  },
  checkFounderIntegration(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const branchId = parameter(ctx, 'branchId');
      await founderBranch(db, parameter(ctx, 'restaurantId'), branchId);
      return check(db, actor, branchId);
    });
  },
  changeOperatingMode(ctx) {
    return authorized(ctx, async ({ db, actor }) => {
      const restaurantId = parameter(ctx, 'restaurantId');
      await founderBranch(db, restaurantId, parameter(ctx, 'branchId'));
      const current = required(
        await one<{ mode: Provider['mode'] }>(
          db,
          'SELECT mode FROM dineflow.restaurants FOR UPDATE',
        ),
      );
      if (current.mode === ctx.body.mode) return { ok: true };
      await requireDrained(db);
      if (ctx.body.mode === 'smartdukaan')
        fail(
          409,
          'CAPABILITY_UNAVAILABLE',
          'Connected activation requires verified SmartDukaan contracts and scoped credentials',
        );
      const configuration = await inventory(db, () =>
        one(db, 'SELECT 1 FROM dineflow.integration_configurations LIMIT 1'),
      );
      const legacyRows = await inventory(db, () =>
        one(
          db,
          `SELECT 1 WHERE
        EXISTS(SELECT 1 FROM dineflow.ordering_tables) OR EXISTS(SELECT 1 FROM dineflow.menu_items)`,
        ),
      );
      if (configuration || legacyRows)
        fail(
          409,
          'CONFLICT',
          'Existing provider records require an explicit data migration before changing authority',
        );
      await db.query(
        "UPDATE dineflow.restaurants SET mode='standalone' WHERE restaurant_id=$1",
        [restaurantId],
      );
      await identityAudit(
        db,
        actor.id,
        'integration.mode_changed',
        restaurantId,
      );
      return { ok: true };
    });
  },
};
