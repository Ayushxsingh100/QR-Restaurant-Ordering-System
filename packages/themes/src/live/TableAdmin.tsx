import { lazy, Suspense, useState } from 'react';
import { api, menuPrice } from './api.ts';
import type { Body, Output, Scope } from './api.ts';
import { BulkQr } from './FloorTools.tsx';
import { TableSession } from './Operations.tsx';
import { usePolling } from './poll.ts';
import { allRoomTables } from './room.ts';
import type { RoomTable } from './room.ts';
import {
  Check,
  Dialog,
  Field,
  form,
  Loading,
  Panel,
  TaskStatus,
  useTask,
  value,
} from './ui.tsx';

const QrCard = lazy(() => import('./QrCard.tsx'));
type Table = Output<'createTable'>;
type Access = { token: string; scope: Scope };

function TableEditor({
  token,
  scope,
  table,
  refresh,
}: Access & { table?: Table; refresh: () => void }) {
  const task = useTask();
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const target = e.currentTarget;
        const data = form(e);
        const body: Body<'createTable'> = {
          label: value(data, 'label'),
          seats: Number(value(data, 'seats')),
          sortOrder: Number(value(data, 'sortOrder')),
          active: data.has('active'),
          available: data.has('available'),
          floor: table?.floor ?? null,
        };
        void task.run(
          async () => {
            if (table)
              await api('updateTable', {
                token,
                params: { ...scope, tableId: table.id },
                body,
              });
            else {
              await api('createTable', { token, params: scope, body });
              target.reset();
            }
            refresh();
          },
          table ? 'Table saved.' : 'Table created.',
        );
      }}
    >
      <div className="live-grid">
        <Field
          label="Table label"
          name="label"
          maxLength={60}
          required
          defaultValue={table?.label}
        />
        <Field
          label="Seats"
          name="seats"
          type="number"
          min={1}
          max={100}
          required
          defaultValue={table?.seats ?? 2}
        />
        <Field
          label="Sort position"
          name="sortOrder"
          type="number"
          min={0}
          max={10000}
          required
          defaultValue={table?.sortOrder ?? 0}
        />
      </div>
      <div className="live-actions">
        <Check
          name="active"
          label="Table active"
          defaultChecked={table?.active ?? true}
        />
        <Check
          name="available"
          label="Allow ordering at this table"
          defaultChecked={table?.available ?? true}
        />
      </div>
      <button className="live-primary" disabled={task.busy}>
        {table ? 'Save table' : 'Create table'}
      </button>
      <TaskStatus task={task} />
    </form>
  );
}

function tableStatus(table: Table, room: RoomTable | undefined) {
  if (!table.active) return { state: 'off', label: 'Inactive' };
  if (!table.available) return { state: 'off', label: 'Ordering off' };
  if (room?.session?.unfinished)
    return { state: 'cooking', label: 'Order in progress' };
  if (room?.session) return { state: 'new', label: 'Seated' };
  return { state: 'ready', label: 'Available' };
}

function TableCards({
  token,
  scope,
  tables,
  management,
  owner,
  restaurant,
  openTableOrders,
  refresh,
}: Access & {
  tables: Table[];
  management: boolean;
  owner: boolean;
  restaurant: Output<'getRestaurant'> | undefined;
  openTableOrders?: ((table: string) => void) | undefined;
  refresh: () => void;
}) {
  const [selected, setSelected] = useState('');
  const live = usePolling(
    (signal) => allRoomTables(token, scope, signal),
    scope.branchId,
    12000,
    { token, scope },
  );
  const open = tables.find((table) => table.id === selected);
  const room = live.data?.find((table) => table.id === selected);
  return (
    <>
      <ul className="table-cards">
        {tables.map((table) => {
          const current = live.data?.find((entry) => entry.id === table.id);
          const status = tableStatus(table, current);
          return (
            <li key={table.id}>
              <button
                type="button"
                data-state={status.state}
                onClick={() => setSelected(table.id)}
              >
                <strong>{table.label}</strong>
                <span className="df-status" data-state={status.state}>
                  {status.label}
                </span>
                <small>
                  {table.seats} seats
                  {current?.session &&
                    ' · ' +
                      current.session.orderCount +
                      (current.session.orderCount === 1
                        ? ' order · '
                        : ' orders · ') +
                      menuPrice(
                        current.session.orderedMinor,
                        current.session.currency,
                      )}
                </small>
              </button>
            </li>
          );
        })}
      </ul>
      {open && (
        <Dialog title={open.label} close={() => setSelected('')}>
          {live.pending && <Loading label="Checking dining session" />}
          {live.disconnected && (
            <p role="status">Dining session updates are paused.</p>
          )}
          {room && (
            <section aria-label={'Dining session for ' + open.label}>
              <h3>Dining session</h3>
              <TableSession
                token={token}
                scope={scope}
                table={room}
                role={management ? 'manager' : 'waiter'}
                refresh={live.reload}
                history={
                  openTableOrders ? () => openTableOrders(open.id) : undefined
                }
              />
            </section>
          )}
          {management && (
            <>
              <Suspense fallback={<Loading label="Loading QR tools" />}>
                <QrCard
                  token={token}
                  scope={scope}
                  table={open}
                  owner={owner}
                  brand={restaurant?.branding}
                />
              </Suspense>
              <details>
                <summary>Edit table</summary>
                <TableEditor
                  token={token}
                  scope={scope}
                  table={open}
                  refresh={refresh}
                />
              </details>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}

export default function TableAdmin({
  token,
  scope,
  initial,
  management,
  owner,
  restaurant,
  business,
  openSessions,
  openTableOrders,
}: Access & {
  initial: Output<'listTables'>;
  management: boolean;
  owner: boolean;
  restaurant: Output<'getRestaurant'> | undefined;
  business: boolean;
  openSessions?: (() => void) | undefined;
  openTableOrders?: ((table: string) => void) | undefined;
}) {
  const [data, setData] = useState(initial);
  const [cursor, setCursor] = useState<string>();
  const page = useTask();
  const load = (next?: string) =>
    void page.run(async () => {
      setData(
        await api('listTables', {
          token,
          params: scope,
          query: next ? { cursor: next } : {},
        }),
      );
      setCursor(next);
    });
  if (restaurant?.mode === 'smartdukaan')
    return (
      <Panel
        title="Connected tables"
        intro="Standalone table and QR management is unavailable for this connected restaurant."
      />
    );
  const ordered = [...data.items].sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <Panel
      title="Tables & QR"
      intro="Manage your tables and print their permanent QR codes."
    >
      <TaskStatus task={page} />
      {openSessions && (
        <button type="button" onClick={openSessions}>
          Open live service
        </button>
      )}
      {!management && (
        <p className="live-muted">
          Table editing, QR controls and dining session actions require verified
          management access in this workspace.
        </p>
      )}
      {page.error != null && (
        <button type="button" onClick={() => load(cursor)}>
          Retry table refresh
        </button>
      )}
      {business && management && (
        <BulkQr
          token={token}
          scope={scope}
          tables={ordered}
          brand={restaurant?.branding.displayName ?? 'Restaurant'}
        />
      )}
      {management && (
        <details>
          <summary>Add table</summary>
          <TableEditor token={token} scope={scope} refresh={() => load()} />
        </details>
      )}
      {!ordered.length && <p>No tables on this page.</p>}
      <TableCards
        token={token}
        scope={scope}
        tables={ordered}
        management={management}
        owner={owner}
        restaurant={restaurant}
        openTableOrders={openTableOrders}
        refresh={() => load(cursor)}
      />
      <div className="live-actions">
        {cursor && (
          <button disabled={page.busy} onClick={() => load()}>
            First page
          </button>
        )}
        {data.nextCursor && (
          <button
            disabled={page.busy}
            onClick={() => load(data.nextCursor ?? undefined)}
          >
            Next page
          </button>
        )}
      </div>
    </Panel>
  );
}
