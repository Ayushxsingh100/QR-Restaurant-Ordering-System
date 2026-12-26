import { randomBytes } from 'node:crypto';
import console from 'node:console';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import {
  fenceSource,
  migrate,
  provision,
} from '../infrastructure/deployment/database.mjs';
import { run } from '../infrastructure/deployment/process.mjs';
import {
  backupRelease,
  openBackup,
  restoreRelease,
} from '../infrastructure/backups/archive.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const env = process.env;
const [command, ...args] = process.argv.slice(2);
const secret = () => randomBytes(32).toString('base64url');
const path = (value) => String(value ?? '').replaceAll('\\', '/');
const encode = (values) =>
  Object.entries(values)
    .map(([name, value]) => name + '=' + JSON.stringify(value))
    .join('\n') + '\n';
const backupOptions = {
  url: env.DINEFLOW_BACKUP_DATABASE_URL,
  media: env.DINEFLOW_MEDIA_DIR,
  edge: env.DINEFLOW_EDGE_DATABASE,
  directory: env.DINEFLOW_BACKUP_DIR,
  key: env.DINEFLOW_BACKUP_KEY,
  keep: Number(env.DINEFLOW_BACKUP_KEEP ?? 14),
  status: env.DINEFLOW_BACKUP_STATUS_FILE,
};

async function init() {
  const [destination, origin] = args;
  const host = URL.parse(origin ?? '');
  const owner = URL.parse(env.DINEFLOW_MIGRATION_URL ?? '');
  if (
    !destination ||
    !isAbsolute(destination) ||
    !host ||
    host.protocol !== 'https:' ||
    host.pathname !== '/' ||
    host.search ||
    host.hash ||
    host.username ||
    host.password ||
    !owner ||
    !['postgres:', 'postgresql:'].includes(owner.protocol)
  )
    throw new Error(
      'Provide an absolute release config directory, a stable HTTPS origin, and DINEFLOW_MIGRATION_URL',
    );
  // Refuse to overwrite or merge private deployment material.
  await mkdir(destination, { mode: 0o700 });
  const app = secret();
  const lookup = secret();
  function restricted(user, password) {
    const url = new URL(owner);
    url.username = user;
    url.password = password;
    url.search = '';
    return url.href;
  }
  const media = path(join(destination, 'media'));
  const backups = path(join(destination, 'backups'));
  const backupStatus = path(join(destination, 'backup-status'));
  const status = path(join(backupStatus, 'status.json'));
  await mkdir(media, { mode: 0o700 });
  await mkdir(backups, { mode: 0o700 });
  await mkdir(backupStatus, { mode: 0o700 });
  await writeFile(
    join(destination, 'api.env'),
    encode({
      NODE_ENV: 'production',
      DINEFLOW_DEPLOYMENT: 'production',
      DINEFLOW_HOST: '127.0.0.1',
      DINEFLOW_PORT: '3000',
      DINEFLOW_PUBLIC_BASE_URL: host.href,
      DINEFLOW_DATABASE_URL: restricted('dineflow_app', app),
      DINEFLOW_LOOKUP_DATABASE_URL: restricted('dineflow_qr_lookup', lookup),
      DINEFLOW_SECRET_KEY: secret(),
      DINEFLOW_MEDIA_DIR: media,
      DINEFLOW_BACKUP_STATUS_FILE: status,
    }),
    { flag: 'wx', mode: 0o600 },
  );
  await writeFile(
    join(destination, 'operator.env'),
    encode({
      DINEFLOW_MIGRATION_URL: owner.href,
      DINEFLOW_BACKUP_DATABASE_URL: owner.href,
      DINEFLOW_APP_PASSWORD: app,
      DINEFLOW_LOOKUP_PASSWORD: lookup,
      DINEFLOW_BACKUP_KEY: secret(),
      DINEFLOW_MEDIA_DIR: media,
      DINEFLOW_BACKUP_DIR: backups,
      DINEFLOW_BACKUP_STATUS_FILE: status,
      DINEFLOW_BACKUP_KEEP: '14',
    }),
    { flag: 'wx', mode: 0o600 },
  );
  console.log(
    'Created separate API and operator files. Keep both private and retain the keys independently of backups.',
  );
}

async function build() {
  const { build: bundle } = await import('esbuild');
  await bundle({
    absWorkingDir: join(root, 'apps', 'cloud-api'),
    entryPoints: ['src/server.ts'],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    packages: 'external',
    external: ['@dineflow/*'],
    outfile: 'dist/server.mjs',
  });
  const surfaces = [
    ['customer-web', '/'],
    ['restaurant-admin', '/restaurant/'],
    ['kitchen-display', '/kitchen/'],
    ['founder-admin', '/founder/'],
  ];
  for (const [surface, base] of surfaces)
    await run(
      process.execPath,
      [
        join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
        'build',
        '--base',
        base,
      ],
      { cwd: join(root, 'apps', surface) },
    );
}

try {
  switch (command) {
    case 'init':
      await init();
      break;
    case 'migrate':
    case 'adopt-phase4':
      if (
        command === 'adopt-phase4' &&
        env.DINEFLOW_CONFIRM_PHASE4_BASELINE !== 'verified-backup'
      )
        throw new Error('Qualify the existing Phase 4 schema and backup first');
      console.log(
        (await migrate(
          root,
          env.DINEFLOW_MIGRATION_URL,
          command === 'adopt-phase4',
        )) + ' migration checks passed.',
      );
      break;
    case 'provision':
      await provision(
        env.DINEFLOW_MIGRATION_URL,
        env.DINEFLOW_APP_PASSWORD,
        env.DINEFLOW_LOOKUP_PASSWORD,
      );
      console.log(
        'Restricted roles configured. Start the API to verify effective privileges.',
      );
      break;
    case 'fence-source':
      if (env.DINEFLOW_CONFIRM_SOURCE_FENCE !== 'dedicated-source-stopped')
        throw new Error(
          'Stop traffic and verify that this is the dedicated source PostgreSQL cluster',
        );
      await fenceSource(env.DINEFLOW_MIGRATION_URL);
      console.log(
        'Source runtime and lookup logins are disabled and existing sessions have been terminated.',
      );
      break;
    case 'build':
      await build();
      break;
    case 'backup':
      console.log(await backupRelease(backupOptions));
      break;
    case 'verify-backup':
      if (!args[0]) throw new Error('Supply the encrypted backup file');
      await openBackup(
        { ...backupOptions, file: args[0] },
        async (_payload, files) =>
          console.log(
            'Verified authenticated backup and ' +
              files.length +
              ' file checksums.',
          ),
      );
      break;
    case 'restore':
      if (
        !args[0] ||
        !env.DINEFLOW_RESTORE_MEDIA_DIR ||
        !isAbsolute(env.DINEFLOW_RESTORE_MEDIA_DIR)
      )
        throw new Error(
          'Supply an encrypted backup and absolute, unused restore paths',
        );
      console.log(
        await restoreRelease({
          ...backupOptions,
          file: args[0],
          url: env.DINEFLOW_RESTORE_URL,
          media: env.DINEFLOW_RESTORE_MEDIA_DIR,
          edge: env.DINEFLOW_RESTORE_EDGE_DATABASE,
        }),
      );
      break;
    case 'status': {
      const url = new URL('/health/ready', env.DINEFLOW_PUBLIC_BASE_URL);
      const response = await globalThis.fetch(url, {
        redirect: 'error',
        signal: globalThis.AbortSignal.timeout(5000),
      });
      console.log(await response.json());
      if (!response.ok) process.exitCode = 1;
      break;
    }
    default:
      throw new Error(
        'Commands: init, migrate, adopt-phase4, provision, fence-source, build, backup, verify-backup, restore, status',
      );
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Release operation failed',
  );
  process.exitCode = 1;
}
