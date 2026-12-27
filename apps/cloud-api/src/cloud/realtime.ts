import { createPrivateKey, sign } from 'node:crypto';
import { fail } from '../phase1/runtime.ts';
import type { Runtime } from '../phase1/runtime.ts';

export function realtimeIssuer(
  project: string,
  publicKey: string,
  privateKey: string,
  keyId: string,
): NonNullable<Runtime['operationsRealtime']> {
  if (
    !/^sb_publishable_[\w-]{16,}$/.test(publicKey) ||
    !/^[A-Za-z0-9_-]{8,128}$/.test(keyId)
  )
    throw new Error(
      'Configure the Supabase public key and a private Realtime JWT signing key',
    );
  const signingKey = createPrivateKey(privateKey);
  if (
    signingKey.asymmetricKeyType !== 'ec' ||
    signingKey.export({ format: 'jwk' }).crv !== 'P-256'
  )
    throw new Error('The Realtime signer must use a P-256 private key');
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');

  return (scope, actor) => {
    const now = Math.floor(Date.now() / 1000);
    const exp = Math.min(
      now + 300,
      Math.floor(new Date(actor.expiresAt).getTime() / 1000),
    );
    if (exp - now < 30)
      fail(
        409,
        'CAPABILITY_UNAVAILABLE',
        'Live updates require a new staff session',
      );
    const topic =
      'dineflow:operations:' + scope.restaurantId + ':' + scope.branchId;
    const unsigned =
      encode({ alg: 'ES256', typ: 'JWT', kid: keyId }) +
      '.' +
      encode({
        role: 'authenticated',
        aud: 'authenticated',
        sub: actor.id,
        iss: 'https://' + project + '.supabase.co/auth/v1',
        iat: now,
        exp,
        dineflow_operations: topic,
      });
    const signature = sign('sha256', Buffer.from(unsigned), {
      key: signingKey,
      dsaEncoding: 'ieee-p1363',
    }).toString('base64url');
    return {
      project,
      publicKey,
      topic,
      accessToken: unsigned + '.' + signature,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  };
}
