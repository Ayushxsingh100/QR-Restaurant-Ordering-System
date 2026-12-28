/* global fetch, Headers, Response, URL */
const forwardedHeaders = [
  'authorization',
  'content-type',
  'idempotency-key',
  'sec-fetch-site',
  'x-dineflow-branch',
  'x-dineflow-media',
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!(path.startsWith('/v1/') || /^\/health\/(?:live|ready)$/.test(path)))
      return env.ASSETS.fetch(request);
    if (
      !/^[a-z0-9]{20}$/.test(env.DINEFLOW_SUPABASE_PROJECT ?? '') ||
      !/^[A-Za-z0-9_-]{43}$/.test(env.DINEFLOW_GATEWAY_KEY ?? '')
    )
      return new Response(null, { status: 503 });
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip) return new Response(null, { status: 400 });
    const headers = new Headers({
      'x-dineflow-gateway': env.DINEFLOW_GATEWAY_KEY,
      'x-dineflow-client-ip': ip,
    });
    for (const name of forwardedHeaders) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const destination = new URL(
      'https://' + env.DINEFLOW_SUPABASE_PROJECT + '.supabase.co',
    );
    destination.pathname = '/functions/v1/dineflow' + path;
    destination.search = url.search;
    try {
      return await fetch(destination, {
        method: request.method,
        body: request.body,
        headers,
        redirect: 'error',
      });
    } catch {
      return new Response(null, {
        status: 502,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
  },
};
