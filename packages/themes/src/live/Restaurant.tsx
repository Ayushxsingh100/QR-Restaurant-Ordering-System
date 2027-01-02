import { lazy, Suspense, useState } from 'react';
import { id } from '@dineflow/contracts';
import { api, ApiError } from './api.ts';
import type { Output, Scope } from './api.ts';
import { AccountActions, Auth } from './Auth.tsx';
import type { AccountTools } from './Auth.tsx';
import { uploadImage } from './uploadImage.ts';
import { SetupNavigation, SetupReadiness } from './RestaurantSetup.tsx';
import type { SetupStep } from './RestaurantSetup.tsx';
import { useWorkspaces, WorkspaceChoices } from './WorkspaceDiscovery.tsx';
import { BusinessStyle } from './BusinessDesign.tsx';
import { invitationLink } from './sharing.ts';
import {
  BranchFields,
  BrandingFields,
  Hours,
  ProfileFields,
  readBranch,
  readProfile,
} from './profile.tsx';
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

const Menu = lazy(() => import('./MenuAdmin.tsx'));
const Tables = lazy(() => import('./TableAdmin.tsx'));
const Operations = lazy(() => import('./Operations.tsx'));
const BusinessWorkspace = lazy(() => import('./BusinessWorkspace.tsx'));
const Appearance = lazy(async () => ({
  default: (await import('./BusinessWorkspace.tsx')).Branding,
}));
const AutomationWorkspace = lazy(async () => ({
  default: (await import('./AutomationWorkspace.tsx')).BranchAutomation,
}));
const Notifications = lazy(() => import('./Notifications.tsx'));
type Restaurant = Output<'getRestaurant'>;
type Branch = Output<'createBranch'>;
type Page =
  | 'profile'
  | 'branches'
  | 'staff'
  | 'menu'
  | 'tables'
  | 'operations'
  | 'business'
  | 'automation'
  | 'appearance'
  | 'setup';

export function initialWorkspace() {
  const params = new URLSearchParams(window.location.search);
  const restaurantId = id.safeParse(params.get('restaurant'));
  const branchId = id.safeParse(params.get('location'));
  return restaurantId.success && branchId.success
    ? { restaurantId: restaurantId.data, branchId: branchId.data }
    : undefined;
}

export function ContextPicker({
  onSelect,
  initial,
  branch = true,
}: {
  onSelect: (scope: Scope) => void;
  initial?: Scope;
  branch?: boolean;
}) {
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const data = form(e);
        const restaurantId = id.safeParse(value(data, 'restaurantId').trim());
        const branchId = id.safeParse(value(data, 'branchId').trim());
        e.currentTarget
          .querySelectorAll('input')
          .forEach((input) => input.setCustomValidity(''));
        if (!restaurantId.success || (branch && !branchId.success)) {
          const input = e.currentTarget.querySelector<HTMLInputElement>(
            !restaurantId.success ? '[name=restaurantId]' : '[name=branchId]',
          );
          input?.setCustomValidity(
            'Enter the full UUID provided by your administrator.',
          );
          input?.reportValidity();
          return;
        }
        onSelect({
          restaurantId: restaurantId.data,
          branchId: branchId.success ? branchId.data : '',
        });
      }}
    >
      <div className="live-grid">
        <Field
          label="Restaurant ID"
          name="restaurantId"
          required
          defaultValue={initial?.restaurantId}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
        />
        {branch && (
          <Field
            label="Branch ID"
            name="branchId"
            required
            defaultValue={initial?.branchId}
            onInput={(e) => e.currentTarget.setCustomValidity('')}
          />
        )}
      </div>
      <button className="live-primary">Open workspace</button>
    </form>
  );
}

function Profile({
  token,
  scope,
  restaurant,
  setupSection,
  onSaved,
}: {
  token: string;
  scope: Scope;
  restaurant: Restaurant;
  setupSection: 'profile' | 'branding' | undefined;
  onSaved: (updated: Restaurant) => void;
}) {
  const task = useTask();
  const [current, setCurrent] = useState(restaurant);
  const [revision, setRevision] = useState(0);
  const [logo, setLogo] = useState(restaurant.branding.logoMediaId ?? '');
  const [logoFile, setLogoFile] = useState<File>();
  const upload = useTask();
  return (
    <Panel
      title={
        setupSection === 'branding'
          ? 'Restaurant branding'
          : 'Restaurant profile'
      }
      intro={
        current.mode === 'smartdukaan'
          ? 'Connected mode. Menu authority stays with SmartDukaan.'
          : 'Manage your public profile, operating hours and branding.'
      }
    >
      <form
        key={revision}
        className="live-form"
        onSubmit={(e) => {
          const body = readProfile(form(e));
          void task.run(async () => {
            const updated = await api('updateRestaurant', {
              token,
              params: scope,
              branchId: scope.branchId,
              body,
            });
            setCurrent(updated);
            setRevision((value) => value + 1);
            onSaved(updated);
          }, 'Restaurant profile saved.');
        }}
      >
        <div hidden={setupSection === 'branding'}>
          <ProfileFields profile={current} lockCurrency />
          <Hours initial={current.hours} name="Operating hours" />
        </div>
        <div hidden={setupSection === 'profile'}>
          <BrandingFields
            branding={current.branding}
            readOnly={current.customization === 'founder-only'}
            logoId={logo}
            onLogoChange={setLogo}
          />
          {current.customization === 'branding' &&
            current.mode === 'standalone' && (
              <fieldset>
                <legend>Upload a logo</legend>
                <Field
                  label="Logo image (up to 2 MiB)"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) =>
                    setLogoFile(event.currentTarget.files?.[0])
                  }
                />
                <button
                  type="button"
                  disabled={!logoFile || upload.busy}
                  onClick={() => {
                    if (logoFile)
                      void upload.run(
                        async () =>
                          setLogo(
                            (await uploadImage(logoFile, token, scope)).id,
                          ),
                        'Logo uploaded. Save the profile to use it.',
                      );
                  }}
                >
                  Upload logo
                </button>
                <TaskStatus task={upload} />
              </fieldset>
            )}
          {current.customization === 'founder-only' && (
            <p className="live-muted">
              Branding changes require Founder administration.
            </p>
          )}
          <p className="live-muted">
            Theme versions and assignments are managed in Founder Theme Studio.
          </p>
        </div>
        <button className="live-primary" disabled={task.busy || upload.busy}>
          Save profile
        </button>
      </form>
      <TaskStatus task={task} />
    </Panel>
  );
}

function BranchEditor({
  token,
  scope,
  current,
  reload,
}: {
  token: string;
  scope: Scope;
  current?: Branch;
  reload: () => void;
}) {
  const task = useTask();
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const target = e.currentTarget;
        const body = readBranch(form(e));
        void task.run(
          async () => {
            if (current)
              await api('updateBranch', {
                token,
                params: { ...scope, branchId: current.id },
                body,
              });
            else {
              await api('createBranch', {
                token,
                params: scope,
                branchId: scope.branchId,
                body,
              });
              target.reset();
            }
            reload();
          },
          current ? 'Branch saved.' : 'Branch created.',
        );
      }}
    >
      <BranchFields branch={current} />
      <button disabled={task.busy}>
        {current ? 'Save branch' : 'Create branch'}
      </button>
      <TaskStatus task={task} />
    </form>
  );
}

function Branches({
  token,
  scope,
  open,
}: {
  token: string;
  scope: Scope;
  open: (scope: Scope) => void;
}) {
  const [cursor, setCursor] = useState<string>();
  const request = useRead(
    (signal) =>
      api('listBranches', {
        token,
        params: scope,
        branchId: scope.branchId,
        query: cursor ? { cursor } : {},
        signal,
      }),
    scope.branchId + ':' + cursor,
  );
  return (
    <Panel title="Branches">
      <ReadStatus {...request} />
      {request.data && (
        <>
          {request.data.items.length === 0 && <p>No branches on this page.</p>}
          {request.data.items.map((branch) => (
            <details key={branch.id}>
              <summary>
                {branch.name} · {branch.active ? 'Active' : 'Inactive'}
              </summary>
              <p className="live-wrap">{branch.id}</p>
              <BranchEditor
                token={token}
                scope={scope}
                current={branch}
                reload={request.reload}
              />
              {branch.id !== scope.branchId && (
                <button onClick={() => open({ ...scope, branchId: branch.id })}>
                  Open {branch.name}
                </button>
              )}
            </details>
          ))}
          <div className="live-actions">
            {cursor && (
              <button onClick={() => setCursor(undefined)}>First page</button>
            )}
            {request.data.nextCursor && (
              <button
                onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
              >
                Next page
              </button>
            )}
          </div>
        </>
      )}
      <details>
        <summary>Add a branch</summary>
        <BranchEditor token={token} scope={scope} reload={request.reload} />
      </details>
    </Panel>
  );
}

function Staff({ token, scope }: { token: string; scope: Scope }) {
  const [cursor, setCursor] = useState<string>();
  const request = useRead(
    (signal) =>
      api('listStaff', {
        token,
        params: scope,
        query: cursor ? { cursor } : {},
        signal,
      }),
    scope.branchId + ':' + cursor,
  );
  const task = useTask();
  const [invitation, setInvitation] = useState<
    Output<'inviteStaff'> & {
      role: 'manager' | 'kitchen' | 'waiter';
    }
  >();
  const roles = ['manager', 'kitchen', 'waiter'] as const;
  return (
    <Panel
      title="Staff access"
      intro="Invite staff and manage memberships for the selected branch."
    >
      <ReadStatus {...request} />
      {request.data && (
        <>
          <div
            className="product-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Staff directory"
          >
            <table className="product-table staff-table">
              <thead>
                <tr>
                  <th scope="col">Team member</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Access</th>
                </tr>
              </thead>
              <tbody>
                {request.data.items.map((member) => (
                  <tr key={member.staffId}>
                    <th scope="row">{member.name}</th>
                    <td className="staff-role">{member.role}</td>
                    <td>
                      <span
                        className="table-status"
                        data-status={member.active ? 'active' : 'inactive'}
                      >
                        {member.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      {member.role !== 'owner' ? (
                        <form
                          className="live-actions"
                          onSubmit={(e) => {
                            const values = form(e);
                            void task.run(async () => {
                              await api('updateStaff', {
                                token,
                                params: { ...scope, staffId: member.staffId },
                                body: {
                                  role: value(
                                    values,
                                    'role',
                                  ) as (typeof roles)[number],
                                  active: values.has('active'),
                                },
                              });
                              request.reload();
                            }, 'Staff access saved.');
                          }}
                        >
                          <Select
                            label={'Role for ' + member.name}
                            name="role"
                            defaultValue={member.role}
                          >
                            {roles.map((role) => (
                              <option key={role}>{role}</option>
                            ))}
                          </Select>
                          <label className="live-check">
                            <input
                              name="active"
                              type="checkbox"
                              defaultChecked={member.active}
                            />
                            Active
                          </label>
                          <button disabled={task.busy}>Save access</button>
                        </form>
                      ) : (
                        'Owner'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {request.data.items.length === 0 && (
            <p>No staff memberships on this page.</p>
          )}
          <div className="live-actions">
            {cursor && (
              <button onClick={() => setCursor(undefined)}>First page</button>
            )}
            {request.data.nextCursor && (
              <button
                onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
              >
                Next page
              </button>
            )}
          </div>
          <details>
            <summary>Invite staff</summary>
            <form
              className="live-form"
              onSubmit={(e) => {
                const target = e.currentTarget;
                const values = form(e);
                const role = value(values, 'role') as (typeof roles)[number];
                setInvitation(undefined);
                void task.run(async () => {
                  const receipt = await api('inviteStaff', {
                    token,
                    params: scope,
                    body: {
                      name: value(values, 'name'),
                      email: value(values, 'email'),
                      role,
                    },
                  });
                  setInvitation({ ...receipt, role });
                  target.reset();
                }, 'Invitation created.');
              }}
            >
              <Field label="Staff name" name="name" required maxLength={100} />
              <Field label="Staff email" name="email" type="email" required />
              <Select label="Role" name="role">
                {roles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </Select>
              <button className="live-primary" disabled={task.busy}>
                Create invitation
              </button>
            </form>
          </details>
        </>
      )}
      <TaskStatus task={task} />
      {invitation && (
        <div className="live-notice">
          <p>
            Share this one-time invitation securely with the staff member.
            Expires {new Date(invitation.expiresAt).toLocaleString()}.
          </p>
          <output className="live-secret">{invitation.invitationToken}</output>
          <button
            type="button"
            onClick={() =>
              void task.run(async () => {
                await navigator.clipboard.writeText(
                  invitationLink(invitation.invitationToken, invitation.role),
                );
              }, 'Invitation link copied.')
            }
          >
            Copy invitation link
          </button>
        </div>
      )}
    </Panel>
  );
}

function BranchWorkspace({
  token,
  account,
  scope,
  change,
  selectLocation,
  waiter,
  locationName,
  ordering,
  business,
  automation,
}: {
  token: string;
  account: AccountTools;
  scope: Scope;
  change: () => void;
  selectLocation: (scope: Scope) => void;
  waiter: boolean;
  locationName: string | undefined;
  ordering: boolean;
  business: boolean;
  automation: boolean;
}) {
  const profile = useRead(
    (signal) =>
      waiter
        ? Promise.resolve(undefined)
        : api('getRestaurant', {
            token,
            params: scope,
            branchId: scope.branchId,
            signal,
          }),
    scope.branchId + ':' + waiter,
  );
  const menu = useRead(
    (signal) =>
      waiter
        ? Promise.resolve(undefined)
        : api('listMenu', { token, params: scope, signal }),
    scope.branchId + ':' + waiter,
  );
  const tables = useRead(
    (signal) =>
      api('listTables', {
        token,
        params: scope,
        signal,
        ...(waiter && ordering ? { query: { limit: 1 } } : {}),
      }),
    scope.branchId + ':' + waiter + ':' + ordering,
  );
  const appearance = useRead(
    (signal) =>
      business
        ? api('appearanceSettings', { token, params: scope, signal })
        : Promise.resolve(undefined),
    scope.branchId + business,
  );
  const [page, setPage] = useState<Page>();
  const [savedProfile, setSavedProfile] = useState<Restaurant>();
  const restaurant = savedProfile ?? profile.data;
  const [setup, setSetup] = useState<SetupStep | undefined>(() =>
    new URLSearchParams(window.location.search).get('setup') === '1'
      ? 'profile'
      : undefined,
  );
  const [operations, setOperations] = useState<{
    page: 'orders' | 'tables' | 'service';
    table?: string | undefined;
  }>({ page: 'orders' });
  function openOperations(
    page: typeof operations.page = 'orders',
    table?: string,
  ) {
    setOperations({ page, table });
    setPage('operations');
  }
  const serviceOnly =
    waiter || Boolean(ordering && tables.data && !menu.data && !profile.data);
  const nav: { id: Page; label: string; access: boolean }[] = [
    {
      id: 'business',
      label: 'Today',
      access: business && Boolean(profile.data || menu.data),
    },
    {
      id: 'operations',
      label: 'Live service',
      access: ordering && Boolean(tables.data),
    },
    {
      id: 'profile',
      label: 'Profile & branding',
      access: Boolean(profile.data),
    },
    { id: 'branches', label: 'Branches', access: Boolean(profile.data) },
    {
      id: 'appearance',
      label: 'Appearance',
      access: business && Boolean(profile.data),
    },
    { id: 'staff', label: 'Staff', access: Boolean(profile.data) },
    { id: 'menu', label: 'Menu', access: Boolean(menu.data) },
    {
      id: 'tables',
      label: 'Tables & QR',
      access: Boolean(tables.data) && (!ordering || !serviceOnly),
    },
    {
      id: 'automation',
      label: 'Menu & reminders',
      access: automation && Boolean(profile.data),
    },
  ];
  nav.push({
    id: 'setup',
    label: 'Restaurant setup',
    access: Boolean(profile.data) && !waiter,
  });
  const available = nav.filter(
    (item) =>
      item.access &&
      (!waiter ||
        item.id === 'operations' ||
        (!ordering && item.id === 'tables')),
  );
  const setupActive = Boolean(setup && profile.data && !waiter);
  const setupPage = setup === 'branding' ? 'profile' : setup;
  const active =
    setupActive && setup === 'ready'
      ? undefined
      : (available.find((item) => item.id === (setupActive ? setupPage : page))
          ?.id ?? available[0]?.id);
  const pending = profile.pending || menu.pending || tables.pending;
  const denied = (
    waiter ? [tables.error] : [profile.error, menu.error, tables.error]
  ).every((error) => error instanceof ApiError && error.code === 'FORBIDDEN');
  const retry = () => {
    profile.reload();
    menu.reload();
    tables.reload();
  };
  return (
    <BusinessStyle appearance={appearance.data?.appearance}>
      <Workbench
        label="Restaurant workspace"
        account={<AccountActions tools={account} />}
        context={
          restaurant?.branding.displayName || restaurant?.name || locationName
        }
        actions={
          automation &&
          active && (
            <Suspense fallback={null}>
              <Notifications token={token} scope={scope} />
            </Suspense>
          )
        }
        active={setupActive ? 'setup' : active}
        select={(next) => {
          if (next === 'setup') {
            setSetup('profile');
            return;
          }
          if (next === 'operations') setOperations({ page: 'orders' });
          setSetup(undefined);
          setPage(next);
        }}
        groups={[
          {
            label: 'Service',
            entries: available.filter((item) =>
              ['business', 'operations', 'tables'].includes(item.id),
            ),
          },
          {
            label: 'Restaurant',
            entries: available.filter((item) =>
              ['menu', 'staff', 'branches'].includes(item.id),
            ),
          },
          {
            label: 'Settings',
            entries: available.filter((item) =>
              ['profile', 'appearance', 'automation', 'setup'].includes(
                item.id,
              ),
            ),
          },
        ]}
        tools={
          <div className="live-actions">
            <button type="button" onClick={change}>
              Switch location
            </button>
          </div>
        }
      >
        <div
          className={
            'business-stack' + (serviceOnly ? ' waiter-workspace' : '')
          }
        >
          {setupActive && setup && (
            <SetupNavigation
              current={setup}
              choose={setSetup}
              close={() => setSetup(undefined)}
            />
          )}
          {setupActive && setup === 'ready' && (
            <SetupReadiness token={token} scope={scope} />
          )}
          {pending && !active && !setupActive && (
            <Loading label="Checking workspace access" />
          )}
          {!pending && !active && !setupActive && (
            <Panel
              title={
                denied ? 'Access unavailable' : 'Could not open this workspace'
              }
              intro={
                denied
                  ? 'Your account has no supported permissions here. Choose another location or ask your restaurant owner.'
                  : 'Check your connection and try opening this location again.'
              }
            >
              <button onClick={retry}>Retry</button>
            </Panel>
          )}
          <Suspense fallback={<Loading />}>
            {active === 'automation' && (
              <AutomationWorkspace
                token={token}
                scope={scope}
                items={menu.data?.items ?? []}
              />
            )}
            {active === 'business' && (
              <BusinessWorkspace
                key={active}
                token={token}
                scope={scope}
                owner={Boolean(profile.data)}
                openOperations={openOperations}
              />
            )}
            {active === 'appearance' && (
              <Appearance
                token={token}
                scope={scope}
                appearanceChanged={appearance.reload}
              />
            )}
            {active === 'operations' && (
              <Operations
                token={token}
                scope={scope}
                initialPage={operations.page}
                initialTable={operations.table}
              />
            )}
            {active === 'profile' && restaurant && (
              <Profile
                token={token}
                scope={scope}
                restaurant={restaurant}
                setupSection={
                  setupActive && (setup === 'profile' || setup === 'branding')
                    ? setup
                    : undefined
                }
                onSaved={setSavedProfile}
              />
            )}
            {active === 'branches' && (
              <Branches token={token} scope={scope} open={selectLocation} />
            )}
            {active === 'staff' && <Staff token={token} scope={scope} />}
            {active === 'menu' && menu.data && (
              <Menu
                token={token}
                scope={scope}
                initial={menu.data}
                mode={profile.data?.mode}
                currency={profile.data?.currency}
                ordering={ordering}
                business={business}
              />
            )}
            {active === 'tables' && tables.data && (
              <Tables
                token={token}
                scope={scope}
                initial={tables.data}
                management={Boolean(menu.data)}
                owner={Boolean(profile.data)}
                restaurant={profile.data}
                business={business}
                openSessions={
                  ordering ? () => openOperations('tables') : undefined
                }
                openTableOrders={
                  ordering
                    ? (table) => openOperations('orders', table)
                    : undefined
                }
              />
            )}
          </Suspense>
        </div>
      </Workbench>
    </BusinessStyle>
  );
}

function Owner({
  token,
  account,
  ordering,
  business,
  automation,
  workspaceDiscovery,
}: {
  token: string;
  account: AccountTools;
  ordering: boolean;
  business: boolean;
  automation: boolean;
  workspaceDiscovery: boolean;
}) {
  const legacyLink = initialWorkspace();
  const role = new URLSearchParams(window.location.search).get('role');
  const workRole =
    role === 'waiter' ? 'waiter' : role === 'owner' ? 'owner' : 'restaurant';
  const workspaces = useWorkspaces(
    token,
    workRole,
    workspaceDiscovery,
    legacyLink,
  );
  const { scope } = workspaces;
  const selected = workspaces.locations.find(
    (location) =>
      location.restaurantId === scope?.restaurantId &&
      location.branchId === scope.branchId,
  );
  return scope ? (
    <BranchWorkspace
      key={scope.restaurantId + scope.branchId}
      token={token}
      account={account}
      scope={scope}
      change={workspaces.switchWorkspace}
      selectLocation={workspaces.select}
      waiter={
        role === 'waiter' ||
        Boolean(selected?.roles.every((level) => level === 'waiter'))
      }
      locationName={selected?.branchName}
      ordering={ordering}
      business={business}
      automation={automation}
    />
  ) : (
    <>
      <WorkspaceChoices
        workspaces={workspaces}
        requestedLocation={legacyLink}
      />
      {workspaces.legacy && (
        <Panel title="Open your location">
          <ContextPicker onSelect={workspaces.select} />
        </Panel>
      )}
      <AccountActions tools={account} />
    </>
  );
}

export default function RestaurantApp({
  ordering,
  business,
  automation,
  workspaceDiscovery,
}: {
  ordering: boolean;
  business: boolean;
  automation: boolean;
  workspaceDiscovery: boolean;
}) {
  return (
    <Auth surface="restaurant-admin" inlineTools>
      {(token, account) => (
        <Owner
          token={token}
          account={account}
          ordering={ordering}
          business={business}
          automation={automation}
          workspaceDiscovery={workspaceDiscovery}
        />
      )}
    </Auth>
  );
}
