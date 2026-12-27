import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api, ApiError, mediaUrl, menuPrice, money } from './api.ts';
import type { Body, Output } from './api.ts';
import { usePolling } from './poll.ts';
import { Field, form, Select, useTask, value } from './ui.tsx';
import { ChevronLeft } from 'lucide-react';
import { shareWhatsApp } from './sharing.ts';
const Notifications = lazy(() => import('./Notifications.tsx'));

export type CartLine = Body<'orderQuote'>['lines'][number] & {
  key: string;
  name: string;
  choices: string[];
  total: number;
};
export type Translate = (english: string, hindi: string) => string;
const orderLabels = {
  submitted: ['Submitted', 'भेजा गया'],
  accepted: ['Accepted', 'स्वीकार किया'],
  in_progress: ['Preparing', 'बन रहा है'],
  ready: ['Ready for service', 'परोसने के लिए तैयार'],
  completed: ['Served', 'परोसा गया'],
  rejected: ['Rejected', 'अस्वीकृत'],
  cancelled: ['Cancelled', 'रद्द'],
} as const;
const itemLabels = {
  queued: ['Queued', 'कतार में'],
  preparing: ['Preparing', 'बन रहा है'],
  ready: ['Ready', 'तैयार'],
  served: ['Served', 'परोसा गया'],
  voided: ['Voided', 'रद्द'],
} as const;
const requests = {
  water: ['Water', 'पानी'],
  waiter: ['Waiter assistance', 'वेटर की सहायता'],
  bill: ['Ask for the bill', 'बिल माँगें'],
} as const;
const requestLabels = {
  requested: ['Requested', 'अनुरोध भेजा'],
  acknowledged: ['Acknowledged', 'सूचित'],
  fulfilled: ['Completed', 'पूरा हुआ'],
  cancelled: ['Cancelled', 'रद्द'],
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

export default function GuestOrdering({
  token,
  cart,
  change,
  t,
  language,
  automation,
  lock,
  onClosed,
  design,
}: {
  design?: {
    screen: 'cart' | 'status' | 'service';
    table: string;
    currency: string;
    photo: (line: { itemId?: string; name: string }) => string | null;
    back: () => void;
    afterSend: () => void;
  };
  token: string;
  cart: CartLine[];
  change: (cart: CartLine[]) => void;
  t: Translate;
  language: string;
  automation: boolean;
  lock: (locked: boolean) => void;
  onClosed: () => void;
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
  const quoting = useRef(false);
  const [receipt, setReceipt] = useState<Output<'orderSubmission'>>();
  const [cursor, setCursor] = useState<string>();
  const [feedback, setFeedback] = useState(false);
  const translated = (pair: readonly [string, string]) => t(pair[0], pair[1]);
  const task = useTask();
  const services = useTask();
  const orderRead = usePolling(
    (signal) =>
      api('guestOrders', { token, signal, query: cursor ? { cursor } : {} }),
    'guest-orders:' + cursor,
    8000,
  );
  const requestRead = usePolling(
    (signal) => api('guestService', { token, signal }),
    'guest-service',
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
      design?.afterSend();
    } catch (error) {
      if (
        error instanceof ApiError &&
        ['STALE_REVISION', 'CONFLICT', 'INVALID_INPUT'].includes(error.code)
      ) {
        attempt.current = undefined;
        setPending(undefined);
        setReview(undefined);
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
  function submit() {
    const request =
      attempt.current ??
      (quote && review ? submission(quote, review.lines) : undefined);
    if (request) void task.run(() => place(request));
  }
  function sendFromCart() {
    if (attempt.current || quote) {
      submit();
      return;
    }
    if (quoting.current) return;
    quoting.current = true;
    void task.run(async () => {
      try {
        const selected = lines();
        const current = await api('orderQuote', {
          token,
          body: { lines: selected },
        });
        const estimated = cart.reduce(
          (sum, line) => sum + line.total * line.quantity,
          0,
        );
        if (
          current.totalMinor !== estimated ||
          current.currency !== design?.currency
        )
          setReview({ quote: current, lines: selected });
        else await place(submission(current, selected));
      } finally {
        quoting.current = false;
      }
    });
  }
  const orders = orderRead.data?.items ?? [];
  const current =
    orders.find((order) => order.id === receipt?.id) ?? receipt ?? orders[0];
  const price = (amount: number, currency = design?.currency ?? 'INR') =>
    menuPrice(amount, currency, language);
  function photo(line: { itemId?: string; name: string }, className?: string) {
    const url = mediaUrl(design?.photo(line) ?? null);
    return url ? (
      <img
        src={url}
        className={className}
        alt=""
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    ) : null;
  }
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
    t('Sent', 'भेजा गया'),
    t('Cooking', 'बन रहा है'),
    t('Ready', 'तैयार'),
    t('Served', 'परोसा गया'),
  ];
  const screenTitle =
    design?.screen === 'cart'
      ? t('Your order', 'आपका ऑर्डर')
      : design?.screen === 'service'
        ? t('Table service', 'टेबल सेवा')
        : t('Order status', 'ऑर्डर की स्थिति');
  return (
    <>
      {design && design.screen !== 'status' && (
        <header className="v2-order-top">
          <button
            type="button"
            className="v2-back"
            aria-label={t('Back to menu', 'मेनू पर वापस')}
            onClick={design.back}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <div>
            <h1>{screenTitle}</h1>
            <p>
              {t('You are at ', 'आप यहाँ हैं ')}
              {design.table}
            </p>
          </div>
        </header>
      )}
      {design?.screen === 'cart' && (
        <section className="v2-cart">
          {cart.length === 0 && (
            <p>{t('Your order is empty', 'आपका ऑर्डर खाली है')}</p>
          )}
          {cart.map((line, index) => (
            <article key={line.key} className="v2-cart-line">
              {photo(line)}
              <div>
                <strong>{line.name}</strong>
                <span>{price(line.quantity * line.total)}</span>
                {(line.choices.length > 0 || line.instructions) && (
                  <small>
                    {[...line.choices, line.instructions]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </div>
              <div className="v2-stepper">
                <button
                  type="button"
                  aria-label={t('Remove one ', 'एक घटाएँ ') + line.name}
                  disabled={Boolean(pending) || task.busy}
                  onClick={() =>
                    edit(
                      line.quantity === 1
                        ? cart.filter((item) => item !== line)
                        : cart.map((item, i) =>
                            i === index
                              ? { ...item, quantity: item.quantity - 1 }
                              : item,
                          ),
                    )
                  }
                >
                  −
                </button>
                <output>{line.quantity}</output>
                <button
                  type="button"
                  aria-label={t('Add one ', 'एक बढ़ाएँ ') + line.name}
                  disabled={
                    Boolean(pending) || task.busy || line.quantity >= 20
                  }
                  onClick={() =>
                    edit(
                      cart.map((item, i) =>
                        i === index
                          ? { ...item, quantity: item.quantity + 1 }
                          : item,
                      ),
                    )
                  }
                >
                  +
                </button>
              </div>
            </article>
          ))}
          <button className="v2-text" type="button" onClick={design.back}>
            {t('Add more dishes', 'और व्यंजन जोड़ें')}
          </button>
          <OrderError error={task.error} t={t} />
          {quote && (
            <p role="status">
              {t(
                'The price changed. Please review the new total.',
                'कीमत बदल गई है। नया कुल देखें।',
              )}
            </p>
          )}
          {pending && !task.busy && (
            <p>
              {t(
                'Confirmation is pending. Retry the same order.',
                'पुष्टि बाकी है। उसी ऑर्डर को फिर भेजें।',
              )}
            </p>
          )}
          {cart.length > 0 && (
            <div className="v2-order-buy">
              <div>
                {t('Order total', 'कुल')}{' '}
                <strong>
                  {quote
                    ? price(quote.totalMinor, quote.currency)
                    : price(
                        cart.reduce(
                          (sum, line) => sum + line.total * line.quantity,
                          0,
                        ),
                      )}
                </strong>
              </div>
              <button
                type="button"
                className="v2-button"
                data-tone="primary"
                disabled={task.busy}
                onClick={sendFromCart}
              >
                {pending
                  ? t('Retry same order', 'उसी ऑर्डर को फिर भेजें')
                  : quote
                    ? t('Confirm and send', 'पुष्टि करके भेजें')
                    : t('Send to kitchen', 'रसोई में भेजें')}
              </button>
            </div>
          )}
        </section>
      )}
      {design?.screen === 'status' && (
        <section className="v2-status">
          <OrderError error={orderRead.error} t={t} />
          {current ? (
            <>
              <div className="v2-status-hero" role="status">
                <div className="v2-status-ring" data-progress={stage}>
                  {current.lines[0] && photo(current.lines[0])}
                </div>
                <h1>
                  {stage < 0
                    ? t('This order is closed', 'यह ऑर्डर बंद है')
                    : stage === 0
                      ? t('The kitchen has your order', 'रसोई को ऑर्डर मिल गया')
                      : stage === 1
                        ? t('Your food is cooking', 'आपका खाना बन रहा है')
                        : stage === 2
                          ? t('Your food is ready', 'खाना तैयार है')
                          : t('Your food was served', 'खाना परोस दिया गया')}
                </h1>
                <p>
                  {stage < 0
                    ? translated(orderLabels[current.status])
                    : stage === 1
                      ? t(
                          'This page updates when it is ready.',
                          'खाना तैयार होते ही यहाँ दिखेगा।',
                        )
                      : t(
                          'This page updates when your order changes.',
                          'ऑर्डर बदलते ही यहाँ दिखेगा।',
                        )}
                </p>
                {stage >= 0 && (
                  <ol
                    className="v2-order-steps"
                    aria-label={t('Order progress', 'ऑर्डर की प्रगति')}
                  >
                    {steps.map((label, i) => (
                      <li
                        key={label}
                        aria-current={i === stage ? 'step' : undefined}
                        data-done={i <= stage}
                      >
                        {label}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              <div className="v2-guest-card v2-status-items">
                {current.lines.map((line) => (
                  <div key={line.id}>
                    {photo(line)}
                    <strong>{line.quantity}</strong>
                    <span>{line.name}</span>
                    <b>{price(line.lineMinor, current.currency)}</b>
                  </div>
                ))}
                <div>
                  <strong>{t('Order total', 'कुल')}</strong>
                  <b>{price(current.totalMinor, current.currency)}</b>
                </div>
              </div>
            </>
          ) : (
            <p className="v2-guest-card">
              {orderRead.pending
                ? t('Loading orders…', 'ऑर्डर लोड हो रहे हैं…')
                : t('No orders yet.', 'अभी कोई ऑर्डर नहीं है।')}
            </p>
          )}
          {Boolean(orders.length) && (
            <details className="v2-history">
              <summary>
                {t('Order history and sharing', 'ऑर्डर इतिहास और साझा करें')}
              </summary>
              {orders.map((order) => (
                <p key={order.id}>
                  {order.reference} · {translated(orderLabels[order.status])} ·{' '}
                  {price(order.totalMinor, order.currency)}
                  {automation && (
                    <>
                      {' '}
                      <a
                        href={shareWhatsApp(order.reference)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('Share', 'साझा करें')}
                      </a>
                    </>
                  )}
                </p>
              ))}
              {cursor && (
                <button onClick={() => setCursor(undefined)}>
                  {t('First page', 'पहला पृष्ठ')}
                </button>
              )}
              {orderRead.data?.nextCursor && (
                <button
                  onClick={() =>
                    setCursor(orderRead.data?.nextCursor ?? undefined)
                  }
                >
                  {t('Next page', 'अगला पृष्ठ')}
                </button>
              )}
            </details>
          )}
          <footer className="v2-status-footer">
            <button
              type="button"
              className="v2-button v2-add-more"
              data-tone="panel"
              onClick={design.back}
            >
              {t('Add more dishes', 'और व्यंजन जोड़ें')}
            </button>
          </footer>
        </section>
      )}
      {!design && (
        <>
          <section
            className="guest-admission live-ordering"
            aria-label={t('Shopping cart', 'कार्ट')}
          >
            <h2>{t('Shopping cart', 'कार्ट')}</h2>
            {!cart.length && (
              <p>{t('Your cart is empty.', 'आपका कार्ट खाली है।')}</p>
            )}
            {cart.map((line, i) => (
              <div key={line.key} className="live-row">
                <div>
                  <strong>{line.name}</strong>
                  <p>
                    {line.choices.join(', ')}
                    {line.instructions && ' · ' + line.instructions}
                  </p>
                </div>
                <Field
                  label={t('Quantity for ', 'मात्रा ') + line.name}
                  type="number"
                  min={1}
                  max={20}
                  value={line.quantity}
                  disabled={Boolean(pending) || task.busy}
                  onChange={(e) => {
                    const n = Number(e.currentTarget.value);
                    if (Number.isInteger(n) && n >= 1 && n <= 20)
                      edit(
                        cart.map((item, index) =>
                          index === i ? { ...item, quantity: n } : item,
                        ),
                      );
                  }}
                />
                <button
                  type="button"
                  disabled={Boolean(pending) || task.busy}
                  onClick={() => edit(cart.filter((_, index) => i !== index))}
                >
                  {t('Remove', 'हटाएँ')}
                </button>
              </div>
            ))}
            {cart.length > 0 && !quote && !pending && (
              <button
                type="button"
                className="live-primary"
                disabled={task.busy}
                onClick={() =>
                  void task.run(async () => {
                    const selected = lines();
                    setReview({
                      quote: await api('orderQuote', {
                        token,
                        body: { lines: selected },
                      }),
                      lines: selected,
                    });
                  })
                }
              >
                {t('Review order', 'ऑर्डर की समीक्षा')}
              </button>
            )}
            {quote && (
              <div className="live-notice">
                <h3>{t('Review order', 'ऑर्डर की समीक्षा')}</h3>
                <ul>
                  {quote.lines.map((line, i) => (
                    <li key={i}>
                      {line.quantity} × {line.name} ·{' '}
                      {money(line.lineMinor, quote.currency, language)}
                    </li>
                  ))}
                </ul>
                <strong>
                  {t('Order total', 'कुल राशि')}{' '}
                  {money(quote.totalMinor, quote.currency, language)}
                </strong>
              </div>
            )}
            {(quote || pending) && (
              <button
                className="live-primary"
                type="button"
                disabled={task.busy}
                onClick={submit}
              >
                {pending
                  ? t('Retry same order', 'उसी ऑर्डर को फिर भेजें')
                  : t('Place order', 'ऑर्डर भेजें')}
              </button>
            )}
            {pending && !task.busy && (
              <p>
                {t(
                  'Confirmation is pending. Retry the same order to avoid sending it twice.',
                  'पुष्टि बाकी है। दोबारा भेजते समय उसी ऑर्डर का उपयोग करें।',
                )}
              </p>
            )}
            {task.busy && (
              <p role="status">
                {t('Contacting the restaurant…', 'रेस्तराँ से संपर्क हो रहा है…')}
              </p>
            )}
            <OrderError error={task.error} t={t} />
            {receipt && (
              <p className="live-notice" role="status">
                {t('Order received', 'ऑर्डर मिल गया')} · {receipt.reference}
              </p>
            )}
          </section>
          <section
            className="guest-admission"
            aria-label={t('Your orders', 'आपके ऑर्डर')}
          >
            <h2>{t('Your orders', 'आपके ऑर्डर')}</h2>
            {orderRead.pending && (
              <p role="status">
                {t('Loading order history…', 'ऑर्डर इतिहास लोड हो रहा है…')}
              </p>
            )}
            {orderRead.error != null && (
              <>
                <OrderError error={orderRead.error} t={t} />
                <button type="button" onClick={orderRead.reload}>
                  {t('Reconnect', 'फिर से कनेक्ट करें')}
                </button>
              </>
            )}
            {orderRead.data && !orders.length && (
              <p>{t('No orders on this page.', 'इस पृष्ठ पर कोई ऑर्डर नहीं है।')}</p>
            )}
            {automation && (
              <Suspense fallback={null}>
                <Notifications token={token} />
              </Suspense>
            )}
            <ul className="live-order-list">
              {[...orders]
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                .map((order) => (
                  <li key={order.id}>
                    <strong>
                      {order.reference} ·{' '}
                      {translated(orderLabels[order.status])}
                    </strong>
                    {automation && (
                      <a
                        href={shareWhatsApp(
                          t('Order reference ', 'ऑर्डर संदर्भ ') + order.reference,
                        )}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('Share order reference', 'ऑर्डर संदर्भ साझा करें')}
                      </a>
                    )}
                    <p>
                      {new Date(order.createdAt).toLocaleTimeString(language, {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}{' '}
                      · {money(order.totalMinor, order.currency, language)}
                    </p>
                    <ul>
                      {order.lines.map((line) => (
                        <li key={line.id}>
                          {line.quantity} × {line.name} ·{' '}
                          {translated(itemLabels[line.status])}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
            </ul>
            <div className="live-actions">
              {cursor && (
                <button onClick={() => setCursor(undefined)}>
                  {t('First page', 'पहला पृष्ठ')}
                </button>
              )}
              {orderRead.data?.nextCursor && (
                <button
                  onClick={() =>
                    setCursor(orderRead.data?.nextCursor ?? undefined)
                  }
                >
                  {t('Next page', 'अगला पृष्ठ')}
                </button>
              )}
            </div>
          </section>
        </>
      )}
      {(!design || design.screen === 'service') && (
        <section
          className="guest-admission"
          aria-label={t('Table service', 'टेबल सेवा')}
        >
          <h2>{t('Table service', 'टेबल सेवा')}</h2>
          {design && automation && (
            <Suspense fallback={null}>
              <Notifications token={token} />
            </Suspense>
          )}
          <p>
            {t(
              'A bill request alerts staff.',
              'बिल का अनुरोध स्टाफ़ को सूचना देता है।',
            )}
          </p>
          <div className="live-actions">
            {Object.entries(requests).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                disabled={
                  services.busy ||
                  requestRead.data?.items.some(
                    (item) =>
                      item.kind === kind &&
                      ['requested', 'acknowledged'].includes(item.status),
                  )
                }
                onClick={() =>
                  void services.run(
                    async () => {
                      await api('requestService', {
                        token,
                        body: { kind: kind as keyof typeof requests },
                      });
                      requestRead.reload();
                    },
                    t('Request received', 'अनुरोध मिल गया'),
                  )
                }
              >
                {translated(label)}
              </button>
            ))}
          </div>
          <OrderError error={services.error ?? requestRead.error} t={t} />
          {services.notice && <p role="status">{services.notice}</p>}
          <ul>
            {requestRead.data?.items.map((item) => (
              <li key={item.id}>
                {translated(requests[item.kind])} ·{' '}
                {translated(requestLabels[item.status])}
              </li>
            ))}
          </ul>
          {(feedback ||
            orders.some((order) => order.status === 'completed')) && (
            <details>
              <summary>{t('Leave feedback', 'प्रतिक्रिया दें')}</summary>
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
                  onSubmit={(e) => {
                    const data = form(e);
                    void services.run(async () => {
                      await api('submitFeedback', {
                        token,
                        body: {
                          rating: Number(value(data, 'rating')),
                          comment: value(data, 'comment'),
                        },
                      });
                      setFeedback(true);
                    });
                  }}
                >
                  <Select name="rating" label={t('Rating', 'रेटिंग')}>
                    {[5, 4, 3, 2, 1].map((rating) => (
                      <option key={rating}>{rating}</option>
                    ))}
                  </Select>
                  <label className="live-field">
                    {t('Comment (optional)', 'टिप्पणी (वैकल्पिक)')}
                    <textarea name="comment" maxLength={1000} />
                  </label>
                  <button disabled={services.busy}>
                    {t('Send feedback', 'प्रतिक्रिया भेजें')}
                  </button>
                </form>
              )}
            </details>
          )}
        </section>
      )}
    </>
  );
}
