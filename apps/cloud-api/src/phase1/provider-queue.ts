import {
  providerOperations,
  writesProviderState,
} from '@dineflow/billing-adapters';
import type {
  ConnectedBillingAdapter,
  ProviderCommand,
  ProviderReceipt,
} from '@dineflow/billing-adapters';
import type { Scope } from '@dineflow/contracts';
import { z } from 'zod';
import { fail, one, required, setScope } from './runtime.ts';
import type { Sql, Transaction } from './runtime.ts';
import { digest } from './secrets.ts';
import { recordTechnicalAlert } from './technical-alerts.ts';

const operation = z.enum(providerOperations);
const reference = z.string().min(1).max(160);
const revision = z.int().nonnegative().max(2147483647);
const receipt = z.strictObject({
  state: z.enum(['pending', 'accepted', 'rejected', 'unavailable']),
  reference: reference.nullable(),
  revision,
});
const eventEnvelope = receipt.extend({
  eventId: reference,
  operation,
  idempotencyKey: z.string().min(16).max(128),
});
const payload = z.record(
  z.string().max(80),
  z.union([z.string().max(2048), z.number().finite(), z.boolean()]),
);
const capabilityUnavailable = () =>
  fail(409, 'CAPABILITY_UNAVAILABLE', 'The provider operation is unavailable');

async function verifyBinding(db: Sql, connectionId: string) {
  if (
    !(await one(
      db,
      `SELECT 1 FROM dineflow.integration_configurations
    WHERE integration_id=$1 AND active`,
      [connectionId],
    ))
  )
    capabilityUnavailable();
}

function lockCommand(db: Sql, connectionId: string, kind: string, key: string) {
  return db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    JSON.stringify([connectionId, kind, key]),
  ]);
}

async function applyPendingEvents(
  db: Sql,
  connectionId: string,
  kind: string,
  key: string,
) {
  await db.query(
    `
    WITH latest AS (
      SELECT payload FROM dineflow.integration_inbox WHERE integration_id=$1
        AND event_type=$2 AND payload->>'idempotencyKey'=$3 AND status='pending'
      ORDER BY (payload->>'revision')::int DESC,event_id LIMIT 1
    ) UPDATE dineflow.integration_outbox q SET provider_state=latest.payload->>'state',
      provider_revision=(latest.payload->>'revision')::int,provider_ref=latest.payload->>'reference',
      status='delivered',claim_id=NULL,lease_until=NULL,updated_at=now()
    FROM latest
    WHERE q.integration_id=$1 AND q.operation=$2 AND q.idempotency_key=$3
      AND (q.provider_revision IS NULL OR q.provider_revision<(latest.payload->>'revision')::int)
  `,
    [connectionId, kind, key],
  );
  await db.query(
    `
    UPDATE dineflow.integration_inbox SET status='delivered'
    WHERE integration_id=$1 AND event_type=$2 AND payload->>'idempotencyKey'=$3 AND status='pending'
      AND EXISTS(SELECT 1 FROM dineflow.integration_outbox WHERE integration_id=$1 AND operation=$2 AND idempotency_key=$3)
  `,
    [connectionId, kind, key],
  );
}

export async function enqueueProvider(db: Sql, command: ProviderCommand) {
  // This function runs in the originating business transaction after the
  // caller has authorized scope and the deployment adapter capability.
  await setScope(db, command.scope);
  await verifyBinding(db, command.connectionId);
  const body = payload.parse(command.payload);
  const canonical = JSON.stringify(
    Object.fromEntries(
      Object.entries(body).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
  );
  if (
    canonical.length > 16000 ||
    !/^[A-Za-z0-9._-]{16,128}$/.test(command.idempotencyKey)
  )
    fail(400, 'INVALID_INPUT', 'Invalid provider operation envelope');
  const checksum = digest(canonical);
  await lockCommand(
    db,
    command.connectionId,
    command.operation,
    command.idempotencyKey,
  );
  const args = [
    command.connectionId,
    operation.parse(command.operation),
    command.idempotencyKey,
    canonical,
    checksum,
  ];
  await db.query(
    `
    INSERT INTO dineflow.integration_outbox(restaurant_id,branch_id,integration_id,operation,idempotency_key,payload,payload_digest,status)
    VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4::jsonb,$5,'pending')
    ON CONFLICT DO NOTHING`,
    args,
  );
  const actual = required(
    await one<{ id: string; checksum: string | null }>(
      db,
      `
    SELECT message_id AS id,payload_digest AS checksum FROM dineflow.integration_outbox
    WHERE integration_id=$1 AND operation=$2 AND idempotency_key=$3`,
      args.slice(0, 3),
    ),
  );
  if (actual.checksum !== checksum)
    fail(409, 'CONFLICT', 'Provider operation key was already used');
  await applyPendingEvents(
    db,
    command.connectionId,
    command.operation,
    command.idempotencyKey,
  );
  return actual.id;
}

export async function deliverProvider(
  run: Transaction,
  adapter: ConnectedBillingAdapter,
  scope: Scope,
  connectionId: string,
) {
  const claim = await run(async (db) => {
    await setScope(db, scope);
    await verifyBinding(db, connectionId);
    // A worker that disappears may have sent a write. Require reconciliation.
    await db.query(
      `
      UPDATE dineflow.integration_outbox SET status='dead_letter',
        provider_state='reconciliation_required',lease_until=NULL,claim_id=NULL,updated_at=now()
      WHERE integration_id=$1 AND status='processing' AND lease_until<=now()`,
      [connectionId],
    );
    return one<{
      id: string;
      claimId: string;
      operation: ProviderCommand['operation'];
      idempotencyKey: string;
      payload: ProviderCommand['payload'];
      attempts: number;
    }>(
      db,
      `
      WITH next AS (
        SELECT message_id FROM dineflow.integration_outbox
        WHERE integration_id=$1 AND status IN ('pending','retry_wait') AND coalesce(next_attempt_at,now())<=now()
        ORDER BY created_at,message_id LIMIT 1 FOR UPDATE SKIP LOCKED
      ) UPDATE dineflow.integration_outbox q SET status='processing',lease_until=now()+interval '1 minute',
        claim_id=gen_random_uuid(),attempts=attempts+1,updated_at=now()
      FROM next WHERE q.integration_id=$1 AND q.message_id=next.message_id
        AND q.restaurant_id=dineflow.current_restaurant() AND q.branch_id=dineflow.current_branch()
      RETURNING q.message_id AS id,q.claim_id AS "claimId",q.operation,q.idempotency_key AS "idempotencyKey",q.payload,q.attempts`,
      [connectionId],
    );
  });
  if (!claim) return null;
  const { operation: kind, idempotencyKey } = claim;
  const command = {
    scope,
    connectionId,
    operation: operation.parse(kind),
    idempotencyKey,
    payload: payload.parse(claim.payload),
  };
  let result: ProviderReceipt | null;
  let outcome: 'delivered' | 'retry_wait' | 'dead_letter' = 'delivered';
  try {
    const capabilities = await adapter.verifiedOperations(scope, connectionId);
    result = capabilities.has(kind)
      ? receipt.parse(await adapter.execute(command))
      : { state: 'unavailable', reference: null, revision: 0 };
  } catch {
    result = null;
    outcome =
      !writesProviderState(kind) && claim.attempts < 5
        ? 'retry_wait'
        : 'dead_letter';
  }
  await run(async (db) => {
    await setScope(db, scope);
    const updated = await one(
      db,
      `
      UPDATE dineflow.integration_outbox SET status=$3,
        provider_state=CASE WHEN $4::int IS NULL THEN $5 WHEN provider_revision IS NULL OR provider_revision<$4 THEN $5 ELSE provider_state END,
        provider_revision=CASE WHEN $4::int IS NULL THEN provider_revision ELSE greatest(provider_revision,$4) END,
        provider_ref=CASE WHEN $4::int IS NOT NULL AND (provider_revision IS NULL OR provider_revision<$4) THEN $6 ELSE provider_ref END,
        next_attempt_at=CASE WHEN $3='retry_wait' THEN now()+$7::int*interval '1 second' ELSE NULL END,
        claim_id=NULL,lease_until=NULL,updated_at=now()
      WHERE message_id=$1 AND claim_id=$2 AND status='processing'
      RETURNING message_id
      `,
      [
        claim.id,
        claim.claimId,
        outcome,
        result?.revision ?? null,
        result?.state ??
          (outcome === 'retry_wait' ? 'pending' : 'reconciliation_required'),
        result?.reference ?? null,
        Math.min(300, 5 * 2 ** claim.attempts),
      ],
    );
    if (updated && outcome === 'dead_letter')
      await recordTechnicalAlert(
        db,
        kind === 'catalogue' ? 'sync_failure' : 'integration_failure',
      );
  });
  return claim.id;
}

export async function reconcileProvider(
  run: Transaction,
  adapter: ConnectedBillingAdapter,
  scope: Scope,
  connectionId: string,
  id: string,
) {
  const record = await run(async (db) => {
    await setScope(db, scope);
    await verifyBinding(db, connectionId);
    return required(
      await one<{
        operation: ProviderCommand['operation'];
        idempotencyKey: string;
        payload: ProviderCommand['payload'];
      }>(
        db,
        `
      SELECT operation,idempotency_key AS "idempotencyKey",payload FROM dineflow.integration_outbox
      WHERE integration_id=$1 AND message_id=$2 AND provider_state IN ('pending','reconciliation_required')`,
        [connectionId, id],
      ),
    );
  });
  if (
    !(await adapter.verifiedOperations(scope, connectionId)).has(
      'request_status',
    )
  )
    capabilityUnavailable();
  const result = await adapter.reconcile({ ...record, scope, connectionId });
  if (result === null) return false;
  const verified = receipt.parse(result);
  await run(async (db) => {
    await setScope(db, scope);
    await db.query(
      `
      UPDATE dineflow.integration_outbox SET provider_state=$3,provider_revision=$4,provider_ref=$5,status='delivered',updated_at=now()
      WHERE integration_id=$1 AND message_id=$2 AND provider_state IN ('pending','reconciliation_required')
        AND (provider_revision IS NULL OR provider_revision<$4)`,
      [connectionId, id, verified.state, verified.revision, verified.reference],
    );
  });
  return true;
}

export async function receiveProvider(
  run: Transaction,
  adapter: ConnectedBillingAdapter,
  scope: Scope,
  connectionId: string,
  raw: Uint8Array,
  headers: Readonly<Record<string, string>>,
) {
  if (raw.byteLength > 64_000)
    fail(400, 'INVALID_INPUT', 'Provider event is too large');
  const event = eventEnvelope.safeParse(
    await adapter.verifyEvent(scope, connectionId, raw, headers),
  );
  if (!event.success) fail(403, 'FORBIDDEN', 'Provider event was not verified');
  const fields = event.data;
  const checksum = digest(Buffer.from(raw).toString('base64url'));
  return run(async (db) => {
    await setScope(db, scope);
    await verifyBinding(db, connectionId);
    await lockCommand(
      db,
      connectionId,
      fields.operation,
      fields.idempotencyKey,
    );
    const inserted = await one(
      db,
      `
      INSERT INTO dineflow.integration_inbox(restaurant_id,branch_id,integration_id,event_id,event_type,payload_digest,payload,status)
      VALUES(dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5::jsonb,'pending')
      ON CONFLICT DO NOTHING RETURNING event_id`,
      [
        connectionId,
        fields.eventId,
        fields.operation,
        checksum,
        JSON.stringify(fields),
      ],
    );
    if (!inserted) {
      const prior = required(
        await one<{ digest: string }>(
          db,
          'SELECT payload_digest AS digest FROM dineflow.integration_inbox WHERE integration_id=$1 AND event_id=$2',
          [connectionId, fields.eventId],
        ),
      );
      if (prior.digest !== checksum)
        fail(409, 'CONFLICT', 'Conflicting provider event replay');
      return false;
    }
    await applyPendingEvents(
      db,
      connectionId,
      fields.operation,
      fields.idempotencyKey,
    );
    return true;
  });
}
