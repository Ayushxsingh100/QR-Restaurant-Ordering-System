import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Leaf, MapPin, ShoppingBag } from 'lucide-react';
import { contrast } from '../frontend/contrast.ts';
import { api, ApiError, mediaUrl, menuPrice, money } from './api.ts';
import type { Output } from './api.ts';
import GuestOrdering from './GuestOrdering.tsx';
import type { CartLine, Translate } from './GuestOrdering.tsx';
import { shareWhatsApp } from './sharing.ts';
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
import GuestV2 from './GuestV2.tsx';

type Menu = Output<'publicMenu'>;
type Item = Menu['menu']['items'][number];
const VisualLayout = lazy(() => import('./menu/VisualLayout.tsx'));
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
  ordering,
  locked,
  t,
  v2 = false,
}: {
  v2?: boolean;
  item: Item;
  currency: string;
  language: string;
  add: (item: CartLine) => void;
  ordering: boolean;
  locked: boolean;
  t: Translate;
}) {
  const [error, setError] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [subtotal, setSubtotal] = useState(item.priceMinor);
  function updatePrice(data: FormData) {
    const variant = item.variants.find(
      (entry) => entry.id === value(data, 'variant'),
    );
    const options = item.modifierGroups.flatMap((group) =>
      group.options.filter((option) =>
        data.getAll(group.id).includes(option.id),
      ),
    );
    setSubtotal(
      item.priceMinor +
        (variant?.priceDeltaMinor ?? 0) +
        options.reduce((sum, option) => sum + option.priceDeltaMinor, 0),
    );
  }
  const price = (amount: number) =>
    (v2 ? menuPrice : money)(amount, currency, language);
  return (
    <form
      className="live-form dish-options"
      data-v2={v2 || undefined}
      onChange={
        v2
          ? (event) => updatePrice(new FormData(event.currentTarget))
          : undefined
      }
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
        const instructions = value(data, 'instructions').trim();
        setError('');
        add({
          key: JSON.stringify([
            item.id,
            variant?.id,
            ...options.map((option) => option.id),
            instructions,
          ]),
          itemId: item.id,
          variantId: variant?.id ?? null,
          optionIds: options.map((option) => option.id),
          instructions,
          name: item.name,
          choices: [
            ...(variant ? [variant.name] : []),
            ...options.map((option) => option.name),
          ],
          total:
            item.priceMinor +
            (variant?.priceDeltaMinor ?? 0) +
            options.reduce((sum, option) => sum + option.priceDeltaMinor, 0),
          quantity: Number(value(data, 'quantity') || 1),
        });
      }}
    >
      <p>
        {item.allergens.length
          ? t('Allergens: ', 'एलर्जी: ') + item.allergens.join(', ')
          : t(
              'Allergen information is unavailable. Ask the restaurant team.',
              'एलर्जी की जानकारी के लिए स्टाफ़ से पूछें।',
            )}
      </p>
      {item.variants.length > 0 && (
        <Select label={t('Variant', 'प्रकार')} name="variant">
          <option value="">{t('Regular', 'सामान्य')}</option>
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
      {ordering && (
        <div className="live-grid">
          {!v2 && (
            <Field
              label={t('Quantity', 'मात्रा')}
              name="quantity"
              type="number"
              min={1}
              max={20}
              defaultValue={1}
              required
            />
          )}
          <Field
            label={
              v2
                ? t('Note for the kitchen', 'रसोई के लिए नोट')
                : t('Special instructions', 'विशेष निर्देश')
            }
            name="instructions"
            placeholder={
              v2 ? t('For example, no onion', 'जैसे, बिना प्याज़') : undefined
            }
            maxLength={240}
          />
        </div>
      )}
      {v2 ? (
        <div className="v2-dish-buy">
          <input type="hidden" name="quantity" value={quantity} />
          <div className="v2-stepper">
            <button
              type="button"
              aria-label={t('Remove one', 'एक घटाएँ')}
              onClick={() => setQuantity(quantity - 1)}
              disabled={quantity <= 1}
            >
              −
            </button>
            <output>{quantity}</output>
            <button
              type="button"
              aria-label={t('Add one', 'एक बढ़ाएँ')}
              onClick={() => setQuantity(quantity + 1)}
              disabled={quantity >= 20}
            >
              +
            </button>
          </div>
          <button
            type="submit"
            className="v2-button"
            data-tone="primary"
            disabled={locked}
          >
            {t('Add to order', 'ऑर्डर में जोड़ें')}{' '}
            <strong>{price(subtotal * quantity)}</strong>
          </button>
        </div>
      ) : (
        <button disabled={locked}>
          {ordering ? t('Add to cart', 'कार्ट में जोड़ें') : 'Add to cart preview'}
        </button>
      )}
    </form>
  );
}

function Guest({
  menu,
  qrToken,
  guestToken,
  onSession,
  closed,
  reload,
  t,
}: {
  menu: Menu;
  qrToken: string;
  guestToken: string | undefined;
  onSession: (token: string | undefined) => void;
  closed: boolean;
  reload: () => void;
  t: Translate;
}) {
  const [guest, setGuest] = useState<Output<'joinDining'>>();
  const [expired, setExpired] = useState(false);
  const task = useTask();
  const expiry =
    guest?.guestToken === guestToken ? guest?.expiresAt : undefined;
  useEffect(() => {
    if (!expiry) return;
    const timeout = window.setTimeout(
      () => {
        setGuest(undefined);
        onSession(undefined);
        setExpired(true);
      },
      Math.max(0, new Date(expiry).getTime() - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [expiry, onSession]);

  if (guestToken && !closed)
    return (
      <div className="guest-admission">
        <p role="status">
          {t('Guest access granted for ', 'अतिथि प्रवेश मिला ')}
          {menu.table.label}.
        </p>
        <button
          type="button"
          onClick={() => {
            setGuest(undefined);
            onSession(undefined);
            setExpired(false);
          }}
        >
          {t(
            'End guest access on this device',
            'इस डिवाइस पर अतिथि प्रवेश समाप्त करें',
          )}
        </button>
      </div>
    );
  if (closed || !menu.guest.canJoin)
    return (
      <div className="guest-admission">
        <strong>{t('Dining session closed', 'टेबल का सत्र बंद है')}</strong>
        <p>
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
    <div className="guest-admission">
      {expired && (
        <p role="status">
          {t(
            'Guest access expired. Join again to continue.',
            'अतिथि प्रवेश समाप्त हुआ। फिर से जुड़ें।',
          )}
        </p>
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
            setGuest(joined);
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
  const [guestToken, setGuestToken] = useState<string>();
  const pendingJoin = useRef<Promise<string> | undefined>(undefined);
  const admissionTask = useTask();
  const [closed, setClosed] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hindi, setHindi] = useState(
    menu.restaurant.language.toLowerCase().startsWith('hi'),
  );
  const t: Translate = (english, hindiText) => (hindi ? hindiText : english);
  const language = hindi ? 'hi-IN' : 'en-IN';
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
  const welcome =
    branding?.welcome[hindi ? 'hi' : 'en'] || branding?.welcome.en;
  const banner = branding?.banner[hindi ? 'hi' : 'en'] || branding?.banner.en;
  const bannerImage = mediaUrl(presentation.data?.bannerUrl ?? null);
  const task = useTask();
  const { themeId, fallback } = liveTheme(menu.theme);
  const restaurant = menu.restaurant;
  const logo = mediaUrl(restaurant.branding.logoUrl);
  const firstPhoto = mediaUrl(
    (
      items.find(
        (item) =>
          item.imageUrl && extras.data?.suggestions.featured.includes(item.id),
      ) ?? items.find((item) => item.imageUrl)
    )?.imageUrl ?? null,
  );
  const cartCount = cart.reduce((count, line) => count + line.quantity, 0);
  const groups = new Map(
    menu.menu.categories.map((group) => [group.id, group.name]),
  );
  const price = (amount: number) =>
    money(amount, restaurant.currency, restaurant.language);
  function joinWithoutPin() {
    pendingJoin.current ??= api('joinDining', { body: { qrToken } })
      .then(({ guestToken }) => guestToken)
      .finally(() => {
        pendingJoin.current = undefined;
      });
    return pendingJoin.current;
  }
  function addToCart(line: CartLine) {
    setCart((previous) => {
      const existing = previous.find((entry) => entry.key === line.key);
      if (!existing)
        return previous.length < 30 ? [...previous, line] : previous;
      return previous.map((entry) =>
        entry === existing
          ? { ...entry, quantity: Math.min(20, entry.quantity + line.quantity) }
          : entry,
      );
    });
    setCartNotice(
      line.name +
        t(
          ordering ? ' added to the cart.' : ' added to the cart preview.',
          ' कार्ट में जोड़ा गया।',
        ),
    );
    if (
      ordering &&
      !guestToken &&
      !closed &&
      menu.guest.canJoin &&
      !menu.guest.pinRequired &&
      !pendingJoin.current
    )
      void admissionTask.run(async () => setGuestToken(await joinWithoutPin()));
  }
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
  const contactFooter = presentation.data && (
    <footer id="restaurant-contact" className="guest-admission">
      {(banner || welcome) && <p>{banner || welcome}</p>}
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
        {extras.data?.displayUrl && (
          <a
            href={shareWhatsApp(extras.data.displayUrl)}
            target="_blank"
            rel="noreferrer"
          >
            {t('Share menu', 'मेनू साझा करें')}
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
  if (
    ordering &&
    themeId === 'modern-minimal' &&
    !visual &&
    !presentation.pending
  ) {
    return (
      <GuestV2
        menu={menu}
        qrToken={qrToken}
        reload={reload}
        cart={cart}
        setCart={setCart}
        guestToken={guestToken}
        setGuestToken={setGuestToken}
        joinWithoutPin={joinWithoutPin}
        closed={closed}
        setClosed={setClosed}
        locked={locked}
        setLocked={setLocked}
        hindi={hindi}
        setHindi={setHindi}
        items={items}
        setItems={setItems}
        cursor={cursor}
        setCursor={setCursor}
        featured={extras.data?.suggestions.featured ?? []}
        automation={automation}
        contact={contactFooter}
        options={(item, add) => (
          <ItemOptions
            item={item}
            currency={restaurant.currency}
            language={language}
            ordering
            locked={locked}
            t={t}
            add={add}
            v2
          />
        )}
        admission={(onSession) => (
          <Guest
            menu={menu}
            qrToken={qrToken}
            guestToken={guestToken}
            onSession={onSession}
            closed={closed}
            reload={reload}
            t={t}
          />
        )}
      />
    );
  }
  const style = {
    '--guest-surface': menu.theme.config.tokens.surface,
    '--guest-ink': menu.theme.config.tokens.foreground,
    '--guest-accent': branding?.menuAccent ?? menu.theme.config.tokens.accent,
    '--guest-on-accent':
      contrast(
        '#000000',
        branding?.menuAccent ?? menu.theme.config.tokens.accent,
      ) >= 4.5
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
          <span className="guest-menu-caption">{t('À la carte', 'मेनू')}</span>
          <h2>{restaurant.branding.displayName}</h2>
          {(restaurant.branding.tagline || welcome) && (
            <p>{restaurant.branding.tagline || welcome}</p>
          )}
          <a className="guest-browse" href="#digital-menu-items">
            {t('Browse menu', 'मेनू देखें')} <span aria-hidden="true">↓</span>
          </a>
        </div>
        {firstPhoto && (
          <img
            className="guest-welcome-photo live-food"
            alt=""
            src={firstPhoto}
            decoding="async"
            fetchPriority="high"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
            referrerPolicy="no-referrer"
          />
        )}
      </section>
    ),
    filters: (
      <div className="live-filter">
        <Field
          type="search"
          label={t('Search dishes', 'व्यंजन खोजें')}
          value={query}
          placeholder={t('Find a dish', 'व्यंजन खोजें')}
          onChange={(e) => search(e.currentTarget.value)}
        />
        <Select
          label={t('Dietary filter', 'आहार फ़िल्टर')}
          value={diet}
          onChange={(e) => setDiet(e.currentTarget.value)}
        >
          <option value="">{t('All diets', 'सभी आहार')}</option>
          <option value="vegan">{t('Vegan', 'पूर्ण शाकाहारी')}</option>
          <option value="vegetarian">{t('Vegetarian', 'शाकाहारी')}</option>
          <option value="non-vegetarian">
            {t('Non-vegetarian', 'मांसाहारी')}
          </option>
        </Select>
      </div>
    ),
    categories: (
      <div
        className="guest-categories"
        role="group"
        aria-label={t('Menu categories', 'मेनू श्रेणियाँ')}
      >
        <button
          type="button"
          aria-pressed={!category}
          onClick={() => setCategory('')}
        >
          {t('All dishes', 'सभी व्यंजन')}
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
        <h2 className="sr-only">Menu</h2>
        <p role="status" className="sr-only">
          {filtered.length} {filtered.length === 1 ? 'dish' : 'dishes'}
          {cursor ? ' on loaded pages' : ''}
        </p>
        {filtered.length ? (
          <ul className="customer-menu-entries" aria-label="Menu items">
            {filtered.map((item, index) => {
              const image = mediaUrl(item.imageUrl);
              return (
                <Fragment key={item.id}>
                  {!category &&
                    filtered[index - 1]?.categoryId !== item.categoryId && (
                      <li className="menu-course">
                        <h3>{groups.get(item.categoryId)}</h3>
                      </li>
                    )}
                  <li
                    key={item.id}
                    id={'dish-' + item.id}
                    className="customer-dish"
                  >
                    {image && (
                      <img
                        className="menu-photo live-food"
                        src={image}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(event) => {
                          event.currentTarget.hidden = true;
                        }}
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="dish-description">
                      {item.diet !== 'unspecified' && (
                        <p className="dish-diet">
                          <Leaf size={15} aria-hidden="true" />{' '}
                          {t(
                            diets[item.diet],
                            {
                              vegan: 'पूर्ण शाकाहारी',
                              vegetarian: 'शाकाहारी',
                              'non-vegetarian': 'मांसाहारी',
                              unspecified: 'आहार वर्ग उपलब्ध नहीं',
                            }[item.diet],
                          )}
                        </p>
                      )}
                      <h3>{item.name}</h3>
                      {extras.data?.suggestions.featured.includes(item.id) && (
                        <span>{t('Featured', 'विशेष')}</span>
                      )}
                      {!extras.data?.suggestions.featured.includes(item.id) &&
                        extras.data?.popular.includes(item.id) && (
                          <span>{t('Popular', 'लोकप्रिय')}</span>
                        )}
                      {extras.data?.suggestions.recommendations
                        .filter((row) => row.item === item.id)
                        .map((row) => {
                          const suggested = filtered.find(
                            (dish) => dish.id === row.addOn,
                          );
                          return suggested ? (
                            <p key={row.addOn}>
                              {t('Pairs with', 'इसके साथ आज़माएँ')}{' '}
                              <a href={'#dish-' + suggested.id}>
                                {suggested.name}
                              </a>
                            </p>
                          ) : null;
                        })}
                      <p>{item.description}</p>
                      <div className="dish-purchase">
                        <strong>{price(item.priceMinor)}</strong>
                        {ordering &&
                          !item.variants.length &&
                          !item.modifierGroups.length && (
                            <button
                              type="button"
                              className="dish-quick-add"
                              disabled={locked}
                              aria-label={t('Add ', 'जोड़ें ') + item.name}
                              onClick={() =>
                                addToCart({
                                  key: JSON.stringify([item.id, null, '']),
                                  itemId: item.id,
                                  optionIds: [],
                                  variantId: null,
                                  instructions: '',
                                  name: item.name,
                                  choices: [],
                                  total: item.priceMinor,
                                  quantity: 1,
                                })
                              }
                            >
                              {t('Add', 'जोड़ें')}
                            </button>
                          )}
                      </div>
                      <details
                        open={visual?.detail === 'expanded' ? true : undefined}
                      >
                        <summary>
                          {t('Details and options', 'विवरण और विकल्प')}
                          <span className="sr-only"> for {item.name}</span>
                        </summary>
                        <ItemOptions
                          item={item}
                          currency={restaurant.currency}
                          language={language}
                          ordering={ordering}
                          locked={Boolean(guestToken) && locked}
                          t={t}
                          add={addToCart}
                        />
                      </details>
                    </div>
                  </li>
                </Fragment>
              );
            })}
          </ul>
        ) : (
          <p>
            {query || diet || category
              ? t(
                  'No matching dishes. Try another filter or load more menu items.',
                  'कोई व्यंजन नहीं मिला। फ़िल्टर बदलें या और व्यंजन लोड करें।',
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
            disabled={task.busy || locked}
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
            {t('Load more dishes', 'और व्यंजन लोड करें')}
          </button>
        )}
        <TaskStatus task={task} />
      </section>
    ),
  };
  const cartSection = capability.pending ? (
    <p className="guest-admission" role="status">
      {t('Checking table access…', 'टेबल की पहुँच जाँची जा रही है…')}
    </p>
  ) : ordering ? (
    <>
      <Guest
        menu={menu}
        qrToken={qrToken}
        guestToken={guestToken}
        onSession={setGuestToken}
        t={t}
        closed={closed}
        reload={reload}
      />
      <TaskStatus task={admissionTask} />
      <p className="sr-only" role="status">
        {cartNotice}
      </p>
      {guestToken ? (
        <Suspense
          fallback={
            <p role="status">{t('Opening your cart…', 'कार्ट खुल रहा है…')}</p>
          }
        >
          <GuestOrdering
            key={guestToken}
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
            }}
          />
        </Suspense>
      ) : (
        <section
          className="guest-admission"
          aria-label={t('Shopping cart', 'कार्ट')}
        >
          <h2>{t('Shopping cart', 'कार्ट')}</h2>
          <p>
            {menu.guest.canJoin && !menu.guest.pinRequired && !closed
              ? t(
                  'Add an item to start your order.',
                  'ऑर्डर शुरू करने के लिए कोई व्यंजन जोड़ें।',
                )
              : t('Join your table to order.', 'ऑर्डर करने के लिए अपनी टेबल से जुड़ें।')}
          </p>
          <ul>
            {cart.map((line) => (
              <li key={line.key}>
                {line.quantity} × {line.name}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  ) : (
    <section className="guest-admission" aria-label="Cart preview">
      <Guest
        menu={menu}
        qrToken={qrToken}
        guestToken={guestToken}
        onSession={setGuestToken}
        t={t}
        closed={closed}
        reload={reload}
      />
      <h2>
        <ShoppingBag size={19} aria-hidden="true" /> Cart preview
      </h2>
      <p>
        Order submission becomes available in Phase 2. Ask your restaurant team
        to order.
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
  );
  return (
    <article
      data-white-label={Boolean(branding?.hidePlatform)}
      data-visual-header={visual?.header}
      data-brand-font={branding?.menuFont}
      className={'guest-scene live-guest guest-' + themeId}
      data-theme={themeId}
      data-density={menu.theme.config.density}
      lang={language}
      style={style}
    >
      <header className="guest-header">
        <div className="guest-venue">
          {logo && (
            <img
              src={logo}
              alt=""
              width={40}
              height={40}
              onError={(event) => {
                event.currentTarget.hidden = true;
              }}
              referrerPolicy="no-referrer"
            />
          )}
          <h1>{restaurant.branding.displayName || restaurant.name}</h1>
        </div>
        <span className="fixture-table">
          <MapPin size={16} aria-hidden="true" /> {menu.table.label}
        </span>
        {ordering && (
          <button
            type="button"
            aria-pressed={hindi}
            onClick={() => setHindi(!hindi)}
          >
            {hindi ? 'English' : 'हिन्दी'}
          </button>
        )}
      </header>
      {visual && visual.navigation !== 'none' && (
        <nav
          className="visual-nav"
          aria-label={t('Menu navigation', 'मेनू नेविगेशन')}
        >
          <a href="#digital-menu-items">{t('Menu', 'मेनू')}</a>
          {visual.navigation === 'full' && (
            <>
              <a href="#business-guest-cart">{t('Cart', 'कार्ट')}</a>
              <a href="#restaurant-contact">{t('Contact', 'संपर्क')}</a>
            </>
          )}
        </nav>
      )}
      {fallback && (
        <p className="guest-admission" role="status">
          {t(
            'Showing the accessible fallback menu.',
            'सुलभ वैकल्पिक मेनू दिखाया जा रहा है।',
          )}
        </p>
      )}
      {business && presentation.pending ? (
        <p className="guest-admission" role="status">
          {t('Loading menu appearance…', 'मेनू डिज़ाइन लोड हो रहा है…')}
        </p>
      ) : visual ? (
        <Suspense
          fallback={
            <p className="guest-admission" role="status">
              {t('Loading menu appearance…', 'मेनू डिज़ाइन लोड हो रहा है…')}
            </p>
          }
        >
          <div className="guest-content">
            <VisualLayout
              config={visual}
              background={bannerImage}
              blocks={{
                welcome: blocks.hero,
                categories: blocks.categories,
                filters: blocks.filters,
                menu: blocks.menu,
                banner:
                  banner || bannerImage ? (
                    <div className="visual-banner">
                      {bannerImage && (
                        <img
                          src={bannerImage}
                          loading="lazy"
                          decoding="async"
                          alt=""
                        />
                      )}
                      {banner && <p>{banner}</p>}
                    </div>
                  ) : null,
                cart: <div id="business-guest-cart">{cartSection}</div>,
              }}
            />
          </div>
        </Suspense>
      ) : (
        <>
          <div className="guest-content">
            <ThemeLayout themeId={themeId} blocks={blocks} />
          </div>
          <div id="business-guest-cart">{cartSection}</div>
        </>
      )}
      {ordering && (
        <a className="guest-cart-dock" href="#business-guest-cart">
          <ShoppingBag size={18} aria-hidden="true" />
          {cartCount
            ? t('View cart', 'कार्ट देखें') + ' · ' + cartCount
            : guestToken
              ? t('Orders & service', 'ऑर्डर और सेवा')
              : t('Join table', 'टेबल से जुड़ें')}
        </a>
      )}
      {contactFooter}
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
        <MenuRequest key={qrToken} qrToken={qrToken} />
      ) : (
        <Panel
          title={qrToken === null ? 'Scan a table QR' : 'Invalid table QR'}
          intro="Use your phone camera to scan the code at your table. Ask the restaurant team for help if you need another code."
        />
      )}
    </Workspace>
  );
}
