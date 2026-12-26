import { PhaseError } from './runtime.ts';
import type { ErrorCode } from '@dineflow/contracts';

const messages = {
  400: ['INVALID_INPUT', 'Request fields failed validation'],
  401: ['AUTHENTICATION_REQUIRED', 'Authentication is required'],
  403: ['FORBIDDEN', 'The operation is forbidden'],
  404: ['NOT_FOUND', 'Resource unavailable'],
  409: ['CONFLICT', 'The request conflicts with current state'],
  413: ['TOO_LARGE', 'The request exceeds the allowed size'],
  429: ['RATE_LIMITED', 'Too many requests. Retry shortly'],
  503: ['UNAVAILABLE', 'The service is temporarily unavailable'],
  500: ['INTERNAL_ERROR', 'The request could not be completed'],
} as const satisfies Record<number, readonly [ErrorCode, string]>;

export function routeStatus(error: unknown): keyof typeof messages {
  if (error instanceof PhaseError && error.statusCode in messages)
    return error.statusCode as keyof typeof messages;
  if (typeof error !== 'object' || error === null) return 500;
  if ('code' in error) {
    if (
      error.code === '23505' ||
      error.code === '40001' ||
      error.code === '40P01'
    )
      return 409;
    if (
      error.code === '23503' ||
      error.code === '23514' ||
      error.code === '22P02'
    )
      return 400;
    if (
      error.code === '55P03' ||
      error.code === '57014' ||
      error.code === 'ECONNREFUSED'
    )
      return 503;
  }
  const status = 'statusCode' in error ? error.statusCode : undefined;
  if (status === 413 || status === 429) return status;
  if (typeof status === 'number' && status >= 400 && status < 500) return 400;
  return 500;
}

export function phaseErrorResponse(
  error: unknown,
  status: keyof typeof messages,
  requestId: string,
) {
  const [fallbackCode, fallbackMessage] = messages[status];
  if (error instanceof PhaseError && status < 500)
    return { code: error.code, message: error.message, requestId };
  return { code: fallbackCode, message: fallbackMessage, requestId };
}
