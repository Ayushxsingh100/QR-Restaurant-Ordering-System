import { useState } from 'react';
import { businessFeature } from '@dineflow/contracts';
import { api } from './api.ts';
import type { Body, Output } from './api.ts';
import {
  AppearanceFields,
  BusinessStyle,
  downloadText,
  readAppearance,
} from './BusinessDesign.tsx';
import { ReportDetails } from './BusinessWorkspace.tsx';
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

type Tenant = Output<'founderDirectory'>['items'][number];
type Settings = Output<'founderDashboard'>['platform'];
function downloadRows(name: string, rows: (string | number | null)[][]) {
  downloadText(
    name,
    rows
      .map((row) =>
        row
          .map((cell) => {
            const label = String(cell ?? '');
            return (
              '"' +
              (/^[\s]*[=+@-]/.test(label) ? "'" + label : label).replaceAll(
                '"',
                '""',
              ) +
              '"'
            );
          })
          .join(','),
      )
      .join('\r\n'),
    'text/csv;charset=utf-8',
  );
}

function Policy({
  token,
  details,
  reload,
  thresholds,
}: {
  token: string;
  details: Output<'founderTenant'>;
  reload: () => void;
  thresholds: Settings['warningThresholds'];
}) {
  const { tenant, policy, usage } = details;
  const task = useTask();
  const params = { restaurantId: tenant.id };
  const limits = {
    maxBranches: ['Branches', usage.branches],
    maxTables: ['Tables', usage.tables],
    maxStaff: ['Staff accounts', usage.staff],
    maxUploadMiB: ['Media (MiB)', usage.uploadBytes / (1024 * 1024)],
  } as const;
  return (
    <>
      <dl className="live-operation-summary">
        {Object.entries(limits).map(([key, [label, used]]) => {
          const max = policy[key as keyof typeof limits];
          const percent = max === null ? 0 : (used / max) * 100;
          const warning = [...thresholds]
            .map(Number)
            .sort((a, b) => b - a)
            .find((mark) => percent >= mark);
          return (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {Math.round(used * 10) / 10}
                {max !== null ? ' / ' + max : ''}
              </dd>
              {warning && (
                <p role="status">{warning}% capacity threshold reached</p>
              )}
            </div>
          );
        })}
      </dl>
      <form
        className="live-form"
        onSubmit={(e) => {
          const data = form(e);
          const max = (field: string) =>
            value(data, field) === '' ? null : Number(value(data, field));
          const valid = value(data, 'valid');
          const themes = value(data, 'themes')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
          const next: Body<'putBusinessPolicy'> = {
            maxBranches: max('maxBranches'),
            maxTables: max('maxTables'),
            maxStaff: max('maxStaff'),
            maxUploadMiB: max('maxUploadMiB'),
            validUntil: valid ? new Date(valid).toISOString() : null,
            graceHours: Number(value(data, 'grace')),
            features: businessFeature.options.filter((feature) =>
              data.has(feature),
            ),
            permittedThemes: data.has('limitedThemes') ? themes : null,
            delegateThemes: data.has('delegate'),
            hidePlatformAllowed: data.has('whiteLabel'),
          };
          void task.run(async () => {
            await api('putBusinessPolicy', { token, params, body: next });
            reload();
          }, 'Entitlements saved.');
        }}
      >
        <h3>Operational entitlements</h3>
        <div className="live-grid">
          {Object.entries(limits).map(([key, [label]]) => (
            <Field
              key={key}
              name={key}
              label={'Maximum ' + label.toLowerCase()}
              type="number"
              min={1}
              max={10000}
              placeholder="Unlimited"
              defaultValue={policy[key as keyof typeof limits] ?? ''}
            />
          ))}
          <Field
            label="Valid through (local time)"
            type="datetime-local"
            name="valid"
            defaultValue={
              policy.validUntil
                ? new Date(
                    new Date(policy.validUntil).getTime() -
                      new Date(policy.validUntil).getTimezoneOffset() * 60000,
                  )
                    .toISOString()
                    .slice(0, 16)
                : ''
            }
          />
          <Field
            label="Grace period (hours)"
            type="number"
            name="grace"
            min={0}
            max={720}
            defaultValue={policy.graceHours}
            required
          />
        </div>
        <fieldset>
          <legend>Enabled features</legend>
          <div className="live-actions">
            {businessFeature.options.map((feature) => (
              <Check
                key={feature}
                label={feature[0]?.toUpperCase() + feature.slice(1)}
                name={feature}
                defaultChecked={policy.features.includes(feature)}
              />
            ))}
          </div>
        </fieldset>
        <Check
          label="Restrict theme IDs to this list"
          name="limitedThemes"
          defaultChecked={policy.permittedThemes !== null}
        />
        <Field
          label="Permitted theme IDs, comma separated"
          name="themes"
          defaultValue={policy.permittedThemes?.join(', ') ?? ''}
        />
        <Check
          label="Allow owners to select a published theme"
          name="delegate"
          defaultChecked={policy.delegateThemes}
        />
        <Check
          label="Allow owners to hide platform branding"
          name="whiteLabel"
          defaultChecked={policy.hidePlatformAllowed}
        />
        <button className="live-primary" disabled={task.busy}>
          Save entitlements
        </button>
      </form>
      <form
        className="live-form"
        onSubmit={(e) => {
          const data = form(e);
          void task.run(async () => {
            await api('restaurantPolicy', {
              token,
              params,
              body: {
                status:
                  value(data, 'status') === 'active' ? 'active' : 'suspended',
                customization:
                  value(data, 'customization') === 'branding'
                    ? 'branding'
                    : 'founder-only',
              },
            });
            reload();
          }, 'Restaurant policy saved.');
        }}
      >
        <h3>Activation and permissions</h3>
        <div className="live-grid">
          <Select
            label="Restaurant status"
            name="status"
            defaultValue={tenant.status}
            disabled={tenant.archived}
          >
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </Select>
          <Select
            label="Owner customization"
            name="customization"
            defaultValue={tenant.customization}
          >
            <option value="founder-only">Founder only</option>
            <option value="branding">Owner branding</option>
          </Select>
        </div>
        <button disabled={task.busy}>Save restaurant policy</button>
      </form>
      <details>
        <summary>
          {tenant.archived ? 'Restore archived tenant' : 'Archive restaurant'}
        </summary>
        <p>
          The restaurant will be suspended. Restaurant records and orders are
          retained.
        </p>
        <form
          className="live-form"
          onSubmit={(e) => {
            const data = form(e);
            void task.run(
              async () => {
                await api('setTenantArchive', {
                  token,
                  params,
                  body: {
                    archived: !tenant.archived,
                    slug: value(data, 'slug'),
                    reason: value(data, 'reason'),
                  },
                });
                reload();
              },
              tenant.archived
                ? 'Restaurant restored in suspended state.'
                : 'Restaurant archived.',
            );
          }}
        >
          <Field label={'Confirm slug ' + tenant.slug} name="slug" required />
          <Field
            label="Reason"
            name="reason"
            required
            minLength={4}
            maxLength={240}
          />
          <button className="live-danger" disabled={task.busy}>
            {tenant.archived ? 'Restore restaurant' : 'Confirm archive'}
          </button>
        </form>
      </details>
      <TaskStatus task={task} />
    </>
  );
}

function BranchOwners({
  token,
  restaurantId,
  branchId,
}: {
  token: string;
  restaurantId: string;
  branchId: string;
}) {
  const [cursor, setCursor] = useState<string>();
  const params = { restaurantId, branchId };
  const owners = useRead(
    (signal) =>
      api('branchOwners', {
        token,
        params,
        query: cursor ? { cursor } : {},
        signal,
      }),
    branchId + ':' + cursor,
  );
  const task = useTask();
  return (
    <>
      <ReadStatus {...owners} />
      {owners.data?.items.length === 0 && (
        <p>No staff owners on this branch page.</p>
      )}
      <ul className="live-list">
        {owners.data?.items.map((owner) => (
          <li key={owner.id}>
            <strong>{owner.name}</strong>
            <span>
              {owner.email} · {owner.active ? 'Active' : 'Inactive'}
            </span>
            <Confirm
              text={
                owner.active
                  ? 'Deactivate ' + owner.name
                  : 'Activate ' + owner.name
              }
              disabled={task.busy}
              action={() =>
                void task.run(async () => {
                  await api('branchOwnerAccess', {
                    token,
                    params: { ...params, staffId: owner.id },
                    body: { active: !owner.active },
                  });
                  owners.reload();
                }, 'Branch owner access updated.')
              }
            />
          </li>
        ))}
      </ul>
      <div className="live-actions">
        {cursor && (
          <button onClick={() => setCursor(undefined)}>First owner page</button>
        )}
        {owners.data?.nextCursor && (
          <button
            onClick={() => setCursor(owners.data?.nextCursor ?? undefined)}
          >
            More owners
          </button>
        )}
      </div>
      <TaskStatus task={task} />
    </>
  );
}

function TenantDetail({
  token,
  tenant,
  thresholds,
  changed,
}: {
  token: string;
  tenant: Tenant;
  thresholds: Settings['warningThresholds'];
  changed: () => void;
}) {
  const params = { restaurantId: tenant.id };
  const request = useRead(
    (signal) => api('founderTenant', { token, params, signal }),
    tenant.id,
  );
  const [cursor, setCursor] = useState<string>();
  const branches = useRead(
    (signal) =>
      api('founderBranches', {
        token,
        params,
        query: cursor ? { cursor } : {},
        signal,
      }),
    tenant.id + ':' + cursor,
  );
  const [invite, setInvite] = useState<string>();
  const [ownerBranch, setOwnerBranch] = useState('');
  const [report, setReport] = useState<Output<'founderSupport'>>();
  const task = useTask();
  const from = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const to = new Date().toISOString().slice(0, 10);
  function reload() {
    request.reload();
    changed();
  }
  return (
    <Panel title={tenant.name} intro={tenant.id}>
      <ReadStatus {...request} />
      <ReadStatus {...branches} />
      {request.data && (
        <>
          <p>
            {request.data.tenant.archived
              ? 'Archived'
              : request.data.tenant.status}{' '}
            · {request.data.tenant.mode} · {request.data.tenant.branches}{' '}
            branches
          </p>
          <Policy
            token={token}
            details={request.data}
            thresholds={thresholds}
            reload={reload}
          />
          <details>
            <summary>Branches and owner invitations</summary>
            <ul className="live-list">
              {branches.data?.items.map((branch) => (
                <li key={branch.id}>
                  <strong>{branch.name}</strong>
                  <span>{branch.active ? 'Active' : 'Inactive'}</span>
                  <code>{branch.id}</code>
                </li>
              ))}
            </ul>
            <div className="live-actions">
              {cursor && (
                <button onClick={() => setCursor(undefined)}>
                  First branch page
                </button>
              )}
              {branches.data?.nextCursor && (
                <button
                  onClick={() =>
                    setCursor(branches.data?.nextCursor ?? undefined)
                  }
                >
                  More branches
                </button>
              )}
            </div>
            <Select
              label="Branch for owner access"
              value={ownerBranch}
              onChange={(event) => setOwnerBranch(event.currentTarget.value)}
            >
              <option value="">Select a branch</option>
              {branches.data?.items.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
            {ownerBranch && (
              <BranchOwners
                key={ownerBranch}
                token={token}
                restaurantId={tenant.id}
                branchId={ownerBranch}
              />
            )}
            <form
              className="live-form"
              onSubmit={(e) => {
                const data = form(e);
                setInvite(undefined);
                void task.run(async () => {
                  const receipt = await api('provisionOwner', {
                    token,
                    params: { ...params, branchId: value(data, 'branch') },
                    body: {
                      name: value(data, 'name'),
                      email: value(data, 'email'),
                    },
                  });
                  setInvite(receipt.invitationToken);
                }, 'Owner invitation issued.');
              }}
            >
              <Select
                label="Branch for owner invitation"
                name="branch"
                required
              >
                <option value="">Select a branch</option>
                {branches.data?.items.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
              <Field
                label="Additional owner name"
                name="name"
                required
                maxLength={100}
              />
              <Field
                label="Additional owner email"
                name="email"
                type="email"
                required
              />
              <button className="live-primary" disabled={task.busy}>
                Issue owner invitation
              </button>
            </form>
            {invite && <output className="live-secret">{invite}</output>}
          </details>
          <details>
            <summary>Support access history</summary>
            {request.data.grants.length === 0 && (
              <p>No owner grants are recorded.</p>
            )}
            {request.data.grants.map((grant) => (
              <div className="live-panel" key={grant.id}>
                <strong>
                  {grant.branch} · {grant.reason}
                </strong>
                <p>
                  {grant.revokedAt
                    ? 'Revoked'
                    : new Date(grant.expiresAt) > new Date()
                      ? 'Authorized until ' +
                        new Date(grant.expiresAt).toLocaleString()
                      : 'Expired'}
                </p>
                {!grant.revokedAt && new Date(grant.expiresAt) > new Date() && (
                  <button
                    type="button"
                    disabled={task.busy}
                    onClick={() =>
                      void task.run(async () => {
                        setReport(
                          await api('founderSupport', {
                            token,
                            params: {
                              ...params,
                              grantId: grant.id,
                              branchId: grant.branchId,
                            },
                            body: { from, to },
                          }),
                        );
                      }, 'Support report access recorded.')
                    }
                  >
                    Open authorized 7-day report
                  </button>
                )}
              </div>
            ))}
            {report && <ReportDetails report={report} />}
          </details>
        </>
      )}
      <TaskStatus task={task} />
    </Panel>
  );
}

function Directory({
  token,
  thresholds,
  onboard,
}: {
  token: string;
  thresholds: Settings['warningThresholds'];
  onboard: () => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'suspended' | 'archived'>();
  const [cursor, setCursor] = useState<string>();
  const [tenant, setTenant] = useState<Tenant>();
  const request = useRead(
    (signal) =>
      api('founderDirectory', {
        token,
        query: {
          ...(search ? { search } : {}),
          ...(status ? { status } : {}),
          ...(cursor ? { cursor } : {}),
        },
        signal,
      }),
    search + ':' + status + ':' + cursor,
  );
  return (
    <>
      <Panel title="Restaurant directory">
        <form
          className="live-form"
          onSubmit={(e) => {
            const data = form(e);
            setSearch(value(data, 'search'));
            setStatus((value(data, 'status') || undefined) as typeof status);
            setCursor(undefined);
          }}
        >
          <div className="live-grid">
            <Field
              label="Search restaurants"
              name="search"
              type="search"
              maxLength={100}
            />
            <Select label="Status filter" name="status">
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
          <div className="live-actions">
            <button>Filter directory</button>
            <button type="button" className="live-primary" onClick={onboard}>
              Onboard restaurant
            </button>
            {!!request.data?.items.length && (
              <button
                type="button"
                onClick={() =>
                  downloadRows('restaurant-directory-page.csv', [
                    ['Name', 'Slug', 'Status', 'Branches'],
                    ...request.data!.items.map((row) => [
                      row.name,
                      row.slug,
                      row.archived ? 'archived' : row.status,
                      row.branches,
                    ]),
                  ])
                }
              >
                Export directory page CSV
              </button>
            )}
          </div>
        </form>
        <ReadStatus {...request} />
        {request.data && !request.data.items.length && (
          <p>No restaurants match this view.</p>
        )}
        {Boolean(request.data?.items.length) && (
          <div
            className="product-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Restaurant directory results"
          >
            <table className="product-table">
              <thead>
                <tr>
                  <th scope="col">Restaurant</th>
                  <th scope="col">Status</th>
                  <th scope="col">Locations</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {request.data?.items.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <span className="table-name">
                        <i aria-hidden="true">{row.name.slice(0, 1)}</i>
                        {row.name}
                      </span>
                    </th>
                    <td>
                      <span
                        className="table-status"
                        data-status={row.archived ? 'archived' : row.status}
                      >
                        {row.archived ? 'Archived' : row.status}
                      </span>
                    </td>
                    <td>{row.branches}</td>
                    <td>
                      <button type="button" onClick={() => setTenant(row)}>
                        Manage<span className="sr-only"> {row.name}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="live-actions">
          {cursor && (
            <button onClick={() => setCursor(undefined)}>
              First directory page
            </button>
          )}
          {request.data?.nextCursor && (
            <button
              onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
            >
              Next directory page
            </button>
          )}
        </div>
      </Panel>
      {tenant && (
        <TenantDetail
          key={tenant.id}
          token={token}
          tenant={tenant}
          thresholds={thresholds}
          changed={request.reload}
        />
      )}
    </>
  );
}

function Audit({ token }: { token: string }) {
  const [cursor, setCursor] = useState<string>();
  const [search, setSearch] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const request = useRead(
    (signal) =>
      api('founderAudit', {
        token,
        query: {
          ...(cursor ? { cursor } : {}),
          ...(search ? { search } : {}),
          ...(restaurantId ? { restaurantId } : {}),
        },
        signal,
      }),
    cursor + ':' + search + ':' + restaurantId,
  );
  return (
    <Panel title="Platform audit log">
      <form
        className="live-form"
        onSubmit={(e) => {
          const data = form(e);
          setSearch(value(data, 'search'));
          setRestaurantId(value(data, 'restaurant'));
          setCursor(undefined);
        }}
      >
        <div className="live-grid">
          <Field
            label="Search action or target"
            name="search"
            maxLength={100}
          />
          <Field label="Restaurant ID filter" name="restaurant" />
        </div>
        <div className="live-actions">
          <button>Filter audit</button>
          {!!request.data?.items.length && (
            <button
              type="button"
              onClick={() =>
                downloadRows('audit-page.csv', [
                  ['Event time', 'Actor', 'Action', 'Target'],
                  ...request.data!.items.map((item) => [
                    item.at,
                    item.actor,
                    item.action,
                    item.target,
                  ]),
                ])
              }
            >
              Export audit page CSV
            </button>
          )}
        </div>
      </form>
      <ReadStatus {...request} />
      {request.data && !request.data.items.length && (
        <p>No audit entries match.</p>
      )}
      <ul className="live-list">
        {request.data?.items.map((item) => (
          <li key={item.id}>
            <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
            <strong>{item.action}</strong>
            <code>{item.target ?? '—'}</code>
          </li>
        ))}
      </ul>
      <div className="live-actions">
        {cursor && (
          <button onClick={() => setCursor(undefined)}>First audit page</button>
        )}
        {request.data?.nextCursor && (
          <button
            onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
          >
            Next audit page
          </button>
        )}
      </div>
    </Panel>
  );
}

export default function FounderBusiness({
  token,
  onboard,
}: {
  token: string;
  onboard: () => void;
}) {
  const [page, setPage] = useState('Dashboard');
  const request = useRead(
    (signal) => api('founderDashboard', { token, signal }),
    'platform',
  );
  const task = useTask();
  const platform = request.data?.platform;
  return (
    <BusinessStyle appearance={platform?.appearance}>
      <div className="business-stack">
        <nav className="live-nav" aria-label="Platform business">
          {['Dashboard', 'Tenant directory', 'Audit', 'Platform settings'].map(
            (item) => (
              <button
                type="button"
                key={item}
                aria-current={page === item ? 'page' : undefined}
                onClick={() => setPage(item)}
              >
                {item}
              </button>
            ),
          )}
        </nav>
        <ReadStatus {...request} />
        {page === 'Dashboard' && request.data && (
          <section
            className="product-overview"
            aria-labelledby="founder-overview"
          >
            <header className="product-page-title">
              <div>
                <h2 id="founder-overview">Platform dashboard</h2>
                <p>Restaurant portfolio</p>
              </div>
              <button type="button" className="live-primary" onClick={onboard}>
                Onboard restaurant
              </button>
            </header>
            <dl className="live-operation-summary">
              <div>
                <dt>Restaurants</dt>
                <dd>{request.data.restaurants}</dd>
              </div>
              <div>
                <dt>Active restaurants</dt>
                <dd>{request.data.active}</dd>
              </div>
              <div>
                <dt>Archived restaurants</dt>
                <dd>{request.data.archived}</dd>
              </div>
              <div>
                <dt>Locations</dt>
                <dd>{request.data.branches}</dd>
              </div>
            </dl>
            <div className="founder-summary">
              <section className="founder-directory-link">
                <h3>Restaurant directory</h3>
                <p>
                  Find restaurants, view their locations, and manage access.
                </p>
                <button
                  type="button"
                  onClick={() => setPage('Tenant directory')}
                >
                  Open directory <span aria-hidden="true">↗</span>
                </button>
              </section>
              <details className="founder-health">
                <summary>System health</summary>
                <p>{request.data.release}</p>
                <dl className="live-facts">
                  <div>
                    <dt>Database</dt>
                    <dd>Reachable</dd>
                  </div>
                  <div>
                    <dt>API process uptime</dt>
                    <dd>{Math.floor(request.data.uptimeSeconds / 60)} min</dd>
                  </div>
                  <div>
                    <dt>Database storage</dt>
                    <dd>
                      {request.data.databaseBytes == null
                        ? 'Unavailable'
                        : Math.round(request.data.databaseBytes / 1048576) +
                          ' MiB'}
                    </dd>
                  </div>
                  <div>
                    <dt>Database budget in use</dt>
                    <dd>
                      {request.data.databasePercent == null
                        ? 'Budget unavailable'
                        : request.data.databasePercent + '%'}
                    </dd>
                  </div>
                  <div>
                    <dt>Media filesystem in use</dt>
                    <dd>
                      {request.data.storagePercent == null
                        ? 'Unavailable'
                        : request.data.storagePercent + '%'}
                    </dd>
                  </div>
                  <div>
                    <dt>Encrypted backup</dt>
                    <dd>
                      {request.data.backup?.state ?? 'Unavailable'}{' '}
                      {request.data.backup?.observedAt &&
                        new Date(
                          request.data.backup.observedAt,
                        ).toLocaleString()}
                    </dd>
                  </div>
                </dl>
                {request.data.capacityWarning && (
                  <p role="status">
                    Capacity reached the {request.data.capacityWarning}% warning
                    threshold.
                  </p>
                )}
                {request.data.backup && request.data.backup.state !== 'ok' && (
                  <p role="alert">
                    Review the latest encrypted backup result before an update.
                  </p>
                )}
              </details>
            </div>
          </section>
        )}
        {page === 'Tenant directory' && platform && (
          <Directory
            token={token}
            onboard={onboard}
            thresholds={platform.warningThresholds}
          />
        )}
        {page === 'Audit' && <Audit token={token} />}
        {page === 'Platform settings' && platform && (
          <Panel title="Platform settings">
            <form
              className="live-form"
              onSubmit={(e) => {
                const data = form(e);
                const themeId = value(data, 'theme').trim();
                const version = value(data, 'version').trim();
                void task.run(async () => {
                  await api('platformSettings', {
                    token,
                    body: {
                      name: value(data, 'name'),
                      appearance: readAppearance(data),
                      defaultTheme: themeId ? { themeId, version } : null,
                      warningThresholds: (
                        ['50', '70', '85', '95'] as const
                      ).filter((mark) => data.has(mark)),
                    },
                  });
                  request.reload();
                }, 'Platform settings saved.');
              }}
            >
              <Field
                label="Platform display name"
                name="name"
                required
                maxLength={100}
                defaultValue={platform.name}
              />
              <div className="live-grid">
                <Field
                  label="Global default published theme ID"
                  name="theme"
                  defaultValue={platform.defaultTheme?.themeId ?? ''}
                />
                <Field
                  label="Default theme version"
                  name="version"
                  defaultValue={platform.defaultTheme?.version ?? ''}
                />
              </div>
              <AppearanceFields appearance={platform.appearance} />
              <fieldset>
                <legend>Capacity warning thresholds</legend>
                <div className="live-actions">
                  {(['50', '70', '85', '95'] as const).map((mark) => (
                    <Check
                      key={mark}
                      label={mark + '% warning'}
                      name={mark}
                      defaultChecked={platform.warningThresholds.includes(mark)}
                    />
                  ))}
                </div>
              </fieldset>
              <button className="live-primary" disabled={task.busy}>
                Save platform settings
              </button>
            </form>
            <TaskStatus task={task} />
          </Panel>
        )}
      </div>
    </BusinessStyle>
  );
}
