import { z } from 'zod';

const apiConfig = z.object({
  DINEFLOW_HOST: z.string().min(1).default('127.0.0.1'),
  DINEFLOW_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DINEFLOW_LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DINEFLOW_DEPLOYMENT: z
    .enum(['development', 'production'])
    .default('development'),
});

export type ApiConfig = z.infer<typeof apiConfig>;

export function readApiConfig(
  env: Record<string, string | undefined>,
): ApiConfig {
  const config = apiConfig.parse(env);
  if (
    env.NODE_ENV === 'production' &&
    config.DINEFLOW_DEPLOYMENT !== 'production'
  )
    throw new Error('Production mode must be explicit');
  if (config.DINEFLOW_DEPLOYMENT === 'production') {
    if (
      config.DINEFLOW_HOST !== '127.0.0.1' ||
      ['debug', 'trace', 'silent'].includes(config.DINEFLOW_LOG_LEVEL)
    )
      throw new Error('Production requires a loopback API and bounded logging');
    if (
      !env.DINEFLOW_DATABASE_URL ||
      !env.DINEFLOW_LOOKUP_DATABASE_URL ||
      !env.DINEFLOW_MEDIA_DIR ||
      !env.DINEFLOW_SECRET_KEY
    )
      throw new Error('Production database and media settings are required');
    const publicUrl = URL.parse(env.DINEFLOW_PUBLIC_BASE_URL ?? '');
    if (
      !publicUrl ||
      publicUrl.protocol !== 'https:' ||
      publicUrl.pathname !== '/' ||
      ['localhost', '127.0.0.1', '[::1]'].includes(publicUrl.hostname)
    )
      throw new Error('Production requires a stable HTTPS customer root');
  }
  return config;
}
