import Fastify from 'fastify';
import type { FastifyServerOptions } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import { z } from 'zod';
import { apiErrorSchema, healthResponseSchema } from '@dineflow/contracts';
import { registerPhase1 } from './phase1/routes.ts';
import type { Runtime } from './phase1/runtime.ts';
import release from '../../../package.json' with { type: 'json' };

export async function buildApp(
  logger: FastifyServerOptions['logger'] = false,
  runtime?: Runtime,
  production = false,
) {
  const api = Fastify({
    logger,
    bodyLimit: 32 * 1024,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    trustProxy: production ? '127.0.0.1' : false,
    requestTimeout: 10_000,
  });

  const respond = (status: number, requestId: string) => ({
    code:
      status === 404
        ? 'NOT_FOUND'
        : status === 429
          ? 'RATE_LIMITED'
          : status < 500
            ? 'BAD_REQUEST'
            : 'INTERNAL_ERROR',
    requestId,
  });
  api.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    if (
      production &&
      request.headers['sec-fetch-site'] === 'cross-site' &&
      request.method !== 'GET' &&
      request.method !== 'HEAD'
    ) {
      return reply.code(403).send(respond(403, request.id));
    }
  });

  api.setErrorHandler((error, request, reply) => {
    const suppliedStatus =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode
        : undefined;
    const status =
      typeof suppliedStatus === 'number' &&
      suppliedStatus >= 400 &&
      suppliedStatus < 500
        ? suppliedStatus
        : 500;
    if (status === 500)
      request.log.error({ requestId: request.id }, 'Request failed');
    return reply.code(status).send(respond(status, request.id));
  });

  api.setNotFoundHandler((request, reply) =>
    reply.code(404).send(respond(404, request.id)),
  );

  await api.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
    skipOnError: false,
  });
  await api.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'DineFlow QR', version: release.version },
    },
  });

  api.get(
    '/health/live',
    {
      schema: {
        operationId: 'liveness',
        description: 'Reports that the API process can answer HTTP requests.',
        response: {
          200: z.toJSONSchema(healthResponseSchema),
          429: z.toJSONSchema(apiErrorSchema),
        },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  api.get(
    '/health/ready',
    { schema: { hide: true } },
    async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      try {
        if (!runtime?.readiness || !runtime.releaseStorage)
          throw new Error('Release storage unavailable');
        await runtime.readiness();
        return { status: 'ready', version: release.version };
      } catch {
        return reply
          .code(503)
          .send({ status: 'unavailable', version: release.version });
      }
    },
  );

  api.get('/openapi.json', { schema: { hide: true } }, async () =>
    api.swagger(),
  );

  await registerPhase1(api, runtime);

  return api;
}
