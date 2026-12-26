import { phase1Endpoints } from '@dineflow/contracts';
import type { Access, Phase1Operation } from '@dineflow/contracts';
import type { z } from 'zod';
import { digest, mac } from './secrets.ts';
import { bearer, fail, one, setFlag, setScope } from './runtime.ts';
import type { Actor, Role, Runtime, Sql } from './runtime.ts';
import type { Scope } from '@dineflow/contracts';

type Route<K extends Phase1Operation> = (typeof phase1Endpoints)[K];
type Body<K extends Phase1Operation> =
  Route<K> extends { body: infer S extends z.ZodType }
    ? z.output<S>
    : undefined;
type Query<K extends Phase1Operation> =
  Route<K> extends { query: infer S extends z.ZodType }
    ? z.output<S>
    : undefined;

export interface Context<K extends Phase1Operation> {
  readonly runtime: Runtime;
  readonly body: Body<K>;
  readonly query: Query<K>;
  readonly params: Readonly<Record<string, string>>;
  readonly access: Access;
  readonly authorization: string | undefined;
  readonly branchHeader: string | undefined;
  readonly idempotencyKey: string | undefined;
}

export type Handler<K extends Phase1Operation> = (
  context: Context<K>,
) => Promise<z.output<Route<K>['response']>>;
export type Handlers<K extends Phase1Operation> = { [P in K]: Handler<P> };

export function parameter(
  ctx: { params: Readonly<Record<string, string>> },
  key: string,
) {
  const value = ctx.params[key];
  if (!value)
    fail(400, 'INVALID_INPUT', 'A required path identifier is missing');
  return value;
}

export async function throttle(
  runtime: Runtime,
  purpose: string,
  value: string,
  maximum: number,
  seconds: number,
) {
  const bucket = mac(runtime.key, `rate:${purpose}`, value);
  const attempt = await runtime.run((db) =>
    one<{ attempts: number }>(
      db,
      `
    INSERT INTO dineflow.security_attempts (bucket, window_start, attempts) VALUES ($1, now(), 1)
    ON CONFLICT (bucket) DO UPDATE SET
      attempts = CASE WHEN security_attempts.window_start <= now() - $3 * interval '1 second' THEN 1 ELSE security_attempts.attempts + 1 END,
      window_start = CASE WHEN security_attempts.window_start <= now() - $3 * interval '1 second' THEN now() ELSE security_attempts.window_start END
    WHERE security_attempts.attempts < $2 OR security_attempts.window_start <= now() - $3 * interval '1 second'
    RETURNING attempts`,
      [bucket, maximum, seconds],
    ),
  );
  if (!attempt)
    fail(429, 'RATE_LIMITED', 'Try again after the authorization cooldown');
}

export async function requireActor(
  db: Sql,
  authorization: string | undefined,
): Promise<Actor> {
  const account = await one<Actor>(
    db,
    `SELECT i.identity_id AS id, i.kind, s.mfa_verified AS mfa,
      s.expires_at AS "expiresAt", s.created_at AS "issuedAt"
    FROM dineflow.staff_sessions s JOIN dineflow.identities i USING (identity_id)
    WHERE s.token_digest = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND i.active
    FOR SHARE OF s, i`,
    [digest(bearer(authorization))],
  );
  if (!account || (account.kind === 'founder' && !account.mfa))
    fail(
      401,
      'AUTHENTICATION_REQUIRED',
      'An active bearer session is required',
    );
  return account;
}

const permitted: Record<'owner' | 'management' | 'service', readonly Role[]> = {
  owner: ['owner'],
  management: ['owner', 'manager'],
  service: ['owner', 'manager', 'waiter', 'kitchen'],
};

export interface AuthorizationContext {
  readonly actor: Actor;
  readonly db: Sql;
  readonly scope?: Scope;
  readonly role?: Role;
  readonly staffId?: string;
}

export function authorized<T>(
  ctx: Pick<
    Context<Phase1Operation>,
    'runtime' | 'access' | 'authorization' | 'params' | 'branchHeader'
  >,
  run: (auth: AuthorizationContext) => Promise<T>,
): Promise<T> {
  return ctx.runtime.run(async (db) => {
    const actor = await requireActor(db, ctx.authorization);
    if (ctx.access === 'founder') {
      if (actor.kind !== 'founder')
        fail(403, 'FORBIDDEN', 'Founder permission is required');
      if (
        !actor.mfa ||
        Date.now() - new Date(actor.issuedAt).getTime() > 15 * 60_000
      )
        fail(
          401,
          'MFA_REQUIRED',
          'Sign in again with MFA for founder operations',
        );
      await setFlag(db, 'founder', 'yes');
      return run({ actor, db });
    }
    if (ctx.access === 'staff') return run({ actor, db });
    if (
      ctx.access === 'public' ||
      ctx.access === 'guest' ||
      actor.kind !== 'staff'
    ) {
      return fail(403, 'FORBIDDEN', 'A scoped staff membership is required');
    }

    const restaurantId = ctx.params.restaurantId;
    const branchId = ctx.params.branchId ?? ctx.branchHeader;
    if (!restaurantId || !branchId)
      fail(
        400,
        'INVALID_INPUT',
        'A restaurant and branch context are required',
      );
    const scope = { restaurantId, branchId };
    await setScope(db, scope);
    const membership = await one<{ role: Role; staffId: string }>(
      db,
      `
      SELECT m.role, m.staff_id AS "staffId"
      FROM dineflow.staff_memberships m
      JOIN dineflow.staff_profiles p USING (restaurant_id, staff_id)
      JOIN dineflow.branches b USING (restaurant_id, branch_id)
      JOIN dineflow.restaurants r USING (restaurant_id)
      WHERE p.identity_subject = $1 AND m.disabled_at IS NULL AND r.status = 'active'
        AND (b.active OR m.role = 'owner') AND m.role = ANY($2::text[])
      ORDER BY CASE m.role WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 WHEN 'waiter' THEN 3 ELSE 4 END
      LIMIT 1 FOR SHARE OF m`,
      [actor.id, [...permitted[ctx.access]]],
    );
    if (!membership)
      fail(403, 'FORBIDDEN', 'A scoped staff membership is required');
    return run({ actor, db, scope, ...membership });
  });
}

export function scopeOf(auth: AuthorizationContext): Scope {
  if (!auth.scope)
    fail(403, 'FORBIDDEN', 'A scoped staff membership is required');
  return auth.scope;
}

export function requireDiningPermission(auth: AuthorizationContext) {
  if (auth.role === 'kitchen')
    fail(403, 'FORBIDDEN', 'This role cannot change guest sessions');
}
