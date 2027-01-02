import { generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../apps/cloud-api/src/app.ts';
import { edgeHandler } from '../../apps/cloud-api/src/cloud/edge.ts';
import { realtimeIssuer } from '../../apps/cloud-api/src/cloud/realtime.ts';
import { jpegOptimizer } from '../../apps/cloud-api/src/cloud/media.ts';

describe('serverless application adapter', () => {
  it('gates Fastify behind the trusted gateway and passes through API responses', async () => {
    const app = await buildApp(false, undefined, true);
    try {
      const key = randomBytes(32).toString('base64url');
      const revision = 'a'.repeat(40);
      const handle = edgeHandler(async () => app, key, revision);
      const root = 'https://provider.example.test/functions/v1/dineflow';
      const headers = {
        'x-dineflow-gateway': key,
        'x-dineflow-client-ip': '2001:db8::4',
      };
      const unauthenticated = await handle(
        new Request(root + '/v1/capabilities'),
      );
      expect(unauthenticated.status).toBe(404);
      expect(unauthenticated.headers.has('x-dineflow-release')).toBe(false);
      expect(
        (await handle(new Request(root + '/openapi.json', { headers }))).status,
      ).toBe(404);
      const response = await handle(
        new Request(root + '/v1/capabilities', { headers }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-dineflow-release')).toBe(revision);
      expect((await response.json()).capabilities.smartDukaanMenuWrites).toBe(
        'unsupported',
      );
      const unready = await handle(
        new Request(root + '/health/ready', { headers }),
      );
      expect(unready.headers.get('x-dineflow-release')).toBe(revision);
      expect(unready.status).toBe(503);

      const oversized = await handle(
        new Request(root + '/v1/auth/login', {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: 'x'.repeat(32769),
        }),
      );
      expect(oversized.status).toBe(413);
      const crossSite = await handle(
        new Request(root + '/v1/auth/login', {
          method: 'POST',
          headers: {
            ...headers,
            'sec-fetch-site': 'cross-site',
            'content-type': 'application/json',
          },
          body: '{}',
        }),
      );
      expect(crossSite.status).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('bounds grant expiry by the authorized staff session', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const issue = realtimeIssuer(
      'abcdefghijklmnopqrst',
      'sb_publishable_synthetic-fixture',
      privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      'synthetic-key-id',
    );
    const branchId = '10000000-0000-4000-8000-000000000001';
    const restaurantId = '10000000-0000-4000-8000-000000000002';
    const expiresAt = new Date(Date.now() + 60_000);
    const grant = issue(
      { branchId, restaurantId },
      {
        id: '10000000-0000-4000-8000-000000000003',
        kind: 'staff',
        mfa: false,
        issuedAt: new Date(),
        expiresAt,
      },
    );
    const [header, claims, signature] = grant.accessToken.split('.');
    expect(
      verify(
        'sha256',
        Buffer.from(header + '.' + claims),
        {
          key: publicKey,
          dsaEncoding: 'ieee-p1363',
        },
        Buffer.from(signature ?? '', 'base64url'),
      ),
    ).toBe(true);
    expect(
      JSON.parse(Buffer.from(claims ?? '', 'base64url').toString()),
    ).toMatchObject({
      exp: Math.floor(expiresAt.getTime() / 1000),
      role: 'authenticated',
      dineflow_operations:
        'dineflow:operations:' + restaurantId + ':' + branchId,
    });
  });

  it('normalizes real JPEG and rejects malformed data with valid image markers', async () => {
    const requireApi = createRequire(
      new URL('../../apps/cloud-api/package.json', import.meta.url),
    );
    const sharp = requireApi('sharp') as (options: {
      create: {
        width: number;
        height: number;
        channels: number;
        background: string;
      };
    }) => { jpeg: () => { toBuffer: () => Promise<Buffer> } };
    const data = await sharp({
      create: { width: 50, height: 20, channels: 3, background: 'orange' },
    })
      .jpeg()
      .toBuffer();
    await expect(jpegOptimizer(data)).resolves.toMatchObject({
      info: { width: 50, height: 20 },
    });
    const corrupt = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
    ]);
    await expect(jpegOptimizer(corrupt)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(jpegOptimizer(Buffer.alloc(1_048_577))).rejects.toMatchObject({
      statusCode: 413,
    });
  });
});
