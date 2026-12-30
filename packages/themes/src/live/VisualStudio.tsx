import { contrast } from '../frontend/contrast.ts';
import { useEffect, useRef, useState } from 'react';
import { Layers3, Monitor, Smartphone, Tablet, Paintbrush } from 'lucide-react';
import { defaultVisualTheme, visualThemeConfig } from '@dineflow/contracts';
import { api } from './api.ts';
import type { Output } from './api.ts';
import {
  Field,
  Select,
  ReadStatus,
  TaskStatus,
  Confirm,
  form,
  useRead,
  useTask,
  value,
} from './ui.tsx';
import './guest.css';
import './studio.css';
import { downloadText } from './BusinessDesign.tsx';
import VisualLayout from './menu/VisualLayout.tsx';
import { Photo } from '../frontend/primitives.tsx';
import { themeName } from './themeMetadata.ts';

type Release = Output<'visualHistory'>['items'][number];
type Config = Release['config'];
type Section = Config['sections'][number];
type Target = { id: string; name: string };
const sections: Section[] = [
  'welcome',
  'banner',
  'categories',
  'filters',
  'menu',
  'cart',
];
const choices = {
  header: ['minimal', 'centered', 'split'],
  navigation: ['none', 'menu', 'full'],
  hero: ['split', 'cover', 'editorial'],
  categories: ['rail', 'chips', 'stack'],
  cards: ['grid', 'list', 'compact'],
  detail: ['expanded', 'disclosure'],
  cart: ['inline', 'docked', 'summary'],
  checkout: ['stacked', 'review'],
  font: ['manrope', 'newsreader', 'barlow', 'system'],
  spacing: ['compact', 'balanced', 'airy'],
  border: ['none', 'soft', 'round'],
  shadow: ['none', 'subtle', 'raised'],
  scheme: ['light', 'dark'],
  background: ['plain', 'brand-image'],
} satisfies {
  [
    K in Exclude<keyof Config, 'sections' | 'tokens' | 'schemaVersion'>
  ]: Config[K][];
};
const componentNames: Record<Section, string> = {
  welcome: 'Welcome',
  banner: 'Announcement',
  categories: 'Categories',
  filters: 'Menu search',
  menu: 'Dish list',
  cart: 'Cart',
};
const sectionSettings: Record<Section, string[]> = {
  welcome: ['header', 'hero', 'navigation', 'background'],
  banner: ['spacing', 'border'],
  categories: ['categories', 'spacing'],
  filters: ['border', 'spacing'],
  menu: ['cards', 'detail', 'spacing', 'border', 'shadow'],
  cart: ['cart', 'checkout'],
};
const defaults: Config = {
  ...defaultVisualTheme,
  hero: 'cover',
  cards: 'list',
  tokens: { surface: '#FFFFFF', foreground: '#1D1D1F', accent: '#0F7A3A' },
};

function ThemeAssignment({
  token,
  current,
  target,
}: {
  token: string;
  current: Release;
  target: Target | undefined;
}) {
  const [scope, setScope] = useState<{
    restaurantId: string;
    branchId: string;
  }>();
  const [revision, setRevision] = useState<number>();
  const [tenantId, setTenantId] = useState(target?.id ?? '');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [manual, setManual] = useState(false);
  const directory = useRead(
    (signal) =>
      api('founderDirectory', { token, query: { search, limit: 50 }, signal }),
    search,
  );
  const locations = useRead(
    (signal) =>
      tenantId
        ? api('founderBranches', {
            token,
            params: { restaurantId: tenantId },
            query: { limit: 50 },
            signal,
          })
        : Promise.resolve(undefined),
    tenantId,
  );
  const task = useTask();
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const data = form(e);
        if (!scope || revision === undefined) {
          const selected = {
            restaurantId: value(data, 'restaurant'),
            branchId: value(data, 'branch'),
          };
          void task.run(async () => {
            const read = await api('themeAssignments', {
              token,
              params: selected,
              query: selected.branchId ? { branchId: selected.branchId } : {},
            });
            setScope(selected);
            setRevision(
              (selected.branchId ? read.branch : read.restaurant)?.revision ??
                0,
            );
          }, 'Review the restaurant and location, then assign this version.');
        } else
          void task.run(async () => {
            try {
              const result = await api('assignTheme', {
                token,
                params: scope,
                body: {
                  branchId: scope.branchId || null,
                  theme: { themeId: current.themeId, version: current.version },
                  expectedRevision: revision,
                },
              });
              setRevision(result.revision);
            } catch (error) {
              setRevision(undefined);
              throw error;
            }
          }, 'Published version assigned.');
      }}
    >
      {revision === undefined && (
        <button
          type="button"
          onClick={() => {
            setManual(!manual);
            setScope(undefined);
          }}
        >
          {manual ? 'Choose by name' : 'Use workspace references'}
        </button>
      )}
      {manual ? (
        <div className="live-grid">
          <Field
            name="restaurant"
            label="Restaurant ID"
            required
            defaultValue={scope?.restaurantId}
            readOnly={revision !== undefined}
          />
          <Field
            name="branch"
            label="Branch ID (optional)"
            defaultValue={scope?.branchId}
            readOnly={revision !== undefined}
          />
        </div>
      ) : (
        <>
          {revision === undefined && (
            <Field
              label="Search restaurants"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              maxLength={100}
            />
          )}
          <ReadStatus {...directory} />
          <Select
            name="restaurant"
            label="Restaurant"
            value={tenantId}
            required
            disabled={revision !== undefined}
            onChange={(event) => {
              setTenantId(event.currentTarget.value);
              setBranchId('');
            }}
          >
            <option value="">Choose a restaurant</option>
            {tenantId &&
              !directory.data?.items.some(
                (tenant) => tenant.id === tenantId,
              ) && (
                <option value={tenantId}>
                  {tenantId === target?.id
                    ? target.name
                    : 'Selected restaurant'}
                </option>
              )}
            {directory.data?.items
              .filter((tenant) => !tenant.archived)
              .map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </option>
              ))}
          </Select>
          {tenantId && <ReadStatus {...locations} />}
          <Select
            name="branch"
            label="Location"
            value={branchId}
            disabled={!tenantId || revision !== undefined}
            onChange={(event) => setBranchId(event.currentTarget.value)}
          >
            <option value="">All locations</option>
            {locations.data?.items.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        </>
      )}
      <p>
        Choose an earlier published version in history to roll back an
        assignment.
      </p>
      <div className="live-actions">
        <button disabled={task.busy}>
          {revision === undefined
            ? 'Review assignment'
            : 'Assign selected version'}
        </button>
        {revision !== undefined && (
          <button type="button" onClick={() => setRevision(undefined)}>
            Change scope
          </button>
        )}
        {scope && revision !== undefined && revision > 0 && (
          <Confirm
            text="Clear assignment and inherit default"
            disabled={task.busy}
            action={() =>
              void task.run(async () => {
                await api('clearThemeAssignment', {
                  token,
                  params: scope,
                  body: { branchId: scope.branchId || null, revision },
                });
                setRevision(undefined);
              }, 'Assignment cleared.')
            }
          />
        )}
      </div>
      <TaskStatus task={task} />
    </form>
  );
}

export default function VisualStudio({
  token,
  target,
  onDirtyChange,
}: {
  token: string;
  onDirtyChange: (dirty: boolean) => void;
  target?: Target | undefined;
}) {
  const [cursor, setCursor] = useState<string>();
  const library = useRead(
    (signal) =>
      api('visualLibrary', { token, query: cursor ? { cursor } : {}, signal }),
    'library:' + cursor,
  );
  const [selected, setSelected] = useState<Release>();
  const [historyCursor, setHistoryCursor] = useState<string>();
  const versions = useRef<HTMLDetailsElement>(null);
  const settings = useRef<HTMLDetailsElement>(null);
  const history = useRead(
    (signal) =>
      selected
        ? api('visualHistory', {
            token,
            query: {
              themeId: selected.themeId,
              ...(historyCursor ? { cursor: historyCursor } : {}),
            },
            signal,
          })
        : Promise.resolve({ items: [], nextCursor: null }),
    selected?.themeId + ':' + historyCursor,
  );
  const [name, setName] = useState('Menu look');
  const [base, setBase] = useState('modern-minimal@1');
  const [exclusive, setExclusive] = useState('');
  const [frames, setFrames] = useState({
    past: [] as Config[],
    current: defaults,
    future: [] as Config[],
  });
  const [component, setComponent] = useState<Section>();
  const [studioPanel, setStudioPanel] = useState<'design' | 'project'>(
    'project',
  );
  const [device, setDevice] = useState('mobile');
  const task = useTask();
  const config = frames.current;
  const dirty =
    name !== (selected?.name ?? 'Menu look') ||
    base !==
      (selected
        ? selected.base.themeId + '@' + selected.base.version
        : 'modern-minimal@1') ||
    exclusive !== (selected?.exclusiveRestaurantId ?? '') ||
    JSON.stringify(visualThemeConfig.parse(config)) !==
      JSON.stringify(visualThemeConfig.parse(selected?.config ?? defaults));

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', confirmLeave);
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, [dirty]);
  function edit(next: Config) {
    setFrames((old) => ({
      past: [...old.past.slice(-29), old.current],
      current: next,
      future: [],
    }));
  }
  function choose(release?: Release, duplicate = false) {
    if (
      task.busy ||
      (dirty && !window.confirm('Discard your unsaved theme changes?'))
    )
      return;
    setSelected(duplicate ? undefined : release);
    setHistoryCursor(undefined);
    setName(release ? release.name + (duplicate ? ' copy' : '') : 'Menu look');
    setBase(
      release
        ? release.base.themeId + '@' + release.base.version
        : 'modern-minimal@1',
    );
    setExclusive(release?.exclusiveRestaurantId ?? '');
    setFrames({ past: [], current: release?.config ?? defaults, future: [] });
  }
  function move(section: Section, target: Section) {
    if (section === target) return;
    const next = config.sections.filter((item) => item !== section);
    next.splice(config.sections.indexOf(target), 0, section);
    edit({ ...config, sections: next });
  }
  function release(action: 'publish' | 'archive') {
    if (!selected) return;
    void task.run(
      async () => {
        setSelected(
          await api('releaseVisual', {
            token,
            body: {
              themeId: selected.themeId,
              version: selected.version,
              action,
            },
          }),
        );
        library.reload();
        history.reload();
      },
      action === 'publish' ? 'Version published.' : 'Version archived.',
    );
  }
  function selectComponent(section: Section) {
    setComponent(section);
    setStudioPanel('design');
    if (settings.current) settings.current.open = true;
  }
  function wrapBlocks(blocks: Record<Section, import('react').ReactNode>) {
    const selectable = (section: Section) => (
      <div
        className="studio-preview-block"
        data-selected={component === section}
      >
        <button
          type="button"
          className="studio-preview-select"
          onClick={() => selectComponent(section)}
          aria-label={'Edit ' + componentNames[section]}
        />
        {blocks[section]}
      </div>
    );
    return {
      welcome: selectable('welcome'),
      banner: selectable('banner'),
      categories: selectable('categories'),
      filters: selectable('filters'),
      menu: selectable('menu'),
      cart: selectable('cart'),
    };
  }
  return (
    <section className="studio-workspace v2-look">
      <header className="studio-title">
        <div>
          <h2>Menu look</h2>
          <p role="status">
            {selected
              ? selected.name +
                ' · Version ' +
                selected.version +
                ' · ' +
                {
                  draft: 'Saved draft',
                  published: 'Published',
                  archived: 'Archived',
                  withdrawn: 'Withdrawn',
                }[selected.status]
              : 'New theme'}
            {dirty && ' · Unsaved changes'}
          </p>
          {target && (
            <p>
              Assignment target: {target.name}. Select a published version to
              review its assignment.
            </p>
          )}
        </div>
        <div
          className="studio-device"
          role="group"
          aria-label="Visual preview device"
        >
          {(
            [
              { id: 'mobile', icon: Smartphone, label: 'Phone' },
              { id: 'tablet', icon: Tablet, label: 'Tablet' },
              { id: 'desktop', icon: Monitor, label: 'Desktop' },
            ] as const
          ).map(({ id, icon: Icon, label }) => (
            <button
              type="button"
              key={id}
              aria-pressed={device === id}
              title={label}
              aria-label={label}
              onClick={() => setDevice(id)}
            >
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <div className="live-actions">
          <button type="button" onClick={() => choose()}>
            Create visual theme
          </button>
          {selected && (
            <button
              type="button"
              onClick={() => {
                const details = versions.current;
                if (!details) return;
                details.open = true;
                details.querySelector('summary')?.focus();
                details.scrollIntoView({ block: 'nearest' });
              }}
            >
              Old versions
            </button>
          )}
          <button
            type="submit"
            form="visual-draft"
            className="live-primary"
            disabled={task.busy || !library.data || !name.trim() || !base}
          >
            Save visual draft
          </button>
          {selected?.status === 'draft' && dirty && (
            <span className="live-muted">Save edits before publishing.</span>
          )}
          {selected?.status === 'draft' && (
            <Confirm
              text="Publish visual version"
              disabled={task.busy || dirty}
              action={() => release('publish')}
            />
          )}
        </div>
      </header>
      <TaskStatus task={task} />
      <ReadStatus {...library} />
      <div className="live-studio-grid">
        <div className="live-form studio-inspector">
          <div className="v2-look-colors v2-card">
            <h3>Main colour</h3>
            <div className="v2-swatches" role="group" aria-label="Main colour">
              {(
                [
                  ['Green', '#0F7A3A'],
                  ['Chilli', '#B3202A'],
                  ['Orange', '#B84A00'],
                  ['Blue', '#1658A8'],
                  ['Plum', '#7A2A63'],
                  ['Black', '#1D1D1F'],
                ] as const
              ).map(([label, color]) => (
                <button
                  type="button"
                  key={color}
                  title={label}
                  aria-label={label}
                  aria-pressed={
                    config.tokens.accent.toLowerCase() === color.toLowerCase()
                  }
                  style={{ backgroundColor: color }}
                  onClick={() =>
                    edit({
                      ...config,
                      tokens: { ...config.tokens, accent: color },
                    })
                  }
                />
              ))}
            </div>
            <div className="v2-look-tokens">
              {(
                [
                  ['Page', 'surface'],
                  ['Text', 'foreground'],
                  ['Own colour', 'accent'],
                ] as const
              ).map(([label, key]) => (
                <Field
                  key={key}
                  label={label}
                  type="color"
                  value={config.tokens[key]}
                  onChange={(e) =>
                    edit({
                      ...config,
                      tokens: {
                        ...config.tokens,
                        [key]: e.currentTarget.value,
                      },
                    })
                  }
                />
              ))}
            </div>
            {contrast(config.tokens.foreground, config.tokens.surface) <
              4.5 && (
              <p role="alert">
                Menu text is hard to read. Use a darker text or lighter surface.
              </p>
            )}
          </div>
          <div className="v2-look-options v2-card">
            <div role="group" aria-label="Header">
              <strong>Header</strong>
              <button
                type="button"
                aria-pressed={config.header !== 'centered'}
                onClick={() => edit({ ...config, header: 'split' })}
              >
                Sides
              </button>
              <button
                type="button"
                aria-pressed={config.header === 'centered'}
                onClick={() => edit({ ...config, header: 'centered' })}
              >
                Centre
              </button>
            </div>
            <div role="group" aria-label="Links">
              <strong>Links</strong>
              <button
                type="button"
                aria-pressed={config.navigation !== 'none'}
                onClick={() => edit({ ...config, navigation: 'full' })}
              >
                Show
              </button>
              <button
                type="button"
                aria-pressed={config.navigation === 'none'}
                onClick={() => edit({ ...config, navigation: 'none' })}
              >
                Hide
              </button>
            </div>
            <div role="group" aria-label="Photo">
              <strong>Photo</strong>
              <button
                type="button"
                aria-pressed={config.hero !== 'split'}
                onClick={() => edit({ ...config, hero: 'cover' })}
              >
                Big
              </button>
              <button
                type="button"
                aria-pressed={config.hero === 'split'}
                onClick={() => edit({ ...config, hero: 'split' })}
              >
                Small
              </button>
            </div>
            <div role="group" aria-label="Background">
              <strong>Background</strong>
              <button
                type="button"
                aria-pressed={config.background === 'plain'}
                onClick={() => edit({ ...config, background: 'plain' })}
              >
                Plain
              </button>
              <button
                type="button"
                aria-pressed={config.background === 'brand-image'}
                onClick={() => edit({ ...config, background: 'brand-image' })}
              >
                Brand image
              </button>
            </div>
          </div>
          <div className="studio-layers">
            <h3>
              <Layers3 size={16} aria-hidden="true" /> What guests see
            </h3>
            <ol>
              {config.sections.map((section, index) => (
                <li className="live-actions" key={section}>
                  <button
                    type="button"
                    className="studio-layer-select"
                    aria-pressed={component === section}
                    onClick={() => selectComponent(section)}
                  >
                    {componentNames[section]}
                  </button>
                  <button
                    type="button"
                    aria-label={'Move ' + section + ' up'}
                    disabled={!index}
                    onClick={() => {
                      const target = config.sections[index - 1];
                      if (target) move(section, target);
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={'Move ' + section + ' down'}
                    disabled={index === config.sections.length - 1}
                    onClick={() => {
                      const target = config.sections[index + 1];
                      if (target) move(section, target);
                    }}
                  >
                    ↓
                  </button>
                  {section === 'menu' || section === 'cart' ? (
                    <span className="studio-layer-always">Always on</span>
                  ) : (
                    <button
                      type="button"
                      className="studio-layer-switch"
                      role="switch"
                      aria-checked={true}
                      aria-label={componentNames[section] + ' visibility'}
                      onClick={() =>
                        edit({
                          ...config,
                          sections: config.sections.filter(
                            (item) => item !== section,
                          ),
                        })
                      }
                    />
                  )}
                </li>
              ))}
              {sections
                .filter((section) => !config.sections.includes(section))
                .map((section) => (
                  <li key={section} className="studio-layer-hidden">
                    <span>{componentNames[section]}</span>
                    <button
                      type="button"
                      className="studio-layer-switch"
                      role="switch"
                      aria-checked={false}
                      aria-label={componentNames[section] + ' visibility'}
                      onClick={() =>
                        edit({
                          ...config,
                          sections: [...config.sections, section],
                        })
                      }
                    />
                  </li>
                ))}
            </ol>
          </div>

          <details className="studio-projects">
            <summary>Theme library</summary>
            <div className="live-actions">
              {selected && (
                <button type="button" onClick={() => choose(selected, true)}>
                  Duplicate selected version
                </button>
              )}
              {cursor && (
                <button type="button" onClick={() => setCursor(undefined)}>
                  First theme page
                </button>
              )}
              {library.data?.nextCursor && (
                <button
                  type="button"
                  onClick={() =>
                    setCursor(library.data?.nextCursor ?? undefined)
                  }
                >
                  More themes
                </button>
              )}
            </div>
            <ul className="live-list">
              {library.data?.items.map((item) => (
                <li key={item.themeId}>
                  <button
                    type="button"
                    aria-pressed={selected?.themeId === item.themeId}
                    onClick={() => choose(item)}
                  >
                    {item.name}
                  </button>
                  <span>
                    {item.status} · v{item.version}
                    {item.exclusiveRestaurantId ? ' · exclusive' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </details>

          <details className="v2-look-advanced" ref={settings}>
            <summary>Theme settings</summary>
            <h3>
              <Paintbrush size={16} aria-hidden="true" /> Properties
            </h3>
            <div className="studio-inspector-tabs">
              <button
                type="button"
                aria-pressed={studioPanel === 'project'}
                onClick={() => setStudioPanel('project')}
              >
                Project
              </button>
              <button
                type="button"
                aria-pressed={studioPanel === 'design'}
                onClick={() => {
                  setComponent(undefined);
                  setStudioPanel('design');
                }}
              >
                Design
              </button>
            </div>
            <form
              id="visual-draft"
              className="live-form"
              onSubmit={(event) => {
                form(event);
                const [themeId = '', version = ''] = base.split('@');
                void task.run(async () => {
                  const draft = await api('saveVisualDraft', {
                    token,
                    body: {
                      ...(selected ? { themeId: selected.themeId } : {}),
                      name,
                      base: { themeId, version },
                      exclusiveRestaurantId: exclusive || null,
                      config,
                    },
                  });
                  setSelected(draft);
                  library.reload();
                  history.reload();
                }, 'Draft saved.');
              }}
            >
              <div className="live-form" hidden={studioPanel !== 'project'}>
                <Field
                  label="Design name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.currentTarget.value)}
                />
                <Select
                  label="Base theme"
                  value={base}
                  onChange={(e) => setBase(e.currentTarget.value)}
                >
                  {library.data?.compiled.map((key) => (
                    <option
                      key={key.themeId + '@' + key.version}
                      value={key.themeId + '@' + key.version}
                    >
                      {themeName(key.themeId)} · {key.version}
                    </option>
                  ))}
                </Select>
                <Field
                  label="Exclusive restaurant ID (optional)"
                  value={exclusive}
                  readOnly={Boolean(selected)}
                  onChange={(e) => setExclusive(e.currentTarget.value)}
                />
              </div>
              <div className="live-form" hidden={studioPanel !== 'design'}>
                {component && <strong>{componentNames[component]}</strong>}
                <div className="live-grid">
                  {Object.entries(choices)
                    // Stored values without a visible effect are kept, not shown.
                    .filter(
                      ([property]) =>
                        property !== 'checkout' &&
                        property !== 'scheme' &&
                        (!component ||
                          sectionSettings[component].includes(property)),
                    )
                    .map(([property, options]) => (
                      <Select
                        key={property}
                        label={property[0]?.toUpperCase() + property.slice(1)}
                        value={config[property as keyof typeof choices]}
                        onChange={(e) =>
                          edit({ ...config, [property]: e.currentTarget.value })
                        }
                      >
                        {options
                          .filter(
                            (option) =>
                              property !== 'navigation' ||
                              option !== 'menu' ||
                              config.navigation === 'menu',
                          )
                          .map((option) => (
                            <option key={option}>{option}</option>
                          ))}
                      </Select>
                    ))}
                </div>
                <div className="live-grid">
                  {(['surface', 'foreground', 'accent'] as const).map(
                    (color) => (
                      <Field
                        key={color}
                        label={color + ' color'}
                        type="color"
                        value={config.tokens[color]}
                        onChange={(e) =>
                          edit({
                            ...config,
                            tokens: {
                              ...config.tokens,
                              [color]: e.currentTarget.value,
                            },
                          })
                        }
                      />
                    ),
                  )}
                </div>
              </div>
              <div className="live-actions studio-history-actions">
                <button
                  type="button"
                  disabled={!frames.past.length}
                  onClick={() =>
                    setFrames((old) => {
                      const previous = old.past.at(-1);
                      return previous
                        ? {
                            past: old.past.slice(0, -1),
                            current: previous,
                            future: [old.current, ...old.future],
                          }
                        : old;
                    })
                  }
                >
                  Undo
                </button>
                <button
                  type="button"
                  disabled={!frames.future.length}
                  onClick={() =>
                    setFrames((old) => {
                      const next = old.future[0];
                      return next
                        ? {
                            past: [...old.past, old.current],
                            current: next,
                            future: old.future.slice(1),
                          }
                        : old;
                    })
                  }
                >
                  Redo
                </button>
                <button type="button" onClick={() => edit(defaults)}>
                  Reset to defaults
                </button>
              </div>
            </form>
            <details className="studio-projects">
              <summary>Import and export</summary>
              <div className="live-actions">
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      'dineflow-theme.json',
                      JSON.stringify(config, null, 2),
                      'application/json',
                    )
                  }
                >
                  Export configuration
                </button>
                <Field
                  label="Import theme JSON"
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (file)
                      void task.run(async () => {
                        if (file.size > 20000)
                          throw new Error('Theme configuration is too large');
                        edit(
                          visualThemeConfig.parse(
                            JSON.parse(await file.text()),
                          ),
                        );
                      }, 'Configuration imported. Save a draft to persist it.');
                  }}
                />
              </div>
            </details>
            {selected && (
              <div className="live-actions">
                {selected.status !== 'withdrawn' && (
                  <Confirm
                    text="Archive selected version"
                    disabled={task.busy}
                    action={() => release('archive')}
                  />
                )}
              </div>
            )}
          </details>
        </div>
        <div className="live-form studio-canvas">
          <div className={'visual-preview ' + device}>
            <p className="live-muted">Sample menu preview</p>
            <article
              className="g-app visual-preview-frame"
              data-layout={config.cards}
              data-visual-header={config.header}
            >
              <header className="g-header">
                <span className="g-logo" aria-hidden="true">
                  E
                </span>
                <div className="g-venue">
                  <h1>Eleven &amp; Olive</h1>
                  <p>Seasonal kitchen</p>
                </div>
                <span className="g-table">Table 4</span>
              </header>
              {config.navigation === 'full' && (
                <div className="visual-nav">
                  <span>Menu</span>
                  <span>Contact</span>
                </div>
              )}
              <div className="g-content">
                <VisualLayout
                  config={config}
                  blocks={wrapBlocks({
                    welcome: (
                      <div className="g-welcome">
                        <h2>Eleven &amp; Olive</h2>
                        <p>Seasonal food, made to share.</p>
                      </div>
                    ),
                    banner: (
                      <div className="g-banner">
                        <p>Weekend specials</p>
                      </div>
                    ),
                    categories: (
                      <div className="g-categories">
                        <button type="button" aria-current="true" tabIndex={-1}>
                          Small plates
                        </button>
                        <button type="button" tabIndex={-1}>
                          Mains
                        </button>
                      </div>
                    ),
                    filters: (
                      <div className="g-filters">
                        <span className="g-search">Search dishes</span>
                      </div>
                    ),
                    menu: (
                      <div className="g-menu">
                        <section className="g-course">
                          <h2>Small plates</h2>
                          <ul>
                            {(
                              [
                                ['Tandoori Paneer', '₹325'],
                                ['Aubergine Chaat', '₹285'],
                              ] as const
                            ).map(([dish, cost], index) => (
                              <li className="g-dish" key={dish}>
                                <div className="g-dish-text">
                                  <h3>{dish}</h3>
                                  <b>{cost}</b>
                                </div>
                                <div className="g-dish-side">
                                  <span className="g-photo">
                                    <Photo index={index} />
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </section>
                      </div>
                    ),
                    cart: (
                      <span
                        className="live-primary g-cart-bar"
                        data-style={config.cart}
                      >
                        <span>View cart · 2 items</span>
                        <span>₹610</span>
                      </span>
                    ),
                  })}
                />
              </div>
            </article>
          </div>
          {selected && (
            <details className="studio-versions" ref={versions}>
              <summary>Version history and assignment</summary>
              <ReadStatus {...history} />
              <ul className="live-list">
                {history.data?.items.map((item) => (
                  <li key={item.version}>
                    <button type="button" onClick={() => choose(item)}>
                      Version {item.version} · {item.status}
                    </button>
                  </li>
                ))}
              </ul>
              {historyCursor && (
                <button
                  type="button"
                  onClick={() => setHistoryCursor(undefined)}
                >
                  Latest versions
                </button>
              )}
              {history.data?.nextCursor && (
                <button
                  type="button"
                  onClick={() =>
                    setHistoryCursor(history.data?.nextCursor ?? undefined)
                  }
                >
                  Earlier versions
                </button>
              )}
              {selected.status === 'published' && (
                <ThemeAssignment
                  key={
                    selected.themeId + '@' + selected.version + ':' + target?.id
                  }
                  token={token}
                  current={selected}
                  target={target}
                />
              )}
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
