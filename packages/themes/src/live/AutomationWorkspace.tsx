import { useState } from 'react';
import { api, money, mediaUrl } from './api.ts';
import type { Output, Scope } from './api.ts';
import { shareWhatsApp } from './sharing.ts';
import { usePolling } from './poll.ts';
import {
  Check,
  Confirm,
  Field,
  form,
  Panel,
  ReadStatus,
  Select,
  TaskStatus,
  useRead,
  useTask,
  value,
} from './ui.tsx';

export type BranchAccess = { token: string; scope: Scope };
type MenuItem = { id: string; name: string };

export function ProviderSettings({
  token,
  scope,
  founder = false,
}: BranchAccess & { founder?: boolean }) {
  const [mode, setMode] = useState<'standalone' | 'smartdukaan'>();
  const task = useTask();
  const request = useRead(
    (signal) =>
      api(founder ? 'founderIntegration' : 'ownerIntegration', {
        token,
        params: scope,
        signal,
      }),
    scope.branchId + founder,
  );
  const data = request.data;
  return (
    <Panel
      title="SmartDukaan integration"
      intro="Connection setup for this branch. Provider availability requires a verified contract."
    >
      <ReadStatus {...request} />
      {data && (
        <>
          <p>
            Operating mode{' '}
            <strong>
              {data.mode === 'standalone'
                ? 'Standalone'
                : 'SmartDukaan-connected'}
            </strong>
          </p>
          <p>
            Connection {data.health.replaceAll('_', ' ')}. Last check{' '}
            {data.checkedAt
              ? new Date(data.checkedAt).toLocaleString()
              : 'none'}
            . Last successful catalogue sync{' '}
            {data.lastSync ? new Date(data.lastSync).toLocaleString() : 'none'}.
          </p>
          <form
            className="live-form"
            onSubmit={(event) => {
              const fields = form(event);
              void task.run(async () => {
                await api(
                  founder ? 'saveFounderIntegration' : 'saveOwnerIntegration',
                  {
                    token,
                    params: scope,
                    body: {
                      organizationRef: value(fields, 'organization'),
                      branchRef: value(fields, 'branch'),
                      secretAlias: value(fields, 'alias'),
                      enabled: fields.has('enabled'),
                    },
                  },
                );
                request.reload();
              }, 'Connection configuration saved.');
            }}
          >
            <Field
              label="Provider organization reference"
              name="organization"
              required
              maxLength={120}
              defaultValue={data.configuration?.organizationRef ?? ''}
            />
            <Field
              label="Provider branch reference"
              name="branch"
              required
              maxLength={120}
              defaultValue={data.configuration?.branchRef ?? ''}
            />
            <Field
              label="Deployment credential alias"
              name="alias"
              required
              maxLength={64}
              autoComplete="off"
              pattern="[A-Z][A-Z0-9_]{2,63}"
            />
            <p className="live-muted">
              Enter the deployment reference only. The credential itself belongs
              in deployment-managed secrets.
            </p>
            <Check
              label="Enable this connection configuration"
              name="enabled"
              defaultChecked={data.configuration?.enabled ?? false}
            />
            <button disabled={task.busy}>Save connection</button>
          </form>
          {data.configuration && (
            <button
              type="button"
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  await api(
                    founder
                      ? 'checkFounderIntegration'
                      : 'checkOwnerIntegration',
                    { token, params: scope },
                  );
                  request.reload();
                }, 'Contract check recorded. Live provider verification is unavailable.')
              }
            >
              Check provider availability
            </button>
          )}
          {founder && (
            <div className="live-form">
              <Select
                label="Requested operating mode"
                value={mode ?? data.mode}
                onChange={(event) =>
                  setMode(
                    event.currentTarget.value === 'standalone'
                      ? 'standalone'
                      : 'smartdukaan',
                  )
                }
              >
                <option value="standalone">Standalone</option>
                <option value="smartdukaan">SmartDukaan-connected</option>
              </Select>
              {mode && mode !== data.mode && (
                <Confirm
                  text="Change operating mode"
                  disabled={task.busy}
                  action={() =>
                    void task.run(async () => {
                      await api('changeOperatingMode', {
                        token,
                        params: scope,
                        body: { mode },
                      });
                      setMode(undefined);
                      request.reload();
                    }, 'Operating mode updated.')
                  }
                />
              )}
            </div>
          )}
          <details>
            <summary>Provider capabilities and mappings</summary>
            <p>
              Table, item, variant and modifier mapping requires authenticated
              catalogue and table contracts.
            </p>
            <ul className="live-list">
              {data.capabilities.map((item) => (
                <li key={item.capability}>
                  {item.capability.replaceAll('_', ' ')} · {item.status}
                </li>
              ))}
            </ul>
          </details>
          <details>
            <summary>Delivery and reconciliation history</summary>
            {!data.operations.length && <p>No provider deliveries recorded.</p>}
            <ul className="live-list">
              {data.operations.map((item) => (
                <li key={item.id}>
                  {item.operation} · {item.providerState ?? item.delivery} ·{' '}
                  {item.attempts} attempts
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      <TaskStatus task={task} />
    </Panel>
  );
}

export function BranchAutomation({
  token,
  scope,
  items,
}: BranchAccess & { items: MenuItem[] }) {
  const request = useRead(
    (signal) => api('branchAutomation', { token, params: scope, signal }),
    scope.branchId,
  );
  const task = useTask();
  const record = request.data;
  return (
    <div className="business-stack">
      <Panel title="Restaurant automation">
        <ReadStatus {...request} />
        {record && (
          <AutomationForm
            record={record}
            token={token}
            scope={scope}
            items={items}
            task={task}
            reload={request.reload}
          />
        )}
        <TaskStatus task={task} />
        {record?.displayUrl && (
          <div className="live-actions">
            <a href={record.displayUrl} target="_blank" rel="noreferrer">
              Open read-only menu display
            </a>
            <a
              href={shareWhatsApp(record.displayUrl)}
              target="_blank"
              rel="noreferrer"
            >
              Share menu link on WhatsApp
            </a>
          </div>
        )}
      </Panel>
      <ProviderSettings token={token} scope={scope} />
    </div>
  );
}
type Settings = Output<'branchAutomation'>['settings'];

function AutomationForm({
  token,
  scope,
  items,
  record,
  task,
  reload,
}: BranchAccess & {
  items: MenuItem[];
  record: Output<'branchAutomation'>;
  task: ReturnType<typeof useTask>;
  reload: () => void;
}) {
  const { settings } = record;
  const [relationships, setRelationships] = useState(settings.recommendations);
  const [featured, setFeatured] = useState(settings.featured);
  const choices = (current: string) => [
    ...items,
    ...(current && !items.some((item) => item.id === current)
      ? [{ id: current, name: 'Item on another menu page' }]
      : []),
  ];
  return (
    <form
      className="live-form"
      onSubmit={(event) => {
        const data = form(event);
        const saved: Settings = {
          kitchenMinutes: Number(value(data, 'kitchen')),
          serviceMinutes: Number(value(data, 'service')),
          retentionDays: Number(value(data, 'retention')),
          whatsapp: value(data, 'whatsapp') || null,
          message: value(data, 'message'),
          displayEnabled: data.has('display'),
          featured,
          recommendations: relationships.filter((row) => row.item && row.addOn),
        };
        void task.run(async () => {
          await api('saveAutomation', { token, params: scope, body: saved });
          reload();
        }, 'Automation settings saved.');
      }}
    >
      <div className="live-grid">
        <Field
          name="kitchen"
          label="Overdue kitchen ticket minutes (0 disables)"
          type="number"
          min={0}
          max={180}
          required
          defaultValue={settings.kitchenMinutes}
        />
        <Field
          name="service"
          label="Unresolved service reminder minutes (0 disables)"
          type="number"
          min={0}
          max={180}
          required
          defaultValue={settings.serviceMinutes}
        />
        <Field
          name="retention"
          label="Notification retention in days"
          type="number"
          min={1}
          max={30}
          required
          defaultValue={settings.retentionDays}
        />
        <Field
          name="whatsapp"
          label="WhatsApp international number"
          type="tel"
          pattern="\\+[1-9][0-9]{6,14}"
          placeholder="+919876543210"
          defaultValue={settings.whatsapp ?? ''}
        />
        <Field
          name="message"
          label="WhatsApp prefilled message"
          maxLength={240}
          defaultValue={settings.message}
        />
      </div>
      <Check
        name="display"
        label="Enable public read-only menu display"
        defaultChecked={settings.displayEnabled}
      />
      <fieldset>
        <legend>Featured dishes</legend>
        <p>Select up to 12 dishes in this menu page.</p>
        <div className="live-grid">
          {items.map((item) => (
            <Check
              key={item.id}
              label={item.name}
              checked={featured.includes(item.id)}
              disabled={featured.length === 12 && !featured.includes(item.id)}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setFeatured((previous) =>
                  checked
                    ? [...previous, item.id]
                    : previous.filter((id) => id !== item.id),
                );
              }}
            />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Suggested add-ons</legend>
        {relationships.map((row, index) => (
          <div className="live-row" key={index}>
            <Select
              label={'Dish ' + (index + 1)}
              value={row.item}
              onChange={(event) => {
                const item = event.currentTarget.value;
                setRelationships((previous) =>
                  previous.map((entry, i) =>
                    i === index ? { ...entry, item } : entry,
                  ),
                );
              }}
            >
              <option value="">Choose dish</option>
              {choices(row.item).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
            <Select
              label={'Suggested dish ' + (index + 1)}
              value={row.addOn}
              onChange={(event) => {
                const addOn = event.currentTarget.value;
                setRelationships((previous) =>
                  previous.map((entry, i) =>
                    i === index ? { ...entry, addOn } : entry,
                  ),
                );
              }}
            >
              <option value="">Choose add-on</option>
              {choices(row.addOn).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() =>
                setRelationships((previous) =>
                  previous.filter((_, i) => i !== index),
                )
              }
            >
              Remove suggestion
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={relationships.length >= 24}
          onClick={() =>
            setRelationships((previous) => [
              ...previous,
              { item: '', addOn: '' },
            ])
          }
        >
          Add suggestion
        </button>
      </fieldset>
      <p className="live-muted">
        Restaurant hours and category and item schedules use the existing
        Profile and Menu settings.
      </p>
      <button disabled={task.busy}>Save automation settings</button>
    </form>
  );
}

export function FounderDemo({ token }: { token: string }) {
  const setting = useRead(
    (signal) => api('founderDemo', { token, signal }),
    'founder-demo',
  );
  const task = useTask();
  return (
    <Panel
      title="Demonstration mode"
      intro="The public demo uses isolated sample data and offers no live actions."
    >
      <ReadStatus {...setting} />
      {setting.data && (
        <button
          disabled={task.busy}
          onClick={() =>
            void task.run(async () => {
              await api('saveFounderDemo', {
                token,
                body: { enabled: !setting.data?.enabled },
              });
              setting.reload();
            }, 'Demo setting updated.')
          }
        >
          {setting.data.enabled ? 'Disable demo' : 'Enable demo'}
        </button>
      )}
      {setting.data?.enabled && (
        <p>
          Open the customer application with <code>?demo=1</code> to view the
          synthetic menu.
        </p>
      )}
      <TaskStatus task={task} />
    </Panel>
  );
}

export function FounderAutomation({ token }: { token: string }) {
  const [scope, setScope] = useState<Scope>();
  const alerts = useRead(
    (signal) => api('technicalAlerts', { token, signal }),
    'technical-alerts',
  );
  return (
    <div className="business-stack">
      <FounderDemo token={token} />
      <Panel
        title="Technical alerts"
        intro="Optional Telegram delivery uses server-side founder configuration."
      >
        <ReadStatus {...alerts} />
        {alerts.data?.items.length === 0 && (
          <p>No technical warnings recorded.</p>
        )}
        <ul className="live-list">
          {alerts.data?.items.map((item) => (
            <li key={item.kind}>
              <strong>{item.kind.replaceAll('_', ' ')}</strong>
              <span>
                {item.count} observations ·{' '}
                {new Date(item.seenAt).toLocaleString()}
              </span>
              {item.sentAt && (
                <span>
                  Last Telegram delivery{' '}
                  {new Date(item.sentAt).toLocaleString()}
                </span>
              )}
            </li>
          ))}
        </ul>
        <button type="button" onClick={alerts.reload}>
          Refresh warnings
        </button>
      </Panel>
      <Panel title="Branch integration control">
        <form
          className="live-form"
          onSubmit={(event) => {
            const fields = form(event);
            setScope({
              restaurantId: value(fields, 'restaurant').trim(),
              branchId: value(fields, 'branch').trim(),
            });
          }}
        >
          <Field
            label="Restaurant ID"
            name="restaurant"
            required
            maxLength={36}
          />
          <Field label="Branch ID" name="branch" required maxLength={36} />
          <button>Open integration settings</button>
        </form>
      </Panel>
      {scope && (
        <ProviderSettings
          key={scope.restaurantId + scope.branchId}
          token={token}
          scope={scope}
          founder
        />
      )}
    </div>
  );
}

export function DigitalMenu({ id }: { id: string }) {
  const request = usePolling(
    (signal) => api('digitalMenu', { params: { displayId: id }, signal }),
    id,
    120_000,
  );
  const menu = request.error ? undefined : request.data;
  return (
    <section className="tv-menu" aria-label="Digital menu">
      <header className="tv-heading">
        <div>
          <p>{menu?.branch}</p>
          <h2>{menu?.restaurant ?? 'Digital menu'}</h2>
        </div>
        {menu && <span>{menu.open ? 'Open now' : 'Currently closed'}</span>}
      </header>
      <ReadStatus {...request} />
      {menu && (
        <>
          <div className="tv-courses">
            {[...new Set(menu.items.map((item) => item.category))].map(
              (category) => (
                <section key={category}>
                  <h3>{category || 'Menu items'}</h3>
                  <ul>
                    {menu.items
                      .filter((item) => item.category === category)
                      .map((item) => {
                        const image = mediaUrl(item.imageUrl);
                        return (
                          <li key={item.id}>
                            {image && menu.featured.includes(item.id) && (
                              <img
                                src={image}
                                width={80}
                                height={60}
                                alt=""
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.hidden = true;
                                }}
                              />
                            )}
                            <strong>{item.name}</strong>
                            <span>
                              {money(
                                item.priceMinor,
                                menu.currency,
                                menu.language,
                              )}
                            </span>
                          </li>
                        );
                      })}
                  </ul>
                </section>
              ),
            )}
          </div>
          <footer>
            {menu.contact.whatsapp && (
              <a
                href={shareWhatsApp(
                  menu.contact.message,
                  menu.contact.whatsapp,
                )}
                target="_blank"
                rel="noreferrer"
              >
                Contact on WhatsApp
              </a>
            )}
            <button type="button" onClick={request.reload}>
              Refresh menu
            </button>
          </footer>
        </>
      )}
    </section>
  );
}
