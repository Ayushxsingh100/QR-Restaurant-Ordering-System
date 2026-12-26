import { spawn } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

export async function run(
  command,
  args,
  { env = {}, input, capture = false, cwd } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: [
        input === undefined ? 'ignore' : 'pipe',
        capture ? 'pipe' : 'inherit',
        capture ? 'pipe' : 'inherit',
      ],
      windowsHide: true,
    });
    let output = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
      if (output.length > 16 * 1024 * 1024) child.kill();
    });
    // SQL diagnostics can contain connection names or migration arguments.
    child.stderr?.resume();
    child.on('error', () => reject(new Error('Unable to launch ' + command)));
    child.on('close', (code) =>
      code === 0
        ? resolve(output)
        : reject(new Error(command + ' failed with exit code ' + code)),
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

export function postgres(command, args, url, options = {}) {
  const target = URL.parse(url ?? '');
  if (
    !target ||
    !['postgres:', 'postgresql:'].includes(target.protocol) ||
    !target.pathname.slice(1)
  )
    throw new Error('Configure the appropriate PostgreSQL operator URL');
  const database = decodeURIComponent(target.pathname.slice(1));
  const host = target.hostname.replace(/^\[|\]$/g, '');
  const bin = process.env.DINEFLOW_PG_BIN;
  const executable = bin
    ? join(bin, command + (process.platform === 'win32' ? '.exe' : ''))
    : command;
  return run(executable, args, {
    ...options,
    env: {
      ...options.env,
      PGDATABASE: database,
      PGCONNECT_TIMEOUT: '5',
      PGAPPNAME: 'dineflow-release',
      ...(host ? { PGHOST: host } : {}),
      ...(target.port ? { PGPORT: target.port } : {}),
      ...(target.username
        ? { PGUSER: decodeURIComponent(target.username) }
        : {}),
      ...(target.password
        ? { PGPASSWORD: decodeURIComponent(target.password) }
        : {}),
      PGSSLMODE:
        target.searchParams.get('sslmode') ??
        (host && !['localhost', '127.0.0.1', '::1'].includes(host)
          ? 'verify-full'
          : 'prefer'),
      ...(target.searchParams.has('sslrootcert')
        ? { PGSSLROOTCERT: target.searchParams.get('sslrootcert') }
        : {}),
    },
  });
}

export function psql(url, input, env = {}) {
  return postgres(
    'psql',
    ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    url,
    { input, env, capture: true },
  );
}
