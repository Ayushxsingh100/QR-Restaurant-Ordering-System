import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import type { Body, Output, Scope } from './api.ts';
import { usePolling } from './poll.ts';
import { kitchenLateMinutes } from './design-v2.tsx';
import { DishThumb } from './thumb.tsx';
import {
  Field,
  form,
  Select,
  TaskStatus,
  useTask,
  value,
  ReadStatus,
} from './ui.tsx';

type Order = Output<'orderSubmission'>;
export type StaffRole = Output<'roomSummary'>['role'];
type Action = Body<'orderAction'>['action'];
type ItemAction = Body<'kitchenTicketProcessing'>['action'];
type Filters = {
  view: 'active' | 'history';
  tableId?: string;
  status?: Order['status'];
  station?: string;
  from?: string;
  until?: string;
};

const states: Record<Order['status'], string> = {
  submitted: 'New',
  accepted: 'Accepted',
  in_progress: 'Preparing',
  ready: 'Ready for service',
  completed: 'Served',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};
const lineStates: Record<Order['lines'][number]['status'], string> = {
  queued: 'Queued',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  voided: 'Voided',
};
const labels: Record<Action, string> = {
  accept: 'Accept order',
  reject: 'Reject order',
  cancel: 'Cancel order',
  serve: 'Serve entire order',
  priority: 'Toggle priority',
};
const activeStates = ['submitted', 'accepted', 'in_progress', 'ready'];

function Age({ timestamp, now }: { timestamp: string; now: number }) {
  const elapsed = Math.max(0, Math.floor((now - Date.parse(timestamp)) / 1000));
  return (
    <time dateTime={timestamp}>
      {Math.floor(elapsed / 60)}m {elapsed % 60}s
    </time>
  );
}

function Card({
  order,
  role,
  kitchen,
  station,
  token,
  scope,
  refresh,
  now,
  stale,
}: {
  order: Order;
  role: StaffRole;
  kitchen: boolean;
  station?: string | undefined;
  token: string;
  scope: Scope;
  refresh: () => void;
  now: number;
  stale: boolean;
}) {
  const task = useTask();
  const [reasonFor, setReasonFor] = useState<'reject' | 'cancel'>();
  const management = role === 'owner' || role === 'manager';
  const prepares = management || role === 'kitchen';
  const serves = management || role === 'waiter';
  const active = activeStates.includes(order.status);
  const overdue =
    active &&
    order.status !== 'ready' &&
    now - Date.parse(order.createdAt) >= kitchenLateMinutes * 60 * 1000;
  function action(next: Action, reason?: string) {
    if (stale || task.busy) return;
    void task.run(async () => {
      try {
        await api('orderAction', {
          token,
          params: { ...scope, orderId: order.id },
          body: {
            action: next,
            version: order.version,
            ...(reason ? { reason } : {}),
          },
        });
        setReasonFor(undefined);
      } finally {
        refresh();
      }
    });
  }
  function item(id: string, next: ItemAction) {
    if (stale || task.busy) return;
    void task.run(async () => {
      try {
        await api('kitchenTicketProcessing', {
          token,
          params: { ...scope, orderId: order.id, orderItemId: id },
          body: { action: next, version: order.version },
        });
      } finally {
        refresh();
      }
    });
  }
  const state = overdue
    ? 'late'
    : order.status === 'submitted'
      ? 'new'
      : order.status === 'ready'
        ? 'ready'
        : active
          ? 'cooking'
          : 'served';
  return (
    <article
      className={'live-ticket' + (overdue ? ' live-ticket-overdue' : '')}
      data-state={state}
      aria-label={'Order ' + order.reference}
    >
      <header>
        <div>
          <h3>{order.tableLabel}</h3>
          <span className="ticket-reference">{order.reference}</span>
        </div>
        <div>
          <p className="ticket-age">
            {active ? (
              <Age timestamp={order.createdAt} now={now} />
            ) : (
              new Date(order.createdAt).toLocaleString()
            )}
          </p>
          <strong className="df-status" data-state={state}>
            {states[order.status]}
          </strong>
        </div>
      </header>
      {(order.priority || overdue) && (
        <p className="live-ticket-flag">
          {order.priority ? 'Priority ' : ''}
          {overdue ? 'Overdue. Nobody has finished this order.' : ''}
        </p>
      )}
      <ul className="live-ticket-items">
        {order.lines
          .filter((line) => !station || line.station === station)
          .map((line) => (
            <li key={line.id} data-status={line.status}>
              <DishThumb url={line.imageUrl} size={56} eager />
              <div>
                <strong>
                  {line.quantity} × {line.name}
                </strong>
                <p>
                  {line.station} · {lineStates[line.status]}
                  {active &&
                    ['queued', 'preparing', 'ready'].includes(line.status) && (
                      <>
                        {' '}
                        · <Age timestamp={line.updatedAt} now={now} />
                      </>
                    )}
                </p>
                {line.choices.length > 0 && <p>{line.choices.join(' · ')}</p>}
                {line.instructions && (
                  <p className="live-instructions">{line.instructions}</p>
                )}
              </div>
              {active && order.status !== 'submitted' && (
                <div className="live-actions">
                  {prepares && line.status === 'queued' && (
                    <button
                      disabled={task.busy || stale}
                      onClick={() => item(line.id, 'prepare')}
                    >
                      Start preparation
                    </button>
                  )}
                  {prepares && line.status === 'preparing' && (
                    <button
                      disabled={task.busy || stale}
                      onClick={() => item(line.id, 'ready')}
                    >
                      Mark ready
                    </button>
                  )}
                  {!kitchen && serves && line.status === 'ready' && (
                    <button
                      disabled={task.busy || stale}
                      onClick={() => item(line.id, 'serve')}
                    >
                      Mark item served
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
      </ul>
      <div className="live-actions">
        {prepares && order.status === 'submitted' && (
          <>
            <button
              className="live-primary"
              disabled={task.busy || stale}
              onClick={() => action('accept')}
            >
              Accept order
            </button>
            <button
              disabled={task.busy || stale}
              onClick={() => setReasonFor('reject')}
            >
              Reject order
            </button>
          </>
        )}
        {!kitchen &&
          management &&
          ['submitted', 'accepted', 'in_progress'].includes(order.status) && (
            <button
              disabled={task.busy || stale}
              onClick={() => setReasonFor('cancel')}
            >
              Cancel order
            </button>
          )}
        {!kitchen && management && active && (
          <button
            disabled={task.busy || stale}
            aria-pressed={order.priority}
            onClick={() => action('priority')}
          >
            {order.priority ? 'Clear priority' : 'Set priority'}
          </button>
        )}
        {!kitchen && serves && order.status === 'ready' && (
          <button
            className="live-primary"
            disabled={task.busy || stale}
            onClick={() => action('serve')}
          >
            Serve entire order
          </button>
        )}
      </div>
      {reasonFor && (
        <form
          className="live-form"
          onSubmit={(e) => {
            const reason = value(form(e), 'reason');
            action(reasonFor, reason);
          }}
        >
          <Field label="Reason" name="reason" required maxLength={240} />
          <div className="live-actions">
            <button className="live-danger" disabled={task.busy || stale}>
              {labels[reasonFor]}
            </button>
            <button type="button" onClick={() => setReasonFor(undefined)}>
              Keep order
            </button>
          </div>
        </form>
      )}
      <TaskStatus task={task} />
    </article>
  );
}

export default function OrderFeed({
  token,
  scope,
  role,
  kitchen = false,
  onIncoming,
  initialTable,
  initialHistory = false,
}: {
  token: string;
  scope: Scope;
  role: StaffRole;
  kitchen?: boolean;
  onIncoming?: (count: number) => void;
  initialTable?: string | undefined;
  initialHistory?: boolean;
}) {
  const [filters, setFilters] = useState<Filters>(
    initialTable
      ? { view: 'history', tableId: initialTable }
      : { view: initialHistory ? 'history' : 'active' },
  );
  const [cursor, setCursor] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const [notice, setNotice] = useState('');
  const previous = useRef<Map<string, Order['status']>>(undefined);
  const request = usePolling(
    (signal) =>
      api('staffOrders', {
        token,
        params: scope,
        signal,
        query: { ...filters, ...(cursor ? { cursor } : {}) },
      }),
    scope.branchId + ':' + JSON.stringify(filters) + ':' + cursor,
    filters.view === 'active' ? 6000 : 20000,
    filters.view === 'active' ? { token, scope } : undefined,
  );
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!request.data || filters.view !== 'active' || cursor) return;
    const prior = previous.current;
    const current = new Map(
      request.data.items.map((order) => [order.id, order.status]),
    );
    if (prior) {
      const incoming = request.data.items.filter(
        (order) => order.status === 'submitted' && !prior.has(order.id),
      ).length;
      const ready = request.data.items.filter(
        (order) => order.status === 'ready' && prior.get(order.id) !== 'ready',
      ).length;
      if (incoming) {
        setNotice(incoming + ' new ' + (incoming === 1 ? 'order' : 'orders'));
        onIncoming?.(incoming);
      }
      if (ready)
        setNotice(
          ready +
            ' ' +
            (ready === 1 ? 'order is' : 'orders are') +
            ' ready for service',
        );
    }
    previous.current = current;
  }, [request.data, filters.view, cursor, onIncoming]);
  const orderRows = [...(request.data?.items ?? [])].sort(
    (a, b) =>
      Number(b.priority) - Number(a.priority) ||
      (filters.view === 'active'
        ? a.createdAt.localeCompare(b.createdAt)
        : b.createdAt.localeCompare(a.createdAt)),
  );
  const stations = [
    ...new Set(
      orderRows.flatMap((order) => order.lines.map((line) => line.station)),
    ),
  ].sort();
  const lanes = [
    {
      title: 'New',
      orders: orderRows.filter(({ status }) => status === 'submitted'),
    },
    {
      title: 'In the kitchen',
      orders: orderRows.filter(
        ({ status }) => status === 'accepted' || status === 'in_progress',
      ),
    },
    {
      title: 'Ready for service',
      orders: orderRows.filter(({ status }) => status === 'ready'),
    },
  ];
  function ticket(order: Order) {
    return (
      <Card
        key={order.id}
        order={order}
        role={role}
        kitchen={kitchen}
        station={filters.station}
        token={token}
        scope={scope}
        refresh={request.reload}
        now={now}
        stale={request.disconnected}
      />
    );
  }
  return (
    <section
      className="live-order-feed"
      aria-label={kitchen ? 'Kitchen tickets' : 'Orders'}
    >
      <details className="order-filters" open={initialTable ? true : undefined}>
        <summary>
          {kitchen ? 'Station & order filters' : 'Order filters & history'}
        </summary>
        <form
          className="live-form"
          onSubmit={(e) => {
            const data = form(e);
            const station = value(data, 'station').trim();
            const status = value(data, 'status') as Order['status'] | '';
            const tableId = value(data, 'tableId').trim();
            const from = value(data, 'from');
            const until = value(data, 'until');
            setFilters({
              view: value(data, 'view') === 'history' ? 'history' : 'active',
              ...(station ? { station } : {}),
              ...(status ? { status } : {}),
              ...(tableId ? { tableId } : {}),
              ...(from
                ? { from: new Date(from + 'T00:00:00').toISOString() }
                : {}),
              ...(until
                ? { until: new Date(until + 'T00:00:00').toISOString() }
                : {}),
            });
            setCursor(undefined);
            setNotice('');
            previous.current = undefined;
          }}
        >
          <div className="live-grid">
            <Select label="Order view" name="view" defaultValue={filters.view}>
              <option value="active">Active orders</option>
              <option value="history">Order history</option>
            </Select>
            {kitchen && (
              <>
                <Field
                  label="Station filter"
                  name="station"
                  list="kitchen-stations"
                  maxLength={100}
                />
                <datalist id="kitchen-stations">
                  {stations.map((station) => (
                    <option key={station} value={station} />
                  ))}
                </datalist>
              </>
            )}
            {!kitchen && (
              <>
                {initialTable && (
                  <input type="hidden" name="tableId" value={initialTable} />
                )}
                <Select label="Status filter" name="status">
                  <option value="">All statuses</option>
                  {Object.entries(states).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
                <Field label="From date" name="from" type="date" />
                <Field label="Before date" name="until" type="date" />
              </>
            )}
          </div>
          <button>Apply order filters</button>
        </form>
      </details>
      <p
        role="status"
        className={
          request.disconnected || request.reconnected || notice
            ? 'live-notice'
            : 'sr-only'
        }
      >
        {request.pending
          ? 'Loading orders…'
          : request.disconnected
            ? 'Order updates are paused. The visible orders may be out of date. Retrying automatically.'
            : request.reconnected
              ? 'Connection restored. Orders are up to date.'
              : 'Order connection verified'}
        {notice ? ' · ' + notice : ''}
      </p>
      <ReadStatus {...request} />
      {request.data && !orderRows.length && (
        <p className="live-kitchen-empty">
          {filters.view === 'active'
            ? 'No active orders in this view.'
            : 'No matching order history.'}
        </p>
      )}
      {role !== 'waiter' && filters.view === 'active' ? (
        <div className="queue-lanes">
          {lanes.map(({ title, orders }) => (
            <section key={title} className="queue-lane" aria-label={title}>
              <h3>
                {title} <span>{orders.length}</span>
              </h3>
              {orders.length ? (
                orders.map(ticket)
              ) : (
                <div className="queue-empty">
                  <span aria-hidden="true">—</span>
                  <p>No tickets</p>
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        <div className="live-ticket-grid">
          {(role === 'waiter' && filters.view === 'active'
            ? [...orderRows].sort(
                (a, b) =>
                  Number(b.status === 'ready') - Number(a.status === 'ready'),
              )
            : orderRows
          ).map(ticket)}
        </div>
      )}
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
