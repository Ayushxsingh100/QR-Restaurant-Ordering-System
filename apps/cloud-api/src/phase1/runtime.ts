import type { Pool, QueryResultRow } from 'pg';
import { token } from '@dineflow/contracts';
import { setTenantScope, withDatabaseTransaction } from '@dineflow/database';
import type { ErrorCode, Scope } from '@dineflow/contracts';
import type { z } from 'zod';
import type { role } from '@dineflow/contracts';

export type Role = z.output<typeof role>;
export type Row = QueryResultRow;

export interface Sql {
  query<T extends Row = Row>(
    statement: string,
    parameters?: unknown[],
  ): Promise<{ rows: T[] }>;
}

export type Transaction = <T>(run: (db: Sql) => Promise<T>) => Promise<T>;

export interface MediaStore {
  put(id: string, image: Uint8Array): Promise<void>;
  get(id: string): Promise<Uint8Array | undefined>;
  remove(id: string): Promise<void>;
}

export type OptimizeImage = (input: Buffer) => Promise<{
  data: Buffer;
  info: { width: number; height: number };
}>;

export interface Runtime {
  readonly ordering?: boolean;
  readonly business?: boolean;
  readonly automation?: boolean;
  readonly releaseStorage?: boolean;
  readonly enforceCapacity?: boolean;
  readonly readiness?: () => Promise<void>;
  readonly backupStatus?: () => Promise<{
    state: 'ok' | 'failed' | 'stale' | 'unknown';
    observedAt: string | null;
  }>;
  readonly capacity?: () => Promise<{
    database: { bytes: number; budget: number | null; percent: number | null };
    storage: { bytes: number; budget: number; percent: number };
  }>;
  readonly run: Transaction;
  readonly lookup: Transaction;
  readonly key: Buffer;
  readonly publicUrl: URL;
  readonly media: MediaStore;
  readonly optimizeImage?: OptimizeImage;
  readonly founderPasskeys?: boolean;
  readonly standaloneOnly?: boolean;
  readonly workspaceDiscovery?: boolean;
  readonly passkeyStorage?: boolean;
  readonly operationsRealtime?: (
    scope: Scope,
    actor: Actor,
  ) => {
    project: string;
    publicKey: string;
    topic: string;
    accessToken: string;
    expiresAt: string;
  };
}

export interface Actor {
  readonly id: string;
  readonly kind: 'founder' | 'staff';
  readonly mfa: boolean;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
}

export class PhaseError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;

  constructor(statusCode: number, code: ErrorCode, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function fail(status: number, code: ErrorCode, message: string): never {
  throw new PhaseError(status, code, message);
}

export function missing(message = 'Resource unavailable'): never {
  return fail(404, 'NOT_FOUND', message);
}

export function required<T>(value: T | undefined, message?: string): T {
  if (value === undefined) return missing(message);
  return value;
}

export async function one<T extends Row>(
  db: Sql,
  sql: string,
  values: unknown[] = [],
): Promise<T | undefined> {
  const { rows } = await db.query<T>(sql, values);
  return rows[0];
}

export function transaction(pool: Pool): Transaction {
  return (run) =>
    withDatabaseTransaction(pool, async (client) => {
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query("SET LOCAL lock_timeout = '3s'");
      return run(client);
    });
}

export function setScope(db: Sql, scope: Scope) {
  return setTenantScope(db, {
    restaurantId: scope.restaurantId,
    branchId: scope.branchId,
  });
}

export function setFlag(
  db: Sql,
  key:
    | 'founder'
    | 'directory'
    | 'lookup_digest'
    | 'invitation_digest'
    | 'platform_directory'
    | 'inventory'
    | 'notification_recipient'
    | 'technical_worker'
    | 'push_worker'
    | 'workspace_actor'
    | 'passkey_identity'
    | 'passkey_credential',
  value: string,
) {
  return db.query('SELECT set_config($1, $2, true)', [
    `dineflow.${key}`,
    value,
  ]);
}

export function bearer(header: string | undefined): string {
  const parsed = token.safeParse(
    header?.match(/^Bearer ([A-Za-z0-9_-]+)$/i)?.[1],
  );
  if (!parsed.success)
    fail(
      401,
      'AUTHENTICATION_REQUIRED',
      'An active bearer session is required',
    );
  return parsed.data;
}

export const timestamp = (value: string | Date) =>
  new Date(value).toISOString();

export function paginate<T extends { id: string }>(
  rows: readonly T[],
  limit: number,
) {
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
  };
}

export function audit(db: Sql, actor: Actor, action: string, target: string) {
  return db.query(
    'INSERT INTO dineflow.audit_log (restaurant_id, branch_id, actor_ref, action, target_ref) VALUES (dineflow.current_restaurant(), dineflow.current_branch(), $1, $2, $3)',
    [actor.id, action, target],
  );
}

export function identityAudit(
  db: Sql,
  actorId: string | null,
  action: string,
  target: string | null = null,
) {
  return db.query(
    'INSERT INTO dineflow.identity_audit (actor_id, action, target) VALUES ($1, $2, $3)',
    [actorId, action, target],
  );
}

export async function startupRoleCheck(
  pool: Pool,
  expected: 'runtime' | 'lookup',
) {
  const { rows } = await pool.query<{
    restricted: boolean;
    identityAccess: boolean;
    expectedRole: boolean;
    oppositeRole: boolean;
  }>(
    `SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb)
          AND NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                          WHERE n.nspname = 'dineflow' AND pg_has_role(current_user, c.relowner, 'MEMBER'))
          AS "restricted",
          has_table_privilege(current_user, 'dineflow.identities', 'SELECT') AS "identityAccess",
          pg_has_role(current_user, $1, 'USAGE') AS "expectedRole",
          pg_has_role(current_user, $2, 'MEMBER') AS "oppositeRole"
        FROM pg_roles r WHERE r.rolname = current_user`,
    expected === 'runtime'
      ? ['dineflow_runtime', 'dineflow_lookup']
      : ['dineflow_lookup', 'dineflow_runtime'],
  );
  const result = rows[0];
  if (
    !result?.restricted ||
    !result.expectedRole ||
    result.oppositeRole ||
    result.identityAccess !== (expected === 'runtime')
  ) {
    throw new Error(
      'Phase 1 requires separate, restricted PostgreSQL login roles',
    );
  }
}
