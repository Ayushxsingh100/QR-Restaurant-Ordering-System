import type { TenantScope } from '@dineflow/core';

export const providerOperations = [
  'catalogue',
  'table_account',
  'quote',
  'submit_native_kot',
  'request_status',
  'cancel',
  'invoice',
  'settlement',
  'poll_events',
  'founder_entitlement',
] as const;
export type ProviderOperation = (typeof providerOperations)[number];
export type ProviderCommand = {
  scope: TenantScope;
  connectionId: string;
  operation: ProviderOperation;
  idempotencyKey: string;
  payload: Readonly<Record<string, string | number | boolean>>;
};
export type ProviderReceipt = {
  state: 'pending' | 'accepted' | 'rejected' | 'unavailable';
  reference: string | null;
  revision: number;
};
export type VerifiedProviderEvent = ProviderReceipt & {
  eventId: string;
  operation: ProviderOperation;
  idempotencyKey: string;
};

// A reviewed deployment adapter derives this evidence from documented contracts
// and tenant-scoped authentication. No production adapter is registered yet.
export interface ConnectedBillingAdapter {
  verifiedOperations(
    scope: TenantScope,
    connectionId: string,
  ): Promise<ReadonlySet<ProviderOperation>>;
  execute(command: ProviderCommand): Promise<ProviderReceipt>;
  reconcile(command: ProviderCommand): Promise<ProviderReceipt | null>;
  verifyEvent(
    scope: TenantScope,
    connectionId: string,
    rawBody: Uint8Array,
    headers: Readonly<Record<string, string>>,
  ): Promise<VerifiedProviderEvent | null>;
}

export const writesProviderState = (operation: ProviderOperation) =>
  operation === 'submit_native_kot' ||
  operation === 'cancel' ||
  operation === 'invoice';
