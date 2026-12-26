import { useState } from 'react';
import { api } from './api.ts';
import type { Scope } from './api.ts';
import { ReadStatus, TaskStatus, useRead, useTask } from './ui.tsx';

async function activatedWorker() {
  const registration = await navigator.serviceWorker.register(
    '/v1/notification-worker.js',
    { scope: '/v1/' },
  );
  if (registration.active) return registration;
  const installing = registration.installing ?? registration.waiting;
  if (!installing) throw new Error('The notification worker is unavailable.');
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('The notification worker did not activate.'));
    }, 6000);
    function cleanup() {
      window.clearTimeout(timer);
      installing?.removeEventListener('statechange', update);
    }
    function update() {
      if (installing?.state === 'activated') {
        cleanup();
        resolve();
      }
      if (installing?.state === 'redundant') {
        cleanup();
        reject(new Error('The notification worker could not start.'));
      }
    }
    installing.addEventListener('statechange', update);
    update();
  });
  return registration;
}

export default function BrowserPush({
  token,
  scope,
}: {
  token: string;
  scope: Scope;
}) {
  const supported =
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  const request = useRead(
    (signal) => api('staffPushConfig', { token, params: scope, signal }),
    scope.branchId,
  );
  const task = useTask();
  const [denied, setDenied] = useState(
    supported && Notification.permission === 'denied',
  );
  return (
    <div className="live-form">
      <ReadStatus {...request} />
      {!request.data?.publicKey && !request.pending && (
        <p>Browser push is disabled on this server.</p>
      )}
      {request.data?.publicKey && !supported && (
        <p>
          This browser has no supported push service. In-app notifications are
          available.
        </p>
      )}
      {denied && (
        <p>
          Browser notification permission is blocked. In-app notifications are
          available.
        </p>
      )}
      {request.data?.publicKey && supported && !denied && (
        <button
          type="button"
          disabled={task.busy}
          onClick={() =>
            void task.run(async () => {
              const publicKey = request.data?.publicKey;
              if (!publicKey) return;
              const allowed = await Notification.requestPermission();
              if (allowed !== 'granted') {
                setDenied(allowed === 'denied');
                throw new Error(
                  'Browser notification permission was not granted.',
                );
              }
              const registration = await activatedWorker();
              const subscription =
                (await registration.pushManager.getSubscription()) ??
                (await registration.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: publicKey,
                }));
              const stored = subscription.toJSON();
              await api('saveStaffPush', {
                token,
                params: scope,
                body: {
                  endpoint: subscription.endpoint,
                  keys: {
                    p256dh: stored.keys?.p256dh ?? '',
                    auth: stored.keys?.auth ?? '',
                  },
                },
              });
              request.reload();
            }, 'Branch browser alerts enabled.')
          }
        >
          {request.data.subscribed
            ? 'Enable alerts on this browser'
            : 'Enable browser alerts'}
        </button>
      )}
      {request.data?.subscribed && (
        <button
          type="button"
          disabled={task.busy}
          onClick={() =>
            void task.run(async () => {
              await api('removeStaffPush', { token, params: scope });
              request.reload();
            }, 'Branch browser alerts disabled.')
          }
        >
          Disable branch browser alerts
        </button>
      )}
      <TaskStatus task={task} />
    </div>
  );
}
