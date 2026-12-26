import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Leaf, MapPin, ShoppingBag } from 'lucide-react';
import { contrast } from '../frontend/contrast.ts';
import { api, ApiError, mediaUrl, money } from './api.ts';
import type { Output } from './api.ts';
import {
  Field,
  form,
  Panel,
  ReadStatus,
  Select,
  TaskStatus,
  useRead,
  useTask,
  value,
  Workspace,
} from './ui.tsx';
import { liveTheme, ThemeLayout } from './menu/registry.tsx';
import '../frontend/customer.css';

type Menu = Output<'publicMenu'>;
type Item = Menu['menu']['items'][number];
type CartLine = {
  key: string;
  name: string;
  choices: string[];
  total: number;
  quantity: number;
};
const diets: Record<Item['diet'], string> = {
  vegan: 'Vegan',
  vegetarian: 'Vegetarian',
  'non-vegetarian': 'Non-vegetarian',
  unspecified: 'Dietary classification unavailable',
};

function ItemOptions({
  item,
  currency,
  language,
  add,
}: {
  item: Item;
  currency: string;
  language: string;
  add: (item: CartLine) => void;
}) {
  const [error, setError] = useState('');
  const price = (amount: number) => money(amount, currency, language);
  return (
    <form
      className="live-form dish-options"
      onSubmit={(e) => {
        const data = form(e);
        const variant = item.variants.find(
          (choice) => choice.id === value(data, 'variant'),
        );
        const selections = item.modifierGroups.map((group) => ({
          group,
          options: group.options.filter((option) =>
            data.getAll(group.id).includes(option.id),
          ),
        }));
        const invalid = selections.find(
          ({ group, options }) =>
            options.length < group.minimum || options.length > group.maximum,
        );
        if (invalid) {
          setError(
            'Choose between ' +
              invalid.group.minimum +
              ' and ' +
              invalid.group.maximum +
              ' options for ' +
              invalid.group.name +
              '.',
          );
          return;
        }
        const options = selections.flatMap((selection) => selection.options);
        setError('');
        add({
          key: [
            item.id,
            variant?.id,
            ...options.map((option) => option.id),
          ].join(':'),
          name: item.name,
          choices: [
            ...(variant ? [variant.name] : []),
            ...options.map((option) => option.name),
          ],
          total:
            item.priceMinor +
            (variant?.priceDeltaMinor ?? 0) +
            options.reduce((sum, option) => sum + option.priceDeltaMinor, 0),
          quantity: 1,
        });
      }}
    >
      <p>
        {item.allergens.length
          ? 'Allergens: ' + item.allergens.join(', ')
          : 'Allergen information is unavailable. Ask the restaurant team.'}
      </p>
      {item.variants.length > 0 && (
        <Select label="Variant" name="variant">
          <option value="">Regular</option>
          {item.variants.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name} ({price(item.priceMinor + choice.priceDeltaMinor)})
            </option>
          ))}
        </Select>
      )}
      {item.modifierGroups.map((group) => (
        <fieldset key={group.id}>
          <legend>
            {group.name} ({group.minimum}–{group.maximum})
          </legend>
          {group.options.map((option) => (
            <label className="live-check" key={option.id}>
              <input name={group.id} value={option.id} type="checkbox" />
              {option.name} · {price(option.priceDeltaMinor)}
            </label>
          ))}
        </fieldset>
      ))}
      {error && (
        <p role="alert" className="live-error">
          {error}
        </p>
      )}
      <button>Add to cart preview</button>
    </form>
  );
}

function Guest({ menu, qrToken }: { menu: Menu; qrToken: string }) {
  const [guest, setGuest] = useState<Output<'joinDining'>>();
  const [expired, setExpired] = useState(false);
  const task = useTask();
  const expiry = guest?.expiresAt;
  useEffect(() => {
    if (!expiry) return;
    const timeout = window.setTimeout(
      () => {
        setGuest(undefined);
        setExpired(true);
      },
      Math.max(0, new Date(expiry).getTime() - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [expiry]);

  if (guest)
    return (
      <div className="guest-admission">
        <p role="status">
          Guest access granted for {menu.table.label} until{' '}
          {new Date(guest.expiresAt).toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
          })}
          .
        </p>
        <button
          type="button"
          onClick={() => {
            setGuest(undefined);
            setExpired(false);
          }}
        >
          End guest access on this device
        </button>
      </div>
    );
  if (!menu.guest.canJoin)
    return (
      <div className="guest-admission">
        <strong>Dining session closed</strong>
        <p>
          You can browse the menu. Ask the restaurant team to open this table.
        </p>
      </div>
    );
  return (
    <div className="guest-admission">
      {expired && (
        <p role="status">Guest access expired. Join again to continue.</p>
      )}
      <form
        className="live-actions"
        onSubmit={(e) => {
          const pin = value(form(e), 'pin');
          e.currentTarget.reset();
          void task.run(async () => {
            const joined = await api('joinDining', {
              body: { qrToken, ...(pin ? { pin } : {}) },
            });
            await api('guestSession', { token: joined.guestToken });
            setGuest(joined);
          });
        }}
      >
        {menu.guest.pinRequired && (
          <Field
            label="Temporary guest PIN"
            name="pin"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            pattern="[0-9]{6}"
            type="password"
          />
        )}
        <button className="live-primary" disabled={task.busy}>
          Join table
        </button>
      </form>
      <TaskStatus task={task} />
    </div>
  );
}

function DigitalMenu({
  menu,
  qrToken,
  reload,
}: {
  menu: Menu;
  qrToken: string;
  reload: () => void;
}) {
  const [items, setItems] = useState(menu.menu.items);
  const [cursor, setCursor] = useState(menu.menu.nextCursor);
  const [category, setCategory] = useState('');
  const [query, search] = useState('');
  const [diet, setDiet] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartNotice, setCartNotice] = useState('');
  const task = useTask();
  const { themeId, fallback } = liveTheme(menu.theme);
  const restaurant = menu.restaurant;
  const logo = mediaUrl(restaurant.branding.logoUrl);
  const firstPhoto = mediaUrl(
    items.find((item) => item.imageUrl)?.imageUrl ?? null,
  );
  const price = (amount: number) =>
    money(amount, restaurant.currency, restaurant.language);
  const filtered = items.filter(
    (item) =>
      (!category || category === item.categoryId) &&
      (!diet ||
        item.diet === diet ||
        (diet === 'vegetarian' && item.diet === 'vegan')) &&
      (item.name + ' ' + item.description)
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const style = {
    '--guest-surface': menu.theme.config.tokens.surface,
    '--guest-ink': menu.theme.config.tokens.foreground,
    '--guest-accent': menu.theme.config.tokens.accent,
    '--guest-on-accent':
      contrast('#000000', menu.theme.config.tokens.accent) >= 4.5
        ? '#000000'
        : '#ffffff',
  } as CSSProperties;
  const blocks = {
    hero: (
      <section
        className={
          'guest-welcome' + (firstPhoto ? '' : ' guest-welcome-no-photo')
        }
        aria-label="Restaurant welcome"
      >
        <div className="guest-welcome-copy">
          <p className="guest-kicker">{menu.branch.name}</p>
          <h2>{restaurant.branding.displayName}</h2>
          {restaurant.branding.tagline && <p>{restaurant.branding.tagline}</p>}
          <a className="guest-menu-link" href="#digital-menu-items">
            Explore the menu
          </a>
        </div>
        {firstPhoto && (
          <img
            className="guest-welcome-photo live-food"
            alt=""
            src={firstPhoto}
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
          />
        )}
      </section>
    ),
    filters: (
      <div className="live-filter">
        <Field
          type="search"
          label="Search dishes"
          value={query}
          onChange={(e) => search(e.currentTarget.value)}
        />
        <Select
          label="Dietary filter"
          value={diet}
          onChange={(e) => setDiet(e.currentTarget.value)}
        >
          <option value="">All classifications</option>
          <option value="vegan">Vegan</option>
          <option value="vegetarian">Vegetarian</option>
          <option value="non-vegetarian">Non-vegetarian</option>
        </Select>
      </div>
    ),
    categories: (
      <div
        className="guest-categories"
        role="group"
        aria-label="Menu categories"
      >
        <button
          type="button"
          aria-pressed={!category}
          onClick={() => setCategory('')}
        >
          All dishes
        </button>
        {[...menu.menu.categories]
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((group) => (
            <button
              type="button"
              key={group.id}
              aria-pressed={category === group.id}
              onClick={() => setCategory(group.id)}
            >
              {group.name}
            </button>
          ))}
      </div>
    ),
    menu: (
      <section
        id="digital-menu-items"
        tabIndex={-1}
        className="live-guest-menu"
      >
        <h2>Menu</h2>
        <p role="status">
          {filtered.length} {filtered.length === 1 ? 'dish' : 'dishes'}
          {cursor ? ' on loaded pages' : ''}
        </p>
        {filtered.length ? (
          <ul className="customer-menu-entries" aria-label="Menu items">
            {filtered.map((item) => {
              const image = mediaUrl(item.imageUrl);
              return (
                <li key={item.id} className="customer-dish">
                  {image && (
                    <img
                      className="menu-photo live-food"
                      src={image}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div className="dish-description">
                    <p className="dish-diet">
                      <Leaf size={15} aria-hidden="true" /> {diets[item.diet]}
                    </p>
                    <h3>{item.name}</h3>
                    <p>{item.description}</p>
                    <strong>{price(item.priceMinor)}</strong>
                    <details>
                      <summary>
                        Details and options
                        <span className="sr-only"> for {item.name}</span>
                      </summary>
                      <ItemOptions
                        item={item}
                        currency={restaurant.currency}
                        language={restaurant.language}
                        add={(line) => {
                          setCart((previous) =>
                            previous.some((entry) => entry.key === line.key)
                              ? previous.map((entry) =>
                                  entry.key === line.key
                                    ? { ...entry, quantity: entry.quantity + 1 }
                                    : entry,
                                )
                              : [...previous, line],
                          );
                          setCartNotice(
                            item.name + ' added to the cart preview.',
                          );
                        }}
                      />
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>
            {query || diet || category
              ? 'No matching dishes. Try another filter or load more menu items.'
              : 'The restaurant has no dishes available right now.'}
          </p>
        )}
        {cursor && (
          <button
            type="button"
            disabled={task.busy}
            onClick={() =>
              void task.run(async () => {
                try {
                  const next = await api('publicMenu', {
                    body: { qrToken, cursor, revision: menu.menu.revision },
                  });
                  setItems((previous) => [...previous, ...next.menu.items]);
                  setCursor(next.menu.nextCursor);
                } catch (error) {
                  if (
                    error instanceof ApiError &&
                    error.code === 'STALE_REVISION'
                  )
                    reload();
                  else throw error;
                }
              })
            }
          >
            Load more dishes
          </button>
        )}
        <TaskStatus task={task} />
      </section>
    ),
  };
  return (
    <article
      className={'guest-scene live-guest guest-' + themeId}
      data-theme={themeId}
      data-density={menu.theme.config.density}
      style={style}
    >
      <header className="guest-header">
        <span className="guest-venue">
          {logo && (
            <img
              src={logo}
              alt=""
              width={40}
              height={40}
              referrerPolicy="no-referrer"
            />
          )}
          {restaurant.name}
        </span>
        <span className="fixture-table">
          <MapPin size={16} aria-hidden="true" /> {menu.table.label}
        </span>
      </header>
      {fallback && (
        <p className="guest-admission" role="status">
          Showing the accessible fallback menu.
        </p>
      )}
      <Guest menu={menu} qrToken={qrToken} />
      <div className="guest-content">
        <ThemeLayout themeId={themeId} blocks={blocks} />
      </div>
      <section className="guest-admission" aria-label="Cart preview">
        <h2>
          <ShoppingBag size={19} aria-hidden="true" /> Cart preview
        </h2>
        <p>
          Order submission becomes available in Phase 2. Ask your restaurant
          team to order.
        </p>
        <p role="status">{cartNotice}</p>
        {cart.length ? (
          <>
            <ul>
              {cart.map((line) => (
                <li key={line.key}>
                  <span>
                    {line.quantity} × {line.name} {line.choices.join(', ')} ·{' '}
                    {price(line.total * line.quantity)}
                  </span>{' '}
                  <button
                    type="button"
                    aria-label={'Remove ' + line.name}
                    onClick={() => {
                      setCart((previous) =>
                        previous.filter((entry) => entry.key !== line.key),
                      );
                      setCartNotice(line.name + ' removed.');
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <strong>
              Estimated total{' '}
              {price(
                cart.reduce((sum, line) => sum + line.total * line.quantity, 0),
              )}
            </strong>
          </>
        ) : (
          <p>Your cart preview is empty.</p>
        )}
      </section>
    </article>
  );
}

function MenuRequest({ qrToken }: { qrToken: string }) {
  const request = useRead(
    (signal) => api('publicMenu', { body: { qrToken }, signal }),
    'menu',
  );
  if (request.data)
    return (
      <DigitalMenu
        menu={request.data}
        qrToken={qrToken}
        reload={request.reload}
      />
    );
  const invalid =
    request.error instanceof ApiError && request.error.code === 'NOT_FOUND';
  return (
    <Panel
      title={invalid ? 'Table QR unavailable' : 'Restaurant menu'}
      intro={
        invalid
          ? 'This QR may be invalid, revoked or inactive. Ask the restaurant team for a current code.'
          : undefined
      }
    >
      {!invalid && <ReadStatus {...request} />}
    </Panel>
  );
}
export default function Customer({ qrToken }: { qrToken: string | null }) {
  return (
    <Workspace surface="customer">
      {qrToken && /^[A-Za-z0-9_-]{43}$/.test(qrToken) ? (
        <MenuRequest qrToken={qrToken} />
      ) : (
        <Panel
          title={qrToken === null ? 'Scan a table QR' : 'Invalid table QR'}
          intro="Use your phone camera to scan the code at your table. Ask the restaurant team for help if you need another code."
        />
      )}
    </Workspace>
  );
}
