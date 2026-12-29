import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  contractVersion,
  businessEndpoints,
  automationEndpoints,
  id,
  founderPasskeyOperations,
  orderingEndpoints,
  phase1Endpoints,
  phase1Implemented,
} from '@dineflow/contracts';
import type { Phase1Operation } from '@dineflow/contracts';
import openapi from '../../../../docs/phase-1/openapi.v1.json' with { type: 'json' };
import { authHandlers } from './auth.ts';
import { passkeyHandlers } from './passkeys.ts';
import { diningHandlers } from './dining.ts';
import { mediaScope, mediaType, readMedia, upload } from './media.ts';
import { withPhotos } from './photos.ts';
import { menuHandlers } from './menu.ts';
import { organizationHandlers } from './organization.ts';
import { phaseErrorResponse, routeStatus } from './route-errors.ts';
import { PhaseError, fail, setScope } from './runtime.ts';
import type { Runtime } from './runtime.ts';
import type { Context, Handlers } from './request.ts';
import { authorized, parameter, scopeOf } from './request.ts';
import { themeHandlers } from './themes.ts';
import { orderingHandlers } from './ordering.ts';
import { businessHandlers } from './business.ts';
import { automationHandlers } from './automation.ts';
import { notificationWorker } from './browser-push.ts';

type RoutedOperation = Exclude<Phase1Operation, 'capabilities' | 'publicMedia'>;
const handlers: Handlers<RoutedOperation> = {
  ...authHandlers,
  ...passkeyHandlers,
  ...diningHandlers,
  ...menuHandlers,
  ...organizationHandlers,
  ...themeHandlers,
  ...orderingHandlers,
  ...businessHandlers,
  ...automationHandlers,
  uploadMedia: upload,
  operationsRealtime(ctx) {
    return authorized(ctx, async (access) => {
      const issue = ctx.runtime.operationsRealtime;
      if (!issue)
        fail(404, 'NOT_FOUND', 'Live operations updates are unavailable');
      return issue(scopeOf(access), access.actor);
    });
  },
};

function singleHeader(request: FastifyRequest, name: string) {
  const value = request.headers[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value))
    fail(400, 'INVALID_INPUT', 'Repeated request header');
  return undefined;
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const value = schema.safeParse(input);
  if (!value.success)
    fail(400, 'INVALID_INPUT', 'Request fields failed validation');
  return value.data;
}

function rate(key: Phase1Operation) {
  if (founderPasskeyOperations.some((operation) => operation === key))
    return 12;
  if (
    key === 'orderSubmission' ||
    key === 'requestService' ||
    key === 'submitFeedback'
  )
    return 30;
  if (
    key === 'joinDining' ||
    key === 'login' ||
    key === 'recover' ||
    key === 'acceptInvite' ||
    key === 'enrollMfa' ||
    key === 'verifyMfa'
  )
    return 12;
  if (key === 'publicMenu') return 45;
  // One menu view loads every dish photo, and a venue shares one address.
  if (key === 'publicMedia') return 600;
  if (key === 'uploadMedia') return 10;
  return 120;
}

export async function registerPhase1(
  parent: FastifyInstance,
  runtime?: Runtime,
) {
  await parent.register(async (api) => {
    api.addHook('onRequest', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Referrer-Policy', 'no-referrer');
    });
    api.setErrorHandler((error, request, reply) => {
      const status = routeStatus(error);
      if (status >= 500)
        request.log.error(
          { requestId: request.id, status },
          'Phase 1 request failed',
        );
      if (status === 429 && !reply.hasHeader('retry-after'))
        reply.header('Retry-After', '60');
      reply.code(status).send(phaseErrorResponse(error, status, request.id));
    });
    api.get(
      '/v1/openapi.json',
      { schema: { hide: true } },
      async () => openapi,
    );
    api.get(
      '/v1/notification-worker.js',
      { schema: { hide: true } },
      async (_request, reply) => {
        if (!runtime?.automation)
          fail(404, 'NOT_FOUND', 'Notification worker is unavailable');
        return reply
          .type('application/javascript; charset=utf-8')
          .send(notificationWorker);
      },
    );
    api.get('/v1/capabilities', { schema: { hide: true } }, async () => ({
      contractVersion,
      release: runtime ? 'ready' : 'checkpoint',
      capabilities: {
        ...Object.fromEntries(
          Object.keys(phase1Endpoints).map((key) => [
            key,
            key === 'capabilities' ||
            (runtime &&
              ((key === 'staffWorkspaces' && runtime.workspaceDiscovery) ||
                (key === 'operationsRealtime' && runtime.operationsRealtime) ||
                (runtime.founderPasskeys &&
                  founderPasskeyOperations.some(
                    (operation) => operation === key,
                  )) ||
                phase1Implemented.includes(key as Phase1Operation) ||
                (runtime.ordering &&
                  Object.hasOwn(orderingEndpoints, key) &&
                  (key !== 'kitchenUndo' || runtime.releaseStorage)) ||
                (runtime.business && Object.hasOwn(businessEndpoints, key)) ||
                (runtime.automation &&
                  Object.hasOwn(automationEndpoints, key))))
              ? 'implemented'
              : 'planned',
          ]),
        ),
        digitalMenu: 'unsupported',
        smartDukaanMenuWrites: 'unsupported',
        smartDukaanKitchenProcessing: 'unsupported',
        financialBilling: 'unsupported',
        kitchenOperationReplay: runtime?.releaseStorage
          ? 'implemented'
          : 'planned',
      },
    }));

    function register<K extends Exclude<Phase1Operation, 'capabilities'>>(
      key: K,
    ) {
      const endpoint = phase1Endpoints[key];
      api.route({
        method: endpoint.method,
        url: endpoint.path.replace(/\{(\w+)\}/g, ':$1'),
        schema: { hide: true },
        config: { rateLimit: { max: rate(key), timeWindow: '1 minute' } },
        ...(key === 'uploadMedia' ? { bodyLimit: 2_850_000 } : {}),
        handler: async (request, reply) => {
          if (!runtime)
            fail(503, 'UNAVAILABLE', 'Phase 1 storage is not configured');
          if (Object.hasOwn(orderingEndpoints, key) && !runtime.ordering)
            fail(
              409,
              'CAPABILITY_UNAVAILABLE',
              'Phase 2 storage is not enabled',
            );
          if (Object.hasOwn(businessEndpoints, key) && !runtime.business)
            fail(
              409,
              'CAPABILITY_UNAVAILABLE',
              'Business management storage is not enabled',
            );
          if (Object.hasOwn(automationEndpoints, key) && !runtime.automation)
            fail(
              409,
              'CAPABILITY_UNAVAILABLE',
              'Automation storage is not enabled',
            );
          if (runtime.enforceCapacity && key === 'onboard') {
            const measured = await runtime.capacity?.().catch(() => undefined);
            if (
              !measured ||
              Math.max(
                measured.database.percent ?? 0,
                measured.storage.percent,
              ) >= 85
            )
              fail(
                503,
                'UNAVAILABLE',
                'New onboarding is paused while infrastructure capacity is reviewed',
              );
          }
          const params = parse(z.record(z.string(), id), request.params ?? {});
          const body =
            'body' in endpoint ? parse(endpoint.body, request.body) : undefined;
          const query =
            'query' in endpoint
              ? parse(endpoint.query, request.query)
              : undefined;
          const branch = singleHeader(request, 'x-dineflow-branch');
          const context = {
            runtime,
            params,
            body,
            query,
            access: endpoint.access,
            authorization: singleHeader(request, 'authorization'),
            branchHeader: branch === undefined ? undefined : parse(id, branch),
            idempotencyKey: singleHeader(request, 'idempotency-key'),
          };

          if (key === 'publicMedia') {
            const mediaId = parameter(context, 'mediaId');
            const { ticket } = parse(phase1Endpoints.publicMedia.query, query);
            const scope = mediaScope(runtime, mediaId, ticket);
            const data = await runtime.run(async (db) => {
              await setScope(db, scope);
              return readMedia(runtime, db, mediaId);
            });
            // The URL carries a five-minute grant, so it may be reused until then.
            return reply
              .header('Cache-Control', 'private, max-age=300')
              .type(mediaType(data))
              .send(Buffer.from(data));
          }

          const handler = handlers[key as RoutedOperation] as unknown as (
            input: Context<K>,
          ) => Promise<unknown>;
          const result =
            singleHeader(request, 'x-dineflow-media') === '1'
              ? await withPhotos(runtime, () => handler(context as Context<K>))
              : await handler(context as Context<K>);
          const response = endpoint.response.safeParse(result);
          if (!response.success)
            throw new PhaseError(
              500,
              'INTERNAL_ERROR',
              'Response contract validation failed',
            );
          return reply
            .code('code' in endpoint ? endpoint.code : 200)
            .send(response.data);
        },
      });
    }

    for (const key of Object.keys(phase1Endpoints) as Phase1Operation[]) {
      if (key !== 'capabilities') register(key);
    }
  });
}
