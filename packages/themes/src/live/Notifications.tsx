import { Bell } from 'lucide-react';
import { useState } from 'react';
import { notificationKind } from '@dineflow/contracts';
import { api } from './api.ts';
import type { Scope } from './api.ts';
import { Check, ReadStatus, TaskStatus, useTask } from './ui.tsx';
import { usePolling } from './poll.ts';
import BrowserPush from './BrowserPush.tsx';

const labels = {
  new_order: 'New order',
  kitchen_ready: 'Kitchen ready',
  order_update: 'Order update',
  service_request: 'Waiter service request',
  kitchen_overdue: 'Kitchen ticket overdue',
  service_overdue: 'Service request overdue',
};

function Feed({ token, scope }: { token: string; scope?: Scope | undefined }) {
  const options = scope ? { token, params: scope } : { token };
  const request = usePolling(
    (signal) =>
      api(scope ? 'staffNotifications' : 'guestNotifications', {
        ...options,
        signal,
      }),
    scope?.branchId ?? 'guest',
    30_000,
  );
  const task = useTask();
  const data = request.data;
  return (
    <div className="live-form">
      <ReadStatus {...request} />
      {data && (
        <>
          <p role="status">
            {data.items.filter((item) => !item.read).length} unread on this page
          </p>
          <ul className="live-list">
            {data.items.map((item) => (
              <li key={item.id}>
                <strong>{labels[item.kind]}</strong>
                <span>
                  {item.reference.slice(0, 8)} ·{' '}
                  {item.status.replaceAll('_', ' ')} ·{' '}
                  {new Date(item.createdAt).toLocaleString()}
                </span>
                {item.read ? (
                  <span>Read</span>
                ) : (
                  <button
                    type="button"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        await api(
                          scope
                            ? 'staffReadNotification'
                            : 'guestReadNotification',
                          { ...options, body: { id: item.id } },
                        );
                        request.reload();
                      }, 'Notification marked read.')
                    }
                  >
                    Mark as read
                  </button>
                )}
              </li>
            ))}
          </ul>
          <details>
            <summary>Notification preferences</summary>
            {scope && <BrowserPush token={token} scope={scope} />}
            {notificationKind.options.map((kind) => (
              <Check
                key={kind}
                label={labels[kind]}
                checked={!data.muted.includes(kind)}
                disabled={task.busy}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  const muted = checked
                    ? data.muted.filter((value) => value !== kind)
                    : [...data.muted, kind];
                  void task.run(async () => {
                    await api(
                      scope
                        ? 'staffNotificationPreferences'
                        : 'guestNotificationPreferences',
                      { ...options, body: { muted } },
                    );
                    request.reload();
                  }, 'Notification preferences saved.');
                }}
              />
            ))}
          </details>
        </>
      )}
      <button type="button" onClick={request.reload}>
        Refresh notifications
      </button>
      <TaskStatus task={task} />
    </div>
  );
}

export default function Notifications({
  token,
  scope,
}: {
  token: string;
  scope?: Scope | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="live-panel notification-disclosure"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <Bell size={16} aria-hidden="true" /> <span>Notifications</span>
      </summary>
      {open && (
        <div className="notification-panel">
          <Feed token={token} scope={scope} />
        </div>
      )}
    </details>
  );
}
