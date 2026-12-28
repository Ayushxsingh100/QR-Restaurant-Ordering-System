import { lazy, Suspense, useState } from 'react';
import { api, ApiError } from './api.ts';
import type { Body, Output, Scope } from './api.ts';
import { BulkQr, FloorEditor } from './FloorTools.tsx';
import {
  Check,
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
        const x = value(data, 'x');
        const y = value(data, 'y');
        const body: Body<'createTable'> = {
          label: value(data, 'label'),
          seats: Number(value(data, 'seats')),
          sortOrder: Number(value(data, 'sortOrder')),
          active: data.has('active'),
          available: data.has('available'),
          floor: x && y ? { x: Number(x), y: Number(y) } : null,
        };
        void task.run(
          async () => {
            if (Boolean(x) !== Boolean(y))
              throw new ApiError(
                'INVALID_INPUT',
                'Enter both floor coordinates or leave both blank.',
              );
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
        <Field
          label="Floor position X (%)"
          name="x"
          type="number"
          step="any"
          min={0}
          max={100}
          defaultValue={table?.floor?.x}
        />
        <Field
          label="Floor position Y (%)"
          name="y"
          type="number"
          step="any"
          min={0}
          max={100}
          defaultValue={table?.floor?.y}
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

function Dining({ token, scope, table }: Access & { table: Table }) {
  const [session, setSession] = useState<Output<'openDining'>>();
  const task = useTask();
  return (
    <div className="live-dining">
      {session ? (
        <div className="live-notice">
          <p>
            Dining session · {session.status}. Expires{' '}
            {new Date(session.expiresAt).toLocaleString()}.
          </p>
          {session.joinPin && (
            <p>
              Temporary guest PIN{' '}
              <output className="live-secret">{session.joinPin}</output>
            </p>
          )}
          {session.status === 'active' && (
            <button
              type="button"
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  const closed = await api('closeDining', {
                    token,
                    params: { ...scope, sessionId: session.id },
                  });
                  setSession({ ...closed, joinPin: null });
                }, 'Dining session closed.')
              }
            >
              Close dining session
            </button>
          )}
          {session.status === 'closed' && (
            <button type="button" onClick={() => setSession(undefined)}>
              Clear receipt
            </button>
          )}
        </div>
      ) : (
        table.active &&
        table.available && (
          <form
            className="live-form"
            onSubmit={(e) => {
              const data = form(e);
              void task.run(
                async () =>
                  setSession(
                    await api('openDining', {
                      token,
                      params: { ...scope, tableId: table.id },
                      body: {
                        durationMinutes: Number(value(data, 'duration')),
                        requirePin: data.has('pin'),
                      },
                    }),
                  ),
                'Dining session opened.',
              );
            }}
          >
            <div className="live-row">
              <Field
                label="Duration (minutes)"
                name="duration"
                required
                type="number"
                min={15}
                max={480}
                defaultValue={90}
              />
              <Check name="pin" label="Require guest PIN (optional)" />
              <button disabled={task.busy}>Open dining session</button>
            </div>
          </form>
        )
      )}
      <TaskStatus task={task} />
    </div>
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
}: Access & {
  initial: Output<'listTables'>;
  management: boolean;
  owner: boolean;
  restaurant: Output<'getRestaurant'> | undefined;
  business: boolean;
}) {
  const [data, setData] = useState(initial);
  const [cursor, setCursor] = useState<string>();
  const [selected, setSelected] = useState('');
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
  const floor = data.items.filter((table) => table.floor);
  const ordered = [...data.items].sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <Panel
      title="Tables & QR"
      intro="Manage table availability, printable QR cards and temporary dining access."
    >
      <TaskStatus task={page} />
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
        <FloorEditor
          tables={ordered}
          token={token}
          scope={scope}
          cursor={cursor}
          reload={() => load(cursor)}
          open={setSelected}
        />
      )}
      {business && management && (
        <BulkQr
          token={token}
          scope={scope}
          tables={ordered}
          brand={restaurant?.branding.displayName ?? 'Restaurant'}
        />
      )}
      {(!business || !management) && floor.length > 0 && (
        <section className="live-floor" aria-label="Branch floor plan">
          <h3>Floor plan</h3>
          <div className="live-map">
            {floor.map(
              (table) =>
                table.floor && (
                  <button
                    key={table.id}
                    type="button"
                    style={{
                      left:
                        'clamp(3rem, ' +
                        table.floor.x +
                        '%, calc(100% - 3rem))',
                      top:
                        'clamp(1.5rem, ' +
                        table.floor.y +
                        '%, calc(100% - 1.5rem))',
                    }}
                    aria-label={'Open table ' + table.label}
                    onClick={() => setSelected(table.id)}
                  >
                    {table.label}
                  </button>
                ),
            )}
          </div>
        </section>
      )}
      {management && (
        <details>
          <summary>Add table</summary>
          <TableEditor token={token} scope={scope} refresh={() => load()} />
        </details>
      )}
      {!ordered.length && <p>No tables on this page.</p>}
      {ordered.map((table) => (
        <details
          key={table.id}
          open={selected === table.id}
          onToggle={(e) => {
            if (e.currentTarget.open) setSelected(table.id);
            else
              setSelected((current) => (current === table.id ? '' : current));
          }}
        >
          <summary>
            {table.label} · {table.seats} seats ·{' '}
            {table.active ? 'Active' : 'Inactive'}
          </summary>
          {management && (
            <TableEditor
              token={token}
              scope={scope}
              table={table}
              refresh={() => load(cursor)}
            />
          )}
          {management && <Dining token={token} scope={scope} table={table} />}
          {management && selected === table.id && (
            <Suspense fallback={<Loading label="Loading QR tools" />}>
              <QrCard
                token={token}
                scope={scope}
                table={table}
                owner={owner}
                brand={restaurant?.branding}
              />
            </Suspense>
          )}
        </details>
      ))}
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
