import { z } from 'zod';
import { buildApp } from '../app.ts';
import { phase1Connection } from '../phase1/connection.ts';
import { restrictPasswordConcurrency } from '../phase1/secrets.ts';
import { edgeHandler } from './edge.ts';
import { jpegOptimizer, privateStorage } from './media.ts';
import { realtimeIssuer } from './realtime.ts';

const settings = z.object({
  DINEFLOW_GATEWAY_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  DINEFLOW_SUPABASE_PROJECT: z.string().regex(/^[a-z0-9]{20}$/),
  DINEFLOW_MEDIA_BUCKET: z.string(),
  DINEFLOW_STORAGE_BUDGET_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(900_000_000),
  DINEFLOW_STORAGE_KEY: z.string().min(32),
  DINEFLOW_REALTIME_PUBLIC_KEY: z.string().optional(),
  DINEFLOW_REALTIME_SIGNING_KEY: z.string().optional(),
  DINEFLOW_REALTIME_KEY_ID: z.string().optional(),
  DINEFLOW_PG_CA_PEM: z.string().includes('-----BEGIN CERTIFICATE-----'),
  DINEFLOW_DATABASE_BUDGET_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(450_000_000),
  DINEFLOW_PUBLIC_BASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && url.href === url.origin + '/';
  }),
});

export function createSupabaseHandler(
  env: NodeJS.ProcessEnv,
  revision?: string,
) {
  const config = settings.parse(env);
  const storage = privateStorage(
    config.DINEFLOW_SUPABASE_PROJECT,
    config.DINEFLOW_MEDIA_BUCKET,
    config.DINEFLOW_STORAGE_KEY,
    config.DINEFLOW_STORAGE_BUDGET_BYTES,
  );
  restrictPasswordConcurrency();
  const publicKey = config.DINEFLOW_REALTIME_PUBLIC_KEY;
  const signingKey = config.DINEFLOW_REALTIME_SIGNING_KEY;
  const keyId = config.DINEFLOW_REALTIME_KEY_ID;
  if (
    [publicKey, signingKey, keyId].some(Boolean) &&
    !(publicKey && signingKey && keyId)
  )
    throw new Error(
      'Configure the Realtime signing key, key ID and publishable key together',
    );
  const operationsRealtime =
    publicKey && signingKey && keyId
      ? realtimeIssuer(
          config.DINEFLOW_SUPABASE_PROJECT,
          publicKey,
          signingKey,
          keyId,
        )
      : undefined;
  let app: Promise<Awaited<ReturnType<typeof buildApp>>> | undefined;
  let retryAt = 0;
  async function initialize() {
    const connection = await phase1Connection(
      { ...env, DINEFLOW_DEPLOYMENT: 'production' },
      {
        ...storage,
        optimizeImage: jpegOptimizer,
        ca: config.DINEFLOW_PG_CA_PEM,
      },
    );
    if (!connection)
      throw new Error('Configure the restricted database logins');
    try {
      const runtime = {
        ...connection.runtime,
        standaloneOnly: true,
        ...(operationsRealtime ? { operationsRealtime } : {}),
      };
      const instance = await buildApp(false, runtime, true);
      instance.addHook('onSend', async (request, reply, payload) => {
        // The Edge Node HTTP shim omits the private flag used by Fastify's injection transport.
        if ('isLightMyRequest' in reply.raw)
          Object.assign(reply.raw, {
            _hasBody:
              request.method !== 'HEAD' &&
              ![204, 205, 304].includes(reply.statusCode),
          });
        return payload;
      });
      instance.addHook('onClose', () => connection.close());
      await instance.ready();
      return instance;
    } catch (error) {
      await connection.close();
      throw error;
    }
  }
  return edgeHandler(
    () => {
      if (!app) {
        if (Date.now() < retryAt)
          return Promise.reject(new Error('Database startup is cooling down'));
        app = initialize().catch((error: unknown) => {
          retryAt = Date.now() + 5_000;
          app = undefined;
          const problem =
            error instanceof Error
              ? error
              : new Error('Unknown startup failure');
          const code =
            'code' in problem &&
            typeof problem.code === 'string' &&
            /^[A-Z0-9_]{1,48}$/.test(problem.code)
              ? problem.code
              : problem.name;
          console.error('DineFlow startup failed', code);
          throw error;
        });
      }
      return app;
    },
    config.DINEFLOW_GATEWAY_KEY,
    revision,
  );
}
