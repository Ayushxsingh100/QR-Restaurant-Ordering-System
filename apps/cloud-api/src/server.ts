import { readApiConfig } from '@dineflow/configuration';
import { buildApp } from './app.ts';
import { phase1Connection } from './phase1/connection.ts';
import { registerTechnicalAlerts } from './phase1/technical-alerts.ts';
import { registerBrowserPush } from './phase1/browser-push.ts';

async function start() {
  const config = readApiConfig(process.env);
  const phase1 = await phase1Connection();
  try {
    const api = await buildApp(
      {
        level: config.DINEFLOW_LOG_LEVEL,
        redact: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
        ],
      },
      phase1?.runtime,
      config.DINEFLOW_DEPLOYMENT === 'production',
    );
    if (phase1) {
      registerTechnicalAlerts(
        api,
        phase1.runtime,
        process.env,
        phase1.poolUnderPressure,
      );
      registerBrowserPush(api, phase1.runtime, process.env);
      api.addHook('onClose', () => phase1.close());
    }

    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        void api.close().catch(() => {
          api.log.error('Graceful shutdown failed');
          process.exitCode = 1;
        });
      });
    }

    await api.listen({
      port: config.DINEFLOW_PORT,
      host: config.DINEFLOW_HOST,
    });
  } catch (error) {
    await phase1?.close();
    throw error;
  }
}

void start().catch(() => {
  process.stderr.write(
    'DineFlow API failed to start. Check the environment and listen address.\n',
  );
  process.exitCode = 1;
});
