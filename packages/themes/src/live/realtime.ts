import type { RealtimeClient } from '@supabase/realtime-js';
import { api } from './api.ts';
import type { Scope } from './api.ts';

type Listener = (connected: boolean) => void;
type Channel = { subscribe: (listener: Listener) => () => void };
const channels = new Map<string, Channel>();
export const cloudExecution =
  (
    import.meta as ImportMeta & {
      env?: Record<string, string>;
    }
  ).env?.VITE_DINEFLOW_CLOUD === '1';

export function subscribeOperations(
  token: string,
  scope: Scope,
  listener: Listener,
) {
  const key = [token, scope.restaurantId, scope.branchId].join(':');
  let channel = channels.get(key);
  if (!channel) {
    channel = createChannel(token, scope, () => channels.delete(key));
    channels.set(key, channel);
  }
  return channel.subscribe(listener);
}

function createChannel(
  token: string,
  scope: Scope,
  dispose: () => void,
): Channel {
  const listeners = new Set<Listener>();
  const controller = new AbortController();
  const eventIds = new Set<string>();
  let socket: RealtimeClient | undefined;
  let timer: number | undefined;
  let linger: number | undefined;
  let connected = false;
  let failures = 0;

  function notify(ready: boolean, invalidate = false) {
    if (connected === ready && !invalidate) return;
    connected = ready;
    for (const subscriber of listeners) subscriber(ready);
  }

  function stopSocket() {
    const current = socket;
    socket = undefined;
    current?.disconnect();
    notify(false);
  }

  async function connect() {
    if (controller.signal.aborted) return;
    if (!navigator.onLine) {
      schedule(connect, 30_000);
      return;
    }
    try {
      const [grant, sdk] = await Promise.all([
        api('operationsRealtime', {
          token,
          params: scope,
          signal: controller.signal,
        }),
        import('@supabase/realtime-js'),
      ]);
      if (controller.signal.aborted) return;
      const client = new sdk.RealtimeClient(
        'wss://' + grant.project + '.supabase.co/realtime/v1',
        {
          params: { apikey: grant.publicKey },
          reconnectAfterMs: (tries) =>
            Math.min(45_000, 1000 * 2 ** Math.min(tries, 5)) +
            Math.random() * 1000,
          heartbeatCallback: (status) => {
            if (
              socket === client &&
              ['timeout', 'error', 'disconnected'].includes(status)
            )
              notify(false);
          },
        },
      );
      socket = client;
      await client.setAuth(grant.accessToken);
      if (controller.signal.aborted) return;
      client
        .channel(grant.topic, { config: { private: true } })
        .on('broadcast', { event: 'invalidate' }, ({ payload }) => {
          if (socket !== client || !connected) return;
          const id: unknown = payload?.id;
          if (
            typeof id !== 'string' ||
            !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
            eventIds.has(id)
          )
            return;
          eventIds.add(id);
          if (eventIds.size > 128) {
            const oldest = eventIds.values().next().value;
            if (oldest !== undefined) eventIds.delete(oldest);
          }
          notify(true, true);
        })
        .subscribe((status) => {
          if (socket !== client) return;
          if (status === 'SUBSCRIBED') failures = 0;
          notify(status === 'SUBSCRIBED');
        });
      renew(client, Date.parse(grant.expiresAt));
    } catch (error) {
      stopSocket();
      const code =
        typeof error === 'object' && error && 'code' in error
          ? error.code
          : undefined;
      if (
        code === 'NOT_FOUND' ||
        code === 'FORBIDDEN' ||
        code === 'AUTHENTICATION_REQUIRED'
      )
        return;
      failures += 1;
      schedule(
        connect,
        Math.min(120_000, 5000 * 2 ** Math.min(failures, 5)) +
          Math.random() * 1000,
      );
    }
  }

  function schedule(run: () => void, delay: number) {
    if (!controller.signal.aborted) timer = window.setTimeout(run, delay);
  }

  function renew(client: RealtimeClient, expiresAt: number) {
    schedule(
      async () => {
        try {
          const grant = await api('operationsRealtime', {
            token,
            params: scope,
            signal: controller.signal,
          });
          if (socket !== client || controller.signal.aborted) return;
          await client.setAuth(grant.accessToken);
          renew(client, Date.parse(grant.expiresAt));
        } catch {
          stopSocket();
          schedule(connect, 30_000);
        }
      },
      Math.max(1000, expiresAt - Date.now() - 45_000),
    );
  }

  void connect();
  return {
    subscribe(listener) {
      window.clearTimeout(linger);
      listeners.add(listener);
      if (connected) listener(true);
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        linger = window.setTimeout(() => {
          controller.abort();
          window.clearTimeout(timer);
          stopSocket();
          dispose();
        }, 0);
      };
    },
  };
}
