import { useEffect, useState } from 'react';
import { cloudExecution, subscribeOperations } from './realtime.ts';
import type { Scope } from './api.ts';

export function usePolling<T>(
  read: (signal: AbortSignal) => Promise<T>,
  identity: string,
  interval: number,
  live?: { token: string; scope: Scope },
) {
  const token = live?.token;
  const restaurantId = live?.scope.restaurantId;
  const branchId = live?.scope.branchId;
  const [epoch, setEpoch] = useState(0);
  const [state, setState] = useState<{
    identity: string;
    data?: T;
    error?: unknown;
    disconnected?: boolean;
    reconnected?: boolean;
  }>({ identity: '' });
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let pending = false;
    let connected = false;
    let invalidated = false;
    let backoff = 1;
    let previous: string | undefined;
    const refresh = async () => {
      if (pending || controller.signal.aborted) return;
      window.clearTimeout(timer);
      pending = true;
      invalidated = false;
      try {
        const data = await read(controller.signal);
        if (!controller.signal.aborted && navigator.onLine)
          setState((previous) => ({
            identity,
            data,
            reconnected:
              previous.identity === identity && previous.disconnected === true,
          }));
        if (live && cloudExecution && !connected) {
          const snapshot = JSON.stringify(data);
          backoff = previous === snapshot ? Math.min(backoff * 2, 4) : 1;
          previous = snapshot;
        } else {
          backoff = 1;
        }
      } catch (error) {
        backoff = Math.min(backoff * 2, 4);
        if (!controller.signal.aborted)
          setState((previous) => ({
            ...(previous.identity === identity ? previous : { identity }),
            error,
            disconnected: true,
            reconnected: false,
          }));
      } finally {
        pending = false;
        if (!controller.signal.aborted) {
          const delay =
            live && cloudExecution
              ? connected
                ? 120_000
                : Math.max(12_000, interval) * backoff
              : interval;
          timer = window.setTimeout(
            refresh,
            invalidated && !document.hidden
              ? 350
              : document.hidden
                ? delay * 4
                : delay,
          );
        }
      }
    };
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    const offline = () =>
      setState((previous) => ({
        ...(previous.identity === identity ? previous : { identity }),
        disconnected: true,
        reconnected: false,
      }));
    if (!navigator.onLine) offline();
    window.addEventListener('offline', offline);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', visible);
    const unsubscribe =
      cloudExecution && token && restaurantId && branchId
        ? subscribeOperations(token, { restaurantId, branchId }, (ready) => {
            connected = ready;
            if (!invalidated) {
              invalidated = true;
              if (!pending && !document.hidden) {
                window.clearTimeout(timer);
                timer = window.setTimeout(refresh, 350);
              }
            }
          })
        : undefined;
    void refresh();
    return () => {
      controller.abort();
      unsubscribe?.();
      window.clearTimeout(timer);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
    // identity captures the request parameters. epoch restarts the read after mutations.
  }, [identity, interval, epoch, token, restaurantId, branchId]);
  const current = state.identity === identity ? state : undefined;
  return {
    data: current?.data,
    error: current?.error,
    pending: !current,
    disconnected: Boolean(current?.disconnected),
    reconnected: Boolean(current?.reconnected),
    reload: () => setEpoch((value) => value + 1),
  };
}
