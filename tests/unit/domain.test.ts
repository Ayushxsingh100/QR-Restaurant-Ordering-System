import { describe, expect, it } from 'vitest';
import { canTransition } from '@dineflow/order-engine';
import { createQrToken, digestQrToken } from '@dineflow/qr-engine';
import { isAuthorized } from '@dineflow/authorization';

const scope = { restaurantId: 'r1', branchId: 'b1' };

describe('scoped authorization', () => {
  it('rejects cross-tenant, cross-branch, expired and unauthorized staff access', () => {
    const actor = { role: 'kitchen', scope, expiresAt: 20 } as const;
    const operation = { permission: 'kitchen:prepare', scope } as const;

    expect(isAuthorized(actor, operation, 10)).toBe(true);
    expect(isAuthorized(actor, operation, 20)).toBe(false);
    expect(
      isAuthorized(
        actor,
        { ...operation, scope: { ...scope, restaurantId: 'r2' } },
        10,
      ),
    ).toBe(false);
    expect(
      isAuthorized(
        actor,
        { ...operation, scope: { ...scope, branchId: 'b2' } },
        10,
      ),
    ).toBe(false);
    expect(
      isAuthorized(actor, { ...operation, permission: 'menu:write' }, 10),
    ).toBe(false);
  });

  it('requires session scope, a machine scope, or both founder MFA and a support grant', () => {
    const baseActor = { scope, expiresAt: 20 };
    const guestAction = {
      scope,
      permission: 'order:submit',
      diningSessionId: 'session-a',
    } as const;
    const guest = {
      ...baseActor,
      role: 'guest',
      diningSessionId: 'session-a',
    } as const;
    expect(isAuthorized(guest, guestAction, 10)).toBe(true);
    expect(
      isAuthorized(guest, { ...guestAction, diningSessionId: 'session-b' }, 10),
    ).toBe(false);
    expect(
      isAuthorized(
        { ...baseActor, role: 'integration' },
        { scope, permission: 'integration:deliver' },
        10,
      ),
    ).toBe(false);
    expect(
      isAuthorized(
        {
          ...baseActor,
          role: 'integration',
          permissions: ['integration:deliver'],
        },
        { scope, permission: 'integration:deliver' },
        10,
      ),
    ).toBe(true);
    const founder = {
      ...baseActor,
      role: 'support',
      supportGrantId: 'grant',
    } as const;
    const supportAction = { scope, permission: 'order:read' } as const;
    expect(isAuthorized(founder, supportAction, 10)).toBe(false);
    expect(
      isAuthorized({ ...founder, mfaVerified: true }, supportAction, 10),
    ).toBe(true);
  });
});

describe('state machines', () => {
  it('accepts valid edges and rejects skipped, reversed and terminal transitions', () => {
    expect(canTransition('diningSession', 'opening', 'active')).toBe(true);
    expect(canTransition('diningSession', 'closed', 'active')).toBe(false);
    expect(canTransition('operationalOrder', 'submitted', 'completed')).toBe(
      false,
    );
    expect(canTransition('operationalOrder', 'ready', 'completed')).toBe(true);
    expect(canTransition('kitchenItem', 'served', 'voided')).toBe(false);
    expect(
      canTransition('integrationDelivery', 'retry_wait', 'processing'),
    ).toBe(true);
    expect(
      canTransition('integrationDelivery', 'delivered', 'processing'),
    ).toBe(false);
    expect(canTransition('externalCharge', 'confirmed', 'voided')).toBe(true);
    expect(canTransition('externalInvoice', 'pending', 'voided')).toBe(false);
    expect(canTransition('externalPayment', 'confirmed', 'reversed')).toBe(
      true,
    );
  });
});

it('issues opaque QR tokens and computes a stable lookup digest', () => {
  const issued = createQrToken();
  expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(issued.digest).toMatch(/^[a-f0-9]{64}$/);
  expect(digestQrToken(issued.token)).toBe(issued.digest);
  expect(createQrToken().token).not.toBe(issued.token);
  expect(() => digestQrToken('table-1')).toThrow();
});
