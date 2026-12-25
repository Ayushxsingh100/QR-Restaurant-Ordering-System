import { readApiConfig } from '@dineflow/configuration';
import { buildApp } from './app.ts';

async function start() {
  const config = readApiConfig(process.env);
  const api = await buildApp({
    level: config.DINEFLOW_LOG_LEVEL,
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
    ],
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void api.close().catch(() => {
        api.log.error('Graceful shutdown failed');
        process.exitCode = 1;
      });
    });
  }

  await api.listen({ port: config.DINEFLOW_PORT, host: config.DINEFLOW_HOST });
}

void start().catch(() => {
  process.stderr.write(
    'DineFlow API failed to start. Check the environment and listen address.\n',
  );
  process.exitCode = 1;
});
