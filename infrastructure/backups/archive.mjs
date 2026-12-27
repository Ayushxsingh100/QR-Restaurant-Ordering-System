import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
} from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createReadStream, createWriteStream } from 'node:fs';
import { constants } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  lstat,
  stat,
  unlink,
  writeFile,
  realpath,
} from 'node:fs/promises';
import { join, resolve, dirname, isAbsolute, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import process from 'node:process';
import { URL } from 'node:url';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { postgres, psql, run } from '../deployment/process.mjs';

const magic = Buffer.from('DINEFLOW-BACKUP-1\n');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const backupName = /^dineflow-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.dqb$/;
function keyBytes(value) {
  const key = Buffer.from(value ?? '', 'base64url');
  if (
    key.length !== 32 ||
    key.toString('base64url') !== value ||
    value === process.env.DINEFLOW_SECRET_KEY
  )
    throw new Error('A separate canonical 32-byte backup key is required');
  return key;
}
async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
function within(parent, child) {
  const rel = relative(parent, child);
  return (
    rel === '' ||
    (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
  );
}
async function privateDir(path) {
  if (!path || !isAbsolute(path))
    throw new Error('A private absolute directory is required');
  await mkdir(path, { mode: 0o700, recursive: true });
  const pathInfo = await lstat(path);
  if (!pathInfo.isDirectory() || pathInfo.isSymbolicLink())
    throw new Error('Directory cannot be a symbolic link');
  if (process.platform !== 'win32' && (pathInfo.mode & 0o077) !== 0)
    throw new Error('The backup working directory must be private (mode 0700)');
  return realpath(path);
}
async function seal(source, destination, key) {
  const nonce = randomBytes(12);
  const header = Buffer.concat([magic, nonce]);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(header);
  await writeFile(destination, header, { flag: 'wx', mode: 0o600 });
  try {
    await pipeline(
      createReadStream(source),
      cipher,
      createWriteStream(destination, { flags: 'a' }),
    );
    const out = await open(destination, 'a');
    try {
      await out.writeFile(cipher.getAuthTag());
      await out.sync();
    } finally {
      await out.close();
    }
  } catch (error) {
    await unlink(destination).catch(() => {});
    throw error;
  }
}
async function unseal(source, destination, key) {
  const handle = await open(source, 'r');
  try {
    const { size } = await handle.stat();
    const header = Buffer.alloc(magic.length + 12);
    const tag = Buffer.alloc(16);
    if (size < header.length + tag.length + 1)
      throw new Error('The backup is truncated');
    await handle.read(header, 0, header.length, 0);
    await handle.read(tag, 0, tag.length, size - tag.length);
    if (!header.subarray(0, magic.length).equals(magic))
      throw new Error('Unknown backup format');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      key,
      header.subarray(magic.length),
    );
    cipher.setAAD(header);
    cipher.setAuthTag(tag);
    await pipeline(
      createReadStream(source, {
        start: header.length,
        end: size - tag.length - 1,
      }),
      cipher,
      createWriteStream(destination, { mode: 0o600, flags: 'wx' }),
    );
  } finally {
    await handle.close();
  }
}
async function mediaIds(url) {
  const output = await psql(
    url,
    'SELECT media_id FROM dineflow.media_assets ORDER BY media_id;',
  );
  const ids = output.split(/\r?\n/).filter(Boolean);
  if (ids.some((id) => !uuid.test(id)))
    throw new Error('Unexpected media identifier');
  return ids;
}
async function statusFile(file, outcome) {
  if (!file) return;
  if (!isAbsolute(file))
    throw new Error('Backup status needs an absolute path');
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = file + '.' + randomBytes(6).toString('hex');
  await writeFile(temporary, JSON.stringify(outcome) + '\n', {
    flag: 'wx',
    mode: 0o640,
  });
  await chmod(temporary, 0o640);
  await rename(temporary, file);
}
async function sqliteSnapshot(source, destination) {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await sqliteBackup(db, destination);
  } finally {
    db.close();
  }
  const check = new DatabaseSync(destination, { readOnly: true });
  try {
    if (check.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw new Error('SQLite integrity check failed');
  } finally {
    check.close();
  }
  await chmod(destination, 0o600);
}

export async function backupRelease({
  url,
  media,
  readCloudMedia,
  edge,
  directory,
  key,
  keep = 14,
  status,
}) {
  const started = Date.now();
  const destination = await privateDir(directory);
  const mediaSource = readCloudMedia ? undefined : await realpath(media);
  if (
    mediaSource &&
    (within(mediaSource, destination) || within(destination, mediaSource))
  )
    throw new Error('Keep backups and live media in separate directories');
  if (!Number.isInteger(keep) || keep < 2 || keep > 720)
    throw new Error('Retain between 2 and 720 backup files');
  const secret = keyBytes(key);
  const temporary = await mkdtemp(join(destination, '.stage-'));
  const filename =
    'dineflow-' +
    new Date().toISOString().replaceAll(':', '-').replace('.', '-') +
    '.dqb';
  try {
    const payload = join(temporary, 'payload');
    const archivedMedia = join(payload, 'media');
    await mkdir(archivedMedia, { recursive: true, mode: 0o700 });
    const dump = join(payload, 'database.dump');
    await postgres(
      'pg_dump',
      [
        '-w',
        '--format=custom',
        '--schema=dineflow',
        '--schema=public',
        '--file',
        dump,
      ],
      url,
      { capture: true },
    );
    await postgres('pg_restore', ['--list', dump], url, { capture: true });
    const files = ['database.dump'];
    for (const id of await mediaIds(url)) {
      const name = id + '.webp';
      if (readCloudMedia) {
        const data = await readCloudMedia(id);
        await writeFile(join(archivedMedia, name), data, {
          flag: 'wx',
          mode: 0o600,
        });
      } else {
        const source = join(mediaSource, name);
        const info = await lstat(source);
        if (!info.isFile() || info.isSymbolicLink())
          throw new Error('Media is missing or is not a regular file');
        await copyFile(
          source,
          join(archivedMedia, name),
          constants.COPYFILE_EXCL,
        );
      }
      files.push('media/' + name);
    }
    if (edge) {
      await sqliteSnapshot(edge, join(payload, 'edge.sqlite'));
      files.push('edge.sqlite');
    }
    const entries = [];
    for (const path of files)
      entries.push({ path, sha256: await digest(join(payload, path)) });
    await writeFile(
      join(payload, 'manifest.json'),
      JSON.stringify({ version: 1, files: entries }) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    const plain = join(temporary, 'payload.tar');
    const partial = join(temporary, 'sealed');
    await run(
      'tar',
      [
        '-cf',
        plain,
        '-C',
        payload,
        'manifest.json',
        'database.dump',
        'media',
        ...(edge ? ['edge.sqlite'] : []),
      ],
      { capture: true },
    );
    await seal(plain, partial, secret);
    const file = join(destination, filename);
    await rename(partial, file);
    const generations = (await readdir(destination, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && backupName.test(entry.name))
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const older of generations.slice(keep))
      await unlink(join(destination, older));
    await statusFile(status, {
      state: 'ok',
      observedAt: new Date().toISOString(),
      elapsedMs: Date.now() - started,
    });
    return {
      file,
      elapsedMs: Date.now() - started,
      media: entries.filter((entry) => entry.path.startsWith('media/')).length,
    };
  } catch (error) {
    await statusFile(status, {
      state: 'failed',
      observedAt: new Date().toISOString(),
      elapsedMs: Date.now() - started,
    });
    throw error;
  } finally {
    secret.fill(0);
    await rm(temporary, { recursive: true, force: true });
  }
}

const allowable = (path) =>
  ['manifest.json', 'database.dump', 'edge.sqlite', 'media/'].includes(path) ||
  (path.startsWith('media/') &&
    path.endsWith('.webp') &&
    uuid.test(path.slice(6, -5)));

export async function openBackup({ file, directory, key }, operation) {
  const root = await privateDir(directory);
  const work = await mkdtemp(join(root, '.restore-'));
  const secret = keyBytes(key);
  try {
    const plain = join(work, 'archive.tar');
    await unseal(file, plain, secret);
    const names = (await run('tar', ['-tf', plain], { capture: true }))
      .split(/\r?\n/)
      .filter(Boolean);
    if (
      names.some((path) => !allowable(path)) ||
      new Set(names).size !== names.length ||
      !names.includes('manifest.json') ||
      !names.includes('database.dump')
    )
      throw new Error('The backup contains unexpected archive entries');
    const entries = (await run('tar', ['-tvf', plain], { capture: true }))
      .split(/\r?\n/)
      .filter(Boolean);
    if (
      entries.length !== names.length ||
      entries.some((entry) => !/^[-d]/.test(entry))
    )
      throw new Error('Backup links and special files are not allowed');
    const payload = join(work, 'payload');
    await mkdir(payload, { mode: 0o700 });
    await run('tar', ['-xf', plain, '-C', payload], { capture: true });
    const manifest = JSON.parse(
      await readFile(join(payload, 'manifest.json'), 'utf8'),
    );
    if (
      manifest.version !== 1 ||
      !Array.isArray(manifest.files) ||
      manifest.files.length !==
        names.filter((path) => path !== 'media/' && path !== 'manifest.json')
          .length
    )
      throw new Error('Invalid backup manifest');
    const expected = new Set(
      names.filter((path) => path !== 'media/' && path !== 'manifest.json'),
    );
    for (const entry of manifest.files) {
      if (
        !expected.delete(entry.path) ||
        !/^[0-9a-f]{64}$/.test(entry.sha256) ||
        (await digest(join(payload, entry.path))) !== entry.sha256
      )
        throw new Error('Backup integrity verification failed');
    }
    return await operation(
      payload,
      manifest.files.map((entry) => entry.path),
    );
  } finally {
    secret.fill(0);
    await rm(work, { recursive: true, force: true });
  }
}

export async function restoreRelease(settings) {
  const start = Date.now();
  const { url, media, edge } = settings;
  const restoredMedia = resolve(media);
  if (
    (
      await psql(
        url,
        `SELECT count(*) FROM pg_namespace WHERE nspname='dineflow';
    SELECT count(*) FROM pg_tables WHERE schemaname='public';`,
      )
    )
      .trim()
      .replace(/\s+/g, ',') !== '0,0'
  )
    throw new Error('Restore only into an empty isolated target database');
  for (const path of [restoredMedia, edge].filter(Boolean)) {
    if (
      await lstat(path).then(
        () => true,
        (error) => (error.code === 'ENOENT' ? false : Promise.reject(error)),
      )
    )
      throw new Error('Restore only to paths that do not already exist');
  }
  return openBackup(settings, async (payload, files) => {
    if (files.includes('edge.sqlite') && !edge)
      throw new Error(
        'This archive contains an edge database. Provide a separate edge restore path.',
      );
    if (edge && !files.includes('edge.sqlite'))
      throw new Error('The backup contains no edge database');
    const dump = join(payload, 'database.dump');
    const contents = await postgres('pg_restore', ['--list', dump], url, {
      capture: true,
    });
    const restoreList = join(payload, 'restore.list');
    // A fresh PostgreSQL database already has its empty public schema.
    await writeFile(
      restoreList,
      contents.replace(
        /^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public(?: [^\r\n]*)?$/gm,
        (line) => ';' + line,
      ),
      { mode: 0o600 },
    );
    await postgres(
      'pg_restore',
      [
        '-w',
        '--no-owner',
        '--single-transaction',
        '--exit-on-error',
        '--use-list',
        restoreList,
        '--dbname',
        decodeURIComponent(new URL(url).pathname.slice(1)),
        dump,
      ],
      url,
      {
        capture: true,
      },
    );
    const ids = await mediaIds(url);
    if (ids.some((id) => !files.includes('media/' + id + '.webp')))
      throw new Error('Restored database has unresolved media references');
    await mkdir(restoredMedia, { mode: 0o700 });
    for (const file of files.filter((path) => path.startsWith('media/')))
      await copyFile(
        join(payload, file),
        join(restoredMedia, file.slice(6)),
        constants.COPYFILE_EXCL,
      );
    if (edge) {
      const checked = await stat(join(payload, 'edge.sqlite'));
      if (checked.size < 1) throw new Error('Edge snapshot is empty');
      await copyFile(
        join(payload, 'edge.sqlite'),
        edge,
        constants.COPYFILE_EXCL,
      );
      await chmod(edge, 0o600);
    }
    return {
      elapsedMs: Date.now() - start,
      media: ids.length,
      edge: Boolean(edge),
    };
  });
}
