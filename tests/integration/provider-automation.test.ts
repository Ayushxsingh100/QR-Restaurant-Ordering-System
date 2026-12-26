import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import type {
  ConnectedBillingAdapter,
  ProviderCommand,
  ProviderOperation,
  ProviderReceipt,
  VerifiedProviderEvent,
} from '@dineflow/billing-adapters';
import {
  deliverProvider,
  enqueueProvider,
  receiveProvider,
  reconcileProvider,
} from '../../apps/cloud-api/src/phase1/provider-queue.ts';
import { setScope } from '../../apps/cloud-api/src/phase1/runtime.ts';
import type { Transaction } from '../../apps/cloud-api/src/phase1/runtime.ts';
import {
  sendTelegram,
  telegramSettings,
} from '../../apps/cloud-api/src/phase1/technical-alerts.ts';
import { permittedPushEndpoint } from '../../apps/cloud-api/src/phase1/browser-push.ts';

it('uses a synthetic provider to exercise durable delivery, uncertainty, replay and tenant scope', async () => {
  const database = new PGlite();
  try {
    for (const migration of [
      '0001_foundation',
      '0002_phase1',
      '0003_phase2_ordering',
      '0004_phase3_business',
      '0005_phase4_automation',
    ])
      await database.exec(
        await readFile(
          new URL(
            '../../infrastructure/migrations/' + migration + '.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      );
    const scope = { restaurantId: randomUUID(), branchId: randomUUID() };
    const other = { restaurantId: randomUUID(), branchId: randomUUID() };
    const connectionId = randomUUID();
    for (const [index, tenant] of [scope, other].entries()) {
      await database.query(
        "INSERT INTO dineflow.restaurants(restaurant_id,name,slug,mode,currency) VALUES($1,'Synthetic tenant',$2,'smartdukaan','INR')",
        [tenant.restaurantId, 'synthetic-tenant-' + index],
      );
      await database.query(
        "INSERT INTO dineflow.branches(restaurant_id,branch_id,name,timezone) VALUES($1,$2,'Synthetic branch','UTC')",
        [tenant.restaurantId, tenant.branchId],
      );
    }
    await database.query(
      `INSERT INTO dineflow.integration_configurations(restaurant_id,branch_id,integration_id,provider,connection_ref,credential_ref,active)
      VALUES($1,$2,$3,'smartdukaan','synthetic-connection','fixture-only',true)`,
      [scope.restaurantId, scope.branchId, connectionId],
    );
    const run: Transaction = (action) =>
      database.transaction(async (db) => {
        await db.query('SET LOCAL ROLE dineflow_runtime');
        return action(db);
      });
    const command: ProviderCommand = {
      scope,
      connectionId,
      operation: 'submit_native_kot',
      idempotencyKey: 'synthetic-request-1',
      payload: { externalOrderId: randomUUID() },
    };
    let calls = 0;
    let event: VerifiedProviderEvent | null = null;
    const accepted: ProviderReceipt = {
      state: 'accepted',
      reference: 'synthetic-provider-receipt',
      revision: 2,
    };
    const adapter: ConnectedBillingAdapter = {
      async verifiedOperations(found, connection) {
        return new Set<ProviderOperation>(
          found.branchId === scope.branchId && connection === connectionId
            ? ['submit_native_kot', 'request_status', 'catalogue']
            : [],
        );
      },
      async execute() {
        calls++;
        throw new Error('Synthetic response loss');
      },
      async reconcile() {
        return accepted;
      },
      async verifyEvent(_scope, _connection, _raw, headers) {
        return headers.fixture === 'verified-test-event' ? event : null;
      },
    };
    const id = await run((db) => enqueueProvider(db, command));
    expect(await run((db) => enqueueProvider(db, command))).toBe(id);
    await expect(
      run((db) =>
        enqueueProvider(db, {
          ...command,
          payload: { externalOrderId: 'different' },
        }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      run((db) => enqueueProvider(db, { ...command, scope: other })),
    ).rejects.toMatchObject({ code: 'CAPABILITY_UNAVAILABLE' });
    expect(await deliverProvider(run, adapter, scope, connectionId)).toBe(id);
    expect(await deliverProvider(run, adapter, scope, connectionId)).toBeNull();
    expect(calls).toBe(1);
    const state = () =>
      run(async (db) => {
        await setScope(db, scope);
        return (
          await db.query<{
            provider_state: string;
            provider_revision: number;
            status: string;
          }>(
            'SELECT provider_state,provider_revision,status FROM dineflow.integration_outbox WHERE message_id=$1',
            [id],
          )
        ).rows[0];
      });
    expect(await state()).toMatchObject({
      provider_state: 'reconciliation_required',
    });
    await expect(
      reconcileProvider(run, adapter, scope, connectionId, id),
    ).resolves.toBe(true);
    expect(await state()).toMatchObject({
      provider_state: 'accepted',
      provider_revision: 2,
    });
    event = {
      ...accepted,
      revision: 1,
      state: 'pending',
      eventId: 'synthetic-event',
      idempotencyKey: command.idempotencyKey,
      operation: command.operation,
    };
    const raw = Buffer.from('synthetic raw bytes');
    await expect(
      receiveProvider(run, adapter, scope, connectionId, raw, {}),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const headers = { fixture: 'verified-test-event' };
    expect(
      await receiveProvider(run, adapter, scope, connectionId, raw, headers),
    ).toBe(true);
    expect(
      await receiveProvider(run, adapter, scope, connectionId, raw, headers),
    ).toBe(false);
    await expect(
      receiveProvider(
        run,
        adapter,
        scope,
        connectionId,
        Buffer.from('changed'),
        headers,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await state()).toMatchObject({
      provider_state: 'accepted',
      provider_revision: 2,
    });
    const earlyKey = 'synthetic-catalogue-early';
    event = {
      ...accepted,
      eventId: 'synthetic-early-event',
      operation: 'catalogue',
      idempotencyKey: earlyKey,
    };
    expect(
      await receiveProvider(
        run,
        adapter,
        scope,
        connectionId,
        Buffer.from('early event'),
        headers,
      ),
    ).toBe(true);
    await run((db) =>
      enqueueProvider(db, {
        ...command,
        operation: 'catalogue',
        idempotencyKey: earlyKey,
      }),
    );
    expect(await deliverProvider(run, adapter, scope, connectionId)).toBeNull();
    await run((db) =>
      enqueueProvider(db, {
        ...command,
        operation: 'invoice',
        idempotencyKey: 'synthetic-invoice-1',
      }),
    );
    await deliverProvider(run, adapter, scope, connectionId);
    expect(calls).toBe(1);
    const readId = await run((db) =>
      enqueueProvider(db, {
        ...command,
        operation: 'catalogue',
        idempotencyKey: 'synthetic-catalogue-1',
      }),
    );
    await deliverProvider(run, adapter, scope, connectionId);
    const queued = await run(async (db) => {
      await setScope(db, scope);
      return (
        await db.query(
          'SELECT status,next_attempt_at FROM dineflow.integration_outbox WHERE message_id=$1',
          [readId],
        )
      ).rows[0];
    });
    expect(queued).toMatchObject({
      status: 'retry_wait',
      next_attempt_at: expect.any(Date),
    });
  } finally {
    await database.close();
  }
}, 30000);

it('requires explicit Telegram setup and uses only the free request option', async () => {
  expect(telegramSettings({})).toBeUndefined();
  const config = telegramSettings({
    DINEFLOW_TELEGRAM_ENABLED: 'yes',
    DINEFLOW_TELEGRAM_BOT_TOKEN:
      '000000:synthetic_fixture_never_sent_to_telegram',
    DINEFLOW_TELEGRAM_CHAT_ID: '-100001',
  });
  if (!config) throw new Error('Expected synthetic configuration');
  const transport: typeof fetch = async (input, init) => {
    expect(new URL(input.toString()).origin).toBe('https://api.telegram.org');
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      chat_id: '-100001',
      allow_paid_broadcast: false,
      text: 'DineFlow QR — Repeated server errors',
    });
    return Response.json({ ok: true });
  };
  expect(await sendTelegram(config, 'application_errors', transport)).toBe(
    true,
  );
});

it('limits browser push egress to supported HTTPS push services', () => {
  expect(
    permittedPushEndpoint(
      'https://fcm.googleapis.com/fcm/send/synthetic-subscription',
    ),
  ).toBe(true);
  expect(
    permittedPushEndpoint(
      'https://updates.push.services.mozilla.com/wpush/v2/synthetic-subscription',
    ),
  ).toBe(true);
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/synthetic',
    'https://fcm.googleapis.com.example.test/fcm/send/synthetic',
    'https://fcm.googleapis.com@127.0.0.1/fcm/send/synthetic',
    'https://fcm.googleapis.com:8443/fcm/send/synthetic',
  ])
    expect(permittedPushEndpoint(endpoint)).toBe(false);
});
