import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildApp } from '../../apps/cloud-api/src/app.ts';
import { readApiConfig } from '../../packages/configuration/src/index.ts';
import { EdgeStore } from '../../apps/edge-service/src/store.ts';
import type { Order } from '../../apps/edge-service/src/store.ts';
import { EdgeSync, edgeUpstream } from '../../apps/edge-service/src/sync.ts';

it('keeps SQLite kitchen staging durable and never transfers order authority during a partition', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dineflow-edge-'));
  const file = join(directory, 'edge.sqlite');
  const scope = { restaurantId: randomUUID(), branchId: randomUUID() };
  const now = new Date().toISOString();
  const item = {
    id: randomUUID(),
    name: 'Synthetic meal',
    quantity: 1,
    unitMinor: 1000,
    lineMinor: 1000,
    choices: [],
    instructions: '',
    station: 'Prep',
    status: 'queued',
    updatedAt: now,
  } as const;
  const order: Order = {
    id: randomUUID(),
    reference: 'SYNTHETIC-1',
    status: 'accepted',
    version: 2,
    createdAt: now,
    updatedAt: now,
    priority: false,
    currency: 'INR',
    totalMinor: 1000,
    tableId: randomUUID(),
    tableLabel: 'Test table',
    lines: [{ ...item, choices: [] }],
  };
  const snapshot = { items: [], nextCursor: null };
  let store = new EdgeStore(file, scope);
  try {
    store.snapshot([order], snapshot);
    expect(() => store.queue(randomUUID(), item.id, 'prepare')).toThrow(
      /previously accepted/,
    );
    expect(() => store.queue(order.id, item.id, 'ready')).toThrow(
      /requested state/,
    );
    const prepare = store.queue(order.id, item.id, 'prepare');
    const ready = store.queue(order.id, item.id, 'ready');
    expect(store.state()).toMatchObject({
      authority: 'upstream_only',
      pending: 2,
    });
    store.close();
    store = new EdgeStore(file, scope);
    expect(
      () => new EdgeStore(file, { ...scope, branchId: randomUUID() }),
    ).toThrow(/different branch/);
    expect(store.due()).toMatchObject({ id: prepare, version: 2 });
    const outbound: string[] = [];
    let loseResponse = true;
    let receipt: Order | undefined;
    const transport: typeof fetch = async (input, init) => {
      const uri = new URL(input.toString());
      if (uri.pathname === '/v1/capabilities')
        return Response.json({
          contractVersion: '1.0.0',
          release: 'ready',
          capabilities: { kitchenOperationReplay: 'implemented' },
        });
      if (init?.method === 'POST') {
        const key = new Headers(init.headers).get('Idempotency-Key') ?? '';
        outbound.push(key);
        if (key === prepare) {
          receipt ??= {
            ...order,
            status: 'in_progress',
            version: 3,
            lines: [{ ...item, choices: [], status: 'preparing' }],
          };
          if (loseResponse) {
            loseResponse = false;
            throw new TypeError('Synthetic network response loss');
          }
          return Response.json(receipt);
        }
        return Response.json(
          {
            code: 'STALE_REVISION',
            message: 'Concurrent update',
            requestId: 'synthetic',
          },
          { status: 409 },
        );
      }
      if (uri.pathname.endsWith('/operations/tables'))
        return Response.json(snapshot);
      if (uri.pathname.endsWith('/menu'))
        return Response.json({}, { status: 403 });
      return Response.json({ items: [receipt], nextCursor: null });
    };
    const sync = new EdgeSync(
      store,
      edgeUpstream('https://dineflow.test'),
      { token: 'synthetic-only' },
      transport,
    );
    await expect(sync.tick()).rejects.toThrow('response loss');
    expect(store.due()?.id).toBe(prepare);
    await expect(sync.tick()).resolves.toBe(true);
    expect(outbound).toEqual([prepare, prepare, ready]);
    expect(store.state()).toMatchObject({
      authority: 'upstream_only',
      pending: 0,
      conflicts: 1,
    });
    expect(() => store.queue(order.id, item.id, 'ready')).toThrow(/conflict/);
    store.discard(order.id);
    expect(store.history().find((entry) => entry.id === ready)?.status).toBe(
      'discarded',
    );
    expect(store.orders().orders[0]?.version).toBe(3);
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it('requires explicit validated production mode and distinguishes liveness from readiness', async () => {
  expect(() => readApiConfig({ NODE_ENV: 'production' })).toThrow(/explicit/);
  expect(() =>
    readApiConfig({
      DINEFLOW_DEPLOYMENT: 'production',
      DINEFLOW_HOST: '0.0.0.0',
    }),
  ).toThrow(/loopback/);
  expect(() => edgeUpstream('http://192.0.2.5')).toThrow(/HTTPS/);
  const api = await buildApp(false, undefined, true);
  try {
    expect((await api.inject('/health/live')).statusCode).toBe(200);
    const readiness = await api.inject('/health/ready');
    expect(readiness.statusCode).toBe(503);
    expect(readiness.json()).toEqual({
      status: 'unavailable',
      version: '1.0.0-rc.3',
    });
    expect(
      (
        await api.inject({
          method: 'POST',
          url: '/v1/auth/login',
          headers: { 'sec-fetch-site': 'cross-site' },
          payload: {
            email: 'fixture@example.test',
            password: 'synthetic only',
          },
        })
      ).statusCode,
    ).toBe(403);
  } finally {
    await api.close();
  }
});
