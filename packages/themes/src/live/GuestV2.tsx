import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, Search } from 'lucide-react';
import { api, ApiError, mediaUrl, menuPrice } from './api.ts';
import type { Output } from './api.ts';
import GuestOrdering from './GuestOrdering.tsx';
import type { CartLine, Translate } from './GuestOrdering.tsx';
import { TaskStatus, useTask } from './ui.tsx';
import './guest-v2.css';

type Menu = Output<'publicMenu'>;
type Item = Menu['menu']['items'][number];
type Page = 'menu' | 'dish' | 'cart' | 'status' | 'service';

export function MenuPhoto({
  url,
  className,
  priority = false,
}: {
  url: string | null;
  className?: string;
  priority?: boolean;
}) {
  const image = mediaUrl(url);
  if (!image) return null;
  return (
    <img
      src={image}
      alt=""
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      className={className}
      onError={(e) => {
        e.currentTarget.hidden = true;
      }}
    />
  );
}

export default function GuestV2({
  menu,
  qrToken,
  reload,
  cart,
  setCart,
  guestToken,
  setGuestToken,
  joinWithoutPin,
  closed,
  setClosed,
  locked,
  setLocked,
  hindi,
  setHindi,
  items,
  setItems,
  cursor,
  setCursor,
  featured,
  automation,
  options,
  admission,
  contact,
}: {
  menu: Menu;
  qrToken: string;
  reload: () => void;
  cart: CartLine[];
  setCart: (value: CartLine[] | ((old: CartLine[]) => CartLine[])) => void;
  guestToken: string | undefined;
  setGuestToken: (value: string | undefined) => void;
  joinWithoutPin: () => Promise<string>;
  closed: boolean;
  setClosed: (value: boolean) => void;
  locked: boolean;
  setLocked: (value: boolean) => void;
  hindi: boolean;
  setHindi: (value: boolean) => void;
  items: Item[];
  setItems: (value: Item[] | ((old: Item[]) => Item[])) => void;
  cursor: string | null;
  setCursor: (value: string | null) => void;
  featured: string[];
  automation: boolean;
  options: (item: Item, add: (line: CartLine) => void) => ReactNode;
  admission: (onSession: (token: string | undefined) => void) => ReactNode;
  contact: ReactNode;
}) {
  const [page, setPage] = useState<Page>('menu');
  const [dish, setDish] = useState<Item>();
  const [query, setQuery] = useState('');
  const [veg, setVeg] = useState(false);
  const [category, setCategory] = useState('');
  const [joining, setJoining] = useState(false);
  const queued = useRef<{ line?: CartLine; next: Page } | undefined>(undefined);
  const admitting = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const task = useTask();
  const { restaurant, table } = menu;
  const pinFree = !closed && menu.guest.canJoin && !menu.guest.pinRequired;
  const t: Translate = (en, hi) => (hindi ? hi : en);
  const language = hindi ? 'hi-IN' : 'en-IN';
  const price = (minor: number) =>
    menuPrice(minor, restaurant.currency, language);
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + line.quantity * line.total, 0);
  const categories = [...menu.menu.categories].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );
  const filtered = items.filter(
    (item) =>
      (!category || item.categoryId === category) &&
      (!veg || item.diet === 'vegetarian' || item.diet === 'vegan') &&
      (item.name + ' ' + item.description)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const highlight =
    !category && !query.trim()
      ? filtered.find((item) => featured.includes(item.id))
      : undefined;
  useEffect(() => {
    if (joining && !dialog.current?.open) dialog.current?.showModal();
    if (!joining && dialog.current?.open) dialog.current.close();
  }, [joining]);
  function go(next: Page) {
    setPage(next);
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    });
  }
  function update(line: CartLine, change: number) {
    setCart((previous) => {
      const existing = previous.find((entry) => entry.key === line.key);
      if (!existing)
        return change > 0 && previous.length < 30
          ? [...previous, line]
          : previous;
      const quantity = Math.min(20, existing.quantity + change);
      return quantity <= 0
        ? previous.filter((entry) => entry.key !== line.key)
        : previous.map((entry) =>
            entry.key === line.key ? { ...entry, quantity } : entry,
          );
    });
  }
  function place(line?: CartLine, next: Page = 'menu') {
    if (guestToken && !closed) {
      if (line) update(line, line.quantity);
      go(next);
    } else if (pinFree) {
      if (admitting.current) return;
      admitting.current = true;
      void task.run(async () => {
        try {
          setGuestToken(await joinWithoutPin());
          if (line) update(line, line.quantity);
          go(next);
        } finally {
          admitting.current = false;
        }
      });
    } else {
      queued.current = line ? { line, next } : { next };
      setJoining(true);
    }
  }
  function onSession(token: string | undefined) {
    setGuestToken(token);
    if (!token) {
      closeAdmission();
      go('menu');
      return;
    }
    if (!queued.current) return;
    const action = queued.current;
    queued.current = undefined;
    if (action.line) update(action.line, action.line.quantity);
    setJoining(false);
    go(action.next);
  }
  function closeAdmission() {
    queued.current = undefined;
    setJoining(false);
  }
  function openDish(item: Item) {
    setDish(item);
    go('dish');
  }
  function add(item: Item) {
    if (item.variants.length || item.modifierGroups.length) {
      openDish(item);
      return;
    }
    place({
      key: JSON.stringify([item.id, null, '']),
      itemId: item.id,
      variantId: null,
      optionIds: [],
      instructions: '',
      name: item.name,
      choices: [],
      total: item.priceMinor,
      quantity: 1,
    });
  }
  function controls(item: Item) {
    const line = cart.find(
      (entry) =>
        entry.itemId === item.id &&
        !entry.variantId &&
        !entry.optionIds.length &&
        !entry.instructions,
    );
    return line ? (
      <div className="v2-stepper">
        <button
          type="button"
          onClick={() => update(line, -1)}
          disabled={locked}
          aria-label={t('Remove one ', 'एक घटाएँ ') + item.name}
        >
          −
        </button>
        <output>{line.quantity}</output>
        <button
          type="button"
          onClick={() => update(line, 1)}
          disabled={locked || line.quantity >= 20}
          aria-label={t('Add one ', 'एक बढ़ाएँ ') + item.name}
        >
          +
        </button>
      </div>
    ) : (
      <button
        type="button"
        className="v2-add"
        aria-label={t('Add ', 'जोड़ें ') + item.name}
        disabled={locked}
        onClick={() => add(item)}
      >
        {t('Add', 'जोड़ें')}
      </button>
    );
  }
  function itemText(item: Item) {
    return (
      <div className="v2-dish-text">
        <h3>
          <button type="button" onClick={() => openDish(item)}>
            {(item.diet === 'vegetarian' || item.diet === 'vegan') && (
              <i
                className="v2-veg-mark"
                aria-label={t('Vegetarian', 'शाकाहारी')}
              />
            )}{' '}
            {item.name}
          </button>
        </h3>
        <strong>{price(item.priceMinor)}</strong>
      </div>
    );
  }
  return (
    <div
      className="design-v2 v2-guest"
      ref={main}
      tabIndex={-1}
      lang={hindi ? 'hi' : 'en'}
      data-theme="modern-minimal"
    >
      {page === 'menu' && (
        <>
          <header className="v2-guest-top">
            <div>
              <h1>{restaurant.branding.displayName || restaurant.name}</h1>
              <p>
                {t('You are at ', 'आप यहाँ हैं ')}
                {table.label}
              </p>
            </div>
            <button
              type="button"
              className="v2-language"
              onClick={() => setHindi(!hindi)}
            >
              {hindi ? 'English' : 'हिन्दी'}
            </button>
          </header>
          <div className="v2-menu-search">
            <label>
              <Search size={20} aria-hidden="true" />
              <input
                aria-label={t('Search dishes', 'व्यंजन खोजें')}
                type="search"
                placeholder={t('Find a dish', 'व्यंजन खोजें')}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
            </label>
            <label className="v2-veg-toggle">
              {t('Veg only', 'शाकाहारी')}
              <input
                type="checkbox"
                role="switch"
                checked={veg}
                onChange={(e) => setVeg(e.currentTarget.checked)}
              />
            </label>
          </div>
          {Boolean(categories.length) && (
            <section className="v2-guest-card v2-categories">
              <h2>{t('What would you like?', 'क्या खाना चाहेंगे?')}</h2>
              <div role="group" aria-label={t('Menu categories', 'मेनू श्रेणियाँ')}>
                {categories.map((entry) => (
                  <button
                    type="button"
                    key={entry.id}
                    aria-pressed={entry.id === category}
                    onClick={() =>
                      setCategory(entry.id === category ? '' : entry.id)
                    }
                  >
                    <MenuPhoto
                      url={
                        items.find(
                          (item) =>
                            item.categoryId === entry.id && item.imageUrl,
                        )?.imageUrl ?? null
                      }
                    />
                    <span>{entry.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {highlight && (
            <article className="v2-guest-card v2-featured">
              <button
                type="button"
                className="v2-feature-photo"
                aria-label={t('Open ', 'देखें ') + highlight.name}
                onClick={() => openDish(highlight)}
              >
                <MenuPhoto url={highlight.imageUrl} priority />
              </button>
              <div>
                {itemText(highlight)}
                {controls(highlight)}
              </div>
            </article>
          )}
          {categories.map((entry) => {
            const dishes = filtered.filter(
              (item) => item.categoryId === entry.id && item !== highlight,
            );
            return dishes.length ? (
              <section className="v2-guest-card v2-category" key={entry.id}>
                <h2>{entry.name}</h2>
                {dishes.map((item) => (
                  <article className="v2-guest-dish" key={item.id}>
                    <div>
                      {itemText(item)}
                      <p>{item.description}</p>
                    </div>
                    <div className="v2-dish-side">
                      <button
                        type="button"
                        className="v2-dish-photo"
                        onClick={() => openDish(item)}
                        aria-label={t('Open ', 'देखें ') + item.name}
                      >
                        <MenuPhoto url={item.imageUrl} />
                      </button>
                      {controls(item)}
                    </div>
                  </article>
                ))}
              </section>
            ) : null;
          })}
          {!filtered.length && (
            <p role="status" className="v2-guest-card">
              {t(
                'No dishes match. Try another search or category.',
                'कोई व्यंजन नहीं मिला। दूसरा शब्द या श्रेणी आज़माएँ।',
              )}
            </p>
          )}
          {cursor && (
            <button
              type="button"
              className="v2-button v2-more-menu"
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
              {t('Load more dishes', 'और व्यंजन दिखाएँ')}
            </button>
          )}
          <TaskStatus task={task} />
          <footer className="v2-guest-footer">
            {guestToken ? (
              <>
                <button type="button" onClick={() => go('status')}>
                  {t('Your orders', 'आपके ऑर्डर')}
                </button>
                <button type="button" onClick={() => go('service')}>
                  {t('Table service', 'टेबल सेवा')}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => place(undefined, 'service')}>
                {pinFree
                  ? t('Table service', 'टेबल सेवा')
                  : t('Join table', 'टेबल से जुड़ें')}
              </button>
            )}
            {guestToken && (
              <button type="button" onClick={() => setJoining(true)}>
                {t('Table access', 'टेबल का प्रवेश')}
              </button>
            )}
          </footer>
          {contact}
          {count > 0 && (
            <button
              type="button"
              className="v2-view-order"
              onClick={() => go('cart')}
            >
              {t('View order', 'ऑर्डर देखें')} ({count}{' '}
              {hindi ? 'व्यंजन' : count === 1 ? 'item' : 'items'})
              <strong>{price(total)}</strong>
            </button>
          )}
        </>
      )}
      {page === 'dish' && dish && (
        <section className="v2-dish-detail" aria-label={dish.name}>
          <div className="v2-detail-image">
            <MenuPhoto url={dish.imageUrl} priority />
            <button
              type="button"
              className="v2-back"
              aria-label={t('Back to menu', 'मेनू पर वापस')}
              onClick={() => go('menu')}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
          </div>
          <div className="v2-detail-summary">
            <h1>{dish.name}</h1>
            <strong>{price(dish.priceMinor)}</strong>
            <p>{dish.description}</p>
          </div>
          {options(dish, (line) => place(line))}
          <TaskStatus task={task} />
        </section>
      )}
      {guestToken && (
        <div hidden={page === 'menu' || page === 'dish'}>
          <GuestOrdering
            token={guestToken}
            cart={cart}
            change={setCart}
            t={t}
            language={language}
            automation={automation}
            lock={setLocked}
            onClosed={() => {
              setClosed(true);
              setGuestToken(undefined);
              setCart([]);
              go('menu');
            }}
            design={{
              screen:
                page === 'service'
                  ? 'service'
                  : page === 'status'
                    ? 'status'
                    : 'cart',
              table: table.label,
              currency: restaurant.currency,
              photo: (line) =>
                items.find((item) => item.id === line.itemId)?.imageUrl ??
                items.find((item) => item.name === line.name)?.imageUrl ??
                null,
              back: () => go('menu'),
              afterSend: () => go('status'),
            }}
          />
        </div>
      )}
      <dialog
        className="v2-join"
        ref={dialog}
        aria-labelledby="v2-join-title"
        onCancel={closeAdmission}
      >
        <h2 id="v2-join-title">
          {t('Join ', 'जुड़ें ')}
          {table.label}
        </h2>
        <p>
          {t(
            'Join to send orders from this device to your table.',
            'इस डिवाइस से अपनी टेबल के लिए ऑर्डर भेजें।',
          )}
        </p>
        {admission(onSession)}
        <button type="button" className="v2-text" onClick={closeAdmission}>
          {t('Just look at the menu', 'बस मेनू देखें')}
        </button>
      </dialog>
    </div>
  );
}
