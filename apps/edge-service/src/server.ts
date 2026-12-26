import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { id } from '../../../packages/contracts/src/index.ts';
import { EdgeStore } from './store.ts';
import { EdgeSync, edgeUpstream } from './sync.ts';

const env = process.env;
const file = env.DINEFLOW_EDGE_DATABASE ?? '';
const localToken = env.DINEFLOW_EDGE_OPERATOR_TOKEN ?? '';
const port = Number(env.DINEFLOW_EDGE_PORT ?? '4130');
if (
  !isAbsolute(file) ||
  !/^[A-Za-z0-9_-]{43}$/.test(localToken) ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535
)
  throw new Error(
    'Configure the edge database, operator secret, and loopback port',
  );
const localOrigin = 'http://127.0.0.1:' + port;
const upstream = edgeUpstream(env.DINEFLOW_EDGE_UPSTREAM ?? '');
const scope = {
  restaurantId: id.parse(env.DINEFLOW_EDGE_RESTAURANT),
  branchId: id.parse(env.DINEFLOW_EDGE_BRANCH),
};
await mkdir(dirname(file), { recursive: true, mode: 0o700 });
const store = new EdgeStore(file, scope);
const sync = new EdgeSync(store, upstream, {
  token: env.DINEFLOW_EDGE_STAFF_TOKEN,
  email: env.DINEFLOW_EDGE_STAFF_EMAIL,
  password: env.DINEFLOW_EDGE_STAFF_PASSWORD,
});
let online = false;
let active = true;
let synchronization: Promise<unknown> | undefined;
function refresh() {
  if (!active || synchronization) return;
  synchronization = sync
    .tick()
    .then((success) => {
      if (success) online = true;
    })
    .catch(() => {
      online = false;
    })
    .finally(() => {
      synchronization = undefined;
    });
}
const timer = setInterval(refresh, 30_000);
refresh();

function escape(value: unknown) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ] ?? '',
  );
}
const expected = Buffer.from(
  'Basic ' + Buffer.from('operator:' + localToken).toString('base64'),
);
function authenticate(value: string | undefined) {
  const supplied = Buffer.from(value ?? '');
  return (
    supplied.length === expected.length && timingSafeEqual(supplied, expected)
  );
}
function dashboard(notice: string) {
  const { orders, observed } = store.orders();
  const { pending, conflicts } = store.state();
  const history = store.history();
  const tickets = orders.filter((order) =>
    ['accepted', 'in_progress', 'ready'].includes(order.status),
  );
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DineFlow kitchen continuity</title>
  <style>body{font:1rem system-ui;max-width:66rem;margin:auto;padding:1.5rem;background:#f4f5f2;color:#172821}header,article,section{border:1px solid #9faea6;border-radius:.65rem;padding:1rem;margin-bottom:1rem;background:white}h1,h2,h3{line-height:1.15}button{padding:.55rem;margin:.25rem;background:#153d32;color:white;border:0;border-radius:.35rem}li{margin:.5rem 0}form{display:inline-block}</style>
  <header><h1>Kitchen continuity</h1><p>${online ? 'Upstream reachable' : 'Upstream unavailable'}. New orders are accepted only by the primary DineFlow installation.</p>
  <p>${observed ? 'Last verified snapshot ' + escape(observed) : 'No verified kitchen snapshot'}. ${pending} staged · ${conflicts} conflicts.</p>
  <a href="/">Refresh view</a></header>
  ${notice ? '<p role="status">' + escape(notice) + '</p>' : ''}
  ${tickets
    .map(
      (order) =>
        `<article><h2>${escape(order.reference)} · ${escape(order.tableLabel)}</h2><ul>${order.lines
          .map((item) => {
            const staged = history.find(
              (row) =>
                row.orderId === order.id &&
                row.itemId === item.id &&
                row.status === 'pending',
            );
            const state = staged
              ? staged.action === 'prepare'
                ? 'preparing'
                : 'ready'
              : item.status;
            const action =
              state === 'queued'
                ? 'prepare'
                : state === 'preparing'
                  ? 'ready'
                  : '';
            return `<li>${item.quantity} × ${escape(item.name)} · ${escape(item.station)} · ${escape(state)} ${staged ? '(staged)' : ''}
      ${action ? `<form method="post" action="/queue"><input type="hidden" name="order" value="${order.id}"><input type="hidden" name="item" value="${item.id}"><button name="action" value="${action}">Stage ${action}</button></form>` : ''}</li>`;
          })
          .join('')}</ul></article>`,
    )
    .join('')}
  <section><h2>Synchronization history</h2><ul>${history
    .map(
      (
        row,
      ) => `<li><code>${escape(row.id.slice(0, 8))}</code> · ${escape(row.action)} · ${escape(row.status)} ${escape(row.note)}
  ${row.status === 'conflict' ? `<form method="post" action="/discard"><input type="hidden" name="order" value="${row.orderId}"><label><input type="checkbox" name="confirmed" required> Reviewed against the primary kitchen</label><button>Discard staged updates</button></form>` : ''}</li>`,
    )
    .join('')}</ul></section></html>`;
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (request.headers.host !== '127.0.0.1:' + port) {
    response.writeHead(421).end();
    return;
  }
  if (request.method === 'GET' && request.url === '/health/live') {
    response
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ status: 'ok', authority: 'upstream_only' }));
    return;
  }
  if (!authenticate(request.headers.authorization)) {
    response
      .writeHead(401, {
        'WWW-Authenticate': 'Basic realm="DineFlow local operator"',
      })
      .end('Local operator authentication required');
    return;
  }
  let notice = '';
  if (request.method === 'POST') {
    if (
      request.headers.origin !== localOrigin ||
      !request.headers['content-type']?.startsWith(
        'application/x-www-form-urlencoded',
      )
    ) {
      response.writeHead(403).end();
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += String(chunk);
      if (body.length > 2048) {
        response.writeHead(413).end();
        return;
      }
    }
    try {
      const data = new URLSearchParams(body);
      const orderId = id.parse(data.get('order'));
      if (request.url === '/queue') {
        const action = data.get('action');
        if (action !== 'prepare' && action !== 'ready')
          throw new Error('Unknown action');
        store.queue(orderId, id.parse(data.get('item')), action);
        refresh();
        response.writeHead(303, { Location: '/?staged=1' }).end();
        return;
      }
      if (request.url === '/discard' && data.get('confirmed') === 'on') {
        store.discard(orderId);
        response.writeHead(303, { Location: '/?discarded=1' }).end();
        return;
      }
      response.writeHead(404).end();
      return;
    } catch {
      response.statusCode = 409;
      notice =
        'The update could not be staged. Refresh the snapshot and check the item or conflict state.';
    }
  } else if (
    request.method !== 'GET' ||
    !(
      request.url === '/' ||
      request.url === '/?staged=1' ||
      request.url === '/?discarded=1'
    )
  ) {
    response.writeHead(404).end();
    return;
  }
  if (request.url === '/?staged=1')
    notice =
      'Update staged locally. Waiting for the primary DineFlow installation.';
  if (request.url === '/?discarded=1')
    notice = 'Queued updates were discarded locally after review.';
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(dashboard(notice));
});
server.requestTimeout = 5000;
server.headersTimeout = 5000;
server.listen(port, '127.0.0.1', () =>
  process.stdout.write('DineFlow edge operator view ' + localOrigin + '\n'),
);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    active = false;
    clearInterval(timer);
    server.close(() => {
      void Promise.resolve(synchronization).finally(() => store.close());
    });
  });
