import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { build } from 'esbuild';
import { run } from '../infrastructure/deployment/process.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist', 'cloud');
const edge = join(output, 'supabase', 'functions', 'dineflow');
const pages = join(output, 'pages');
const project = process.env.DINEFLOW_SUPABASE_PROJECT ?? '';
const revision = process.env.DINEFLOW_RELEASE_SHA;
if (revision !== undefined && !/^[a-f0-9]{40}$/.test(revision))
  throw new Error('DINEFLOW_RELEASE_SHA must be the full Git commit SHA');
if (project && !/^[a-z0-9]{20}$/.test(project))
  throw new Error(
    'DINEFLOW_SUPABASE_PROJECT must be a Supabase project reference',
  );
await mkdir(edge, { recursive: true });
await mkdir(pages, { recursive: true });

await build({
  absWorkingDir: root,
  stdin: {
    contents: [
      'import { Buffer } from "node:buffer";',
      'import process from "node:process";',
      'let handler;',
      'Deno.serve(async (request) => {',
      'const { createSupabaseHandler } = await import("./apps/cloud-api/src/cloud/supabase.ts");',
      'handler ??= createSupabaseHandler(Deno.env.toObject(), ' +
        (JSON.stringify(revision) ?? 'undefined') +
        ');',
      'return handler(request);',
      '});',
    ].join('\n'),
    resolveDir: root,
    sourcefile: 'index.ts',
  },
  bundle: true,
  minify: true,
  target: 'node24',
  platform: 'node',
  format: 'esm',
  banner: {
    js: 'import {createRequire as __createRequire} from "node:module"; import {Buffer} from "node:buffer"; import process from "node:process"; import {setImmediate,clearImmediate} from "node:timers"; const global = globalThis; globalThis.Buffer ??= Buffer; const require = __createRequire(import.meta.url);',
  },
  // This branch is only reachable during self-hosted native image processing.
  plugins: [
    {
      name: 'omit-native-image-processor',
      setup(plugin) {
        plugin.onResolve({ filter: /^sharp$/ }, () => ({
          path: 'sharp',
          namespace: 'unsupported-native',
        }));
        plugin.onLoad(
          { filter: /^sharp$/, namespace: 'unsupported-native' },
          () => ({
            contents:
              'export default function () { throw new Error("Native image processing is disabled in this deployment"); }',
          }),
        );
      },
    },
  ],
  outfile: join(edge, 'index.ts'),
});
await writeFile(
  join(output, 'supabase', 'config.toml'),
  '[functions.dineflow]\nverify_jwt = false\n',
);
if (process.argv.includes('--edge-only')) process.exit(0);

const surfaces = [
  ['customer-web', '/'],
  ['restaurant-admin', '/restaurant/'],
  ['kitchen-display', '/kitchen/'],
  ['founder-admin', '/founder/'],
];
for (const [surface, base] of surfaces) {
  const folder = join(root, 'apps', surface);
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
    ],
    { cwd: folder, env: { ...process.env, VITE_DINEFLOW_CLOUD: '1' } },
  );
}
await cp(
  join(root, 'infrastructure', 'cloudflare', '_worker.js'),
  join(pages, '_worker.js'),
);
await writeFile(
  join(pages, '_routes.json'),
  JSON.stringify({
    version: 1,
    include: ['/v1/*', '/health/live', '/health/ready'],
    exclude: [],
  }),
);
await writeFile(
  join(pages, '_redirects'),
  [
    '/restaurant /restaurant/ 308',
    '/kitchen /kitchen/ 308',
    '/founder /founder/ 308',
    '/product /index.html 200',
    '/features /index.html 200',
    '/how-it-works /index.html 200',
    '/try-demo /index.html 200',
    '/demo /index.html 200',
    '/contact /index.html 200',
    '/sign-in /index.html 200',
    '/sign-in/* /index.html 200',
    '/invite /index.html 200',
    '/forgot-password /index.html 200',
    '/reset-password /index.html 200',
    '/verify /index.html 200',
    '/workspace /index.html 200',
    '/setup /index.html 200',
    '',
  ].join('\n'),
);
await writeFile(
  join(pages, '_headers'),
  [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: no-referrer',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
    "  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'" +
      (project ? ' wss://' + project + '.supabase.co' : '') +
      "; worker-src 'self'; form-action 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    '',
  ].join('\n'),
);
