import { z } from 'zod';

export * from './phase1.ts';
export * from './ordering.ts';
export * from './business.ts';
export * from './automation.ts';
export { phase1Fixtures } from './phase1-fixtures.ts';

export const scopeSchema = z.strictObject({
  restaurantId: z.uuid(),
  branchId: z.uuid(),
});

export type Scope = z.infer<typeof scopeSchema>;

export const opaqueQrTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const idempotencyKeySchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[a-zA-Z0-9._-]+$/);

export const healthResponseSchema = z.strictObject({ status: z.literal('ok') });
export const apiErrorSchema = z.strictObject({
  code: z.enum(['BAD_REQUEST', 'NOT_FOUND', 'RATE_LIMITED', 'INTERNAL_ERROR']),
  requestId: z.string(),
});
