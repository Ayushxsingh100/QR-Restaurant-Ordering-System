import { useState } from 'react';
import { api } from './api.ts';
import type { Output, Scope } from './api.ts';
import {
  Check,
  Field,
  form,
  Panel,
  ReadStatus,
  TaskStatus,
  useRead,
  useTask,
  value,
} from './ui.tsx';

export type BranchAccess = { token: string; scope: Scope };
type MenuItem = { id: string; name: string };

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
      <Panel title="Featured dishes & reminders">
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
      </Panel>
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
  const [featured, setFeatured] = useState(settings.featured);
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
          displayEnabled: false,
          featured,
          recommendations: [],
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
      <p className="live-muted">
        Restaurant hours and category and item schedules use the existing
        Profile and Menu settings.
      </p>
      <button disabled={task.busy}>Save settings</button>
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
  const alerts = useRead(
    (signal) => api('technicalAlerts', { token, signal }),
    'technical-alerts',
  );
  return (
    <div className="business-stack">
      <FounderDemo token={token} />
      <Panel
        title="Technical alerts"
        intro="Review application and database warnings."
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
            </li>
          ))}
        </ul>
        <button type="button" onClick={alerts.reload}>
          Refresh warnings
        </button>
      </Panel>
    </div>
  );
}
