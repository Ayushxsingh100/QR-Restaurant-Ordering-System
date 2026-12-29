/*
 * Local review server: in-memory database, synthetic restaurant, built apps and
 * API on one loopback origin. Nothing here is deployed or persisted.
 *
 *   node scripts/preview/server.mjs            build the apps, seed and serve
 *   node scripts/preview/server.mjs --no-build reuse the last build
 */
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import process from 'node:process';
import { run } from '../../infrastructure/deployment/process.mjs';
import { seed } from './seed.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pages = join(root, 'dist', 'preview');
const port = Number(process.env.DINEFLOW_PREVIEW_PORT ?? 4180);
const origin = 'http://127.0.0.1:' + port;
const surfaces = [
  ['customer-web', '/'],
  ['restaurant-admin', '/restaurant/'],
  ['kitchen-display', '/kitchen/'],
  ['founder-admin', '/founder/'],
];

if (!process.argv.includes('--no-build')) {
  for (const [surface, base] of surfaces)
    await run(
      process.execPath,
      [
        join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
        'build',
        '--base',
        base,
        '--outDir',
        join(pages, base),
        '--emptyOutDir',
        '--logLevel',
        'warn',
      ],
      { cwd: join(root, 'apps', surface), env: process.env },
    );
}

const require = createRequire(join(root, 'package.json'));
const { PGlite } = await import(
  pathToFileURL(require.resolve('@electric-sql/pglite')).href
);
const { buildApp } = await import('../../apps/cloud-api/src/app.ts');

const db = new PGlite();
for (const name of [
  '0001_foundation',
  '0002_phase1',
  '0003_phase2_ordering',
  '0004_phase3_business',
  '0005_phase4_automation',
  '0006_phase5_release',
  '0008_workspace_discovery',
])
  await db.exec(
    await readFile(
      join(root, 'infrastructure', 'migrations', name + '.sql'),
      'utf8',
    ),
  );

const trace = process.env.DINEFLOW_PREVIEW_TRACE === '1';
const role = (name) => (operation) =>
  db.transaction(async (client) => {
    await client.query('SET LOCAL ROLE ' + name);
    return operation(client).catch((error) => {
      if (trace) process.stderr.write(String(error.message) + '\n');
      throw error;
    });
  });
const images = new Map();
const app = await buildApp(false, {
  ordering: true,
  business: true,
  automation: true,
  releaseStorage: true,
  workspaceDiscovery: true,
  run: role('dineflow_runtime'),
  lookup: role('dineflow_lookup'),
  key: Buffer.alloc(32, 7),
  publicUrl: new URL(origin),
  media: {
    async put(id, bytes) {
      images.set(id, bytes);
    },
    async get(id) {
      return images.get(id);
    },
    async remove(id) {
      images.delete(id);
    },
  },
});
await app.ready();

const demo = await seed({ app, db, root, origin });

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.json': 'application/json',
};

async function file(path) {
  return (await stat(path).catch(() => null))?.isFile() ? path : undefined;
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', origin);
    if (url.pathname === '/preview.json') {
      response.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      });
      response.end(JSON.stringify(demo.details()));
      return;
    }
    if (/^\/(v1|health)\//.test(url.pathname)) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const headers = { ...request.headers };
      delete headers.host;
      delete headers['content-length'];
      const result = await app.inject({
        method: request.method,
        url: url.pathname + url.search,
        headers,
        // A single developer drives every role, so limits apply per request.
        remoteAddress:
          '10.' +
          [0, 0, 0].map(() => Math.floor(Math.random() * 250)).join('.'),
        ...(chunks.length ? { payload: Buffer.concat(chunks) } : {}),
      });
      response.writeHead(result.statusCode, result.headers);
      response.end(result.rawPayload);
      return;
    }
    if (/^\/(restaurant|kitchen|founder)$/.test(url.pathname)) {
      response.writeHead(308, { location: url.pathname + '/' + url.search });
      response.end();
      return;
    }
    const relative = normalize(decodeURIComponent(url.pathname)).replace(
      /^([\\/.])+/,
      '',
    );
    const wanted = join(pages, relative);
    const surface = surfaces
      .map(([, base]) => base)
      .filter((base) => url.pathname.startsWith(base))
      .sort((a, b) => b.length - a.length)[0];
    const found =
      (wanted.startsWith(pages + sep) && (await file(wanted))) ||
      join(pages, surface, 'index.html');
    response.writeHead(200, {
      'content-type': types[extname(found)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    response.end(await readFile(found));
  } catch {
    response.writeHead(500);
    response.end();
  }
}).listen(port, '127.0.0.1', () => {
  const details = demo.details();
  process.stdout.write(
    [
      '',
      'DineFlow preview (synthetic data) is ready.',
      '  Guest menu     ' + details.customerUrl,
      '  Restaurant     ' + details.restaurantUrl,
      '  Kitchen        ' + details.kitchenUrl,
      '  Founder        ' + details.founderUrl,
      '  Password       ' + details.password,
      '  Accounts       ' + Object.values(details.accounts).join(', '),
      '  Founder code   ' + origin + '/preview.json (field "founderCode")',
      '',
    ].join('\n'),
  );
});
