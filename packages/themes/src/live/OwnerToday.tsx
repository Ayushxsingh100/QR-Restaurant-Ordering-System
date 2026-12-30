import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { api, menuPrice } from './api.ts';
import type { Output, Scope } from './api.ts';
import { kitchenLateMinutes } from './design-v2.tsx';
import { TableSession } from './Operations.tsx';
import { usePolling } from './poll.ts';
import { allRoomTables } from './room.ts';
import type { RoomTable } from './room.ts';
import { DishThumb } from './thumb.tsx';
import { Dialog, ReadStatus, TaskStatus, useTask } from './ui.tsx';

const states = {
  new: 'New',
  cooking: 'Preparing',
  ready: 'Ready',
  late: 'Delayed',
};
type State = keyof typeof states;
type Order = Output<'staffOrders'>['items'][number];

function minutes(order: Order, now: number) {
  return Math.max(0, Math.floor((now - Date.parse(order.createdAt)) / 60_000));
}
function orderState(order: Order, now: number): State {
  if (order.status === 'submitted')
    return minutes(order, now) >= kitchenLateMinutes ? 'late' : 'new';
  return order.status === 'ready' ? 'ready' : 'cooking';
}
/** What the owner has to do next for this table, in words. */
function requiredAction(table: RoomTable, state: State | undefined) {
  if (state === 'late') return 'Start cooking now';
  if (state === 'new') return 'Start cooking';
  if (state === 'ready') return 'Serve the food';
  if (state === 'cooking') return 'Kitchen is preparing';
  return table.session ? 'No action needed' : 'Ready for guests';
}

export default function OwnerToday({
  token,
  scope,
  openOperations,
}: {
  token: string;
  scope: Scope;
  openOperations: (page?: 'orders' | 'service', table?: string) => void;
}) {
  const [filter, setFilter] = useState<State>();
  const [selected, setSelected] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const live = usePolling(
    async (signal) => {
      const tables = await allRoomTables(token, scope, signal);
      const orders: Order[] = [];
      let cursor: string | null = null;
      do {
        const page: Output<'staffOrders'> = await api('staffOrders', {
          token,
          params: scope,
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
          signal,
        });
        cursor = page.nextCursor;
        orders.push(...page.items);
      } while (cursor);
      return { tables, orders };
    },
    scope.branchId,
    12000,
    { token, scope },
  );
  const service = usePolling(
    (signal) => api('staffService', { token, params: scope, signal }),
    scope.branchId,
    12000,
    { token, scope },
  );
  const waiting =
    service.data?.items.filter(
      ({ status }) => status === 'requested' || status === 'acknowledged',
    ).length ?? 0;
  const report = usePolling(
    (signal) => api('businessSummary', { token, params: scope, signal }),
    scope.branchId,
    60000,
  );
  const action = useTask();
  const active = [...(live.data?.orders ?? [])].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const tables = [...(live.data?.tables ?? [])]
    .sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true }),
    )
    .map((table) => {
      const orders = active.filter((order) => order.tableId === table.id);
      const order =
        orders.find((entry) => orderState(entry, now) === 'late') ??
        orders.find((entry) => entry.status === 'ready') ??
        orders.find((entry) => entry.status === 'submitted') ??
        orders[0];
      return {
        table,
        orders,
        order,
        state: order ? orderState(order, now) : undefined,
      };
    });
  const count = (state: State) =>
    active.filter((order) => orderState(order, now) === state).length;
  const late = active.filter((order) => orderState(order, now) === 'late');
  const oldest = late[0];
  const priority = active.find((order) => order.priority);
  const summary = report.data;
  const busiest = summary?.hours.reduce<
    (typeof summary.hours)[number] | undefined
  >(
    (best, next) => (!best || next.orders > best.orders ? next : best),
    undefined,
  );
  const peak = Math.max(1, busiest?.orders ?? 0);
  const hours = summary?.hours ?? [];
  const hourCounts = new Map(hours.map((entry) => [entry.hour, entry.orders]));
  if (busiest && hours.length < 4) {
    const begin = Math.min(20, Math.max(0, busiest.hour - 1));
    for (let hour = begin; hour < begin + 4; hour++)
      if (!hourCounts.has(hour)) hourCounts.set(hour, 0);
  }
  const displayHours = [...hourCounts]
    .sort(([a], [b]) => a - b)
    .map(([hour, orders]) => ({ hour, orders }));
  const today = summary?.days[0]?.date;
  const detail = tables.find((entry) => entry.table.id === selected);

  function advance(order: Order) {
    void action.run(
      async () => {
        try {
          await api('orderAction', {
            token,
            params: { ...scope, orderId: order.id },
            body: {
              action: order.status === 'ready' ? 'serve' : 'accept',
              version: order.version,
            },
          });
        } finally {
          live.reload();
        }
      },
      order.status === 'ready'
        ? 'Order marked served.'
        : 'Order sent to preparation.',
    );
  }

  return (
    <section className="today" aria-labelledby="today-title">
      <header className="product-page-title">
        <h2 id="today-title">Today</h2>
        <p>
          {new Intl.DateTimeFormat('en-IN', { dateStyle: 'full' }).format(
            today ? new Date(today + 'T12:00:00') : now,
          )}
        </p>
      </header>
      {oldest && !live.disconnected && (
        <section className="today-alert" aria-labelledby="late-title">
          <TriangleAlert size={22} aria-hidden="true" />
          <div>
            <h3 id="late-title">{oldest.tableLabel} is waiting too long</h3>
            <p>
              {minutes(oldest, now)} minutes, and nobody has started cooking.
              {late.length > 1 && ' ' + (late.length - 1) + ' more delayed.'}
            </p>
          </div>
          <button
            type="button"
            className="live-primary"
            disabled={action.busy || live.disconnected}
            onClick={() => advance(oldest)}
          >
            Start cooking
          </button>
        </section>
      )}
      <div className="live-actions">
        {priority && !live.disconnected && (
          <button type="button" onClick={() => setSelected(priority.tableId)}>
            Review priority order · {priority.tableLabel}
          </button>
        )}
        {waiting > 0 && !service.disconnected && (
          <button type="button" onClick={() => openOperations('service')}>
            View service requests
          </button>
        )}
      </div>
      {live.disconnected && (
        <p role="status">
          Live table updates are paused. The visible table status may be out of
          date.
        </p>
      )}
      <TaskStatus task={action} />
      <ReadStatus {...report} />
      <div className="today-metrics">
        {summary && (
          <>
            <div className="today-metric">
              <h3>Order value today</h3>
              <strong>
                {menuPrice(summary.orderedMinor, summary.currency)}
              </strong>
            </div>
            <div className="today-metric">
              <h3>Orders today</h3>
              <strong>{summary.orders}</strong>
            </div>
          </>
        )}
        {live.data && (
          <>
            <div className="today-metric">
              <h3>Active tables</h3>
              <strong>
                {tables.filter(({ table }) => table.session).length}
                <small> of {tables.length}</small>
              </strong>
            </div>
            <div
              className="today-filters"
              role="group"
              aria-label="Highlight tables by status"
            >
              {(Object.keys(states) as State[]).map((state) => (
                <button
                  type="button"
                  key={state}
                  data-state={state}
                  aria-pressed={filter === state}
                  onClick={() =>
                    setFilter(filter === state ? undefined : state)
                  }
                >
                  <span>{states[state]}</span>
                  <strong>{count(state)}</strong>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="today-columns">
        <section className="live-panel">
          <header className="product-page-title">
            <h3>Tables right now</h3>
            <button type="button" onClick={() => openOperations()}>
              Open live service
            </button>
          </header>
          <ReadStatus {...live} />
          {live.data && !tables.length && <p>No tables at this location.</p>}
          <ul className="table-cards">
            {tables.map(({ table, orders, order, state }) => (
              <li
                key={table.id}
                data-muted={Boolean(filter && filter !== state)}
              >
                <button
                  type="button"
                  data-state={state ?? (table.session ? 'seated' : 'free')}
                  onClick={() => setSelected(table.id)}
                >
                  <strong>{table.label}</strong>
                  <span className="df-status" data-state={state}>
                    {state
                      ? states[state]
                      : !table.active
                        ? 'Inactive'
                        : table.session
                          ? 'Seated'
                          : 'Free'}
                  </span>
                  <small>
                    {order
                      ? orders.length +
                        (orders.length === 1 ? ' order · ' : ' orders · ') +
                        minutes(orders[0]!, now) +
                        ' min'
                      : table.session
                        ? 'Session open'
                        : table.seats + ' seats'}
                  </small>
                  {table.session && (
                    <b>
                      {menuPrice(
                        table.session.orderedMinor,
                        table.session.currency,
                      )}
                    </b>
                  )}
                  <em>{requiredAction(table, state)}</em>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {summary && (
          <div className="today-side">
            <section className="live-panel">
              <h3>Selling the most</h3>
              {summary.items.length ? (
                <ol className="today-ranked">
                  {summary.items.slice(0, 5).map((item, i) => (
                    <li key={item.label}>
                      <span className="today-rank">{i + 1}</span>
                      <DishThumb url={item.imageUrl} size={48} />
                      <div>
                        <b>{item.label}</b>
                        <span>{item.quantity} ordered</span>
                      </div>
                      <span>
                        {menuPrice(item.orderedMinor, summary.currency)}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="live-muted">No dishes ordered today.</p>
              )}
            </section>
            <section className="live-panel">
              <h3>Busy hours</h3>
              <p className="live-muted">
                {busiest
                  ? 'Busiest at ' +
                    String(busiest.hour).padStart(2, '0') +
                    ':00, with ' +
                    busiest.orders +
                    ' orders.'
                  : 'No orders recorded today.'}
              </p>
              <ul className="today-bars">
                {displayHours.map((hour) => (
                  <li key={hour.hour}>
                    <strong>{hour.orders}</strong>
                    <i
                      style={{ height: (hour.orders / peak) * 96 + 'px' }}
                      data-peak={busiest?.hour === hour.hour}
                    />
                    <span>{String(hour.hour).padStart(2, '0')}:00</span>
                  </li>
                ))}
              </ul>
              <dl className="live-facts">
                <div>
                  <dt>Finished</dt>
                  <dd>{summary.completed}</dd>
                </div>
                <div>
                  <dt>Refused</dt>
                  <dd>{summary.rejected}</dd>
                </div>
                <div>
                  <dt>Average order</dt>
                  <dd>
                    {menuPrice(summary.averageOrderMinor, summary.currency)}
                  </dd>
                </div>
                <div>
                  <dt>Order to ready</dt>
                  <dd>
                    {summary.averagePrepSeconds == null
                      ? '—'
                      : Math.round(summary.averagePrepSeconds / 60) + ' min'}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        )}
      </div>
      {detail && (
        <Dialog title={detail.table.label} close={() => setSelected('')}>
          <TaskStatus task={action} />
          {detail.orders.map((order) => {
            const state = orderState(order, now);
            return (
              <article className="today-order" key={order.id}>
                <header>
                  <strong>{order.reference}</strong>
                  <span className="df-status" data-state={state}>
                    {order.priority && 'Priority · '}
                    {states[state]} · {minutes(order, now)} min
                  </span>
                </header>
                <ul>
                  {order.lines.map((line) => (
                    <li key={line.id}>
                      <DishThumb url={line.imageUrl} size={48} />
                      <span>
                        {line.quantity}× {line.name}
                        {line.instructions && <em>{line.instructions}</em>}
                      </span>
                    </li>
                  ))}
                </ul>
                {(order.status === 'submitted' || order.status === 'ready') && (
                  <button
                    type="button"
                    className="live-primary"
                    disabled={action.busy || live.disconnected}
                    onClick={() => advance(order)}
                  >
                    {order.status === 'ready' ? 'Mark served' : 'Start cooking'}
                  </button>
                )}
              </article>
            );
          })}
          {!detail.orders.length && (
            <p className="live-muted">No open orders for this table.</p>
          )}
          <TableSession
            token={token}
            scope={scope}
            table={detail.table}
            role="manager"
            refresh={live.reload}
            history={() => openOperations('orders', detail.table.id)}
          />
        </Dialog>
      )}
    </section>
  );
}
