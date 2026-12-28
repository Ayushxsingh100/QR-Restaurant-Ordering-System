import { useEffect, useState } from 'react';
import { Bell, Check, CookingPot, TriangleAlert } from 'lucide-react';
import { api, menuPrice } from './api.ts';
import type { Output, Scope } from './api.ts';
import { DesignButton, kitchenLateMinutes } from './design-v2.tsx';
import { usePolling } from './poll.ts';
import { ReadStatus, TaskStatus, useTask } from './ui.tsx';

const states = {
  late: { label: 'Late', icon: TriangleAlert },
  new: { label: 'New', icon: Bell },
  cooking: { label: 'Cooking', icon: CookingPot },
  ready: { label: 'Ready', icon: Check },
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
function StatusIcon({ state }: { state: State }) {
  const Icon = states[state].icon;
  return (
    <span className="today-icon" data-status={state}>
      <Icon size={24} aria-hidden="true" />
    </span>
  );
}

export default function OwnerToday({
  token,
  scope,
  openOperations,
}: {
  token: string;
  scope: Scope;
  openOperations: () => void;
}) {
  const [selected, select] = useState<State>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const live = usePolling(
    async (signal) => {
      const tables: Output<'roomTables'>['items'] = [];
      const orders: Order[] = [];
      let tablePage: string | null = null;
      let orderPage: string | null = null;
      do {
        const page: Output<'roomTables'> = await api('roomTables', {
          token,
          params: scope,
          query: { limit: 50, ...(tablePage ? { cursor: tablePage } : {}) },
          signal,
        });
        tablePage = page.nextCursor;
        tables.push(...page.items);
      } while (tablePage);
      do {
        const page: Output<'staffOrders'> = await api('staffOrders', {
          token,
          params: scope,
          query: { limit: 50, ...(orderPage ? { cursor: orderPage } : {}) },
          signal,
        });
        orderPage = page.nextCursor;
        orders.push(...page.items);
      } while (orderPage);
      return { tables, orders };
    },
    scope.branchId,
    12000,
    { token, scope },
  );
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
        orders.find((entry) => entry.status === 'submitted') ??
        orders.find((entry) => entry.status !== 'ready') ??
        orders[0];
      return {
        table,
        orders,
        order,
        state: order ? orderState(order, now) : undefined,
      };
    });
  const late = tables
    .filter(({ state }) => state === 'late')
    .sort((a, b) => a.order!.createdAt.localeCompare(b.order!.createdAt));
  const oldest = late[0]?.order;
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
  return (
    <section className="v2-today" aria-labelledby="today-title">
      <header className="v2-heading">
        <h2 id="today-title">Today</h2>
        <p>
          {new Intl.DateTimeFormat('en-IN', { dateStyle: 'full' }).format(
            today ? new Date(today + 'T12:00:00') : now,
          )}
        </p>
      </header>
      {oldest && !live.error && (
        <section className="v2-card today-alert" aria-labelledby="late-title">
          <StatusIcon state="late" />
          <div>
            <h3 id="late-title">{oldest.tableLabel} is waiting too long</h3>
            <p>
              {minutes(oldest, now)} minutes, and nobody has started cooking.
              {late.length > 1 &&
                ' ' +
                  (late.length - 1) +
                  ' more ' +
                  (late.length === 2 ? 'table is' : 'tables are') +
                  ' late.'}
            </p>
          </div>
          <DesignButton
            tone="primary"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                try {
                  await api('orderAction', {
                    token,
                    params: { ...scope, orderId: oldest.id },
                    body: { action: 'accept', version: oldest.version },
                  });
                } finally {
                  live.reload();
                }
              })
            }
          >
            Start cooking
          </DesignButton>
        </section>
      )}
      <TaskStatus task={action} />
      <div className="today-columns">
        <div>
          <section className="v2-card">
            <header className="today-card-title">
              <h3>Tables right now</h3>
              <button
                type="button"
                className="v2-text"
                onClick={openOperations}
              >
                Open live service
              </button>
            </header>
            <ReadStatus {...live} />
            {live.data && !tables.length && <p>No tables at this location.</p>}
            {Boolean(tables.length) && (
              <>
                <div
                  className="today-counters"
                  role="group"
                  aria-label="Highlight tables by status"
                >
                  {(Object.keys(states) as State[]).map((state) => (
                    <button
                      type="button"
                      key={state}
                      aria-pressed={selected === state}
                      onClick={() =>
                        select(selected === state ? undefined : state)
                      }
                    >
                      <StatusIcon state={state} />
                      <span>
                        <strong>
                          {
                            tables.filter((entry) => entry.state === state)
                              .length
                          }
                        </strong>
                        {states[state].label}
                      </span>
                    </button>
                  ))}
                </div>
                <ul className="today-tables">
                  {tables.map(({ table, order, state }) => (
                    <li
                      key={table.id}
                      data-status={state}
                      data-muted={Boolean(selected && selected !== state)}
                    >
                      <div>
                        <strong>{table.label}</strong>
                        {state && <StatusIcon state={state} />}
                      </div>
                      <p>
                        {state
                          ? state === 'new'
                            ? 'New order'
                            : states[state].label
                          : !table.active
                            ? 'Inactive'
                            : table.session
                              ? 'Seated'
                              : 'Free'}
                      </p>
                      {order && (
                        <small>
                          {minutes(order, now)} min{' '}
                          <span>
                            {menuPrice(
                              table.session?.orderedMinor ?? order.totalMinor,
                              order.currency,
                            )}
                          </span>
                        </small>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          {summary && (
            <section className="v2-card">
              <h3>Selling the most</h3>
              {summary.items.length ? (
                <ol className="today-ranked">
                  {summary.items.slice(0, 5).map((item, i) => (
                    <li key={item.label}>
                      <strong>{i + 1}</strong>
                      <div>
                        <div>
                          <b>{item.label}</b>
                          <span>{item.quantity} ordered</span>
                        </div>
                        <meter
                          min={0}
                          max={Math.max(1, summary.items[0]?.quantity ?? 1)}
                          value={item.quantity}
                          aria-label={item.label}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No dishes ordered today.</p>
              )}
            </section>
          )}
        </div>
        <div>
          <section className="v2-card">
            <h3>Order value today</h3>
            <ReadStatus {...report} />
            {summary && (
              <>
                <strong className="today-sales">
                  {menuPrice(summary.orderedMinor, summary.currency)}
                </strong>
                <dl className="today-facts">
                  <div>
                    <dt>Orders</dt>
                    <dd>{summary.orders}</dd>
                  </div>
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
                    <dt>Time from order to ready</dt>
                    <dd>
                      {summary.averagePrepSeconds == null
                        ? '—'
                        : Math.round(summary.averagePrepSeconds / 60) + ' min'}
                    </dd>
                  </div>
                </dl>
              </>
            )}
          </section>
          {summary && (
            <section className="v2-card">
              <h3>Busy hours</h3>
              <p>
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
                      style={{ height: (hour.orders / peak) * 150 + 'px' }}
                      data-peak={busiest?.hour === hour.hour}
                    />
                    <span>{String(hour.hour).padStart(2, '0')}:00</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
