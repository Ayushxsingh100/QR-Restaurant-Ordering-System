import { lazy, Suspense, useRef, useState } from 'react';
import { id } from '@dineflow/contracts';
import { api } from './api.ts';
import type { Output } from './api.ts';
import { AccountActions, Auth } from './Auth.tsx';
import type { AccountTools } from './Auth.tsx';
import {
  BrandingFields,
  BranchFields,
  Hours,
  ProfileFields,
  readBranding,
  readBranch,
  readProfile,
} from './profile.tsx';
import { eligible, keyOf, themeName } from './themeMetadata.ts';
import { invitationLink } from './sharing.ts';
import {
  Field,
  form,
  Loading,
  Panel,
  ReadStatus,
  Select,
  TaskStatus,
  useRead,
  useTask,
  value,
  Workbench,
} from './ui.tsx';

const Studio = lazy(() => import('./Studio.tsx'));
const FounderBusiness = lazy(() => import('./FounderBusiness.tsx'));
const FounderAutomation = lazy(async () => ({
  default: (await import('./AutomationWorkspace.tsx')).FounderAutomation,
}));
const VisualStudio = lazy(() => import('./VisualStudio.tsx'));
type Created = Output<'onboard'>;
type RecordView = {
  restaurant: Created['restaurant'];
  branch?: Created['branch'];
};
const steps = [
  'Restaurant profile',
  'First branch',
  'Operating hours & branding',
  'Review & create',
] as const;

function Onboard({
  token,
  complete,
}: {
  token: string;
  complete: (record: RecordView) => void;
}) {
  const [step, setStep] = useState(0);
  const [review, setReview] = useState<{
    restaurant: string;
    location: string;
    owner: string;
    email: string;
  }>();
  const [receipt, setReceipt] = useState<Created>();
  const draft = useRef<{ signature: string; key: string }>(undefined);
  const task = useTask();
  const fields = useRef<HTMLFormElement>(null);

  if (receipt) return <OnboardReceipt token={token} receipt={receipt} />;
  return (
    <Panel
      title="Restaurant onboarding"
      intro="Create a restaurant and its first branch, then share the owner invitation securely."
    >
      <ol className="live-steps">
        {steps.map((name, index) => (
          <li key={name} aria-current={index === step ? 'step' : undefined}>
            {name}
          </li>
        ))}
      </ol>
      <form
        ref={fields}
        className="live-form"
        onSubmit={(e) => {
          const data = form(e);
          if (step !== steps.length - 1) return;
          const body = {
            profile: readProfile(data),
            branch: readBranch(data),
            mode: 'standalone' as const,
            owner: {
              name: value(data, 'ownerName'),
              email: value(data, 'ownerEmail'),
            },
          };
          const signature = JSON.stringify(body);
          if (draft.current?.signature !== signature)
            draft.current = { signature, key: crypto.randomUUID() };
          const key = draft.current.key;
          void task.run(async () => {
            const result = await api('onboard', {
              token,
              body,
              idempotencyKey: key,
            });
            setReceipt(result);
            complete({ restaurant: result.restaurant, branch: result.branch });
          });
        }}
      >
        <fieldset hidden={step !== 0} data-step="0">
          <legend>Restaurant profile</legend>
          <ProfileFields />
        </fieldset>
        <fieldset hidden={step !== 1} data-step="1">
          <legend>First branch</legend>
          <BranchFields />
          <div className="live-grid">
            <Field
              label="Owner full name"
              name="ownerName"
              required
              maxLength={100}
            />
            <Field
              label="Owner email"
              name="ownerEmail"
              required
              type="email"
            />
          </div>
        </fieldset>
        <fieldset hidden={step !== 2} data-step="2">
          <legend>Guest presentation</legend>
          <Hours name="Operating hours" />
          <BrandingFields hideLogo />
          <p className="live-muted">
            You can upload the restaurant logo after creating the first
            location.
          </p>
        </fieldset>
        <fieldset hidden={step !== 3} data-step="3">
          <legend>Review restaurant and owner</legend>
          {review && (
            <dl className="live-facts">
              <div>
                <dt>Restaurant</dt>
                <dd>{review.restaurant}</dd>
              </div>
              <div>
                <dt>First location</dt>
                <dd>{review.location}</dd>
              </div>
              <div>
                <dt>Owner invitation</dt>
                <dd>
                  {review.owner} · {review.email}
                </dd>
              </div>
            </dl>
          )}
          <p className="live-muted">
            The owner invitation is created with the restaurant. You can choose
            a published theme after creating the restaurant.
          </p>
        </fieldset>
        <div className="live-actions">
          {step > 0 && (
            <button
              type="button"
              disabled={task.busy}
              onClick={() => setStep(step - 1)}
            >
              Back
            </button>
          )}
          {step < steps.length - 1 ? (
            <button
              key="continue"
              className="live-primary"
              type="button"
              onClick={() => {
                const inputs = fields.current?.querySelectorAll<
                  HTMLInputElement | HTMLSelectElement
                >(
                  '[data-step="' +
                    step +
                    '"] input, [data-step="' +
                    step +
                    '"] select',
                );
                if (
                  inputs &&
                  Array.from(inputs).some((input) => !input.reportValidity())
                )
                  return;
                if (step === steps.length - 2 && fields.current) {
                  const data = new FormData(fields.current);
                  setReview({
                    restaurant: value(data, 'name'),
                    location: value(data, 'branchName'),
                    owner: value(data, 'ownerName'),
                    email: value(data, 'ownerEmail'),
                  });
                }
                setStep(step + 1);
              }}
            >
              Continue
            </button>
          ) : (
            <button key="create" className="live-primary" disabled={task.busy}>
              Create restaurant
            </button>
          )}
        </div>
      </form>
      <TaskStatus task={task} />
    </Panel>
  );
}

function OnboardReceipt({
  token,
  receipt,
}: {
  token: string;
  receipt: Created;
}) {
  const [visible, setVisible] = useState(false);
  const registry = useRead(
    (signal) => api('themeRegistry', { token, signal }),
    'onboarding-themes',
  );
  const task = useTask();
  const scope = {
    restaurantId: receipt.restaurant.id,
    branchId: receipt.branch.id,
  };
  const releases = registry.data
    ? eligible(registry.data, receipt.restaurant.id)
    : [];
  return (
    <Panel
      title="Restaurant created"
      intro="The restaurant and first branch are saved."
    >
      <dl className="live-facts">
        <dt>Restaurant</dt>
        <dd>{receipt.restaurant.name}</dd>
        <dt>First branch</dt>
        <dd>{receipt.branch.name}</dd>
        <dt>Invitation expiry</dt>
        <dd>{new Date(receipt.ownerInvitation.expiresAt).toLocaleString()}</dd>
      </dl>
      <p>
        Send the private invitation link to the owner. It lets them set a
        password and sign in.
      </p>
      <button
        type="button"
        disabled={task.busy}
        onClick={() =>
          void task.run(
            () =>
              navigator.clipboard.writeText(
                invitationLink(
                  receipt.ownerInvitation.invitationToken,
                  'owner',
                ),
              ),
            'Owner invitation link copied.',
          )
        }
      >
        Copy owner invitation link
      </button>
      <button
        type="button"
        aria-pressed={visible}
        onClick={() => setVisible(!visible)}
      >
        {visible ? 'Hide invitation' : 'Reveal owner invitation'}
      </button>
      {visible && (
        <output className="live-secret">
          {receipt.ownerInvitation.invitationToken}
        </output>
      )}
      <h3>Initial customer theme</h3>
      <ReadStatus {...registry} />
      {registry.data &&
        (releases.length ? (
          <form
            className="live-form"
            onSubmit={(e) => {
              const key = value(form(e), 'theme');
              const release = releases.find((item) => keyOf(item) === key);
              if (!release) return;
              void task.run(async () => {
                const previous = await api('themeAssignments', {
                  token,
                  params: scope,
                });
                await api('assignTheme', {
                  token,
                  params: scope,
                  body: {
                    branchId: null,
                    expectedRevision: previous.restaurant?.revision ?? 0,
                    theme: {
                      themeId: release.themeId,
                      version: release.version,
                    },
                  },
                });
              }, 'Restaurant theme assigned.');
            }}
          >
            <Select label="Choose published theme" name="theme" required>
              <option value="">Select a theme</option>
              {releases.map((item) => (
                <option key={keyOf(item)} value={keyOf(item)}>
                  {themeName(item.themeId)} v{item.version}
                </option>
              ))}
            </Select>
            <button className="live-primary" disabled={task.busy}>
              Assign restaurant theme
            </button>
          </form>
        ) : (
          <p>
            No published version is eligible. Guests use the bundled fallback
            until a theme is assigned.
          </p>
        ))}
      <TaskStatus task={task} />
    </Panel>
  );
}

function Configuration({
  token,
  restaurant,
  change,
}: {
  token: string;
  restaurant?: Created['restaurant'] | undefined;
  change: (record: RecordView) => void;
}) {
  const task = useTask();
  const [patchBrand, setPatchBrand] = useState(false);
  const [draft, setDraft] = useState<BodyForPolicy>();
  type BodyForPolicy = {
    restaurantId: string;
    status: 'active' | 'suspended';
    customization: 'founder-only' | 'branding';
    branding?: Created['restaurant']['branding'];
  };
  return (
    <Panel
      title="Restaurant configuration"
      intro="Set restaurant status and who may update branding. Enter both policy values for the selected restaurant."
    >
      <form
        className="live-form"
        onSubmit={(e) => {
          const data = form(e);
          const restaurantId = id.safeParse(value(data, 'restaurantId').trim());
          if (!restaurantId.success) {
            e.currentTarget
              .querySelector<HTMLInputElement>('[name=restaurantId]')
              ?.setCustomValidity('Enter the restaurant UUID.');
            e.currentTarget.reportValidity();
            return;
          }
          setDraft({
            restaurantId: restaurantId.data,
            status: value(data, 'status') === 'active' ? 'active' : 'suspended',
            customization:
              value(data, 'customization') === 'branding'
                ? 'branding'
                : 'founder-only',
            ...(patchBrand ? { branding: readBranding(data) } : {}),
          });
        }}
      >
        <Field
          label="Restaurant ID"
          name="restaurantId"
          required
          defaultValue={restaurant?.id}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
        />
        <div className="live-grid">
          <Select
            label="Restaurant status"
            name="status"
            required
            defaultValue={restaurant?.status ?? ''}
          >
            <option value="">Select status</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </Select>
          <Select
            label="Customization permissions"
            name="customization"
            required
            defaultValue={restaurant?.customization ?? ''}
          >
            <option value="">Select permission</option>
            <option value="founder-only">Founder only</option>
            <option value="branding">Owner may edit branding</option>
          </Select>
        </div>
        <label className="live-check">
          <input
            type="checkbox"
            checked={patchBrand}
            onChange={(e) => setPatchBrand(e.currentTarget.checked)}
          />
          Update restaurant branding
        </label>
        {patchBrand && <BrandingFields branding={restaurant?.branding} />}
        <button type="submit">Review policy changes</button>
      </form>
      {draft && (
        <div className="live-notice">
          <p className="live-wrap">
            {draft.restaurantId} · {draft.status} · {draft.customization}
            {draft.branding && ' · Branding update'}
          </p>
          <div className="live-actions">
            <button
              className="live-primary"
              disabled={task.busy}
              onClick={() =>
                void task.run(async () => {
                  const { restaurantId, ...body } = draft;
                  const result = await api('restaurantPolicy', {
                    token,
                    params: { restaurantId },
                    body,
                  });
                  change({ restaurant: result });
                  setDraft(undefined);
                }, 'Restaurant policy saved.')
              }
            >
              Apply policy
            </button>
            <button type="button" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <TaskStatus task={task} />
    </Panel>
  );
}

function Console({
  token,
  account,
  business,
  automation,
}: {
  token: string;
  account: AccountTools;
  business: boolean;
  automation: boolean;
}) {
  const [page, setPage] = useState<
    | 'directory'
    | 'onboard'
    | 'policy'
    | 'themes'
    | 'health'
    | 'visual'
    | 'automation'
  >('directory');
  const [studioOpened, setStudioOpened] = useState(false);
  const [unsavedTheme, setUnsavedTheme] = useState(false);
  const [designTarget, setDesignTarget] = useState<{
    id: string;
    name: string;
  }>();
  const [records, setRecords] = useState<RecordView[]>([]);
  const [selected, setSelected] = useState<RecordView>();
  const [onboardCycle, setOnboardCycle] = useState(0);
  const tabs = {
    directory: 'Restaurants',
    onboard: 'Onboarding',
    policy: 'Configuration',
    themes: business ? 'Theme releases' : 'Theme Studio',
    ...(business ? { visual: 'Theme Studio' } : { health: 'Service status' }),
    ...(automation ? { automation: 'System health' } : {}),
  } as const;
  function change(record: RecordView) {
    const existing = records.find(
      (item) => item.restaurant.id === record.restaurant.id,
    );
    const branch = record.branch ?? existing?.branch;
    const updated = {
      restaurant: record.restaurant,
      ...(branch ? { branch } : {}),
    };
    setRecords((previous) => [
      updated,
      ...previous.filter((item) => item.restaurant.id !== record.restaurant.id),
    ]);
    setSelected(updated);
  }
  function leaveForAccount(action: () => void) {
    if (
      !unsavedTheme ||
      window.confirm('Leave Theme Studio and discard unsaved edits?')
    )
      action();
  }
  const entries = Object.entries(tabs).map(([id, label]) => ({
    id: id as NonNullable<typeof page>,
    label,
  }));
  return (
    <Workbench
      label="Founder workspace"
      account={
        <AccountActions
          tools={{
            ...account,
            recovery: () => leaveForAccount(account.recovery),
            signOut: () => leaveForAccount(account.signOut),
          }}
        />
      }
      active={page}
      select={(next) => {
        if (next === 'visual') setStudioOpened(true);
        setPage(next);
      }}
      groups={[
        {
          label: 'Portfolio',
          entries: entries.filter(({ id }) =>
            ['directory', 'onboard', 'policy'].includes(id),
          ),
        },
        {
          label: 'Design',
          entries: entries.filter(
            ({ id }) => id === 'visual' || id === 'themes',
          ),
        },
        {
          label: 'System',
          entries: entries.filter(
            ({ id }) => id === 'automation' || id === 'health',
          ),
        },
      ]}
    >
      {page === 'automation' && automation && (
        <Suspense fallback={<Loading />}>
          <FounderAutomation token={token} />
        </Suspense>
      )}
      {business && (
        <div hidden={page !== 'directory'}>
          <Suspense fallback={<Loading />}>
            <FounderBusiness
              token={token}
              onboard={() => {
                setOnboardCycle((value) => value + 1);
                setPage('onboard');
              }}
              openLook={(tenant) => {
                setDesignTarget({ id: tenant.id, name: tenant.name });
                setStudioOpened(true);
                setPage('visual');
              }}
            />
          </Suspense>
        </div>
      )}
      {studioOpened && business && (
        <div hidden={page !== 'visual'}>
          <Suspense fallback={<Loading />}>
            <VisualStudio
              token={token}
              target={designTarget}
              onDirtyChange={setUnsavedTheme}
            />
          </Suspense>
        </div>
      )}
      {page === 'directory' && !business && (
        <Panel
          title="Restaurant directory"
          intro="Restaurants created or updated in this sign-in are shown here. A cross-restaurant directory and complete branch overview are unavailable in this API revision."
        >
          {records.length ? (
            <ul className="live-list">
              {records.map((record) => (
                <li key={record.restaurant.id}>
                  <strong>{record.restaurant.name}</strong>
                  <span>
                    {record.restaurant.status} · {record.restaurant.mode}
                  </span>
                  <span className="live-wrap">{record.restaurant.id}</span>
                  {record.branch && (
                    <span>
                      {record.branch.name} ·{' '}
                      {record.branch.active ? 'Active' : 'Inactive'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(record);
                      setPage('policy');
                    }}
                  >
                    Configure {record.restaurant.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(record);
                      setPage('themes');
                    }}
                  >
                    Themes for {record.restaurant.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No restaurants have been returned in this sign-in.</p>
          )}
          <div className="live-actions">
            <button
              className="live-primary"
              onClick={() => {
                setOnboardCycle((value) => value + 1);
                setPage('onboard');
              }}
            >
              Onboard restaurant
            </button>
            <button
              onClick={() => {
                setSelected(undefined);
                setPage('policy');
              }}
            >
              Configure by restaurant ID
            </button>
          </div>
        </Panel>
      )}
      <div hidden={page !== 'onboard'}>
        <Onboard key={onboardCycle} token={token} complete={change} />
      </div>
      {page === 'policy' && (
        <Configuration
          key={selected?.restaurant.id ?? ''}
          token={token}
          restaurant={selected?.restaurant}
          change={change}
        />
      )}
      {page === 'themes' && (
        <Suspense fallback={<Loading label="Opening Theme Studio" />}>
          <Studio
            token={token}
            initialScope={
              selected
                ? {
                    restaurantId: selected.restaurant.id,
                    branchId: selected.branch?.id ?? '',
                  }
                : undefined
            }
          />
        </Suspense>
      )}
      {page === 'health' && (
        <Panel
          title="Service status"
          intro="Phase 1 API capability discovery completed."
        >
          <ul>
            <li>
              Kitchen processing and order submission are planned for Phase 2.
            </li>
            <li>SmartDukaan operations are unavailable.</li>
            <li>
              Infrastructure metrics and customer or revenue reporting are
              unavailable.
            </li>
          </ul>
        </Panel>
      )}
    </Workbench>
  );
}

export default function FounderApp({
  business,
  automation,
}: {
  business: boolean;
  automation: boolean;
}) {
  return (
    <Auth surface="founder" inlineTools>
      {(token, account) => (
        <Console
          token={token}
          account={account}
          business={business}
          automation={automation}
        />
      )}
    </Auth>
  );
}
