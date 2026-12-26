import { useEffect, useState } from 'react';

export function usePolling<T>(
  read: (signal: AbortSignal) => Promise<T>,
  identity: string,
  interval: number,
) {
  const [epoch, setEpoch] = useState(0);
  const [state, setState] = useState<{
    identity: string;
    data?: T;
    error?: unknown;
  }>({ identity: '' });
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let pending = false;
    const refresh = async () => {
      if (pending || controller.signal.aborted) return;
      window.clearTimeout(timer);
      pending = true;
      try {
        const data = await read(controller.signal);
        if (!controller.signal.aborted) setState({ identity, data });
      } catch (error) {
        if (!controller.signal.aborted)
          setState((previous) => ({
            ...(previous.identity === identity ? previous : { identity }),
            error,
          }));
      } finally {
        pending = false;
        if (!controller.signal.aborted)
          timer = window.setTimeout(
            refresh,
            document.hidden ? interval * 4 : interval,
          );
      }
    };
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', visible);
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
    // identity captures the request parameters. epoch restarts the read after mutations.
  }, [identity, interval, epoch]);
  const current = state.identity === identity ? state : undefined;
  return {
    data: current?.data,
    error: current?.error,
    pending: !current,
    reload: () => setEpoch((value) => value + 1),
  };
}
