import { constants } from 'node:fs';
import { access, mkdir, readFile } from 'node:fs/promises';
import * as fs from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import pg from 'pg';
import { z } from 'zod';
import { localMedia } from './media.ts';
import { startupRoleCheck, transaction } from './runtime.ts';
import type { Runtime } from './runtime.ts';

const postgresUrl = z.url().refine((value) => {
  const url = new URL(value);
  return (
    (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
    !['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert'].some((key) =>
      url.searchParams.has(key),
    )
  );
}, 'Use a PostgreSQL URL without TLS overrides');

const loopback = (url: URL) =>
  ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const settings = z.object({
  DINEFLOW_DATABASE_URL: postgresUrl,
  DINEFLOW_LOOKUP_DATABASE_URL: postgresUrl,
  DINEFLOW_PUBLIC_BASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url)))
    );
  }),
  DINEFLOW_SECRET_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .refine(
      (value) =>
        Buffer.from(value, 'base64url').toString('base64url') === value,
    ),
  DINEFLOW_MEDIA_DIR: z.string().min(1),
  DINEFLOW_PG_CA_FILE: z.string().min(1).optional(),
  DINEFLOW_DATABASE_BUDGET_BYTES: z.coerce.number().int().positive().optional(),
  DINEFLOW_BACKUP_STATUS_FILE: z.string().refine(isAbsolute).optional(),
  DINEFLOW_BACKUP_FRESHNESS_MINUTES: z.coerce
    .number()
    .int()
    .min(15)
    .max(10080)
    .default(1560),
});

type CloudStorage = {
  media: Runtime['media'];
  optimizeImage: NonNullable<Runtime['optimizeImage']>;
  checkStorage: () => Promise<void>;
  storageUsage: () => Promise<{ bytes: number; budget: number }>;
  ca: string;
};

export async function phase1Connection(
  env: NodeJS.ProcessEnv = process.env,
  cloud?: CloudStorage,
) {
  if (!env.DINEFLOW_DATABASE_URL && !env.DINEFLOW_LOOKUP_DATABASE_URL)
    return undefined;
  const config = settings.parse(
    cloud ? { ...env, DINEFLOW_MEDIA_DIR: 'managed' } : env,
  );
  const production = env.DINEFLOW_DEPLOYMENT === 'production';
  if (
    production &&
    ((!cloud && !isAbsolute(config.DINEFLOW_MEDIA_DIR)) ||
      new Set(Buffer.from(config.DINEFLOW_SECRET_KEY, 'base64url')).size < 8)
  )
    throw new Error(
      'Production requires an absolute media path and an independently generated key',
    );
  const applicationUrl = new URL(config.DINEFLOW_DATABASE_URL);
  const lookupUrl = new URL(config.DINEFLOW_LOOKUP_DATABASE_URL);
  if (
    applicationUrl.username === lookupUrl.username ||
    applicationUrl.host !== lookupUrl.host ||
    applicationUrl.pathname !== lookupUrl.pathname
  ) {
    throw new Error(
      'Phase 1 requires two PostgreSQL logins to the same database',
    );
  }
  const ca =
    cloud?.ca ||
    (config.DINEFLOW_PG_CA_FILE
      ? await readFile(config.DINEFLOW_PG_CA_FILE, 'utf8')
      : undefined);
  const options = (url: URL, max: number) => ({
    connectionString: url.href,
    application_name: 'dineflow-phase-1',
    max,
    idleTimeoutMillis: cloud ? 5_000 : 30_000,
    connectionTimeoutMillis: 3_000,
    query_timeout: 6_000,
    ssl:
      !ca && loopback(url)
        ? false
        : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
  });
  const poolSize = cloud ? 1 : 8;
  const pool = new pg.Pool(options(applicationUrl, poolSize));
  const lookup = new pg.Pool(options(lookupUrl, cloud ? 1 : 3));
  for (const instance of [pool, lookup])
    instance.on('error', () =>
      process.stderr.write('A PostgreSQL idle connection failed.\n'),
    );

  async function close() {
    await Promise.all([pool.end(), lookup.end()]);
  }

  try {
    await startupRoleCheck(pool, 'runtime');
    await startupRoleCheck(lookup, 'lookup');
    const {
      rows: [schema],
    } = await pool.query<{
      enabled: boolean;
      business: boolean;
      automation: boolean;
      release: boolean;
      passkeys: boolean;
      workspaces: boolean;
    }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema='dineflow' AND table_name='operational_orders' AND column_name='ordered_minor'
      ) AS enabled,
      to_regclass('dineflow.business_settings') IS NOT NULL AS business,
      to_regclass('dineflow.branch_automation') IS NOT NULL AS automation,
      to_regclass('dineflow.kitchen_operation_receipts') IS NOT NULL AS release,
      to_regclass('dineflow.founder_passkeys') IS NOT NULL AS passkeys,
      to_regprocedure('dineflow.workspace_actor()') IS NOT NULL AND (
        SELECT count(*) = 4
        FROM pg_catalog.pg_policies p
        JOIN pg_catalog.pg_namespace n ON n.nspname = p.schemaname
        JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = p.tablename
        WHERE p.schemaname='dineflow' AND p.cmd='SELECT'
          AND p.roles = ARRAY['dineflow_runtime']::name[]
          AND c.relrowsecurity AND c.relforcerowsecurity AND (p.tablename, p.policyname) IN (
            ('staff_profiles','own_workspace_profile'),
            ('staff_memberships','own_workspace_membership'),
            ('branches','own_workspace_branch'),
            ('restaurants','own_workspace_restaurant')
          )
      ) AS workspaces`,
    );
    if (
      production &&
      !(
        schema?.release &&
        schema.automation &&
        schema.business &&
        schema.enabled
      )
    )
      throw new Error('Production schema is incomplete');
    if (!cloud) {
      await mkdir(config.DINEFLOW_MEDIA_DIR, { recursive: true, mode: 0o700 });
      await access(config.DINEFLOW_MEDIA_DIR, constants.W_OK);
    }
    const storageUsage =
      cloud?.storageUsage ??
      (async () => {
        const disk = await fs.statfs(config.DINEFLOW_MEDIA_DIR);
        return {
          bytes: (disk.blocks - disk.bavail) * disk.bsize,
          budget: disk.blocks * disk.bsize,
        };
      });
    let capacitySample:
      ReturnType<NonNullable<Runtime['capacity']>> | undefined;
    let nextSample = 0;
    const capacity: NonNullable<Runtime['capacity']> = () => {
      if (capacitySample && Date.now() < nextSample) return capacitySample;
      nextSample = Date.now() + 30000;
      capacitySample = Promise.all([
        pool.query<{ bytes: number }>(
          'SELECT pg_database_size(current_database())::float8 AS bytes',
        ),
        storageUsage(),
      ]).then(([db, storage]) => {
        const bytes = db.rows[0]?.bytes ?? 0;
        const budget = config.DINEFLOW_DATABASE_BUDGET_BYTES ?? null;
        return {
          database: {
            bytes,
            budget,
            percent: budget ? Math.floor((bytes / budget) * 100) : null,
          },
          storage: {
            ...storage,
            percent: Math.floor((storage.bytes / storage.budget) * 100),
          },
        };
      });
      return capacitySample;
    };
    const runtime: Runtime = {
      run: transaction(pool),
      ordering: schema?.enabled === true,
      business: schema?.business === true,
      automation: schema?.automation === true,
      releaseStorage: schema?.release === true,
      workspaceDiscovery: schema?.workspaces === true,
      passkeyStorage: schema?.passkeys === true,
      founderPasskeys:
        schema?.passkeys === true &&
        config.DINEFLOW_PUBLIC_BASE_URL.startsWith('https://'),
      enforceCapacity: production,
      readiness: async () => {
        await Promise.all([
          pool.query('SELECT 1'),
          lookup.query('SELECT 1'),
          cloud ? cloud.checkStorage() : storageUsage(),
        ]);
      },
      capacity,
      ...(config.DINEFLOW_BACKUP_STATUS_FILE
        ? {
            backupStatus: async () => {
              try {
                const header = z
                  .strictObject({
                    state: z.enum(['ok', 'failed']),
                    observedAt: z.iso.datetime(),
                    elapsedMs: z.number(),
                  })
                  .parse(
                    JSON.parse(
                      await readFile(
                        config.DINEFLOW_BACKUP_STATUS_FILE ?? '',
                        'utf8',
                      ),
                    ),
                  );
                const stale =
                  Date.now() - Date.parse(header.observedAt) >
                  config.DINEFLOW_BACKUP_FRESHNESS_MINUTES * 60000;
                return {
                  state:
                    header.state === 'ok' && stale
                      ? ('stale' as const)
                      : header.state,
                  observedAt: header.observedAt,
                };
              } catch {
                return { state: 'unknown' as const, observedAt: null };
              }
            },
          }
        : {}),
      lookup: transaction(lookup),
      key: Buffer.from(config.DINEFLOW_SECRET_KEY, 'base64url'),
      publicUrl: new URL(config.DINEFLOW_PUBLIC_BASE_URL),
      media: cloud?.media ?? localMedia(config.DINEFLOW_MEDIA_DIR),
      ...(cloud ? { optimizeImage: cloud.optimizeImage } : {}),
    };
    return {
      runtime,
      close,
      poolUnderPressure: () =>
        pool.waitingCount > 0 &&
        pool.idleCount === 0 &&
        pool.totalCount >= poolSize,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
