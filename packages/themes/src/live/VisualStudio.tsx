import { useState } from 'react';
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
import { downloadText } from './BusinessDesign.tsx';
import VisualLayout from './menu/VisualLayout.tsx';

type Release = Output<'visualHistory'>['items'][number];
type Config = Release['config'];
type Section = Config['sections'][number];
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
const defaults: Config = defaultVisualTheme;

function ThemeAssignment({
  token,
  current,
}: {
  token: string;
  current: Release;
}) {
  const [scope, setScope] = useState<{
    restaurantId: string;
    branchId: string;
  }>();
  const [revision, setRevision] = useState<number>();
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
          }, 'Assignment scope loaded.');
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
      <p>
        Choose an earlier published version in history to roll back an
        assignment.
      </p>
      <div className="live-actions">
        <button disabled={task.busy}>
          {revision === undefined
            ? 'Load assignment scope'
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

export default function VisualStudio({ token }: { token: string }) {
  const [cursor, setCursor] = useState<string>();
  const library = useRead(
    (signal) =>
      api('visualLibrary', { token, query: cursor ? { cursor } : {}, signal }),
    'library:' + cursor,
  );
  const [selected, setSelected] = useState<Release>();
  const [historyCursor, setHistoryCursor] = useState<string>();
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
  const [name, setName] = useState('');
  const [base, setBase] = useState('modern-minimal@1');
  const [exclusive, setExclusive] = useState('');
  const [frames, setFrames] = useState({
    past: [] as Config[],
    current: defaults,
    future: [] as Config[],
  });
  const [device, setDevice] = useState('mobile');
  const [moving, setMoving] = useState<Section>();
  const task = useTask();
  const config = frames.current;
  function edit(next: Config) {
    setFrames((old) => ({
      past: [...old.past.slice(-29), old.current],
      current: next,
      future: [],
    }));
  }
  function choose(release?: Release, duplicate = false) {
    setSelected(duplicate ? undefined : release);
    setHistoryCursor(undefined);
    setName(release ? release.name + (duplicate ? ' copy' : '') : '');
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
  return (
    <section className="studio-workspace">
      <header className="studio-title">
        <div>
          <h2>Visual theme builder</h2>
          {selected && (
            <p>
              {selected.name} · Version {selected.version} · {selected.status}
            </p>
          )}
        </div>
        <div className="live-actions">
          <button type="button" onClick={() => choose()}>
            Create visual theme
          </button>
          <button
            type="submit"
            form="visual-draft"
            className="live-primary"
            disabled={task.busy || !library.data}
          >
            Save visual draft
          </button>
          {selected?.status === 'draft' && (
            <Confirm
              text="Publish visual version"
              disabled={
                task.busy ||
                JSON.stringify(config) !== JSON.stringify(selected.config) ||
                name !== selected.name ||
                base !== selected.base.themeId + '@' + selected.base.version
              }
              action={() => release('publish')}
            />
          )}
        </div>
      </header>
      <ReadStatus {...library} />
      <div className="studio-body">
        <aside className="studio-library" aria-label="Theme library">
          <h3>Library</h3>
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
                onClick={() => setCursor(library.data?.nextCursor ?? undefined)}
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
        </aside>
        <div className="live-studio-grid">
          <div className="live-form studio-inspector">
            <h3>Design settings</h3>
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
              <Field
                label="Design name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
              <Select
                label="Compiled base"
                value={base}
                onChange={(e) => setBase(e.currentTarget.value)}
              >
                {library.data?.compiled.map((key) => (
                  <option key={key.themeId + '@' + key.version}>
                    {key.themeId + '@' + key.version}
                  </option>
                ))}
              </Select>
              <Field
                label="Exclusive restaurant ID (optional)"
                value={exclusive}
                readOnly={Boolean(selected)}
                onChange={(e) => setExclusive(e.currentTarget.value)}
              />
              <div className="live-grid">
                {Object.entries(choices).map(([property, options]) => (
                  <Select
                    key={property}
                    label={property[0]?.toUpperCase() + property.slice(1)}
                    value={config[property as keyof typeof choices]}
                    onChange={(e) =>
                      edit({ ...config, [property]: e.currentTarget.value })
                    }
                  >
                    {options.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </Select>
                ))}
              </div>
              <div className="live-grid">
                {(['surface', 'foreground', 'accent'] as const).map((color) => (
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
                ))}
              </div>
              <fieldset>
                <legend>Section visibility and order</legend>
                <ol>
                  {config.sections.map((section, index) => (
                    <li
                      className="live-actions"
                      key={section}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', section);
                        setMoving(section);
                      }}
                      onDragEnd={() => setMoving(undefined)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (moving) move(moving, section);
                        setMoving(undefined);
                      }}
                    >
                      <strong>{section}</strong>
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
                      {!['menu', 'cart'].includes(section) && (
                        <button
                          type="button"
                          onClick={() =>
                            edit({
                              ...config,
                              sections: config.sections.filter(
                                (item) => item !== section,
                              ),
                            })
                          }
                        >
                          Hide {section}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
                {sections
                  .filter((section) => !config.sections.includes(section))
                  .map((section) => (
                    <button
                      key={section}
                      type="button"
                      onClick={() =>
                        edit({
                          ...config,
                          sections: [...config.sections, section],
                        })
                      }
                    >
                      Show {section}
                    </button>
                  ))}
              </fieldset>
              <div className="live-actions">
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
                        visualThemeConfig.parse(JSON.parse(await file.text())),
                      );
                    }, 'Configuration imported. Save a draft to persist it.');
                }}
              />
            </div>
            <TaskStatus task={task} />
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
          </div>
          <div className="live-form studio-canvas">
            <Select
              label="Visual preview device"
              value={device}
              onChange={(e) => setDevice(e.currentTarget.value)}
            >
              <option value="mobile">Mobile</option>
              <option value="tablet">Tablet</option>
              <option value="desktop">Desktop</option>
            </Select>
            <div className={'visual-preview ' + device}>
              <p className="live-muted">Sample menu preview</p>
              <div
                className="live-guest visual-preview-frame"
                data-visual-header={config.header}
              >
                <header className="guest-header">
                  <strong>Eleven &amp; Olive</strong>
                  {config.header !== 'centered' && <span>Table 4</span>}
                </header>
                {config.navigation !== 'none' && (
                  <div className="visual-nav">
                    <span>Menu</span>
                    {config.navigation === 'full' && (
                      <>
                        <span>Cart</span>
                        <span>Contact</span>
                      </>
                    )}
                  </div>
                )}
                <VisualLayout
                  config={config}
                  blocks={{
                    welcome: (
                      <div className="visual-example-hero">
                        <h3>Eleven &amp; Olive</h3>
                        <p>Seasonal food, made to share.</p>
                      </div>
                    ),
                    banner: <p className="live-notice">Weekend specials</p>,
                    categories: (
                      <p className="live-order-list">
                        Small plates · Mains · Drinks
                      </p>
                    ),
                    filters: <span>Search menu</span>,
                    menu: (
                      <ul className="customer-menu-entries">
                        <li className="customer-dish">
                          <div className="dish-description">
                            Tandoori Paneer · ₹325
                          </div>
                        </li>
                        <li className="customer-dish">
                          <div className="dish-description">
                            Aubergine Chaat · ₹285
                          </div>
                        </li>
                      </ul>
                    ),
                    cart: (
                      <div className="live-notice">
                        Cart · Review your order
                      </div>
                    ),
                  }}
                />
              </div>
            </div>
            {selected && (
              <>
                <h3>Version history</h3>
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
                    key={selected.themeId + '@' + selected.version}
                    token={token}
                    current={selected}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
