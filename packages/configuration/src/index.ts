import { z } from 'zod';

const apiConfig = z.object({
  DINEFLOW_HOST: z.string().min(1).default('127.0.0.1'),
  DINEFLOW_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DINEFLOW_LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
});

export type ApiConfig = z.infer<typeof apiConfig>;

export function readApiConfig(
  env: Record<string, string | undefined>,
): ApiConfig {
  return apiConfig.parse(env);
}
