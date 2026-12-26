import { readFile } from 'node:fs/promises';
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
});

export async function phase1Connection(env: NodeJS.ProcessEnv = process.env) {
  if (!env.DINEFLOW_DATABASE_URL && !env.DINEFLOW_LOOKUP_DATABASE_URL)
    return undefined;
  const config = settings.parse(env);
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
  const ca = config.DINEFLOW_PG_CA_FILE
    ? await readFile(config.DINEFLOW_PG_CA_FILE, 'utf8')
    : undefined;
  const options = (url: URL, max: number) => ({
    connectionString: url.href,
    application_name: 'dineflow-phase-1',
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 3_000,
    ssl:
      !ca && loopback(url)
        ? false
        : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
  });
  const pool = new pg.Pool(options(applicationUrl, 8));
  const lookup = new pg.Pool(options(lookupUrl, 3));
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
    }>(
      "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='dineflow' AND table_name='operational_orders' AND column_name='ordered_minor') AS enabled, to_regclass('dineflow.business_settings') IS NOT NULL AS business, to_regclass('dineflow.branch_automation') IS NOT NULL AS automation",
    );
    const runtime: Runtime = {
      run: transaction(pool),
      ordering: schema?.enabled === true,
      business: schema?.business === true,
      automation: schema?.automation === true,
      lookup: transaction(lookup),
      key: Buffer.from(config.DINEFLOW_SECRET_KEY, 'base64url'),
      publicUrl: new URL(config.DINEFLOW_PUBLIC_BASE_URL),
      media: localMedia(config.DINEFLOW_MEDIA_DIR),
    };
    return {
      runtime,
      close,
      poolUnderPressure: () =>
        pool.waitingCount > 0 && pool.idleCount === 0 && pool.totalCount >= 8,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
