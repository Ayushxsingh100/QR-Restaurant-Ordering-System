import { isIP } from 'node:net';
import { buildApp } from '../app.ts';
import { equals } from '../phase1/secrets.ts';

const methods = new Set([
  'GET',
  'HEAD',
  'POST',
  'PATCH',
  'PUT',
  'DELETE',
  'OPTIONS',
]);
const forwardedHeaders = [
  'authorization',
  'content-type',
  'idempotency-key',
  'sec-fetch-site',
  'x-dineflow-branch',
  'x-dineflow-media',
];
const responseHeaders = [
  'cache-control',
  'content-type',
  'referrer-policy',
  'retry-after',
  'x-content-type-options',
  'x-frame-options',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
];

function readPayload(request: Request, limit: number) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
    return Promise.resolve(null);
  if (!request.body) return Promise.resolve(undefined);

  return (async () => {
    const reader = request.body!.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, bytes);
        bytes += value.byteLength;
        if (bytes > limit) {
          void reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  })();
}

export function edgeHandler(
  getApp: () => Promise<Awaited<ReturnType<typeof buildApp>>>,
  gatewayKey: string,
  revision?: string,
) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(gatewayKey))
    throw new Error('Configure a separate DineFlow gateway key');

  return async (request: Request) => {
    const unavailable = (status: number) =>
      new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
    if (!equals(request.headers.get('x-dineflow-gateway') ?? '', gatewayKey))
      return unavailable(404);
    const url = new URL(request.url);
    const path = url.pathname.replace(
      /^\/(?:functions\/v1\/)?dineflow(?=\/)/,
      '',
    );
    if (
      !methods.has(request.method) ||
      !(/^\/v1\/[^/]/.test(path) || /^\/health\/(?:live|ready)$/.test(path))
    )
      return unavailable(404);
    const client = request.headers.get('x-dineflow-client-ip') ?? '';
    if (!isIP(client)) return unavailable(400);
    const headers: Record<string, string> = { 'x-forwarded-for': client };
    for (const name of forwardedHeaders) {
      const value = request.headers.get(name);
      if (value !== null) headers[name] = value;
    }

    try {
      const upload = /^\/v1\/restaurants\/[^/]+\/branches\/[^/]+\/media$/.test(
        path,
      );
      const payload = await readPayload(request, upload ? 2_850_000 : 32_768);
      if (payload === null) return unavailable(413);
      const api = await getApp();
      const result = await api.inject({
        method: request.method as
          'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' | 'OPTIONS',
        url: path + url.search,
        headers,
        remoteAddress: '127.0.0.1',
        ...(payload ? { payload } : {}),
      });
      const output = new Headers();
      if (revision && (path === '/health/ready' || path === '/v1/capabilities'))
        output.set('X-DineFlow-Release', revision);
      for (const name of responseHeaders) {
        const value = result.headers[name];
        if (typeof value === 'string') output.set(name, value);
        if (typeof value === 'number') output.set(name, String(value));
      }
      const noBody =
        request.method === 'HEAD' ||
        [204, 205, 304].includes(result.statusCode);
      const type = output.get('content-type') ?? '';
      const body = noBody
        ? null
        : type.includes('json') ||
            type.startsWith('text/') ||
            type.includes('javascript')
          ? result.payload
          : Uint8Array.from(result.rawPayload).buffer;
      return new Response(body, {
        status: result.statusCode,
        headers: output,
      });
    } catch {
      return unavailable(503);
    }
  };
}
