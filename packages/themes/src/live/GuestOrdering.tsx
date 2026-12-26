import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api, ApiError, money } from './api.ts';
import type { Body, Output } from './api.ts';
import { usePolling } from './poll.ts';
import { Field, form, Select, useTask, value } from './ui.tsx';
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
}: {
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
  function submit() {
    const request =
      attempt.current ??
      (quote && review
        ? {
            key: crypto.randomUUID(),
            body: {
              lines: review.lines,
              revision: quote.revision,
              expectedTotalMinor: quote.totalMinor,
            },
          }
        : undefined);
    if (!request) return;
    if (!attempt.current) setReceipt(undefined);
    attempt.current = request;
    setPending(request);
    void task.run(async () => {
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
      } catch (error) {
        // Network and server failures can occur after commit. Keep the exact body and key for retry.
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
    });
  }
  const orders = orderRead.data?.items ?? [];
  return (
    <>
      <section
        className="guest-admission live-ordering"
        aria-label={t('Shopping cart', 'कार्ट')}
      >
        <h2>{t('Shopping cart', 'कार्ट')}</h2>
        {!cart.length && <p>{t('Your cart is empty.', 'आपका कार्ट खाली है।')}</p>}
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
                  {order.reference} · {translated(orderLabels[order.status])}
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
              onClick={() => setCursor(orderRead.data?.nextCursor ?? undefined)}
            >
              {t('Next page', 'अगला पृष्ठ')}
            </button>
          )}
        </div>
      </section>
      <section
        className="guest-admission"
        aria-label={t('Table service', 'टेबल सेवा')}
      >
        <h2>{t('Table service', 'टेबल सेवा')}</h2>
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
        {(feedback || orders.some((order) => order.status === 'completed')) && (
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
    </>
  );
}
