import type { OperatingMode, TenantScope } from '@dineflow/core';
export * from './connected.ts';

export const capabilities = [
  'catalogue',
  'tables',
  'kitchenDelivery',
  'charge',
  'invoice',
  'payment',
] as const;
export type Capability = (typeof capabilities)[number];

export type CapabilityResult =
  | { readonly status: 'available'; readonly capability: Capability }
  | { readonly status: 'unsupported'; readonly capability: Capability };

export interface CapabilityEvidence {
  readonly scope: TenantScope;
  readonly providerRevision: string;
  readonly verified: readonly Capability[];
}

export interface BillingAdapter {
  readonly mode: OperatingMode;
  negotiate(scope: TenantScope): Promise<readonly CapabilityResult[]>;
}

function report(verified: readonly Capability[]): readonly CapabilityResult[] {
  return capabilities.map((capability) =>
    verified.includes(capability)
      ? { status: 'available', capability }
      : { status: 'unsupported', capability },
  );
}

export const standaloneAdapter: BillingAdapter = {
  mode: 'standalone',
  async negotiate() {
    return report([]);
  },
};

// The future public client must attest the tenant binding, exact revision and per-capability contract
// before capability evidence can be used. Phase 0 has no such client.
export const smartDukaanAdapter: BillingAdapter = {
  mode: 'smartdukaan',
  async negotiate() {
    return report([]);
  },
};
