export type OperatingMode = 'standalone' | 'smartdukaan';
export type ActorKind = 'staff' | 'guest' | 'integration' | 'founder-support';

export interface TenantScope {
  readonly restaurantId: string;
  readonly branchId: string;
}

export function sameScope(left: TenantScope, right: TenantScope): boolean {
  return (
    left.restaurantId === right.restaurantId && left.branchId === right.branchId
  );
}
