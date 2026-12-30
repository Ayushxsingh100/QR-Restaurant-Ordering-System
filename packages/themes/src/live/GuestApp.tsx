/*
 * The one customer ordering experience. Themes change tokens, type and layout
 * presets; browsing, the dish sheet, cart, tracking and table service are the
 * same code for every theme, including the bundled emergency appearance.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  BellRing,
  BookOpen,
  MapPin,
  ReceiptText,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import { contrast } from '../frontend/contrast.ts';
import { api, ApiError, mediaUrl, menuPrice } from './api.ts';
import type { Output } from './api.ts';
import GuestOrdering, { Stepper } from './GuestOrdering.tsx';
import type { CartLine, GuestScreen, Translate } from './GuestOrdering.tsx';
import { liveTheme, themePreset } from './menu/registry.tsx';
import VisualLayout from './menu/VisualLayout.tsx';
import { shareWhatsApp } from './sharing.ts';
import { DishThumb } from './thumb.tsx';
import { Field, form, TaskStatus, useRead, useTask, value } from './ui.tsx';
import './guest.css';

type Menu = Output<'publicMenu'>;
type Item = Menu['menu']['items'][number];

const diets = {
  vegan: ['Vegan', 'पूर्ण शाकाहारी'],
  vegetarian: ['Vegetarian', 'शाकाहारी'],
  'non-vegetarian': ['Non-vegetarian', 'मांसाहारी'],
  unspecified: ['Diet not stated', 'आहार वर्ग उपलब्ध नहीं'],
} as const;

export function DietMark({ diet, t }: { diet: Item['diet']; t: Translate }) {
  if (diet === 'unspecified') return null;
  const label = t(...(diets[diet] as readonly [string, string]));
  return (
    <span className="g-diet" data-diet={diet} role="img" aria-label={label}>
      <i />
    </span>
  );
}

function Join({
  menu,
  qrToken,
  onSession,
  closed,
  reload,
  t,
}: {
  menu: Menu;
  qrToken: string;
  onSession: (token: string) => void;
  closed: boolean;
  reload: () => void;
  t: Translate;
}) {
  const task = useTask();
  if (closed || !menu.guest.canJoin)
    return (
      <div className="live-form">
        <p>
          <strong>{t('Dining session closed', 'टेबल का सत्र बंद है')}</strong>
        </p>
        <p className="live-muted">
          {t(
            'You can browse the menu. Ask the restaurant team to open this table.',
            'आप मेनू देख सकते हैं। टेबल खोलने के लिए स्टाफ़ से कहें।',
          )}
        </p>
        <button type="button" onClick={reload}>
          {t('Check table session', 'टेबल का सत्र जाँचें')}
        </button>
      </div>
    );
  return (
    <form
      className="live-form"
      onSubmit={(event) => {
        const pin = value(form(event), 'pin');
        event.currentTarget.reset();
        void task.run(async () => {
          const joined = await api('joinDining', {
            body: { qrToken, ...(pin ? { pin } : {}) },
          });
          onSession(joined.guestToken);
        });
      }}
    >
      {menu.guest.pinRequired && (
        <Field
          label={t('Temporary guest PIN', 'अस्थायी अतिथि पिन')}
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
        {t('Join table', 'टेबल से जुड़ें')}
      </button>
      <TaskStatus task={task} />
    </form>
  );
}

/** Dish detail: photograph, choices, note, quantity and one clear action. */
function DishSheet({
  item,
  initial,
  price,
  locked,
  close,
  save,
  t,
}: {
  item: Item;
  initial: CartLine | undefined;
  price: (amount: number) => string;
  locked: boolean;
  close: () => void;
  save: (line: CartLine) => void;
  t: Translate;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [quantity, setQuantity] = useState(initial?.quantity ?? 1);
  const [variantId, setVariant] = useState(
    item.variants.some((entry) => entry.id === initial?.variantId)
      ? (initial?.variantId ?? '')
      : '',
  );
  const [optionIds, setOptions] = useState<string[]>(
    item.modifierGroups.flatMap((group) =>
      group.options
        .filter((option) => initial?.optionIds.includes(option.id))
        .slice(0, group.maximum)
        .map(({ id }) => id),
    ),
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const variant = item.variants.find((entry) => entry.id === variantId);
  const chosen = item.modifierGroups.flatMap((group) =>
    group.options.filter((option) => optionIds.includes(option.id)),
  );
  const unit =
    item.priceMinor +
    (variant?.priceDeltaMinor ?? 0) +
    chosen.reduce((sum, option) => sum + option.priceDeltaMinor, 0);
  return (
    <dialog
      ref={dialog}
      className="g-sheet"
      aria-labelledby="g-dish-title"
      onClose={close}
    >
      <form
        onSubmit={(event) => {
          const data = form(event);
          const invalid = item.modifierGroups.find((group) => {
            const count = group.options.filter((option) =>
              optionIds.includes(option.id),
            ).length;
            return count < group.minimum || count > group.maximum;
          });
          if (invalid) {
            setError(
              t('Choose between ', 'चुनें ') +
                invalid.minimum +
                t(' and ', ' से ') +
                invalid.maximum +
                t(' options for ', ' विकल्प: ') +
                invalid.name +
                '.',
            );
            return;
          }
          const instructions = value(data, 'instructions').trim();
          const options = chosen.map((option) => option.id);
          save({
            key: JSON.stringify([
              item.id,
              variant?.id,
              ...options,
              instructions,
            ]),
            itemId: item.id,
            variantId: variant?.id ?? null,
            optionIds: options,
            instructions,
            name: item.name,
            choices: [
              ...(variant ? [variant.name] : []),
              ...chosen.map((option) => option.name),
            ],
            total: unit,
            quantity,
          });
          dialog.current?.close();
        }}
      >
        <div className="g-sheet-scroll">
          <div className="g-sheet-photo">
            <DishThumb url={item.imageUrl} eager />
            <button
              type="button"
              className="g-sheet-close"
              aria-label={
                initial
                  ? t('Back to cart', 'कार्ट पर वापस')
                  : t('Back to menu', 'मेनू पर वापस')
              }
              onClick={() => dialog.current?.close()}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="g-sheet-body">
            <h2 id="g-dish-title">{item.name}</h2>
            <p className="g-sheet-price">
              <DietMark diet={item.diet} t={t} />
              <span>
                {t(...(diets[item.diet] as readonly [string, string]))}
              </span>
              <b>{price(item.priceMinor)}</b>
            </p>
            {item.description && <p>{item.description}</p>}
            <p className="live-muted">
              {item.allergens.length
                ? t('Allergens: ', 'एलर्जी: ') + item.allergens.join(', ')
                : t(
                    'Allergen information is unavailable. Ask the restaurant team.',
                    'एलर्जी की जानकारी के लिए स्टाफ़ से पूछें।',
                  )}
            </p>
            {item.variants.length > 0 && (
              <fieldset className="g-choices">
                <legend>{t('Size or style', 'प्रकार')}</legend>
                {[
                  { id: '', name: t('Regular', 'सामान्य'), priceDeltaMinor: 0 },
                  ...item.variants,
                ].map((choice) => (
                  <label key={choice.id}>
                    <input
                      type="radio"
                      name="variant"
                      checked={variantId === choice.id}
                      onChange={() => setVariant(choice.id)}
                    />
                    <span>{choice.name}</span>
                    <b>{price(item.priceMinor + choice.priceDeltaMinor)}</b>
                  </label>
                ))}
              </fieldset>
            )}
            {item.modifierGroups.map((group) => (
              <fieldset key={group.id} className="g-choices">
                <legend>
                  {group.name}{' '}
                  <small>
                    {group.minimum > 0
                      ? t('Required', 'ज़रूरी')
                      : t('Optional', 'वैकल्पिक')}
                    , {t('up to', 'अधिकतम')} {group.maximum}
                  </small>
                </legend>
                {group.options.map((option) => (
                  <label key={option.id}>
                    <input
                      type="checkbox"
                      checked={optionIds.includes(option.id)}
                      disabled={
                        !optionIds.includes(option.id) &&
                        group.options.filter((choice) =>
                          optionIds.includes(choice.id),
                        ).length >= group.maximum
                      }
                      onChange={(event) =>
                        setOptions(
                          event.currentTarget.checked
                            ? [...optionIds, option.id]
                            : optionIds.filter((id) => id !== option.id),
                        )
                      }
                    />
                    <span>{option.name}</span>
                    <b>+{price(option.priceDeltaMinor)}</b>
                  </label>
                ))}
              </fieldset>
            ))}
            <label className="live-field">
              {t('Cooking instructions', 'रसोई के लिए नोट')}
              <textarea
                name="instructions"
                maxLength={240}
                defaultValue={initial?.instructions}
                placeholder={t('For example, no onion', 'जैसे, बिना प्याज़')}
              />
            </label>
            {error && (
              <p role="alert" className="live-notice live-error">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="g-sheet-buy">
          <Stepper
            quantity={quantity}
            name={item.name}
            t={t}
            minimum={1}
            change={setQuantity}
          />
          <button type="submit" className="live-primary" disabled={locked}>
            <span>
              {initial
                ? t('Update item', 'बदलाव सहेजें')
                : t('Add to order', 'ऑर्डर में जोड़ें')}
            </span>
            <span>{price(unit * quantity)}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function GuestApp({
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
  const [revision, setRevision] = useState(menu.menu.revision);
  const [query, setQuery] = useState('');
  const [diet, setDiet] = useState('');
  const [current, setCurrent] = useState('');
  const [screen, setScreen] = useState<GuestScreen>('menu');
  const [sheet, setSheet] = useState<{ item: Item; line?: CartLine }>();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notice, setNotice] = useState('');
  const [guestToken, setGuestToken] = useState<string>();
  const [joining, setJoining] = useState(false);
  const [closed, setClosed] = useState(false);
  const [locked, setLocked] = useState(false);
  const [openOrders, setOpenOrders] = useState(0);
  const [hindi, setHindi] = useState(
    menu.restaurant.language.toLowerCase().startsWith('hi'),
  );
  const t: Translate = (english, hindiText) => (hindi ? hindiText : english);
  const language = hindi ? 'hi-IN' : 'en-IN';
  const { restaurant, table } = menu;
  const price = (amount: number) =>
    menuPrice(amount, restaurant.currency, language);
  const pendingJoin = useRef<Promise<void> | undefined>(undefined);
  const main = useRef<HTMLDivElement>(null);
  const menuScroll = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const task = useTask();
  const admission = useTask();

  const capability = useRead(
    (signal) => api('capabilities', { signal }),
    'ordering-capability',
  );
  const ordering =
    capability.data?.capabilities.orderSubmission === 'implemented';
  const business =
    capability.data?.capabilities.publicPresentation === 'implemented';
  const automation =
    capability.data?.capabilities.publicAutomation === 'implemented';
  const extras = useRead(
    (signal) =>
      automation
        ? api('publicAutomation', { signal, body: { qrToken } })
        : Promise.resolve(undefined),
    'guest-automation:' + automation,
  );
  const presentation = useRead(
    (signal) =>
      business
        ? api('publicPresentation', { signal, body: { qrToken } })
        : Promise.resolve(undefined),
    'presentation:' + business,
  );
  const branding = presentation.data?.branding;
  const template = presentation.data?.theme;
  const visual = template
    ? {
        ...template,
        font:
          branding?.menuFont && branding.menuFont !== 'theme'
            ? branding.menuFont
            : template.font,
        tokens: {
          ...template.tokens,
          accent: branding?.menuAccent ?? template.tokens.accent,
        },
      }
    : undefined;
  const banner =
    branding?.banner[hindi ? 'hi' : 'en'] ||
    branding?.banner.en ||
    branding?.welcome[hindi ? 'hi' : 'en'] ||
    branding?.welcome.en;
  const bannerImage = mediaUrl(presentation.data?.bannerUrl);
  const { themeId, fallback } = liveTheme(menu.theme);
  const preset = themePreset(themeId);
  const logo = mediaUrl(restaurant.branding.logoUrl);
  const featured = extras.data?.suggestions.featured ?? [];
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + line.quantity * line.total, 0);
  const pinFree = !closed && menu.guest.canJoin && !menu.guest.pinRequired;
  const filtered = items.filter(
    (item) =>
      (!diet ||
        item.diet === diet ||
        (diet === 'vegetarian' && item.diet === 'vegan')) &&
      (item.name + ' ' + item.description)
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const categories = [...menu.menu.categories]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((group) => items.some((item) => item.categoryId === group.id));
  const sections = [
    ...(featured.length && !query.trim()
      ? [
          {
            id: 'featured',
            name: t('Popular right now', 'लोकप्रिय'),
            dishes: filtered.filter((item) => featured.includes(item.id)),
          },
        ]
      : []),
    ...categories.map((group) => ({
      id: group.id,
      name: group.name,
      dishes: filtered.filter(
        (item) =>
          item.categoryId === group.id &&
          (query.trim() || !featured.includes(item.id)),
      ),
    })),
  ].filter((section) => section.dishes.length);

  // The chip of the section under the sticky bar stays highlighted.
  const ids = sections.map((section) => section.id).join();
  useEffect(() => {
    if (screen !== 'menu') return;
    function follow() {
      let found = ids.split(',')[0] ?? '';
      for (const id of ids.split(',')) {
        const element = document.getElementById('course-' + id);
        if (element && element.getBoundingClientRect().top < 140) found = id;
      }
      setCurrent(found);
    }
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    return () => window.removeEventListener('scroll', follow);
  }, [ids, screen]);

  useEffect(() => {
    if (joining && !dialog.current?.open) dialog.current?.showModal();
    if (!joining && dialog.current?.open) dialog.current.close();
  }, [joining]);

  function go(next: GuestScreen) {
    if (next === screen) return;
    if (screen === 'menu') menuScroll.current = window.scrollY;
    setScreen(next);
    requestAnimationFrame(() => {
      window.scrollTo({
        top: next === 'menu' ? menuScroll.current : 0,
        behavior: 'instant',
      });
      main.current?.focus({ preventScroll: true });
    });
  }
  function join() {
    if (!pinFree) {
      setJoining(true);
      return;
    }
    pendingJoin.current ??= admission
      .run(async () => {
        const joined = await api('joinDining', { body: { qrToken } });
        setGuestToken(joined.guestToken);
      })
      .finally(() => {
        pendingJoin.current = undefined;
      });
  }
  function add(line: CartLine, replacing?: CartLine) {
    setCart((previous) => {
      const rest = previous.filter((entry) => entry.key !== replacing?.key);
      const existing = rest.find((entry) => entry.key === line.key);
      if (existing)
        return rest.map((entry) =>
          entry === existing
            ? {
                ...entry,
                quantity: Math.min(20, entry.quantity + line.quantity),
              }
            : entry,
        );
      if (replacing)
        return previous.map((entry) =>
          entry.key === replacing.key ? line : entry,
        );
      return rest.length < 30 ? [...rest, line] : rest;
    });
    setNotice(
      line.name +
        (replacing
          ? t(' updated in your cart.', ' कार्ट में बदलाव सहेजे गए।')
          : t(' added to your cart.', ' कार्ट में जोड़ा गया।')),
    );
    if (ordering && !guestToken && !closed) join();
  }
  const change = (line: CartLine, quantity: number) =>
    setCart((previous) =>
      quantity < 1
        ? previous.filter((entry) => entry.key !== line.key)
        : previous.map((entry) =>
            entry.key === line.key ? { ...entry, quantity } : entry,
          ),
    );
  const closeSession = useCallback(() => {
    setClosed(true);
    setGuestToken(undefined);
    setCart([]);
    setScreen('menu');
  }, []);

  function control(item: Item) {
    const simple = !item.variants.length && !item.modifierGroups.length;
    const line = cart.find(
      (entry) =>
        entry.itemId === item.id &&
        !entry.variantId &&
        !entry.optionIds.length &&
        !entry.instructions,
    );
    if (simple && line)
      return (
        <Stepper
          quantity={line.quantity}
          name={item.name}
          t={t}
          disabled={locked}
          change={(quantity) => change(line, quantity)}
        />
      );
    const inCart = cart
      .filter((entry) => entry.itemId === item.id)
      .reduce((sum, entry) => sum + entry.quantity, 0);
    return (
      <button
        type="button"
        className="g-add"
        disabled={locked}
        aria-label={t('Add ', 'जोड़ें ') + item.name}
        onClick={() =>
          simple
            ? add({
                key: JSON.stringify([item.id, null, '']),
                itemId: item.id,
                variantId: null,
                optionIds: [],
                instructions: '',
                name: item.name,
                choices: [],
                total: item.priceMinor,
                quantity: 1,
              })
            : setSheet({ item })
        }
      >
        {t('Add', 'जोड़ें')}
        {!simple && <small>{inCart ? inCart : '+'}</small>}
      </button>
    );
  }

  const header = (
    <header className="g-header">
      {logo ? (
        <img
          className="g-logo"
          src={logo}
          alt=""
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
      ) : (
        <span className="g-logo" aria-hidden="true">
          {(restaurant.branding.displayName || restaurant.name).slice(0, 1)}
        </span>
      )}
      <div className="g-venue">
        <h1>{restaurant.branding.displayName || restaurant.name}</h1>
        {restaurant.branding.tagline && <p>{restaurant.branding.tagline}</p>}
      </div>
      <span className="g-table">
        <MapPin size={15} aria-hidden="true" /> {table.label}
      </span>
      <button
        type="button"
        className="g-language"
        aria-pressed={hindi}
        onClick={() => setHindi(!hindi)}
      >
        {hindi ? 'English' : 'हिन्दी'}
      </button>
    </header>
  );
  const filters = (
    <div className="g-filters">
      <label className="g-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          aria-label={t('Search dishes', 'व्यंजन खोजें')}
          placeholder={t('Search dishes', 'व्यंजन खोजें')}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      {(query || diet) && (
        <button
          type="button"
          className="v2-text"
          onClick={() => {
            setQuery('');
            setDiet('');
          }}
        >
          {t('Clear search and filters', 'खोज और फ़िल्टर हटाएँ')}
        </button>
      )}
      <div
        className="g-diets"
        role="group"
        aria-label={t('Dietary filter', 'आहार फ़िल्टर')}
      >
        {(['vegetarian', 'vegan', 'non-vegetarian'] as const)
          .filter((kind) => items.some((item) => item.diet === kind))
          .map((kind) => (
            <button
              type="button"
              key={kind}
              aria-pressed={diet === kind}
              onClick={() => setDiet(diet === kind ? '' : kind)}
            >
              <span className="g-diet" data-diet={kind} aria-hidden="true">
                <i />
              </span>
              {kind === 'vegetarian'
                ? t('Veg', 'शाकाहारी')
                : t(...(diets[kind] as readonly [string, string]))}
            </button>
          ))}
      </div>
    </div>
  );
  const chips = sections.length > 1 && (
    <nav
      className="g-categories"
      aria-label={t('Menu categories', 'मेनू श्रेणियाँ')}
    >
      {sections.map((section) => (
        <button
          type="button"
          key={section.id}
          aria-current={current === section.id}
          onClick={(event) => {
            event.currentTarget.scrollIntoView({
              block: 'nearest',
              inline: 'center',
            });
            document
              .getElementById('course-' + section.id)
              ?.scrollIntoView({ block: 'start' });
          }}
        >
          {section.name}
        </button>
      ))}
    </nav>
  );
  const list = (
    <section id="digital-menu-items" tabIndex={-1} className="g-menu">
      <p role="status" className="sr-only">
        {filtered.length} {filtered.length === 1 ? 'dish' : 'dishes'}
        {cursor ? ' on loaded pages' : ''}
      </p>
      {sections.map((section) => (
        <section
          key={section.id}
          id={'course-' + section.id}
          className="g-course"
          aria-labelledby={'course-title-' + section.id}
        >
          <h2 id={'course-title-' + section.id}>
            {section.name} <small>{section.dishes.length}</small>
          </h2>
          <ul>
            {section.dishes.map((item) => (
              <li key={item.id} id={'dish-' + item.id} className="g-dish">
                <div className="g-dish-text">
                  <DietMark diet={item.diet} t={t} />
                  <h3>
                    <button type="button" onClick={() => setSheet({ item })}>
                      {item.name}
                    </button>
                  </h3>
                  <b>{price(item.priceMinor)}</b>
                  {item.description && <p>{item.description}</p>}
                  {visual?.detail === 'expanded' &&
                    item.allergens.length > 0 && (
                      <p>
                        {t('Allergens: ', 'एलर्जी: ')}
                        {item.allergens.join(', ')}
                      </p>
                    )}
                </div>
                <div className="g-dish-side">
                  <button
                    type="button"
                    className="g-photo"
                    aria-label={t('Open ', 'देखें ') + item.name}
                    onClick={() => setSheet({ item })}
                  >
                    <DishThumb url={item.imageUrl} className="menu-photo" />
                  </button>
                  {control(item)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!filtered.length && (
        <p className="df-empty">
          {query || diet
            ? t(
                'No dishes match. Try another search or filter.',
                'कोई व्यंजन नहीं मिला। दूसरा शब्द आज़माएँ।',
              )
            : t(
                'The restaurant has no dishes available right now.',
                'रेस्तराँ के व्यंजन अभी उपलब्ध नहीं हैं।',
              )}
        </p>
      )}
      {cursor && (
        <button
          type="button"
          className="g-more"
          disabled={task.busy || locked}
          onClick={() =>
            void task.run(async () => {
              try {
                const next = await api('publicMenu', {
                  body: { qrToken, cursor, revision },
                });
                setItems((previous) => [...previous, ...next.menu.items]);
                setCursor(next.menu.nextCursor);
              } catch (error) {
                if (
                  error instanceof ApiError &&
                  error.code === 'STALE_REVISION'
                ) {
                  const fresh = await api('publicMenu', { body: { qrToken } });
                  setItems(fresh.menu.items);
                  setCursor(fresh.menu.nextCursor);
                  setRevision(fresh.menu.revision);
                } else throw error;
              }
            })
          }
        >
          {t('Load more dishes', 'और व्यंजन दिखाएँ')}
        </button>
      )}
      <TaskStatus task={task} />
    </section>
  );
  const bannerBlock =
    banner || bannerImage ? (
      <div className="g-banner">
        {bannerImage && <img src={bannerImage} alt="" loading="lazy" />}
        {banner && <p>{banner}</p>}
      </div>
    ) : null;
  const footer = presentation.data && (
    <footer id="restaurant-contact" className="g-footer">
      <div className="live-actions">
        {extras.data?.whatsapp && (
          <a
            href={shareWhatsApp(extras.data.message, extras.data.whatsapp)}
            target="_blank"
            rel="noreferrer"
          >
            {t('Contact on WhatsApp', 'WhatsApp पर संपर्क करें')}
          </a>
        )}
        {presentation.data.contactEmail && (
          <a href={'mailto:' + presentation.data.contactEmail}>
            {t('Email restaurant', 'ईमेल करें')}
          </a>
        )}
        {presentation.data.contactPhone && (
          <a href={'tel:' + presentation.data.contactPhone}>
            {t('Call restaurant', 'फ़ोन करें')}
          </a>
        )}
        {branding?.instagram && (
          <a href={branding.instagram} rel="noreferrer">
            Instagram
          </a>
        )}
        {branding?.facebook && (
          <a href={branding.facebook} rel="noreferrer">
            Facebook
          </a>
        )}
        {branding?.review && (
          <a href={branding.review} rel="noreferrer">
            {t('Leave a Google review', 'Google समीक्षा दें')}
          </a>
        )}
      </div>
      {!branding?.hidePlatform && (
        <small>{presentation.data.platformName}</small>
      )}
    </footer>
  );
  const notices: ReactNode = (
    <>
      {ordering && !closed && menu.guest.canJoin && (
        <p className="live-muted">
          {t(
            'Choose your dishes, then send your cart to the kitchen.',
            'व्यंजन चुनें, फिर कार्ट से रसोई में भेजें।',
          )}
        </p>
      )}
      {fallback && (
        <p className="live-notice" role="status">
          {t(
            'Showing the accessible fallback menu.',
            'सुलभ वैकल्पिक मेनू दिखाया जा रहा है।',
          )}
        </p>
      )}
      {(closed || !menu.guest.canJoin) && (
        <div className="live-notice" role="status">
          <strong>{t('Dining session closed', 'टेबल का सत्र बंद है')}</strong>
          <p>
            {t(
              'You can browse the menu. Ask the restaurant team to open this table.',
              'टेबल खोलने के लिए स्टाफ़ से कहें।',
            )}
          </p>
          <button type="button" onClick={reload}>
            {t('Check table session', 'टेबल का सत्र जाँचें')}
          </button>
        </div>
      )}
      {capability.pending && (
        <p className="live-muted" role="status">
          {t('Checking table access…', 'टेबल की पहुँच जाँची जा रही है…')}
        </p>
      )}
      {!capability.pending &&
        !closed &&
        !guestToken &&
        menu.guest.canJoin &&
        menu.guest.pinRequired && (
          <div className="live-notice g-pin">
            <span>{t('This table uses a PIN.', 'इस टेबल पर पिन लगता है।')}</span>
            <button type="button" onClick={join}>
              {t('Enter table PIN', 'टेबल पिन डालें')}
            </button>
          </div>
        )}
      <TaskStatus task={admission} />
    </>
  );
  const accent = branding?.menuAccent ?? menu.theme.config.tokens.accent;
  const style = {
    '--df-paper': menu.theme.config.tokens.surface,
    '--df-ink': menu.theme.config.tokens.foreground,
    '--df-accent': accent,
    '--business-accent-text':
      contrast('#000000', accent) >= 4.5 ? '#000000' : '#ffffff',
  } as CSSProperties;
  const badge: Record<GuestScreen, number> = {
    menu: 0,
    cart: count,
    orders: openOrders,
    service: 0,
  };
  return (
    <article
      ref={main}
      tabIndex={-1}
      className="g-app"
      data-theme={themeId}
      data-scheme={preset.scheme}
      data-layout={visual ? visual.cards : preset.layout}
      data-headings={preset.headings}
      data-density={menu.theme.config.density}
      data-white-label={Boolean(branding?.hidePlatform)}
      data-visual-header={visual?.header}
      data-brand-font={branding?.menuFont}
      lang={language}
      style={visual ? undefined : style}
    >
      {business && presentation.pending ? (
        <p className="live-notice" role="status">
          {t('Loading menu appearance…', 'मेनू डिज़ाइन लोड हो रहा है…')}
        </p>
      ) : screen !== 'menu' ? (
        header
      ) : visual ? (
        <>
          {header}
          {visual.navigation === 'full' && (
            <nav
              className="visual-nav"
              aria-label={t('Menu navigation', 'मेनू नेविगेशन')}
            >
              <a href="#digital-menu-items">{t('Menu', 'मेनू')}</a>
              <a href="#restaurant-contact">{t('Contact', 'संपर्क')}</a>
            </nav>
          )}
          <div className="g-content">
            {notices}
            <VisualLayout
              config={visual}
              background={bannerImage}
              blocks={{
                welcome: (
                  <div className="g-welcome">
                    <h2>{restaurant.branding.displayName}</h2>
                    {banner && <p>{banner}</p>}
                  </div>
                ),
                categories: chips,
                filters,
                menu: list,
                banner: bannerBlock,
                cart: null,
              }}
            />
          </div>
          {footer}
        </>
      ) : (
        <>
          {header}
          <div className="g-content">
            {notices}
            {bannerBlock}
            {filters}
            {chips}
            {list}
          </div>
          {footer}
        </>
      )}
      <p className="sr-only" role="status">
        {notice}
      </p>
      <div className="g-content" hidden={screen === 'menu'}>
        <GuestOrdering
          key={guestToken ?? 'guest'}
          token={guestToken}
          screen={screen}
          cart={cart}
          change={setCart}
          t={t}
          language={language}
          currency={restaurant.currency}
          table={table.label}
          automation={automation}
          ordering={ordering || capability.pending}
          photo={(itemId) =>
            items.find((item) => item.id === itemId)?.imageUrl ?? null
          }
          lock={setLocked}
          edit={async (line, refresh) => {
            let item = items.find((entry) => entry.id === line.itemId);
            if (refresh || !item) {
              let page = await api('publicMenu', { body: { qrToken } });
              const refreshed = [...page.menu.items];
              while (
                !refreshed.some((entry) => entry.id === line.itemId) &&
                page.menu.nextCursor
              ) {
                page = await api('publicMenu', {
                  body: {
                    qrToken,
                    cursor: page.menu.nextCursor,
                    revision: page.menu.revision,
                  },
                });
                refreshed.push(...page.menu.items);
              }
              setItems(refreshed);
              setRevision(page.menu.revision);
              setCursor(page.menu.nextCursor);
              item = refreshed.find((entry) => entry.id === line.itemId);
            }
            if (!item)
              throw new ApiError(
                'CONFLICT',
                line.name +
                  t(
                    ' is unavailable. Remove it to continue.',
                    ' उपलब्ध नहीं है। आगे बढ़ने के लिए इसे हटाएँ।',
                  ),
              );
            setSheet({ item, line });
          }}
          join={join}
          go={go}
          onClosed={closeSession}
          onActivity={setOpenOrders}
        />
      </div>
      <div className="g-bottom">
        {screen === 'menu' && count > 0 && (
          <button
            type="button"
            className="live-primary g-cart-bar"
            data-style={visual?.cart}
            onClick={() => go('cart')}
          >
            <span>
              {t('View cart', 'कार्ट देखें')} · {count}{' '}
              {hindi ? 'व्यंजन' : count === 1 ? 'item' : 'items'}
            </span>
            <span>{price(total)}</span>
          </button>
        )}
        <nav className="g-tabs" aria-label={t('Ordering', 'ऑर्डर')}>
          {(
            [
              ['menu', t('Menu', 'मेनू'), BookOpen],
              ['cart', t('Cart', 'कार्ट'), ShoppingBag],
              ['orders', t('Orders', 'ऑर्डर'), ReceiptText],
              ['service', t('Service', 'सेवा'), BellRing],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              aria-current={screen === id ? 'page' : undefined}
              onClick={() => {
                if ((id === 'orders' || id === 'service') && !guestToken)
                  join();
                go(id);
              }}
            >
              <Icon size={21} aria-hidden="true" />
              {label}
              {badge[id] > 0 && <b>{badge[id]}</b>}
            </button>
          ))}
        </nav>
      </div>
      {sheet && (
        <DishSheet
          key={sheet.item.id + (sheet.line?.key ?? '')}
          item={sheet.item}
          initial={sheet.line}
          price={price}
          locked={locked}
          close={() => setSheet(undefined)}
          save={(line) => add(line, sheet.line)}
          t={t}
        />
      )}
      <dialog
        ref={dialog}
        className="product-dialog"
        aria-labelledby="g-join-title"
        onClose={() => setJoining(false)}
      >
        <h2 id="g-join-title">
          {t('Join ', 'जुड़ें ')}
          {table.label}
        </h2>
        <p>
          {t(
            'Join to send orders from this device to your table.',
            'इस डिवाइस से अपनी टेबल के लिए ऑर्डर भेजें।',
          )}
        </p>
        {joining && (
          <Join
            menu={menu}
            qrToken={qrToken}
            closed={closed}
            reload={reload}
            t={t}
            onSession={(token) => {
              setGuestToken(token);
              setJoining(false);
              setNotice(t('Joined ', 'जुड़ गए: ') + table.label);
            }}
          />
        )}
        <button
          type="button"
          className="v2-text"
          onClick={() => setJoining(false)}
        >
          {t('Just look at the menu', 'बस मेनू देखें')}
        </button>
      </dialog>
    </article>
  );
}
