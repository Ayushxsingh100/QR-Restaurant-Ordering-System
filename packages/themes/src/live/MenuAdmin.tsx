import { useEffect, useState } from 'react';
import { api, money } from './api.ts';
import { uploadImage } from './uploadImage.ts';
import type { Body, Output, Scope } from './api.ts';
import { Hours, readHours } from './profile.tsx';
import {
  Check,
  Confirm,
  Dialog,
  ErrorNotice,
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
import { DishThumb } from './thumb.tsx';

type Menu = Output<'listMenu'>;
type Item = Menu['items'][number];
type Category = Menu['categories'][number];
type Write = Body<'createItem'>;
type Choice = Write['variants'][number];
type Group = Write['modifierGroups'][number];
type Access = { token: string; scope: Scope };

function ImageField({
  token,
  scope,
  image,
  current,
  change,
  task,
}: Access & {
  task: ReturnType<typeof useTask>;
  image: string;
  current: string | null | undefined;
  change: (id: string) => void;
}) {
  const [preview, setPreview] = useState<string>();
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  return (
    <fieldset className="menu-photo-field">
      <legend>Photo</legend>
      <DishThumb
        url={image ? current : null}
        localPreview={image ? preview : undefined}
        size={96}
        eager
      />
      <div>
        <Field
          label={
            image ? 'Replace photo (up to 2 MB)' : 'Choose photo (up to 2 MB)'
          }
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={task.busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file)
              void task.run(async () => {
                change((await uploadImage(file, token, scope)).id);
                setPreview(URL.createObjectURL(file));
              }, 'Image uploaded. Save the item to attach it.');
          }}
        />
        {!image && (
          <p className="live-muted">
            No photo attached. A placeholder is shown to guests.
          </p>
        )}
        {image && (
          <button
            type="button"
            disabled={task.busy}
            onClick={() => {
              setPreview(undefined);
              change('');
            }}
          >
            Remove image from item
          </button>
        )}
        {task.busy ? (
          <p role="status">Uploading photo…</p>
        ) : (
          image && <TaskStatus task={task} />
        )}
        {!image && <ErrorNotice error={task.error} />}
      </div>
    </fieldset>
  );
}

function ChoiceEditor({
  label,
  choices,
  change,
  limit = 12,
}: {
  label: string;
  choices: Choice[];
  change: (value: Choice[]) => void;
  limit?: number;
}) {
  const update = (index: number, patch: Partial<Choice>) =>
    change(
      choices.map((choice, position) =>
        position === index ? { ...choice, ...patch } : choice,
      ),
    );
  return (
    <fieldset className="live-options">
      <legend>{label}</legend>
      {choices.map((choice, index) => (
        <div className="live-row" key={index}>
          <Field
            label={label + ' name ' + (index + 1)}
            required
            maxLength={100}
            value={choice.name}
            onChange={(e) => update(index, { name: e.currentTarget.value })}
          />
          <Field
            label="Price adjustment"
            type="number"
            step={0.01}
            required
            value={choice.priceDeltaMinor / 100}
            onChange={(e) =>
              update(index, {
                priceDeltaMinor: Math.round(
                  Number(e.currentTarget.value) * 100,
                ),
              })
            }
          />
          <button
            type="button"
            aria-label={'Remove ' + label.toLowerCase() + ' ' + (index + 1)}
            onClick={() =>
              change(choices.filter((_, position) => position !== index))
            }
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={choices.length >= limit}
        onClick={() => change([...choices, { name: '', priceDeltaMinor: 0 }])}
      >
        Add {label.toLowerCase()}
      </button>
    </fieldset>
  );
}

function ItemEditor({
  token,
  scope,
  item,
  categories,
  refresh,
}: Access & { item?: Item; categories: Category[]; refresh: () => void }) {
  const task = useTask();
  const upload = useTask();
  const [image, setImage] = useState(item?.imageId ?? '');
  const [variants, setVariants] = useState<Choice[]>(
    () =>
      item?.variants.map(({ name, priceDeltaMinor }) => ({
        name,
        priceDeltaMinor,
      })) ?? [],
  );
  const [groups, setGroups] = useState<Group[]>(
    () =>
      item?.modifierGroups.map(({ name, minimum, maximum, options }) => ({
        name,
        minimum,
        maximum,
        options: options.map(({ name, priceDeltaMinor }) => ({
          name,
          priceDeltaMinor,
        })),
      })) ?? [],
  );
  function updateGroup(index: number, patch: Partial<Group>) {
    setGroups((previous) =>
      previous.map((group, position) =>
        position === index ? { ...group, ...patch } : group,
      ),
    );
  }
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const target = e.currentTarget;
        const data = form(e);
        if (upload.busy || task.busy) return;
        const unavailable = value(data, 'unavailableUntil');
        const body: Write = {
          name: value(data, 'name'),
          description: value(data, 'description'),
          categoryId: value(data, 'categoryId'),
          priceMinor: Math.round(Number(value(data, 'price')) * 100),
          sortOrder: Number(value(data, 'sortOrder')),
          diet: value(data, 'diet') as Write['diet'],
          allergens: value(data, 'allergens')
            .split(',')
            .map((text) => text.trim())
            .filter(Boolean),
          imageId: image || null,
          visible: data.has('visible'),
          available: data.has('available'),
          unavailableUntil: unavailable || null,
          weeklyAvailability: readHours(data),
          variants,
          modifierGroups: groups,
        };
        void task.run(
          async () => {
            if (item)
              await api('updateItem', {
                token,
                params: { ...scope, itemId: item.id },
                body,
              });
            else {
              await api('createItem', { token, params: scope, body });
              target.reset();
              setImage('');
              setVariants([]);
              setGroups([]);
            }
            refresh();
          },
          item ? 'Menu item saved.' : 'Menu item created.',
        );
      }}
    >
      <div className="live-grid">
        <Field
          label="Item name"
          name="name"
          required
          maxLength={100}
          defaultValue={item?.name}
        />
        <Select
          label="Category"
          name="categoryId"
          required
          defaultValue={item?.categoryId ?? ''}
        >
          <option value="" disabled>
            Select category
          </option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </Select>
        <Field
          label="Price"
          name="price"
          required
          type="number"
          min={0}
          step={0.01}
          defaultValue={item ? item.priceMinor / 100 : undefined}
        />
        <Select
          label="Dietary classification"
          name="diet"
          defaultValue={item?.diet ?? 'unspecified'}
        >
          <option value="unspecified">Unspecified</option>
          <option value="vegan">Vegan</option>
          <option value="vegetarian">Vegetarian</option>
          <option value="non-vegetarian">Non-vegetarian</option>
        </Select>
      </div>
      <ImageField
        token={token}
        scope={scope}
        image={image}
        current={item?.imageUrl}
        change={setImage}
        task={upload}
      />
      <label className="live-field">
        Description
        <textarea
          name="description"
          rows={3}
          maxLength={1600}
          defaultValue={item?.description}
        />
      </label>
      <Check
        name="available"
        label="Guests can order this item"
        defaultChecked={item?.available ?? true}
      />
      <details
        className="menu-advanced"
        onInvalid={(event) => {
          event.currentTarget.open = true;
        }}
      >
        <summary>Advanced options</summary>
        <div className="live-grid">
          <Field
            label="Allergens (comma separated)"
            name="allergens"
            defaultValue={item?.allergens.join(', ')}
          />
          <Field
            label="Sort position"
            name="sortOrder"
            required
            type="number"
            min={0}
            max={10000}
            defaultValue={item?.sortOrder ?? 0}
          />
        </div>
        <Check
          name="visible"
          label="Visible on menu"
          defaultChecked={item?.visible ?? true}
        />
        <details>
          <summary>Availability schedule</summary>
          <Field
            label="Unavailable until (UTC, e.g. 2027-01-20T15:00:00Z)"
            name="unavailableUntil"
            defaultValue={item?.unavailableUntil ?? ''}
          />
          <Hours
            name="Weekly availability"
            initial={item?.weeklyAvailability ?? []}
          />
        </details>
        <ChoiceEditor label="Variant" choices={variants} change={setVariants} />
        <fieldset>
          <legend>Modifier groups</legend>
          {groups.map((group, index) => (
            <fieldset key={index}>
              <legend>Group {index + 1}</legend>
              <div className="live-grid">
                <Field
                  label="Group name"
                  required
                  value={group.name}
                  onChange={(e) =>
                    updateGroup(index, { name: e.currentTarget.value })
                  }
                />
                <Field
                  label="Minimum selections"
                  type="number"
                  min={0}
                  max={12}
                  required
                  value={group.minimum}
                  onChange={(e) =>
                    updateGroup(index, {
                      minimum: Number(e.currentTarget.value),
                    })
                  }
                />
                <Field
                  label="Maximum selections"
                  type="number"
                  min={1}
                  max={12}
                  required
                  value={group.maximum}
                  onChange={(e) =>
                    updateGroup(index, {
                      maximum: Number(e.currentTarget.value),
                    })
                  }
                />
              </div>
              <ChoiceEditor
                label="Option"
                choices={group.options}
                change={(options) => updateGroup(index, { options })}
              />
              <button
                type="button"
                onClick={() =>
                  setGroups((previous) =>
                    previous.filter((_, position) => position !== index),
                  )
                }
              >
                Remove group {index + 1}
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            disabled={groups.length >= 8}
            onClick={() =>
              setGroups((previous) => [
                ...previous,
                { name: '', minimum: 0, maximum: 1, options: [] },
              ])
            }
          >
            Add modifier group
          </button>
        </fieldset>
      </details>
      <div className="live-actions">
        <button
          className="live-primary"
          disabled={!categories.length || task.busy || upload.busy}
        >
          {item ? 'Save item' : 'Create item'}
        </button>
        {item && (
          <Confirm
            text="Archive item"
            disabled={task.busy}
            action={() =>
              void task.run(async () => {
                await api('deleteItem', {
                  token,
                  params: { ...scope, itemId: item.id },
                });
                refresh();
              }, 'Item archived.')
            }
          />
        )}
      </div>
      <TaskStatus task={task} />
    </form>
  );
}

function CategoryEditor({
  token,
  scope,
  category,
  refresh,
}: Access & { category?: Category; refresh: () => void }) {
  const task = useTask();
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const target = e.currentTarget;
        const data = form(e);
        const body = {
          name: value(data, 'name'),
          sortOrder: Number(value(data, 'sortOrder')),
          visible: data.has('visible'),
        };
        void task.run(
          async () => {
            if (category)
              await api('updateCategory', {
                token,
                params: { ...scope, categoryId: category.id },
                body,
              });
            else {
              await api('createCategory', { token, params: scope, body });
              target.reset();
            }
            refresh();
          },
          category ? 'Category saved.' : 'Category created.',
        );
      }}
    >
      <div className="live-grid">
        <Field
          label="Category name"
          name="name"
          required
          maxLength={100}
          defaultValue={category?.name}
        />
        <Field
          label="Sort position"
          name="sortOrder"
          required
          type="number"
          min={0}
          max={10000}
          defaultValue={category?.sortOrder ?? 0}
        />
        <Check
          label="Visible on menu"
          name="visible"
          defaultChecked={category?.visible ?? true}
        />
      </div>
      <div className="live-actions">
        <button disabled={task.busy}>
          {category ? 'Save category' : 'Create category'}
        </button>
        {category && (
          <Confirm
            text="Archive category"
            disabled={task.busy}
            action={() =>
              void task.run(async () => {
                await api('deleteCategory', {
                  token,
                  params: { ...scope, categoryId: category.id },
                });
                refresh();
              }, 'Category archived.')
            }
          />
        )}
      </div>
      <TaskStatus task={task} />
    </form>
  );
}

function StationEditor({
  token,
  scope,
  itemId,
  names,
}: Access & { itemId: string; names: string[] }) {
  const task = useTask();
  return (
    <form
      className="live-form"
      onSubmit={(e) => {
        const station = value(form(e), 'station').trim() || null;
        void task.run(
          async () => {
            await api('setItemStation', {
              token,
              params: { ...scope, itemId },
              body: { station },
            });
          },
          station
            ? 'Kitchen station saved.'
            : 'This dish will use its category as its kitchen station.',
        );
      }}
    >
      <Field
        label="Kitchen station override"
        name="station"
        list={names.length ? 'branch-kitchen-stations' : undefined}
        maxLength={60}
        placeholder="Leave blank to route by category"
      />
      <button disabled={task.busy}>Save station routing</button>
      <TaskStatus task={task} />
    </form>
  );
}

function MenuBatch({
  token,
  scope,
  records,
  kind,
  refresh,
}: Access & {
  records: { id: string; name: string; sortOrder: number }[];
  kind: 'category' | 'item';
  refresh: () => void;
}) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const task = useTask();
  const ordered = [...records].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  const visible = ordered.filter((item) =>
    item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  function write(changes: Body<'menuBatch'>['changes']) {
    void task.run(async () => {
      await api('menuBatch', { token, params: scope, body: { kind, changes } });
      refresh();
    }, 'Menu changes saved.');
  }
  function move(index: number, offset: number) {
    const first = ordered[index],
      second = ordered[index + offset];
    if (!first || !second) return;
    [ordered[index], ordered[index + offset]] = [second, first];
    const start = Math.min(10001 - ordered.length, ordered[0]?.sortOrder ?? 0);
    write(ordered.map((row, index) => ({ id: row.id, order: start + index })));
  }
  const current = selected.filter((id) =>
    records.some((item) => item.id === id),
  );
  return (
    <details>
      <summary>Reorder and bulk availability</summary>
      <Field
        label="Search this menu page"
        type="search"
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <div className="live-actions">
        <button
          disabled={!current.length || task.busy}
          onClick={() => write(current.map((id) => ({ id, available: true })))}
        >
          Make selected available
        </button>
        <button
          disabled={!current.length || task.busy}
          onClick={() => write(current.map((id) => ({ id, available: false })))}
        >
          Make selected unavailable
        </button>
      </div>
      <ul className="live-list">
        {visible.map((row) => {
          const index = ordered.indexOf(row);
          return (
            <li key={row.id}>
              <Check
                label={row.name}
                disabled={!selected.includes(row.id) && current.length >= 100}
                checked={selected.includes(row.id)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((previous) =>
                    checked
                      ? [...previous, row.id]
                      : previous.filter((id) => id !== row.id),
                  );
                }}
              />
              <button
                type="button"
                disabled={index === 0 || task.busy}
                aria-label={'Move ' + row.name + ' up'}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                disabled={index === ordered.length - 1 || task.busy}
                aria-label={'Move ' + row.name + ' down'}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
            </li>
          );
        })}
      </ul>
      <TaskStatus task={task} />
    </details>
  );
}

function CategorySchedule({ token, scope, id }: Access & { id: string }) {
  const request = useRead(
    (signal) =>
      api('categorySchedule', {
        token,
        params: { ...scope, categoryId: id },
        signal,
      }),
    id,
  );
  const task = useTask();
  return (
    <>
      <ReadStatus {...request} />
      {request.data && (
        <form
          className="live-form"
          onSubmit={(event) => {
            const windows = readHours(form(event));
            void task.run(async () => {
              await api('updateCategorySchedule', {
                token,
                params: { ...scope, categoryId: id },
                body: { windows },
              });
              request.reload();
            }, 'Category schedule saved.');
          }}
        >
          <Hours name="Category availability" initial={request.data.windows} />
          <button disabled={task.busy}>Save category schedule</button>
        </form>
      )}
      <TaskStatus task={task} />
    </>
  );
}

function CategoryScheduleDisclosure(props: Access & { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Category availability schedule</summary>
      {open && <CategorySchedule {...props} />}
    </details>
  );
}

export default function MenuAdmin({
  token,
  scope,
  initial,
  mode,
  ordering,
  business,
  currency,
}: Access & {
  initial: Menu;
  mode: Output<'getRestaurant'>['mode'] | undefined;
  ordering: boolean;
  business: boolean;
  currency?: string | undefined;
}) {
  const [menu, setMenu] = useState(initial);
  const [cursor, setCursor] = useState<string>();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<string>();
  const availability = useTask();
  const editingItem = menu.items.find((item) => item.id === editing);
  const categoryNames = new Map(
    menu.categories.map((entry) => [entry.id, entry.name]),
  );
  const visibleItems = menu.items.filter(
    (item) =>
      (!category || item.categoryId === category) &&
      item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const [section, setSection] = useState<'items' | 'categories'>('items');
  const page = useTask();
  const stations = useRead(
    (signal) =>
      business && mode === 'standalone'
        ? api('listKitchenStations', { token, params: scope, signal })
        : Promise.resolve({ names: [] as string[] }),
    [business, mode, scope.restaurantId, scope.branchId].join(':'),
  );
  const stationTask = useTask();
  const load = (next?: string) =>
    void page.run(async () => {
      setMenu(
        await api('listMenu', {
          token,
          params: scope,
          query: next ? { cursor: next } : {},
        }),
      );
      setCursor(next);
    });
  function toggle(item: Item) {
    const available = !item.available;
    void availability.run(
      async () => {
        if (business)
          await api('menuBatch', {
            token,
            params: scope,
            body: { kind: 'item', changes: [{ id: item.id, available }] },
          });
        else {
          const { id, variants, modifierGroups, ...rest } = item;
          // The signed photo link is read-only and not part of a write.
          delete rest.imageUrl;
          await api('updateItem', {
            token,
            params: { ...scope, itemId: id },
            body: {
              ...rest,
              available,
              variants: variants.map(({ name, priceDeltaMinor }) => ({
                name,
                priceDeltaMinor,
              })),
              modifierGroups: modifierGroups.map(
                ({ name, minimum, maximum, options }) => ({
                  name,
                  minimum,
                  maximum,
                  options: options.map(({ name, priceDeltaMinor }) => ({
                    name,
                    priceDeltaMinor,
                  })),
                }),
              ),
            },
          });
        }
        load(cursor);
      },
      item.name + (available ? ' is available.' : ' is unavailable.'),
    );
  }
  if (mode === 'smartdukaan')
    return (
      <Panel
        title="Menu managed by SmartDukaan"
        intro="Connected menu data is provider-owned. Provider menu editing is unavailable in Phase 1."
      />
    );
  return (
    <Panel
      title="Menu management"
      intro="Manage dishes, categories and what guests can order."
    >
      <nav className="live-nav" aria-label="Menu management">
        <button
          type="button"
          aria-pressed={section === 'items'}
          onClick={() => setSection('items')}
        >
          Menu items
        </button>
        <button
          type="button"
          aria-pressed={section === 'categories'}
          onClick={() => setSection('categories')}
        >
          Categories
        </button>
      </nav>
      <TaskStatus task={page} />
      <TaskStatus task={availability} />
      <datalist id="branch-kitchen-stations">
        {stations.data?.names.map((name) => (
          <option value={name} key={name} />
        ))}
      </datalist>
      {section === 'categories' ? (
        <>
          <details key="new-category">
            <summary>Add menu category</summary>
            <CategoryEditor
              token={token}
              scope={scope}
              refresh={() => load()}
            />
          </details>
          {!menu.categories.length && (
            <p>No categories. Create a category to organize dishes.</p>
          )}
          {menu.categories.map((cat) => (
            <details key={cat.id}>
              <summary>
                {cat.name} · {cat.visible ? 'Visible' : 'Hidden'}
              </summary>
              <CategoryEditor
                token={token}
                scope={scope}
                category={cat}
                refresh={() => load(cursor)}
              />
              {business && (
                <CategoryScheduleDisclosure
                  token={token}
                  scope={scope}
                  id={cat.id}
                />
              )}
            </details>
          ))}
        </>
      ) : (
        <>
          {!!menu.categories.length && (
            <button
              type="button"
              className="live-primary menu-add"
              onClick={() => setEditing('new')}
            >
              Add menu item
            </button>
          )}
          {!menu.items.length && (
            <p>
              {menu.categories.length
                ? 'No menu items on this page.'
                : 'Create a category before adding your first dish.'}
            </p>
          )}
          {Boolean(menu.items.length) && (
            <div className="menu-list-tools">
              <Field
                label="Search dishes"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
              <Select
                label="Category"
                value={category}
                onChange={(event) => setCategory(event.currentTarget.value)}
              >
                <option value="">All categories</option>
                {menu.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {Boolean(menu.items.length) && !visibleItems.length && (
            <p role="status">No dishes match these filters on this page.</p>
          )}
          {Boolean(visibleItems.length) && (
            <ul className="menu-rows" aria-label="Menu items">
              {visibleItems.map((item) => (
                <li key={item.id} data-off={!item.available || !item.visible}>
                  <DishThumb url={item.imageUrl} size={56} />
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      {categoryNames.get(item.categoryId) ?? '—'}
                      {!item.visible && ' · Hidden from menu'}
                    </small>
                  </div>
                  {currency && <b>{money(item.priceMinor, currency)}</b>}
                  <label className="menu-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={'Accept orders for ' + item.name}
                      checked={item.available}
                      disabled={availability.busy}
                      onChange={() => toggle(item)}
                    />
                    <span>
                      {item.available ? 'Available' : 'Unavailable'}
                      <span className="sr-only"> {item.name}</span>
                    </span>
                  </label>
                  <button type="button" onClick={() => setEditing(item.id)}>
                    Edit<span className="sr-only"> {item.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(editing === 'new' || editingItem) && (
            <Dialog
              title={editingItem ? editingItem.name : 'New menu item'}
              close={() => setEditing(undefined)}
            >
              <ItemEditor
                key={editing}
                token={token}
                scope={scope}
                {...(editingItem ? { item: editingItem } : {})}
                categories={menu.categories}
                refresh={() => load(editingItem ? cursor : undefined)}
              />
              {ordering && editingItem && (
                <details>
                  <summary>Kitchen station routing</summary>
                  <StationEditor
                    token={token}
                    scope={scope}
                    itemId={editingItem.id}
                    names={stations.data?.names ?? []}
                  />
                </details>
              )}
            </Dialog>
          )}
          <div className="live-actions">
            {cursor && (
              <button disabled={page.busy} onClick={() => load()}>
                First page
              </button>
            )}
            {menu.nextCursor && (
              <button
                disabled={page.busy}
                onClick={() => load(menu.nextCursor ?? undefined)}
              >
                Next page
              </button>
            )}
          </div>
        </>
      )}

      {business && (
        <details className="menu-tools">
          <summary>More menu tools</summary>
          {business && (
            <MenuBatch
              key={section + cursor}
              token={token}
              scope={scope}
              kind={section === 'items' ? 'item' : 'category'}
              records={section === 'items' ? menu.items : menu.categories}
              refresh={() => load(cursor)}
            />
          )}
          {business && ordering && (
            <details>
              <summary>Kitchen stations</summary>
              <ReadStatus {...stations} />
              {stations.data && (
                <form
                  className="live-form"
                  onSubmit={(event) => {
                    const names = value(form(event), 'stationNames')
                      .split(/\r?\n/)
                      .map((name) => name.trim())
                      .filter(Boolean);
                    void stationTask.run(async () => {
                      await api('setKitchenStations', {
                        token,
                        params: scope,
                        body: { names },
                      });
                      stations.reload();
                    }, 'Branch stations saved.');
                  }}
                >
                  <label className="live-field">
                    Kitchen station names, one per line
                    <textarea
                      name="stationNames"
                      maxLength={2440}
                      defaultValue={stations.data.names.join('\n')}
                      rows={5}
                    />
                  </label>
                  <button disabled={stationTask.busy}>
                    Save kitchen stations
                  </button>
                  <p className="live-muted">
                    These names are suggested when routing dishes. Existing item
                    routes and category defaults stay in effect.
                  </p>
                </form>
              )}
              <TaskStatus task={stationTask} />
            </details>
          )}
        </details>
      )}
      {page.error != null && (
        <button type="button" onClick={() => load(cursor)}>
          Retry menu refresh
        </button>
      )}
    </Panel>
  );
}
