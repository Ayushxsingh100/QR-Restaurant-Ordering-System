import { lazy, Suspense, useState } from 'react';
import { api, money } from './api.ts';
import type { Output, Scope } from './api.ts';
import { usePolling } from './poll.ts';
import { BellRing, GlassWater, ReceiptText } from 'lucide-react';
import {
  Check,
  Confirm,
  Field,
  form,
  Loading,
  Panel,
  ReadStatus,
  TaskStatus,
  useTask,
  value,
} from './ui.tsx';

const OrderFeed = lazy(() => import('./OrderFeed.tsx'));
type Props = { token: string; scope: Scope };
type Role = Output<'roomSummary'>['role'];
type Table = Output<'roomTables'>['items'][number];

export function TableSession({
  token,
  scope,
  table,
  role,
  refresh,
  history,
}: Props & {
  table: Table;
  role: Role;
  refresh: () => void;
  history?: (() => void) | undefined;
}) {
  const task = useTask();
  const [pin, setPin] = useState<{ session: string; pin: string }>();
  const session = table.session;
  const management = role === 'owner' || role === 'manager';
  return (
    <article
      className="ops-table"
      data-state={
        session ? 'occupied' : table.active && table.available ? 'free' : 'off'
      }
    >
      <h3>{table.label}</h3>
      <p>
        {table.seats} seats ·{' '}
        {session
          ? 'Occupied'
          : table.active && table.available
            ? 'Available'
            : 'Unavailable'}
      </p>
      {history && (
        <button type="button" onClick={history}>
          View orders
        </button>
      )}
      {session ? (
        <div>
          <p>
            Session expires{' '}
            {new Date(session.expiresAt).toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit',
            })}
            .
          </p>
          <p>
            {session.orderCount} {session.orderCount === 1 ? 'order' : 'orders'}{' '}
            · {session.unfinished} unfinished
          </p>
          <p>
            <strong>
              Value of orders placed{' '}
              {money(session.orderedMinor, session.currency)}
            </strong>
          </p>
          {pin?.session === session.id && (
            <p>
              Guest PIN <output className="live-secret">{pin.pin}</output>
            </p>
          )}
          <Confirm
            text="Close table"
            disabled={task.busy || session.unfinished > 0}
            action={() =>
              void task.run(async () => {
                await api('closeDining', {
                  token,
                  params: { ...scope, sessionId: session.id },
                });
                setPin(undefined);
                refresh();
              }, 'Dining session closed.')
            }
          />
          {session.unfinished > 0 && (
            <p>Serve or resolve unfinished orders before closing this table.</p>
          )}
          {management && session.unfinished > 0 && (
            <details>
              <summary>Close with unfinished orders</summary>
              <p>
                Guest access ends. Existing kitchen and service work stays in
                the queue until resolved.
              </p>
              <form
                className="live-form"
                onSubmit={(e) => {
                  const reason = value(form(e), 'reason');
                  void task.run(async () => {
                    await api('closeDiningException', {
                      token,
                      params: { ...scope, sessionId: session.id },
                      body: { reason },
                    });
                    setPin(undefined);
                    refresh();
                  }, 'Dining session closed with a recorded exception.');
                }}
              >
                <Field
                  label="Reason for closing with unfinished orders"
                  name="reason"
                  required
                  maxLength={240}
                />
                <button className="live-danger" disabled={task.busy}>
                  Close with exception
                </button>
              </form>
            </details>
          )}
        </div>
      ) : (
        table.active &&
        table.available && (
          <form
            className="live-form"
            onSubmit={(e) => {
              const data = form(e);
              void task.run(async () => {
                const result = await api('openDining', {
                  token,
                  params: { ...scope, tableId: table.id },
                  body: {
                    durationMinutes: Number(value(data, 'minutes')),
                    requirePin: data.has('pin'),
                  },
                });
                if (result.joinPin)
                  setPin({ session: result.id, pin: result.joinPin });
                refresh();
              }, 'Dining session opened.');
            }}
          >
            <details>
              <summary>Optional access settings</summary>
              <Field
                label="Session duration (minutes)"
                name="minutes"
                type="number"
                required
                min={15}
                max={480}
                defaultValue={90}
              />
              <Check label="Require guest PIN (optional)" name="pin" />
            </details>
            <button disabled={task.busy}>Open table</button>
          </form>
        )
      )}
      <TaskStatus task={task} />
    </article>
  );
}

function Sessions({
  token,
  scope,
  role,
  history,
}: Props & { role: Role; history: (table: string) => void }) {
  const [cursor, setCursor] = useState<string>();
  const request = usePolling(
    (signal) =>
      api('roomTables', {
        token,
        params: scope,
        query: cursor ? { cursor } : {},
        signal,
      }),
    scope.branchId + ':' + cursor,
    12000,
    { token, scope },
  );
  return (
    <Panel
      title="Live tables"
      intro="Ordered value is the restaurant’s operational order total. Payment and invoicing are handled separately."
    >
      <ReadStatus {...request} />
      {request.data && !request.data.items.length && (
        <p>No tables on this page. Create tables from Tables & QR.</p>
      )}
      <div className="live-ticket-grid">
        {request.data?.items.map((table) => (
          <TableSession
            key={table.id}
            token={token}
            scope={scope}
            table={table}
            role={role}
            refresh={request.reload}
            history={() => history(table.id)}
          />
        ))}
      </div>
      <div className="live-actions">
        {cursor && (
          <button onClick={() => setCursor(undefined)}>First page</button>
        )}
        {request.data?.nextCursor && (
          <button
            onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
          >
            Next page
          </button>
        )}
      </div>
    </Panel>
  );
}

const requestKinds = {
  water: { label: 'Water', Icon: GlassWater },
  waiter: { label: 'Waiter assistance', Icon: BellRing },
  bill: { label: 'Bill request', Icon: ReceiptText },
};

function Service({ token, scope, urgent }: Props & { urgent?: boolean }) {
  const [cursor, setCursor] = useState<string>();
  const request = usePolling(
    (signal) =>
      api('staffService', {
        token,
        params: scope,
        query: cursor ? { cursor } : {},
        signal,
      }),
    scope.branchId + ':' + cursor,
    9000,
    { token, scope },
  );
  const task = useTask();
  const open = (request.data?.items ?? []).filter(
    (row) => row.status === 'requested' || row.status === 'acknowledged',
  );
  // On the handheld the strip only takes space when a table is waiting.
  if (
    urgent &&
    !open.length &&
    !task.error &&
    !task.notice &&
    !request.disconnected
  )
    return null;
  return (
    <section
      className="ops-requests"
      aria-label={urgent ? 'Tables waiting' : 'Service requests'}
    >
      <h3>{urgent ? 'Tables waiting' : 'Service requests'}</h3>
      {request.disconnected && (
        <p role="status">
          Service updates are paused. Visible requests may be out of date.
        </p>
      )}
      {request.reconnected && (
        <p role="status">
          Connection restored. Service requests are up to date.
        </p>
      )}
      {(!urgent || request.disconnected) && <ReadStatus {...request} />}
      <TaskStatus task={task} />
      {!urgent && request.data && !open.length && (
        <p className="df-empty">No pending service requests on this page.</p>
      )}
      <ul>
        {[...open]
          .sort(
            (a, b) =>
              Number(b.status === 'requested') -
                Number(a.status === 'requested') ||
              a.createdAt.localeCompare(b.createdAt),
          )
          .map((row) => {
            const { label, Icon } = requestKinds[row.kind];
            return (
              <li key={row.id} data-status={row.status}>
                <Icon size={24} aria-hidden="true" />
                <div>
                  <strong>
                    {row.tableLabel} · {label}
                  </strong>
                  <span
                    className="df-status"
                    data-state={row.status === 'requested' ? 'new' : 'cooking'}
                  >
                    {row.status === 'requested' ? 'Pending' : 'Acknowledged'}
                  </span>{' '}
                  <small>
                    {new Date(row.createdAt).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </small>
                </div>
                <button
                  type="button"
                  disabled={task.busy || request.disconnected}
                  onClick={() =>
                    void task.run(
                      async () => {
                        await api('serviceAction', {
                          token,
                          params: { ...scope, requestId: row.id },
                          body: {
                            action:
                              row.status === 'requested'
                                ? 'acknowledge'
                                : 'complete',
                          },
                        });
                        request.reload();
                      },
                      row.status === 'requested'
                        ? 'Request acknowledged.'
                        : 'Request completed.',
                    )
                  }
                >
                  {row.status === 'requested'
                    ? 'Acknowledge'
                    : 'Complete request'}
                </button>
              </li>
            );
          })}
      </ul>
      <div className="live-actions">
        {cursor && (
          <button onClick={() => setCursor(undefined)}>First page</button>
        )}
        {request.data?.nextCursor && (
          <button
            onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
          >
            Next page
          </button>
        )}
      </div>
    </section>
  );
}

export default function Operations({
  token,
  scope,
  initialPage = 'orders',
  initialTable,
}: Props & {
  initialPage?: 'orders' | 'tables' | 'service';
  initialTable?: string | undefined;
}) {
  const summary = usePolling(
    (signal) => api('roomSummary', { token, params: scope, signal }),
    scope.branchId,
    18000,
    { token, scope },
  );
  const [page, setPage] = useState<'orders' | 'tables' | 'service'>(
    initialPage,
  );
  const [table, setTable] = useState(initialTable);
  const role = summary.data?.role;
  return (
    <section
      className={
        'live-panel service-workspace' +
        (role === 'waiter' ? ' service-handheld' : '')
      }
    >
      <h2>{role === 'waiter' ? 'Floor service' : 'Live service'}</h2>
      <ReadStatus {...summary} />
      {summary.data && role !== 'waiter' && (
        <dl className="live-operation-summary">
          <div>
            <dt>Active tables</dt>
            <dd>{summary.data.activeTables}</dd>
          </div>
          <div>
            <dt>Incoming orders</dt>
            <dd>{summary.data.incomingOrders}</dd>
          </div>
          <div>
            <dt>Ready to serve</dt>
            <dd>{summary.data.readyOrders}</dd>
          </div>
        </dl>
      )}
      {role && (
        <>
          <nav className="live-nav" aria-label="Live operations">
            <button
              type="button"
              aria-current={page === 'orders' ? 'page' : undefined}
              onClick={() => {
                setTable(undefined);
                setPage('orders');
              }}
            >
              {role === 'waiter' ? 'Orders to serve' : 'Orders'}
            </button>
            {role !== 'kitchen' && (
              <>
                <button
                  type="button"
                  aria-current={page === 'tables' ? 'page' : undefined}
                  onClick={() => setPage('tables')}
                >
                  Tables
                </button>
                <button
                  type="button"
                  aria-current={page === 'service' ? 'page' : undefined}
                  onClick={() => setPage('service')}
                >
                  Service requests
                </button>
              </>
            )}
          </nav>
          {page === 'orders' && role === 'waiter' && (
            <Service token={token} scope={scope} urgent />
          )}
          {page === 'orders' && (
            <Suspense fallback={<Loading />}>
              <OrderFeed
                key={table ?? 'all'}
                token={token}
                scope={scope}
                role={role}
                initialTable={table}
              />
            </Suspense>
          )}
          {page === 'tables' && (
            <Sessions
              token={token}
              scope={scope}
              role={role}
              history={(id) => {
                setTable(id);
                setPage('orders');
              }}
            />
          )}
          {page === 'service' && <Service token={token} scope={scope} />}
        </>
      )}
    </section>
  );
}
