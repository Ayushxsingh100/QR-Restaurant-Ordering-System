import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { psql } from './process.mjs';

export async function migrate(root, url, adopt = false) {
  const directory = join(root, 'infrastructure', 'migrations');
  const files = (await readdir(directory))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  if (!files.length) throw new Error('No release migrations found');
  let script = `
SELECT pg_advisory_lock(710,5) \\gset lock_
CREATE TABLE IF NOT EXISTS public.dineflow_release_migrations(
  name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
);
`;
  const known = [];
  const baseline = [];
  for (const name of files) {
    const raw = await readFile(join(directory, name), 'utf8');
    const normalized = raw.replaceAll('\r\n', '\n').trim();
    const digest = createHash('sha256').update(normalized).digest('hex');
    known.push(`'${name}'`);
    if (name.slice(0, 4) <= '0005') baseline.push(`('${name}','${digest}')`);
    const transaction = normalized.match(/^BEGIN;\s*([\s\S]*)\s*COMMIT;$/);
    if (!transaction)
      throw new Error('Migration needs a single transaction: ' + name);
    script += `
DO $preflight$ BEGIN
  IF EXISTS(SELECT 1 FROM public.dineflow_release_migrations WHERE name='${name}' AND sha256<>'${digest}')
    THEN RAISE EXCEPTION 'Applied migration checksum changed'; END IF;
END $preflight$;
SELECT EXISTS(SELECT 1 FROM public.dineflow_release_migrations WHERE name='${name}') AS applied \\gset
\\if :applied
\\else
BEGIN;
${transaction[1]}
INSERT INTO public.dineflow_release_migrations(name,sha256) VALUES('${name}','${digest}');
COMMIT;
\\endif
`;
  }
  const adopted = adopt
    ? `
BEGIN;
DO $adopt$ BEGIN
  IF EXISTS(SELECT 1 FROM public.dineflow_release_migrations)
    OR to_regclass('dineflow.qr_tokens') IS NULL
    OR to_regclass('dineflow.staff_sessions') IS NULL
    OR to_regclass('dineflow.operational_orders') IS NULL
    OR to_regclass('dineflow.business_settings') IS NULL
    OR to_regclass('dineflow.branch_automation') IS NULL
    OR to_regclass('dineflow.push_subscriptions') IS NULL
    OR to_regclass('dineflow.kitchen_operation_receipts') IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='dineflow' AND table_name='operational_orders' AND column_name='ordered_minor')
    THEN RAISE EXCEPTION 'Unexpected schema for Phase 4 baseline'; END IF;
END $adopt$;
INSERT INTO public.dineflow_release_migrations(name,sha256) VALUES ${baseline.join(',')};
COMMIT;
`
    : '';
  const guard =
    adopted +
    `
DO $guard$ BEGIN
  IF EXISTS(SELECT 1 FROM public.dineflow_release_migrations WHERE name NOT IN (${known.join(',')}))
    THEN RAISE EXCEPTION 'Target database is newer than this release'; END IF;
  IF to_regnamespace('dineflow') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.dineflow_release_migrations)
    THEN RAISE EXCEPTION 'Existing schema requires an explicitly qualified migration baseline'; END IF;
END $guard$;
`;
  script = script.replace('DO $preflight$', guard + 'DO $preflight$');
  await psql(url, script);
  return files.length;
}

export async function provision(url, app, lookup) {
  if (
    !/^[A-Za-z0-9_-]{32,}$/.test(app ?? '') ||
    !/^[A-Za-z0-9_-]{32,}$/.test(lookup ?? '') ||
    app === lookup
  )
    throw new Error('Generate separate application and lookup passwords');
  await psql(
    url,
    `
\\getenv app_password DINEFLOW_APP_PASSWORD
\\getenv lookup_password DINEFLOW_LOOKUP_PASSWORD
BEGIN;
SELECT format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS','dineflow_runtime')
  WHERE NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='dineflow_runtime') \\gexec
SELECT format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS','dineflow_lookup')
  WHERE NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='dineflow_lookup') \\gexec
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L','dineflow_app',:'app_password')
  WHERE NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='dineflow_app') \\gexec
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L','dineflow_qr_lookup',:'lookup_password')
  WHERE NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='dineflow_qr_lookup') \\gexec
GRANT dineflow_runtime TO dineflow_app;
GRANT dineflow_lookup TO dineflow_qr_lookup;
COMMIT;
`,
    { DINEFLOW_APP_PASSWORD: app, DINEFLOW_LOOKUP_PASSWORD: lookup },
  );
}

export async function fenceSource(url) {
  await psql(
    url,
    `
BEGIN;
ALTER ROLE dineflow_app NOLOGIN;
ALTER ROLE dineflow_qr_lookup NOLOGIN;
COMMIT;
SELECT pg_terminate_backend(pid,5000) FROM pg_stat_activity
WHERE usename IN ('dineflow_app','dineflow_qr_lookup') AND pid<>pg_backend_pid();
DO $fence$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('dineflow_app','dineflow_qr_lookup') AND rolcanlogin)
    OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename IN ('dineflow_app','dineflow_qr_lookup'))
    THEN RAISE EXCEPTION 'Source connections still exist'; END IF;
END $fence$;
`,
  );
}
