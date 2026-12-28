import type { FastifyInstance } from 'fastify';
import type { technicalAlertKind } from '@dineflow/contracts';
import type { z } from 'zod';
import { setFlag } from './runtime.ts';
import type { Runtime, Sql } from './runtime.ts';

type Kind = z.output<typeof technicalAlertKind>;
export async function recordTechnicalAlert(db: Sql, kind: Kind, count = 1) {
  await setFlag(db, 'technical_worker', 'yes');
  await db.query(
    `
    INSERT INTO dineflow.technical_alerts(kind,count) VALUES($1,$2)
    ON CONFLICT(kind) DO UPDATE SET last_seen_at=now(),count=least(2147483647,technical_alerts.count::bigint+$2::int)::int
  `,
    [kind, count],
  );
  await setFlag(db, 'technical_worker', '');
}

export function registerTechnicalAlerts(
  app: FastifyInstance,
  runtime: Runtime,
  capacity: () => boolean,
) {
  if (!runtime.automation) return;
  const pending = new Map<Kind, number>();
  let busy = false;
  let errors = 0;
  async function flush() {
    if (busy) return;
    busy = true;
    try {
      const measured = await runtime.capacity?.().catch(() => undefined);
      if (
        capacity() ||
        Math.max(
          measured?.database.percent ?? 0,
          measured?.storage.percent ?? 0,
        ) >= 70
      )
        pending.set(
          'database_capacity',
          (pending.get('database_capacity') ?? 0) + 1,
        );
      await runtime.run(async (db) => {
        await setFlag(db, 'technical_worker', 'yes');
        await db.query(`DELETE FROM dineflow.notification_reads WHERE ctid IN (
          SELECT ctid FROM dineflow.notification_reads WHERE expires_at<=now() LIMIT 500
        )`);
      });
      for (const [kind, count] of pending) {
        await runtime.run((db) => recordTechnicalAlert(db, kind, count));
        pending.delete(kind);
      }
    } catch {
      pending.set(
        'database_health',
        Math.min(1000, (pending.get('database_health') ?? 0) + 1),
      );
    } finally {
      busy = false;
    }
  }
  app.addHook('onResponse', async (_request, reply) => {
    if (reply.statusCode >= 500) errors++;
  });
  const timer = setInterval(() => {
    if (errors >= 3)
      pending.set(
        'application_errors',
        Math.min(1000, (pending.get('application_errors') ?? 0) + errors),
      );
    errors = 0;
    void flush();
  }, 120000);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
}
