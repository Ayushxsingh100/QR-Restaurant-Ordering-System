import type { FastifyInstance } from 'fastify';
import type { technicalAlertKind } from '@dineflow/contracts';
import type { z } from 'zod';
import { one, setFlag } from './runtime.ts';
import type { Runtime, Sql } from './runtime.ts';

type Kind = z.output<typeof technicalAlertKind>;
const messages: Record<Kind, string> = {
  application_errors: 'Repeated server errors',
  database_health: 'Database connectivity warning',
  database_capacity: 'API database connection pool pressure',
  integration_failure: 'Provider delivery requires review',
  sync_failure: 'Repeated provider synchronization failures',
};

export function telegramSettings(env: NodeJS.ProcessEnv) {
  const token = env.DINEFLOW_TELEGRAM_BOT_TOKEN;
  const chat = env.DINEFLOW_TELEGRAM_CHAT_ID;
  if (
    env.DINEFLOW_TELEGRAM_ENABLED !== 'yes' ||
    !token ||
    !chat ||
    !/^\d{5,20}:[A-Za-z0-9_-]{25,100}$/.test(token) ||
    !/^-?\d{3,20}$/.test(chat)
  )
    return undefined;
  return { token, chat };
}
type Telegram = NonNullable<ReturnType<typeof telegramSettings>>;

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

export async function sendTelegram(
  config: Telegram,
  kind: Kind,
  transport = fetch,
) {
  try {
    const result = await transport(
      'https://api.telegram.org/bot' + config.token + '/sendMessage',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.chat,
          text: 'DineFlow QR — ' + messages[kind],
          allow_paid_broadcast: false,
        }),
      },
    );
    const body: unknown = await result.json();
    return (
      result.ok &&
      typeof body === 'object' &&
      body !== null &&
      'ok' in body &&
      body.ok === true
    );
  } catch {
    return false;
  }
}

export function registerTechnicalAlerts(
  app: FastifyInstance,
  runtime: Runtime,
  env: NodeJS.ProcessEnv,
  capacity: () => boolean,
) {
  if (!runtime.automation) return;
  const telegram = telegramSettings(env);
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
      if (telegram) {
        const claimed = await runtime.run(async (db) => {
          await setFlag(db, 'technical_worker', 'yes');
          return one<{ kind: Kind }>(
            db,
            `
            WITH due AS (
              SELECT kind FROM dineflow.technical_alerts
              WHERE (delivered_at IS NULL OR delivered_at<last_seen_at)
                AND (last_claim_at IS NULL OR last_claim_at<now()-interval '30 minutes')
              ORDER BY last_seen_at,kind LIMIT 1 FOR UPDATE SKIP LOCKED
            ) UPDATE dineflow.technical_alerts a SET last_claim_at=now() FROM due WHERE a.kind=due.kind
            RETURNING a.kind`,
          );
        });
        if (claimed && (await sendTelegram(telegram, claimed.kind)))
          await runtime.run(async (db) => {
            await setFlag(db, 'technical_worker', 'yes');
            await db.query(
              'UPDATE dineflow.technical_alerts SET delivered_at=now() WHERE kind=$1',
              [claimed.kind],
            );
          });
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
