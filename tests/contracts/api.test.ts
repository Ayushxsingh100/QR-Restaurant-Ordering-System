import { afterEach, expect, it } from 'vitest';
import {
  apiErrorSchema,
  healthResponseSchema,
  scopeSchema,
} from '@dineflow/contracts';
import { buildApp } from '../../apps/cloud-api/src/app.ts';

const running: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((api) => api.close()));
});

it('serves process liveness and publishes its contract in OpenAPI', async () => {
  const api = await buildApp();
  running.push(api);
  const health = await api.inject('/health/live');
  const openapi = await api.inject('/openapi.json');
  expect(health.statusCode).toBe(200);
  expect(healthResponseSchema.parse(health.json())).toEqual({ status: 'ok' });
  expect(openapi.statusCode).toBe(200);
  expect(openapi.json()).toMatchObject({
    openapi: '3.1.0',
    paths: { '/health/live': { get: { operationId: 'liveness' } } },
  });
});

it('responds with sanitized errors and rate limits burst requests', async () => {
  const api = await buildApp();
  running.push(api);
  const missing = await api.inject('/unknown/path');
  expect(missing.statusCode).toBe(404);
  expect(apiErrorSchema.parse(missing.json()).code).toBe('NOT_FOUND');

  for (let count = 0; count < 120; count += 1) {
    expect((await api.inject('/health/live')).statusCode).toBe(200);
  }
  const limited = await api.inject('/health/live');
  expect(limited.statusCode).toBe(429);
  expect(apiErrorSchema.parse(limited.json()).code).toBe('RATE_LIMITED');
});

it('rejects malformed scope and unexpected client-supplied fields', () => {
  const id = 'aa20104f-92b5-4f6a-9ab5-e5205c28d803';
  expect(
    scopeSchema.safeParse({ restaurantId: id, branchId: id }).success,
  ).toBe(true);
  expect(
    scopeSchema.safeParse({ restaurantId: id, branchId: 'b' }).success,
  ).toBe(false);
  expect(
    scopeSchema.safeParse({ restaurantId: id, branchId: id, price: 10 })
      .success,
  ).toBe(false);
});
