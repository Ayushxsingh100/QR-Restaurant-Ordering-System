import { mkdirSync, writeFileSync } from 'node:fs';
import {
  contractVersion,
  founderPasskeyOperations,
  phase1Endpoints,
  phaseErrorSchema,
  phase1Implemented,
  phase1JsonSchema as schema,
} from '../packages/contracts/src/phase1.ts';
import { phase1Fixtures } from '../packages/contracts/src/phase1-fixtures.ts';
import { orderingEndpoints } from '../packages/contracts/src/ordering.ts';
import { businessEndpoints } from '../packages/contracts/src/business.ts';
import { automationEndpoints } from '../packages/contracts/src/automation.ts';

const authorization = {
  public:
    'No bearer session. Credential, challenge, QR and signed media routes validate the specific proof supplied.',
  staff: 'Active staff session or verified founder session.',
  founder: 'Founder bearer session established with MFA.',
  owner: 'Active restaurant owner membership in the verified branch.',
  management: 'Active owner or manager membership in the requested branch.',
  service:
    'Active owner, manager, waiter or kitchen membership in the requested branch. Operation-specific role checks apply.',
  guest: 'Active guest credential bound to an unexpired, open dining session.',
};

const paths = {};
for (const [operationId, endpoint] of Object.entries(phase1Endpoints)) {
  const params = [...endpoint.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  }));
  if (endpoint.access === 'owner' && !endpoint.path.includes('{branchId}')) {
    params.push({
      name: 'X-DineFlow-Branch',
      in: 'header',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    });
  }
  if (
    operationId === 'onboard' ||
    operationId === 'orderSubmission' ||
    operationId === 'kitchenTicketProcessing' ||
    operationId === 'orderAction'
  ) {
    params.push({
      name: 'Idempotency-Key',
      in: 'header',
      required: operationId === 'onboard' || operationId === 'orderSubmission',
      schema: {
        type: 'string',
        minLength: 16,
        maxLength: 128,
        pattern: '^[A-Za-z0-9._-]+$',
      },
    });
  }
  if (
    [
      'guestOrders',
      'orderSubmission',
      'staffOrders',
      'orderAction',
      'kitchenTicketProcessing',
      'kitchenUndo',
      'businessSummary',
      'businessAnalytics',
    ].includes(operationId)
  ) {
    params.push({
      name: 'X-DineFlow-Media',
      in: 'header',
      required: false,
      description:
        'Send 1 to add signed, five-minute dish photo URLs (imageUrl) to order lines or ranked dishes.',
      schema: { type: 'string', enum: ['1'] },
    });
  }
  if (endpoint.query) {
    const query = schema(endpoint.query);
    for (const [name, property] of Object.entries(query.properties ?? {})) {
      params.push({
        name,
        in: 'query',
        required: query.required?.includes(name) ?? false,
        schema: property,
      });
    }
  }
  const content =
    operationId === 'publicMedia'
      ? {
          'image/webp': { schema: { type: 'string', format: 'binary' } },
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
        }
      : {
          'application/json': {
            schema: schema(endpoint.response),
            ...(phase1Fixtures[operationId] && {
              example: phase1Fixtures[operationId],
            }),
          },
        };
  const responses = {
    [endpoint.code ?? 200]: { description: 'Success', content },
    default: {
      description: 'Sanitized error',
      content: { 'application/json': { schema: schema(phaseErrorSchema) } },
    },
  };
  paths[endpoint.path] ??= {};
  paths[endpoint.path][endpoint.method.toLowerCase()] = {
    operationId,
    description:
      operationId === 'staffWorkspaces'
        ? 'Active restaurant staff session. Returns locations for the authenticated identity.'
        : authorization[endpoint.access],
    'x-dineflow-access': endpoint.access,
    'x-implementation-status':
      operationId === 'staffWorkspaces'
        ? 'requires-workspace-discovery-migration'
        : operationId === 'operationsRealtime'
          ? 'requires-cloud-realtime-configuration'
          : founderPasskeyOperations.includes(operationId)
            ? 'requires-founder-passkey-migration-and-https'
            : phase1Implemented.includes(operationId)
              ? 'implemented'
              : Object.hasOwn(orderingEndpoints, operationId)
                ? 'requires-ordering-migration'
                : Object.hasOwn(businessEndpoints, operationId)
                  ? 'requires-business-migration'
                  : Object.hasOwn(automationEndpoints, operationId)
                    ? 'requires-automation-migration'
                    : 'planned',
    security: endpoint.access === 'public' ? [] : [{ opaqueBearer: [] }],
    ...(params.length ? { parameters: params } : {}),
    ...(endpoint.body
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: schema(endpoint.body) } },
          },
        }
      : {}),
    responses,
  };
}
mkdirSync('docs/phase-1', { recursive: true });
writeFileSync(
  'docs/phase-1/openapi.v1.json',
  JSON.stringify(
    {
      openapi: '3.1.0',
      info: {
        title: 'DineFlow QR frontend contract',
        version: contractVersion,
        description:
          'Local Phase 1 contract. Check the capabilities response before enabling features. Examples are synthetic.',
      },
      paths,
      components: {
        securitySchemes: {
          opaqueBearer: {
            type: 'http',
            scheme: 'bearer',
            description:
              'Short-lived opaque staff or guest credential. Use only over HTTPS outside loopback.',
          },
        },
      },
    },
    null,
    2,
  ) + '\n',
);
