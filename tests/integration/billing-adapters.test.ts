import { expect, it } from 'vitest';
import {
  capabilities,
  smartDukaanAdapter,
  standaloneAdapter,
} from '@dineflow/billing-adapters';
import type {
  BillingAdapter,
  CapabilityEvidence,
} from '@dineflow/billing-adapters';

function createSyntheticAdapter(evidence: CapabilityEvidence): BillingAdapter {
  return {
    mode: 'smartdukaan',
    async negotiate(scope) {
      const matches =
        scope.restaurantId === evidence.scope.restaurantId &&
        scope.branchId === evidence.scope.branchId &&
        evidence.providerRevision === '1.6.0';
      return capabilities.map((capability) =>
        matches && evidence.verified.includes(capability)
          ? { capability, status: 'available' }
          : { capability, status: 'unsupported' },
      );
    },
  };
}

const scope = { restaurantId: 'restaurant', branchId: 'branch' };

it('keeps both real adapters fail closed for unavailable external actions', async () => {
  for (const adapter of [standaloneAdapter, smartDukaanAdapter]) {
    const result = await adapter.negotiate(scope);
    expect(result).toHaveLength(capabilities.length);
    expect(result.every((item) => item.status === 'unsupported')).toBe(true);
  }
});

it('negotiates only explicitly supported capabilities for the synthetic branch and revision', async () => {
  const fixture = {
    scope,
    providerRevision: '1.6.0',
    verified: ['catalogue'],
  } as const;
  const adapter = createSyntheticAdapter(fixture);
  expect(
    (await adapter.negotiate(scope)).filter(
      (item) => item.status === 'available',
    ),
  ).toEqual([{ capability: 'catalogue', status: 'available' }]);

  for (const result of [
    await adapter.negotiate({ ...scope, branchId: 'other' }),
    await createSyntheticAdapter({
      ...fixture,
      providerRevision: '2.0.0',
    }).negotiate(scope),
  ]) {
    expect(result.every((item) => item.status === 'unsupported')).toBe(true);
  }
});
