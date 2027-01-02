import { phase1Endpoints, phaseErrorSchema } from '@dineflow/contracts';
import type { ErrorCode, Phase1Operation } from '@dineflow/contracts';

type Endpoints = typeof phase1Endpoints;
type SchemaOutput<S> = S extends { _output: infer T } ? T : never;
export type Output<K extends Phase1Operation> = SchemaOutput<
  Endpoints[K]['response']
>;
export type Body<K extends Phase1Operation> = Endpoints[K] extends {
  body: { _input: infer T };
}
  ? T
  : never;
type Query<K extends Phase1Operation> = Endpoints[K] extends {
  query: { _output: infer T };
}
  ? Partial<T>
  : never;
export type Scope = { restaurantId: string; branchId: string };

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly requestId = '',
  ) {
    super(message);
  }
}

export class StaticFrontend extends Error {}
export const staffSessionEnded = 'dineflow:staff-session-ended';

export async function api<K extends Phase1Operation>(
  key: K,
  options: {
    token?: string;
    params?: Record<string, string>;
    branchId?: string;
    body?: Body<K>;
    query?: Query<K>;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {},
): Promise<Output<K>> {
  const endpoint = phase1Endpoints[key];
  const path = endpoint.path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = options.params?.[name];
    if (!value)
      throw new ApiError(
        'INVALID_INPUT',
        'Select the required restaurant, branch or record.',
      );
    return encodeURIComponent(value);
  });
  const url = new URL(path, window.location.origin);
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value != null) url.searchParams.set(name, String(value));
  }
  const headers = new Headers({
    Accept: 'application/json',
    'X-DineFlow-Media': '1',
  });
  if (options.token) headers.set('Authorization', 'Bearer ' + options.token);
  if (options.branchId) headers.set('X-DineFlow-Branch', options.branchId);
  if (options.idempotencyKey)
    headers.set('Idempotency-Key', options.idempotencyKey);
  let body: string | undefined;
  if ('body' in endpoint) {
    const validation = endpoint.body.safeParse(options.body);
    if (!validation.success) {
      const issue = validation.error.issues[0];
      throw new ApiError(
        'INVALID_INPUT',
        (issue?.path.join(' › ') ? issue.path.join(' › ') + '. ' : '') +
          (issue?.message ?? 'Review the entered values.'),
      );
    }
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(validation.data);
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method: endpoint.method,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      ...(body === undefined ? {} : { body }),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(
      'UNAVAILABLE',
      'Could not reach DineFlow. Check your connection and try again.',
    );
  }
  if (
    key === 'capabilities' &&
    (response.headers.get('content-type')?.includes('text/html') ||
      (response.status === 404 &&
        !response.headers.get('content-type')?.includes('json')))
  ) {
    throw new StaticFrontend();
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = phaseErrorSchema.safeParse(payload);
    if (
      error.success &&
      options.token &&
      endpoint.access !== 'guest' &&
      key !== 'logout' &&
      (error.data.code === 'AUTHENTICATION_REQUIRED' ||
        error.data.code === 'MFA_REQUIRED')
    ) {
      window.dispatchEvent(new Event(staffSessionEnded));
    }
    if (error.success)
      throw new ApiError(
        error.data.code,
        error.data.message,
        error.data.requestId,
      );
    throw new ApiError(
      'UNAVAILABLE',
      'DineFlow is unavailable. Try again shortly.',
    );
  }
  const validated = endpoint.response.safeParse(payload);
  if (!validated.success)
    throw new ApiError(
      'UNAVAILABLE',
      'DineFlow returned an incompatible response.',
    );
  return validated.data as Output<K>;
}

/*
 * Polled records carry a freshly signed URL every time. Reusing the first one
 * while its five-minute grant is valid keeps photographs from reloading.
 */
const signed = new Map<string, { url: string; at: number }>();
function reusable(url: URL) {
  const known = signed.get(url.pathname);
  if (known && Date.now() - known.at < 240_000) return known.url;
  signed.set(url.pathname, { url: url.href, at: Date.now() });
  return url.href;
}

export function mediaUrl(value: string | null | undefined) {
  if (!value) return undefined;
  const url = new URL(value);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    !/^\/v1\/public\/media\/[a-f0-9-]{36}$/i.test(url.pathname)
  )
    return undefined;
  return url.protocol === 'https:' || (loopback && url.protocol === 'http:')
    ? reusable(url)
    : undefined;
}

export function money(value: number, currency: string, locale = 'en-IN') {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  return format.format(
    value / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2),
  );
}

export function menuPrice(value: number, currency: string, locale = 'en-IN') {
  const unit = new Intl.NumberFormat(locale, { style: 'currency', currency });
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
  }).format(value / 10 ** (unit.resolvedOptions().maximumFractionDigits ?? 2));
}
