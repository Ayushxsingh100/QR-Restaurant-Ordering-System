/* global AbortSignal, fetch, Headers */
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import {
  backupRelease,
  restoreRelease,
} from '../infrastructure/backups/archive.mjs';
import { psql } from '../infrastructure/deployment/process.mjs';

const env = process.env;
const directory = env.DINEFLOW_BACKUP_DIR;
const maxBytes = 80_000_000;
const restoreTarget = (value) => {
  const url = URL.parse(value ?? '');
  if (
    !url ||
    url.protocol !== 'postgresql:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
    throw new Error('Use an isolated loopback restore database');
  return url.href;
};

async function readCloudMedia(id) {
  const project = env.DINEFLOW_SUPABASE_PROJECT ?? '';
  const bucket = env.DINEFLOW_MEDIA_BUCKET ?? '';
  const key = env.DINEFLOW_BACKUP_STORAGE_KEY ?? '';
  if (
    !/^[a-z0-9]{20}$/.test(project) ||
    !/^[a-z0-9-]{3,63}$/.test(bucket) ||
    !key
  )
    throw new Error('Configure the backup media service credentials');
  const headers = new Headers({ apikey: key });
  if (!key.startsWith('sb_secret_'))
    headers.set('Authorization', 'Bearer ' + key);
  const base =
    'https://' + project + '.supabase.co/storage/v1/object/authenticated/';
  const response = await fetch(base + bucket + '/' + id + '.webp', {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  const length = Number(response.headers.get('Content-Length'));
  if (
    !response.ok ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > 1_048_576
  ) {
    await response.body?.cancel();
    throw new Error('An archived media object could not be read safely');
  }
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.length !== length)
    throw new Error('An archived media object is truncated');
  return data;
}

async function main() {
  if (!directory || !isAbsolute(directory))
    throw new Error('Configure an absolute private backup directory');
  const command = process.argv[2];
  const key = env.DINEFLOW_BACKUP_KEY;
  if (command === 'create') {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    let mediaBytes = 0;
    const result = await backupRelease({
      url: env.DINEFLOW_BACKUP_DATABASE_URL,
      readCloudMedia: async (id) => {
        const data = await readCloudMedia(id);
        mediaBytes += data.byteLength;
        if (mediaBytes > maxBytes)
          throw new Error('The independent backup budget was exceeded');
        return data;
      },
      directory,
      key,
      keep: 2,
    });
    const { size } = await stat(result.file);
    if (size > maxBytes) {
      await unlink(result.file);
      throw new Error('The independent backup artifact would exceed 80 MB');
    }
    process.stdout.write('Encrypted archive created: ' + size + ' bytes.\n');
  } else if (command === 'restore-check') {
    const url = restoreTarget(env.DINEFLOW_RESTORE_DATABASE_URL);
    const files = (await readdir(directory)).filter((name) =>
      /^dineflow-[\dTZ-]+\.dqb$/.test(name),
    );
    if (files.length !== 1)
      throw new Error('Supply exactly one downloaded encrypted archive');
    await psql(
      url,
      `
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='dineflow_runtime') THEN
          CREATE ROLE dineflow_runtime NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='dineflow_lookup') THEN
          CREATE ROLE dineflow_lookup NOLOGIN;
        END IF;
      END $$;
    `,
    );
    const report = await restoreRelease({
      url,
      media: join(directory, '.restored-media'),
      directory,
      key,
      file: join(directory, files[0]),
    });
    const check = await psql(
      url,
      `
      SELECT CASE WHEN
        to_regclass('dineflow.qr_tokens') IS NOT NULL
        AND to_regclass('dineflow.operational_orders') IS NOT NULL
        AND to_regclass('dineflow.founder_passkeys') IS NOT NULL
        AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
          WHERE n.nspname='dineflow' AND c.relname='operational_orders' AND c.relforcerowsecurity)
        THEN 'valid' ELSE 'invalid' END;
    `,
    );
    if (check.trim() !== 'valid')
      throw new Error('Restored schema failed integrity verification');
    process.stdout.write(
      'Isolated restore passed. Media objects: ' + report.media + '.\n',
    );
  } else {
    throw new Error('Use create or restore-check');
  }
}

try {
  await main();
} catch {
  process.stderr.write(
    'Cloud backup or isolated restoration failed. Check the approved configuration and storage budget.\n',
  );
  process.exitCode = 1;
}
