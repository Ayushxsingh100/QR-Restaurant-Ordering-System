import { createHash, randomBytes } from 'node:crypto';
import { opaqueQrTokenSchema } from '@dineflow/contracts';

export function digestQrToken(value: string): string {
  return createHash('sha256')
    .update(opaqueQrTokenSchema.parse(value), 'ascii')
    .digest('hex');
}

export function createQrToken(): { token: string; digest: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, digest: digestQrToken(token) };
}
