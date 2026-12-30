import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  ChefHat,
  CircleCheck,
  GlassWater,
  Pencil,
  ReceiptText,
  Send,
  Star,
  Trash2,
  Utensils,
} from 'lucide-react';
import { api, ApiError, menuPrice } from './api.ts';
import type { Body, Output } from './api.ts';
import { usePolling } from './poll.ts';
import { form, useTask, value } from './ui.tsx';
import { shareWhatsApp } from './sharing.ts';
import { DishThumb } from './thumb.tsx';
const Notifications = lazy(() => import('./Notifications.tsx'));

export type CartLine = Body<'orderQuote'>['lines'][number] & {
  key: string;
  name: string;
  choices: string[];
  total: number;
};
export type Translate = (english: string, hindi: string) => string;
export type GuestScreen = 'menu' | 'cart' | 'orders' | 'service';

const orderLabels = {
  submitted: ['Ordered', 'भेजा गया'],
  accepted: ['Accepted', 'स्वीकार किया'],
  in_progress: ['Cooking', 'बन रहा है'],
  ready: ['Ready', 'तैयार'],
  completed: ['Served', 'परोसा गया'],
  rejected: ['Not accepted', 'अस्वीकृत'],
  cancelled: ['Cancelled', 'रद्द'],
} as const;
const itemLabels = {
  queued: ['Waiting', 'कतार में', 'new'],
  preparing: ['Cooking', 'बन रहा है', 'cooking'],
  ready: ['Ready', 'तैयार', 'ready'],
  served: ['Served', 'परोसा गया', 'served'],
  voided: ['Cancelled', 'रद्द', 'served'],
} as const;
const services = [
  {
    kind: 'waiter',
    Icon: BellRing,
    title: ['Call waiter', 'वेटर बुलाएँ'],
    note: ['For help at your table', 'टेबल पर सहायता के लिए'],
  },
  {
    kind: 'water',
    Icon: GlassWater,
    title: ['Request water', 'पानी माँगें'],
    note: ['Drinking water for the table', 'टेबल के लिए पीने का पानी'],
  },
  {
    kind: 'bill',
    Icon: ReceiptText,
    title: ['Request bill', 'बिल माँगें'],
    note: ['Tells staff you are ready to pay', 'स्टाफ़ को बिल के लिए सूचना'],
  },
] as const;
const serviceLabels = {
  requested: ['Pending', 'प्रतीक्षा में', 'new'],
  acknowledged: ['Acknowledged', 'स्टाफ़ आ रहा है', 'cooking'],
  fulfilled: ['Completed', 'पूरा हुआ', 'ready'],
  cancelled: ['Cancelled', 'रद्द', 'served'],
} as const;

function OrderError({ error, t }: { error: unknown; t: Translate }) {
  if (!error) return null;
  const localized = {
    CONFLICT: 'चयन या ऑर्डर की स्थिति बदल गई है। फिर से जाँचें।',
    STALE_REVISION: 'मेनू बदल गया है। ऑर्डर फिर से जाँचें।',
    SESSION_CLOSED: 'टेबल का सत्र समाप्त हो गया है।',
    UNAVAILABLE: 'कनेक्शन नहीं मिला। फिर से कोशिश करें।',
    RATE_LIMITED: 'कुछ देर बाद फिर से कोशिश करें।',
    INVALID_INPUT: 'दिए गए विवरण जाँचें।',
  };
  const message =
    error instanceof ApiError
      ? error.message
      : 'Could not complete this action. Try again.';
  const translated =
    error instanceof ApiError && error.code in localized
      ? localized[error.code as keyof typeof localized]
      : 'कार्रवाई पूरी नहीं हुई। फिर से कोशिश करें।';
  return (
    <p role="alert" className="live-notice live-error">
      {t(message, translated)}
    </p>
  );
}

export function Stepper({
  quantity,
  change,
  name,
  t,
  disabled = false,
  minimum = 0,
}: {
  quantity: number;
  change: (next: number) => void;
  name: string;
  t: Translate;
  disabled?: boolean;
  minimum?: number;
}) {
  return (
    <div className="g-stepper">
      <button
        type="button"
        disabled={disabled || quantity <= minimum}
        onClick={() => change(quantity - 1)}
        aria-label={t('Remove one ', 'एक घटाएँ ') + name}
      >
        −
      </button>
      <output aria-label={t('Quantity of ', 'मात्रा ') + name}>
        {quantity}
      </output>
      <button
        type="button"
        disabled={disabled || quantity >= 20}
        onClick={() => change(quantity + 1)}
        aria-label={t('Add one ', 'एक बढ़ाएँ ') + name}
      >
        +
      </button>
    </div>
  );
}

/**
 * Cart, order tracking and table service for one table session. It stays
 * mounted while the menu is shown so polling and retries continue.
 */
export default function GuestOrdering({
  token,
  screen,
  cart,
  change,
  t,
  language,
  currency,
  table,
  automation,
  ordering,
  photo,
  lock,
  edit: editLine,
  join,
  go,
  onClosed,
  onActivity,
}: {
  token: string | undefined;
  screen: GuestScreen;
  cart: CartLine[];
  change: (cart: CartLine[]) => void;
  t: Translate;
  language: string;
  currency: string;
  table: string;
  automation: boolean;
  ordering: boolean;
  photo: (itemId: string) => string | null;
  lock: (locked: boolean) => void;
  edit: (line: CartLine, refresh: boolean) => Promise<void>;
  join: () => void;
  go: (screen: GuestScreen) => void;
  onClosed: () => void;
  onActivity: (openOrders: number) => void;
}) {
  const [review, setReview] = useState<{
    quote: Output<'orderQuote'>;
    lines: Body<'orderQuote'>['lines'];
  }>();
  const [pending, setPending] = useState<{
    body: Body<'orderSubmission'>;
    key: string;
  }>();
  const attempt = useRef<typeof pending>(undefined);
  const sending = useRef(false);
  const [receipt, setReceipt] = useState<Output<'orderSubmission'>>();
  const [cursor, setCursor] = useState<string>();
  const [menuChanged, setMenuChanged] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const task = useTask();
  const requests = useTask();
  const asking = useRef(false);
  const [sentRequest, setSentRequest] = useState<
    Record<string, Output<'requestService'>>
  >({});
  const say = (pair: readonly [string, string, ...string[]]) =>
    t(pair[0], pair[1]);
  const orderRead = usePolling(
    (signal) =>
      token
        ? api('guestOrders', { token, signal, query: cursor ? { cursor } : {} })
        : Promise.resolve(undefined),
    'guest-orders:' + Boolean(token) + ':' + cursor,
    8000,
  );
  const requestRead = usePolling(
    (signal) =>
      token
        ? api('guestService', { token, signal })
        : Promise.resolve(undefined),
    'guest-service:' + Boolean(token),
    12000,
  );
  const ended = [orderRead.error, requestRead.error, task.error].some(
    (error) => error instanceof ApiError && error.code === 'SESSION_CLOSED',
  );
  useEffect(() => {
    if (ended) onClosed();
  }, [ended, onClosed]);
  const lines = () =>
    cart.map(({ itemId, variantId, optionIds, quantity, instructions }) => ({
      itemId,
      variantId,
      optionIds,
      quantity,
      instructions,
    }));
  const quote =
    review && JSON.stringify(review.lines) === JSON.stringify(lines())
      ? review.quote
      : undefined;
  useEffect(() => {
    lock(Boolean(pending) || task.busy);
    return () => lock(false);
  }, [lock, pending, task.busy]);
  function edit(next: CartLine[]) {
    setReview(undefined);
    change(next);
  }
  type Submission = NonNullable<typeof pending>;
  async function place(request: Submission) {
    if (!token) return;
    if (!attempt.current) setReceipt(undefined);
    attempt.current = request;
    setPending(request);
    try {
      const order = await api('orderSubmission', {
        token,
        idempotencyKey: request.key,
        body: request.body,
      });
      setReceipt(order);
      attempt.current = undefined;
      setPending(undefined);
      edit([]);
      setCursor(undefined);
      orderRead.reload();
      go('orders');
    } catch (error) {
      if (
        error instanceof ApiError &&
        ['STALE_REVISION', 'CONFLICT', 'INVALID_INPUT'].includes(error.code)
      ) {
        attempt.current = undefined;
        setPending(undefined);
        setReview(undefined);
        setMenuChanged(true);
      }
      throw error;
    }
  }
  function submission(
    current: Output<'orderQuote'>,
    selected: Body<'orderQuote'>['lines'],
  ): Submission {
    return {
      key: crypto.randomUUID(),
      body: {
        lines: selected,
        revision: current.revision,
        expectedTotalMinor: current.totalMinor,
      },
    };
  }
  const estimated = cart.reduce(
    (sum, line) => sum + line.total * line.quantity,
    0,
  );
  function send() {
    if (!token) {
      join();
      return;
    }
    if (sending.current) return;
    sending.current = true;
    void task.run(async () => {
      try {
        const retry =
          attempt.current ??
          (quote && review ? submission(quote, review.lines) : undefined);
        if (retry) {
          await place(retry);
          return;
        }
        const selected = lines();
        const current = await api('orderQuote', {
          token,
          body: { lines: selected },
        });
        // Send immediately unless the server price differs from what was shown.
        if (
          current.totalMinor !== estimated ||
          current.currency !== currency ||
          current.lines.some(
            (line, index) => line.unitMinor !== cart[index]?.total,
          )
        )
          setReview({ quote: current, lines: selected });
        else await place(submission(current, selected));
      } catch (error) {
        if (
          error instanceof ApiError &&
          ['CONFLICT', 'STALE_REVISION'].includes(error.code)
        )
          setMenuChanged(true);
        throw error;
      } finally {
        sending.current = false;
      }
    });
  }
  const orders = orderRead.data?.items ?? [];
  const current =
    orders.find((order) => order.id === receipt?.id) ?? receipt ?? orders[0];
  const rounds = orders.filter((order) => order.id !== current?.id);
  const open = orders.filter((order) =>
    ['submitted', 'accepted', 'in_progress', 'ready'].includes(order.status),
  ).length;
  useEffect(() => {
    onActivity(open);
  }, [open, onActivity]);
  const price = (amount: number, code = currency) =>
    menuPrice(amount, code, language);
  const clock = (stamp: string) =>
    new Date(stamp).toLocaleTimeString(language, {
      hour: 'numeric',
      minute: '2-digit',
    });
  const stage = current
    ? {
        submitted: 0,
        accepted: 1,
        in_progress: 1,
        ready: 2,
        completed: 3,
        rejected: -1,
        cancelled: -1,
      }[current.status]
    : -1;
  const steps = [
    { label: t('Ordered', 'भेजा गया'), Icon: Send },
    { label: t('Cooking', 'बन रहा है'), Icon: ChefHat },
    { label: t('Ready', 'तैयार'), Icon: Utensils },
    { label: t('Served', 'परोसा गया'), Icon: CircleCheck },
  ];
  const headline = [
    t('Order sent to the kitchen', 'रसोई को ऑर्डर मिल गया'),
    t('Your food is being prepared', 'आपका खाना बन रहा है'),
    t('Your food is ready', 'खाना तैयार है'),
    t('Enjoy your meal', 'भोजन का आनंद लें'),
  ];
  const items = (order: NonNullable<typeof current>) => (
    <ul className="g-lines">
      {order.lines.map((line) => (
        <li key={line.id}>
          <DishThumb url={line.imageUrl} size={52} />
          <div>
            <strong>
              {line.quantity} × {line.name}
            </strong>
            {(line.choices.length > 0 || line.instructions) && (
              <small>
                {[...line.choices, line.instructions]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            )}
            <span className="df-status" data-state={itemLabels[line.status][2]}>
              {say(itemLabels[line.status])}
            </span>
          </div>
          <b>{price(line.lineMinor, order.currency)}</b>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {screen === 'cart' && (
        <section className="g-screen" aria-label={t('Your cart', 'आपका कार्ट')}>
          <h2>{t('Your cart', 'आपका कार्ट')}</h2>
          {!cart.length ? (
            <div className="df-empty">
              <p>{t('Your cart is empty.', 'आपका कार्ट खाली है।')}</p>
              <button type="button" onClick={() => go('menu')}>
                {t('Browse the menu', 'मेनू देखें')}
              </button>
            </div>
          ) : (
            <>
              <ul className="g-card g-lines g-cart-lines">
                {cart.map((line, index) => (
                  <li key={line.key}>
                    <DishThumb url={photo(line.itemId)} size={64} />
                    <div>
                      <strong>{line.name}</strong>
                      {(line.choices.length > 0 || line.instructions) && (
                        <small>
                          {[...line.choices, line.instructions]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      )}
                      <small>
                        {quote?.lines[index] &&
                        (quote.currency !== currency ||
                          quote.lines[index].unitMinor !== line.total) ? (
                          <>
                            <del>{price(line.total)}</del>{' '}
                            {price(
                              quote.lines[index].unitMinor,
                              quote.currency,
                            )}
                          </>
                        ) : (
                          price(line.total)
                        )}{' '}
                        {t('each', 'प्रति')}
                      </small>
                      <div className="g-line-tools">
                        <button
                          type="button"
                          className="v2-text"
                          disabled={Boolean(pending) || task.busy}
                          onClick={() =>
                            void task.run(() => editLine(line, menuChanged))
                          }
                          aria-label={t('Edit ', 'बदलें ') + line.name}
                        >
                          <Pencil size={14} aria-hidden="true" />
                          {t('Edit', 'बदलें')}
                        </button>
                        <button
                          type="button"
                          className="v2-text"
                          disabled={Boolean(pending) || task.busy}
                          onClick={() =>
                            edit(cart.filter((entry) => entry !== line))
                          }
                          aria-label={t('Remove ', 'हटाएँ ') + line.name}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          {t('Remove', 'हटाएँ')}
                        </button>
                      </div>
                    </div>
                    <div className="g-line-end">
                      <b>
                        {quote?.lines[index]
                          ? price(quote.lines[index].lineMinor, quote.currency)
                          : price(line.total * line.quantity)}
                      </b>
                      <Stepper
                        quantity={line.quantity}
                        name={line.name}
                        t={t}
                        disabled={Boolean(pending) || task.busy}
                        change={(quantity) =>
                          edit(
                            quantity < 1
                              ? cart.filter((entry) => entry !== line)
                              : cart.map((entry) =>
                                  entry === line
                                    ? { ...entry, quantity }
                                    : entry,
                                ),
                          )
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="v2-text"
                onClick={() => go('menu')}
              >
                + {t('Add more dishes', 'और व्यंजन जोड़ें')}
              </button>
              <dl className="g-card g-summary">
                <div>
                  <dt>{t('Table', 'टेबल')}</dt>
                  <dd>{table}</dd>
                </div>
                <div>
                  <dt>{t('Items', 'व्यंजन')}</dt>
                  <dd>{cart.reduce((sum, line) => sum + line.quantity, 0)}</dd>
                </div>
                <div className="g-total">
                  <dt>{t('Order total', 'कुल')}</dt>
                  <dd>
                    {quote
                      ? price(quote.totalMinor, quote.currency)
                      : price(estimated)}
                  </dd>
                </div>
              </dl>
              <OrderError error={task.error} t={t} />
              {task.error instanceof ApiError &&
                task.error.code === 'CONFLICT' && (
                  <p className="live-muted">
                    {t(
                      'Edit or remove the affected dish, then send your cart again.',
                      'बदले हुए व्यंजन को सुधारें या हटाएँ, फिर कार्ट भेजें।',
                    )}
                  </p>
                )}
              {quote && (
                <p role="status" className="live-notice">
                  {t(
                    'The price changed. Please review the new total.',
                    'कीमत बदल गई है। नया कुल देखें।',
                  )}
                </p>
              )}
              {pending && !task.busy && (
                <p role="status" className="live-notice">
                  {t(
                    'Confirmation is pending. Retry the same order so it is not sent twice.',
                    'पुष्टि बाकी है। उसी ऑर्डर को फिर भेजें।',
                  )}
                </p>
              )}
              {ordering ? (
                <div className="g-dock">
                  <button
                    type="button"
                    className="live-primary g-send"
                    disabled={task.busy}
                    onClick={send}
                  >
                    <span>
                      {task.busy
                        ? t('Sending…', 'भेज रहे हैं…')
                        : pending
                          ? t('Retry same order', 'उसी ऑर्डर को फिर भेजें')
                          : quote
                            ? t('Confirm and send', 'पुष्टि करके भेजें')
                            : token
                              ? t('Send to kitchen', 'रसोई में भेजें')
                              : t('Join table to order', 'टेबल से जुड़ें')}
                    </span>
                    <span>
                      {quote
                        ? price(quote.totalMinor, quote.currency)
                        : price(estimated)}
                    </span>
                  </button>
                </div>
              ) : (
                <p className="live-notice">
                  Order submission is not available yet. Ask your restaurant
                  team to order. Estimated total {price(estimated)}.
                </p>
              )}
            </>
          )}
        </section>
      )}
      {screen === 'orders' && (
        <section className="g-screen" aria-label={t('Your orders', 'आपके ऑर्डर')}>
          <h2>{t('Your orders', 'आपके ऑर्डर')}</h2>
          <OrderError error={orderRead.error} t={t} />
          {current ? (
            <>
              <div className="g-card g-track" role="status">
                <p className="g-track-headline">
                  {stage < 0
                    ? t('This order was not accepted', 'यह ऑर्डर बंद है')
                    : headline[stage]}
                </p>
                <p className="live-muted">
                  {receipt?.id === current.id && (
                    <>{t('Order received', 'ऑर्डर मिल गया')} · </>
                  )}
                  {current.reference} · {table} · {clock(current.createdAt)}
                </p>
                {stage >= 0 ? (
                  <ol
                    className="g-steps"
                    aria-label={t('Order progress', 'ऑर्डर की प्रगति')}
                  >
                    {steps.map(({ label, Icon }, index) => (
                      <li
                        key={label}
                        aria-current={index === stage ? 'step' : undefined}
                        data-done={index <= stage}
                      >
                        <span aria-hidden="true">
                          {index < stage ? (
                            <Check size={17} />
                          ) : (
                            <Icon size={17} />
                          )}
                        </span>
                        {label}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="live-error live-notice">
                    {say(orderLabels[current.status])}.{' '}
                    {t('Please ask the team.', 'स्टाफ़ से पूछें।')}
                  </p>
                )}
              </div>
              <div className="g-card">
                {items(current)}
                <div className="g-total-row">
                  <span>{t('Order total', 'कुल')}</span>
                  <b>{price(current.totalMinor, current.currency)}</b>
                </div>
              </div>
            </>
          ) : (
            <p className="df-empty">
              {token && orderRead.pending
                ? t('Loading orders…', 'ऑर्डर लोड हो रहे हैं…')
                : t(
                    'No orders yet. Dishes you send appear here.',
                    'अभी कोई ऑर्डर नहीं है।',
                  )}
            </p>
          )}
          <div className="g-quick">
            <button
              type="button"
              className="live-primary"
              onClick={() => go('menu')}
            >
              {t('Add more dishes', 'और व्यंजन जोड़ें')}
            </button>
            <button type="button" onClick={() => go('service')}>
              <BellRing size={18} aria-hidden="true" />
              {t('Table service', 'टेबल सेवा')}
            </button>
          </div>
          {automation && current && (
            <a
              className="live-button"
              href={shareWhatsApp(
                t('Order reference ', 'ऑर्डर संदर्भ ') + current.reference,
              )}
              target="_blank"
              rel="noreferrer"
            >
              {t('Share order reference', 'ऑर्डर संदर्भ साझा करें')}
            </a>
          )}
          {rounds.length > 0 && (
            <div className="g-rounds">
              <h3>{t('Earlier rounds', 'पिछले ऑर्डर')}</h3>
              {rounds.map((order) => (
                <details key={order.id} className="g-card">
                  <summary>
                    <span>
                      {clock(order.createdAt)} ·{' '}
                      {say(orderLabels[order.status])}
                    </span>
                    <b>{price(order.totalMinor, order.currency)}</b>
                  </summary>
                  <p className="live-muted">{order.reference}</p>
                  {items(order)}
                </details>
              ))}
            </div>
          )}
          {(cursor || orderRead.data?.nextCursor) && (
            <div className="live-actions">
              {cursor && (
                <button type="button" onClick={() => setCursor(undefined)}>
                  {t('Latest orders', 'नए ऑर्डर')}
                </button>
              )}
              {orderRead.data?.nextCursor && (
                <button
                  type="button"
                  onClick={() =>
                    setCursor(orderRead.data?.nextCursor ?? undefined)
                  }
                >
                  {t('Older orders', 'पुराने ऑर्डर')}
                </button>
              )}
            </div>
          )}
          {(feedback ||
            orders.some((order) => order.status === 'completed')) && (
            <div className="g-card g-feedback">
              {feedback ? (
                <p role="status">
                  {t(
                    'Thank you for your feedback.',
                    'आपकी प्रतिक्रिया के लिए धन्यवाद।',
                  )}
                </p>
              ) : (
                <form
                  className="live-form"
                  onSubmit={(event) => {
                    const data = form(event);
                    void requests.run(async () => {
                      await api('submitFeedback', {
                        token: token!,
                        body: {
                          rating: Number(value(data, 'rating')),
                          comment: value(data, 'comment'),
                        },
                      });
                      setFeedback(true);
                    });
                  }}
                >
                  <fieldset className="g-stars">
                    <legend>{t('How was your meal?', 'भोजन कैसा था?')}</legend>
                    {[1, 2, 3, 4, 5].map((rating) => (
                      <label key={rating}>
                        <input
                          type="radio"
                          name="rating"
                          value={rating}
                          required
                          aria-label={rating + t(' out of 5', ' / 5')}
                        />
                        <Star aria-hidden="true" />
                      </label>
                    ))}
                  </fieldset>
                  <label className="live-field">
                    {t('Comment (optional)', 'टिप्पणी (वैकल्पिक)')}
                    <textarea name="comment" maxLength={1000} />
                  </label>
                  <button disabled={requests.busy}>
                    {t('Send feedback', 'प्रतिक्रिया भेजें')}
                  </button>
                </form>
              )}
              <OrderError error={requests.error} t={t} />
            </div>
          )}
        </section>
      )}
      {screen === 'service' && (
        <section
          className="g-screen"
          aria-label={t('Table service', 'टेबल सेवा')}
        >
          <h2>{t('Table service', 'टेबल सेवा')}</h2>
          <p className="live-muted">
            {t('Staff are told that you are at ', 'स्टाफ़ को पता चलेगा: ')}
            <b>{table}</b>
          </p>
          <div className="g-services">
            {services.map(({ kind, Icon, title, note }) => {
              const loaded = requestRead.data?.items.find(
                (item) => item.kind === kind,
              );
              const sent = sentRequest[kind];
              const latest =
                sent && (!loaded || sent.createdAt > loaded.createdAt)
                  ? sent
                  : loaded;
              const waiting =
                latest && ['requested', 'acknowledged'].includes(latest.status);
              return (
                <button
                  type="button"
                  key={kind}
                  className="g-service"
                  data-state={latest && serviceLabels[latest.status][2]}
                  disabled={requests.busy || waiting || !token}
                  onClick={() => {
                    if (!token || waiting || asking.current) return;
                    asking.current = true;
                    void requests.run(
                      async () => {
                        try {
                          const sent = await api('requestService', {
                            token,
                            body: { kind },
                          });
                          setSentRequest((previous) => ({
                            ...previous,
                            [kind]: sent,
                          }));
                          requestRead.reload();
                        } finally {
                          asking.current = false;
                        }
                      },
                      t(
                        'Request sent to the restaurant team',
                        'स्टाफ़ को अनुरोध भेज दिया गया',
                      ),
                    );
                  }}
                >
                  <span className="g-service-icon" aria-hidden="true">
                    <Icon size={26} />
                  </span>
                  <span>
                    <strong>{say(title)}</strong>
                    <small>{say(note)}</small>
                  </span>
                  {latest && (
                    <span
                      className="df-status"
                      data-state={serviceLabels[latest.status][2]}
                    >
                      {say(serviceLabels[latest.status])}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <OrderError error={requests.error ?? requestRead.error} t={t} />
          {requests.notice && (
            <p role="status" className="live-notice">
              {requests.notice}
            </p>
          )}
          {!token && ordering && (
            <button type="button" className="live-primary" onClick={join}>
              {t('Join table', 'टेबल से जुड़ें')}
            </button>
          )}
          {automation && token && (
            <Suspense fallback={null}>
              <Notifications token={token} />
            </Suspense>
          )}
        </section>
      )}
    </>
  );
}
