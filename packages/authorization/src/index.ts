import { sameScope } from '@dineflow/core';
import type { TenantScope } from '@dineflow/core';

const permissions = {
  owner: [
    'restaurant:manage',
    'menu:write',
    'kitchen:prepare',
    'service:fulfill',
    'order:read',
  ],
  manager: ['menu:write', 'kitchen:prepare', 'service:fulfill', 'order:read'],
  kitchen: ['kitchen:prepare', 'order:read'],
  waiter: ['service:fulfill', 'order:read'],
  guest: ['order:submit', 'service:request'],
  integration: ['integration:deliver'],
  support: ['order:read'],
} as const;

type Role = keyof typeof permissions;
export type Permission = (typeof permissions)[Role][number];

interface ScopedActor {
  readonly role: Role;
  readonly scope: TenantScope;
  readonly expiresAt: number;
  readonly permissions?: readonly Permission[];
  readonly diningSessionId?: string;
  readonly mfaVerified?: boolean;
  readonly supportGrantId?: string;
}

interface Operation {
  readonly scope: TenantScope;
  readonly permission: Permission;
  readonly diningSessionId?: string;
}

// Callers must build actors from verified server-side credentials and grants.
export function isAuthorized(
  actor: ScopedActor,
  operation: Operation,
  now: number,
): boolean {
  if (!(actor.expiresAt > now) || !sameScope(actor.scope, operation.scope))
    return false;

  const rolePermissions: readonly Permission[] = permissions[actor.role];
  if (!rolePermissions.includes(operation.permission)) return false;

  switch (actor.role) {
    case 'guest':
      return Boolean(
        actor.diningSessionId &&
        actor.diningSessionId === operation.diningSessionId,
      );
    case 'integration':
      return actor.permissions?.includes(operation.permission) === true;
    case 'support':
      return actor.mfaVerified === true && Boolean(actor.supportGrantId);
    default:
      return true;
  }
}
