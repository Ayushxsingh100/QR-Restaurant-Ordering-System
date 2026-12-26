import { useState } from 'react';
import { id } from '@dineflow/contracts';
import { eligible, keyOf, themeName } from './themeMetadata.ts';
import { customerConcepts } from '../frontend/concepts.ts';
import { ThemeCanvas } from '../frontend/studio.tsx';
import { contrast } from '../frontend/contrast.ts';
import { api, ApiError } from './api.ts';
import type { Body, Output, Scope } from './api.ts';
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

type Registry = Output<'themeRegistry'>;
type Release = Registry['releases'][number];
type Theme = Body<'assignTheme'>['theme'];
type Appearance = Body<'themeDraft'>['config'];
function Draft({
  token,
  identity,
  current,
  reload,
}: {
  token: string;
  identity: Theme;
  current?: Release | undefined;
  reload: () => void;
}) {
  const concept =
    customerConcepts.find((item) => item.id === identity.themeId) ??
    customerConcepts[0];
  const [config, setConfig] = useState<Appearance>(
    current?.config ?? concept.config,
  );
  const [device, setDevice] = useState<'mobile' | 'tablet' | 'desktop'>(
    'mobile',
  );
  const [exclusive, setExclusive] = useState(
    current?.visibility === 'exclusive',
  );
  const task = useTask();
  const supported = identity.themeId !== 'standard';
  const editable = !current || current.status === 'draft';
  const ratio = contrast(config.tokens.surface, config.tokens.foreground);
  return (
    <div className="live-studio-grid">
      <div>
        <p className="live-notice">
          {current
            ? current.status + ' · ' + current.visibility
            : 'Compiled · release not created'}
        </p>
        {current?.exclusiveRestaurantId && (
          <p className="live-wrap">
            Exclusive to {current.exclusiveRestaurantId}
          </p>
        )}
        <form
          className="live-form"
          onSubmit={(e) => {
            const data = form(e);
            void task.run(async () => {
              await api('themeDraft', {
                token,
                body: {
                  ...identity,
                  visibility: exclusive ? 'exclusive' : 'shared',
                  exclusiveRestaurantId: exclusive
                    ? value(data, 'exclusiveId')
                    : null,
                  config,
                },
              });
              reload();
            }, 'Draft saved.');
          }}
        >
          <fieldset disabled={!editable || task.busy}>
            <legend>Design tokens</legend>
            <div className="live-grid">
              {(['surface', 'foreground', 'accent'] as const).map((color) => (
                <Field
                  key={color}
                  label={
                    color === 'foreground'
                      ? 'Text color'
                      : color === 'surface'
                        ? 'Surface color'
                        : 'Accent color'
                  }
                  type="color"
                  value={config.tokens[color]}
                  onChange={(e) => {
                    const next = e.currentTarget.value;
                    setConfig((previous) => ({
                      ...previous,
                      tokens: { ...previous.tokens, [color]: next },
                    }));
                  }}
                />
              ))}
            </div>
            <Select
              label="Density"
              value={config.density}
              onChange={(e) =>
                setConfig({
                  ...config,
                  density:
                    e.currentTarget.value === 'compact'
                      ? 'compact'
                      : 'comfortable',
                })
              }
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </Select>
            <Check
              label="Exclusive restaurant release"
              checked={exclusive}
              onChange={(e) => setExclusive(e.currentTarget.checked)}
            />
            {exclusive && (
              <Field
                label="Exclusive restaurant ID"
                name="exclusiveId"
                required
                defaultValue={current?.exclusiveRestaurantId ?? ''}
              />
            )}
            {editable && (
              <button className="live-primary" disabled={ratio < 4.5}>
                Save theme draft
              </button>
            )}
          </fieldset>
        </form>
        <p role="status">
          Text contrast {ratio.toFixed(2)}:1{' '}
          {ratio < 4.5 ? '· adjust colors to at least 4.5:1' : ''}
        </p>
        {current?.status === 'draft' && (
          <Confirm
            text="Publish saved theme version"
            disabled={
              task.busy ||
              ratio < 4.5 ||
              JSON.stringify(config) !== JSON.stringify(current.config) ||
              exclusive !== (current.visibility === 'exclusive')
            }
            action={() =>
              void task.run(async () => {
                await api('publishTheme', { token, body: identity });
                reload();
              }, 'Theme version published.')
            }
          />
        )}
        <TaskStatus task={task} />
      </div>
      <div>
        <Select
          label="Preview viewport"
          value={device}
          onChange={(e) => setDevice(e.currentTarget.value as typeof device)}
        >
          <option value="mobile">Mobile</option>
          <option value="tablet">Tablet</option>
          <option value="desktop">Desktop</option>
        </Select>
        <p className="live-muted">Synthetic preview data</p>
        {supported ? (
          <ThemeCanvas device={device} concept={concept} config={config} />
        ) : (
          <div
            className="live-notice"
            style={{
              color: config.tokens.foreground,
              background: config.tokens.surface,
            }}
          >
            Standard menu preview
          </div>
        )}
      </div>
    </div>
  );
}

function AssignmentEditor({
  token,
  scope,
  registry,
}: {
  token: string;
  scope: Scope;
  registry: Registry;
}) {
  const [level, setLevel] = useState<'restaurant' | 'branch'>('restaurant');
  const request = useRead(
    (signal) =>
      api('themeAssignments', {
        token,
        params: scope,
        query: scope.branchId ? { branchId: scope.branchId } : {},
        signal,
      }),
    scope.restaurantId + scope.branchId,
  );
  const [selection, setSelection] = useState('');
  const task = useTask();
  const current = request.data?.[level];
  const releases = eligible(registry, scope.restaurantId);
  return (
    <>
      <ReadStatus {...request} />
      {request.data && (
        <>
          <p>
            Restaurant default:{' '}
            {request.data.restaurant
              ? keyOf(request.data.restaurant.theme)
              : 'Emergency fallback'}
          </p>
          {scope.branchId && (
            <p>
              Branch override:{' '}
              {request.data.branch
                ? keyOf(request.data.branch.theme)
                : 'Inherits restaurant default'}
            </p>
          )}
          <div className="live-grid">
            <Select
              label="Assignment scope"
              value={level}
              onChange={(e) =>
                setLevel(
                  e.currentTarget.value === 'branch' ? 'branch' : 'restaurant',
                )
              }
            >
              <option value="restaurant">Restaurant default</option>
              {scope.branchId && (
                <option value="branch">Selected branch</option>
              )}
            </Select>
            <Select
              label="Published version"
              value={selection}
              onChange={(e) => setSelection(e.currentTarget.value)}
            >
              <option value="">Select an eligible version</option>
              {releases.map((release) => (
                <option key={keyOf(release)} value={keyOf(release)}>
                  {themeName(release.themeId)} v{release.version} ·{' '}
                  {release.visibility}
                </option>
              ))}
            </Select>
          </div>
          {!releases.length && (
            <p>No published versions are eligible for this restaurant.</p>
          )}
          <p className="live-muted">
            To roll back, assign an earlier eligible published version to the
            same scope.
          </p>
          <Confirm
            text="Replace theme assignment"
            disabled={
              !selection ||
              task.busy ||
              selection === (current && keyOf(current.theme))
            }
            action={() =>
              void task.run(async () => {
                const target = releases.find(
                  (release) => keyOf(release) === selection,
                );
                if (!target) return;
                try {
                  await api('assignTheme', {
                    token,
                    params: scope,
                    body: {
                      branchId: level === 'branch' ? scope.branchId : null,
                      expectedRevision: current?.revision ?? 0,
                      theme: {
                        themeId: target.themeId,
                        version: target.version,
                      },
                    },
                  });
                  request.reload();
                } catch (error) {
                  if (
                    error instanceof ApiError &&
                    error.code === 'STALE_REVISION'
                  )
                    request.reload();
                  throw error;
                }
              }, 'Theme assignment updated.')
            }
          />
        </>
      )}
      <TaskStatus task={task} />
    </>
  );
}

export default function Studio({
  token,
  initialScope,
}: {
  token: string;
  initialScope?: Scope | undefined;
}) {
  const registry = useRead(
    (signal) => api('themeRegistry', { token, signal }),
    'theme-registry',
  );
  const [selection, setSelection] = useState('');
  const [scope, setScope] = useState(initialScope);
  const [scopeError, setScopeError] = useState('');
  const current =
    registry.data?.compiled.find((theme) => keyOf(theme) === selection) ??
    registry.data?.compiled[0];
  const release = registry.data?.releases.find(
    (theme) => current && keyOf(theme) === keyOf(current),
  );
  return (
    <>
      <Panel
        title="Founder Theme Studio"
        intro="Review compiled designs, prepare a release and govern restaurant or branch assignments."
      >
        <ReadStatus {...registry} />
        {registry.data && (
          <>
            <Select
              label="Compiled theme version"
              value={current ? keyOf(current) : ''}
              onChange={(e) => setSelection(e.currentTarget.value)}
            >
              {registry.data.compiled.map((theme) => (
                <option key={keyOf(theme)} value={keyOf(theme)}>
                  {themeName(theme.themeId)} v{theme.version}
                </option>
              ))}
            </Select>
            {current && (
              <Draft
                key={
                  keyOf(current) +
                  (release?.status ?? '') +
                  JSON.stringify(release?.config)
                }
                token={token}
                identity={current}
                current={release}
                reload={registry.reload}
              />
            )}
            <details>
              <summary>Version history</summary>
              {registry.data.releases.length ? (
                <ul className="live-list">
                  {registry.data.releases.map((theme) => (
                    <li key={keyOf(theme)}>
                      {themeName(theme.themeId)} v{theme.version} ·{' '}
                      {theme.status} · {theme.visibility}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No release records yet.</p>
              )}
            </details>
            <p className="live-muted">
              New theme identities and layout changes require reviewed compiled
              source. The emergency renderer is bundled and has no publishing
              action.
            </p>
          </>
        )}
      </Panel>
      <Panel title="Theme assignments">
        <form
          className="live-form"
          onSubmit={(e) => {
            const data = form(e);
            const restaurant = id.safeParse(value(data, 'restaurantId').trim());
            const branch = value(data, 'branchId').trim();
            if (
              !restaurant.success ||
              (branch && !id.safeParse(branch).success)
            ) {
              setScopeError(
                'Enter a restaurant UUID and, optionally, a branch UUID.',
              );
              return;
            }
            setScopeError('');
            setScope({ restaurantId: restaurant.data, branchId: branch });
          }}
        >
          <div className="live-grid">
            <Field
              label="Restaurant ID"
              name="restaurantId"
              required
              defaultValue={scope?.restaurantId}
            />
            <Field
              label="Branch ID (optional)"
              name="branchId"
              defaultValue={scope?.branchId}
            />
          </div>
          <button>Load assignments</button>
        </form>
        {scopeError && (
          <p role="alert" className="live-error">
            {scopeError}
          </p>
        )}
        {scope && registry.data && (
          <AssignmentEditor
            key={scope.restaurantId + scope.branchId}
            token={token}
            scope={scope}
            registry={registry.data}
          />
        )}
      </Panel>
    </>
  );
}
