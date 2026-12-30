import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Maximize,
  Minimize,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  Ellipsis,
} from 'lucide-react';
import { api } from './api.ts';
import type { Output, Scope } from './api.ts';
import { Auth } from './Auth.tsx';
import type { AccountTools } from './Auth.tsx';
import { ContextPicker, initialWorkspace } from './Restaurant.tsx';
import { useWorkspaces, WorkspaceChoices } from './WorkspaceDiscovery.tsx';
import {
  ErrorNotice,
  Field,
  Loading,
  Panel,
  ReadStatus,
  form,
  useRead,
  value,
} from './ui.tsx';
import { usePolling } from './poll.ts';
import { resolveWorkspaceTemplate } from './BusinessDesign.tsx';
import { DesignButton, StatusDot, kitchenLateMinutes } from './design-v2.tsx';
import { DishThumb } from './thumb.tsx';
import './kitchen.css';

const Notifications = lazy(() => import('./Notifications.tsx'));
const OrderFeed = lazy(() => import('./OrderFeed.tsx'));
const copy = {
  en: {
    kitchen: 'Kitchen',
    tabs: ['All', 'New', 'Cooking', 'Ready'],
    states: ['New order', 'Cooking', 'Ready to serve'],
    actions: ['Start cooking', 'Food is ready', 'Served'],
    past: ['is now cooking', 'is ready to serve', 'is served', 'was refused'],
    all: 'All stations',
    station: 'Station',
    priority: 'Priority',
    other: 'हिन्दी',
    soundOn: 'Sound on',
    soundOff: 'Sound off',
    dark: 'Dark mode',
    light: 'Light mode',
    full: 'Full screen',
    shrink: 'Exit full screen',
    exit: 'Exit',
    late: 'Late',
    minutes: 'min',
    refuse: 'Refuse',
    question: 'Refuse this order? The table will be told.',
    reason: 'Reason',
    confirm: 'Yes, refuse',
    back: 'Go back',
    make: 'To make now',
    added: 'Across all open orders',
    empty: 'Nothing here. New orders show up with a sound.',
    nothing: 'Nothing to make.',
    loading: 'Loading kitchen orders',
    refused: 'Your team can mark this order served.',
    stationReady: 'Your station is ready.',
    undo: 'Undo',
    undone: 'Order restored.',
    partial: 'Some dishes changed. Check the order before trying again.',
    error: 'Could not update the order. Please try again.',
    readError: 'Could not load orders. Retrying…',
    offline: 'You’re offline. The visible tickets may be out of date.',
    reconnected: 'Connection restored. Tickets are up to date.',
    more: 'More kitchen options',
    history: 'Order history',
    recovery: 'Recovery options',
    switch: 'Switch location',
    volume: 'Alert volume',
    retry: 'Retry',
    close: 'Close message',
    protected: 'No access to this kitchen.',
  },
  hi: {
    kitchen: 'रसोई',
    tabs: ['सभी', 'नए', 'बन रहे', 'तैयार'],
    states: ['नया ऑर्डर', 'बन रहा है', 'परोसने को तैयार'],
    actions: ['बनाना शुरू करें', 'खाना तैयार है', 'परोस दिया'],
    past: ['अब बन रहा है', 'परोसने को तैयार', 'परोस दिया गया', 'मना किया गया'],
    all: 'सभी स्टेशन',
    station: 'स्टेशन',
    priority: 'प्राथमिकता',
    other: 'English',
    soundOn: 'आवाज़ चालू',
    soundOff: 'आवाज़ बंद',
    dark: 'गहरा मोड',
    light: 'हल्का मोड',
    full: 'पूरी स्क्रीन',
    shrink: 'पूरी स्क्रीन से बाहर',
    exit: 'बाहर',
    late: 'देर हो गई',
    minutes: 'मिनट',
    refuse: 'मना करें',
    question: 'यह ऑर्डर मना करें? टेबल को बता दिया जाएगा।',
    reason: 'कारण',
    confirm: 'हाँ, मना करें',
    back: 'वापस',
    make: 'अभी बनाना है',
    added: 'सभी खुले ऑर्डर मिलाकर',
    empty: 'यहाँ कुछ नहीं है। नए ऑर्डर आवाज़ के साथ आएँगे।',
    nothing: 'अभी कुछ नहीं बनाना है।',
    loading: 'रसोई के ऑर्डर लोड हो रहे हैं',
    refused: 'सेवा दल इस ऑर्डर को परोसा हुआ चिह्नित कर सकता है।',
    stationReady: 'आपका स्टेशन तैयार है।',
    undo: 'वापस लें',
    undone: 'ऑर्डर वापस आ गया।',
    partial: 'कुछ व्यंजन बदले हैं। फिर से कोशिश करने से पहले ऑर्डर देखें।',
    error: 'ऑर्डर बदल नहीं सका। फिर से कोशिश करें।',
    readError: 'ऑर्डर लोड नहीं हो सके। फिर से कोशिश हो रही है…',
    offline: 'आप ऑफ़लाइन हैं। दिख रहे ऑर्डर पुराने हो सकते हैं।',
    reconnected: 'कनेक्शन वापस आ गया। ऑर्डर अपडेट हो गए हैं।',
    more: 'रसोई के अन्य विकल्प',
    history: 'पिछले ऑर्डर',
    recovery: 'रिकवरी विकल्प',
    switch: 'स्थान बदलें',
    volume: 'आवाज़ का स्तर',
    retry: 'फिर कोशिश करें',
    close: 'संदेश बंद करें',
    protected: 'इस रसोई का एक्सेस नहीं है।',
  },
} as const;

type Order = Output<'orderSubmission'>;
type StaffRole = Output<'roomSummary'>['role'];
type TicketAction = 'accept' | 'reject' | 'ready' | 'serve';
type Language = keyof typeof copy;
type LanguageCopy = (typeof copy)[Language];
type Notice = {
  table: string;
  text: string;
  orderId: string;
  version: number;
  operations: string[];
};
const undoSeconds = 75;
const stage = (status: Order['status']) =>
  status === 'submitted' ? 0 : status === 'ready' ? 2 : 1;

async function readBoard(token: string, scope: Scope, signal: AbortSignal) {
  const orders: Order[] = [];
  let cursor: string | undefined;
  do {
    const page = await api('staffOrders', {
      token,
      params: scope,
      query: { view: 'active', limit: 50, ...(cursor ? { cursor } : {}) },
      signal,
    });
    orders.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return orders;
}

function kitchenAge(order: Order, now: number) {
  return Math.max(0, Math.floor((now - Date.parse(order.createdAt)) / 60_000));
}

function Ticket({
  order,
  now,
  translate,
  station,
  role,
  busy,
  change,
}: {
  order: Order;
  now: number;
  translate: LanguageCopy;
  station: string;
  role: StaffRole;
  busy: boolean;
  change: (
    order: Order,
    action: TicketAction,
    reason?: string,
  ) => Promise<boolean>;
}) {
  const [refusing, setRefusing] = useState(false);
  const actionStage = stage(order.status);
  const minutes = kitchenAge(order, now);
  const late = actionStage === 0 && minutes >= kitchenLateMinutes;
  const lines = order.lines.filter(
    (line) => !station || line.station === station,
  );
  const prepares = role !== 'waiter';
  const serves = role !== 'kitchen';
  const actionable =
    actionStage === 1
      ? lines.some(
          (line) => line.status === 'queued' || line.status === 'preparing',
        )
      : true;
  const action =
    actionStage === 0 ? 'accept' : actionStage === 1 ? 'ready' : 'serve';
  return (
    <article
      className="k2-ticket"
      data-state={late ? 'late' : ['new', 'cooking', 'ready'][actionStage]}
      aria-label={'Order ' + order.reference}
      data-order-version={order.version}
    >
      <header className="k2-ticket-header">
        <div>
          <h2>{order.tableLabel}</h2>
          <small>{order.reference}</small>
        </div>
        <time dateTime={order.createdAt}>
          <b>{minutes}</b> {translate.minutes}
        </time>
        <p className={late ? 'k2-late' : ''}>
          <StatusDot state={late ? 'late' : actionStage} />
          {late ? translate.late : translate.states[actionStage]}
          {order.priority && <span> · {translate.priority}</span>}
        </p>
      </header>
      <ul className="k2-lines">
        {lines.map((line) => (
          <li key={line.id} data-status={line.status}>
            <DishThumb url={line.imageUrl} size={64} eager />
            <strong>{line.quantity}×</strong>
            <div>
              <b>{line.name}</b>
              {line.choices.length > 0 && (
                <small>{line.choices.join(' · ')}</small>
              )}
              {line.instructions && <em>{line.instructions}</em>}
            </div>
          </li>
        ))}
      </ul>
      {actionStage === 0 && refusing && prepares ? (
        <form
          className="k2-refuse-form"
          onSubmit={(event) => {
            const reason = value(form(event), 'reason').trim();
            if (reason)
              void change(order, 'reject', reason).then((saved) => {
                if (saved) setRefusing(false);
              });
          }}
        >
          <p>{translate.question}</p>
          <label>
            {translate.reason}
            <input name="reason" required maxLength={240} />
          </label>
          <div className="k2-ticket-actions">
            <DesignButton type="submit" tone="alert" disabled={busy}>
              {translate.confirm}
            </DesignButton>
            <DesignButton onClick={() => setRefusing(false)}>
              {translate.back}
            </DesignButton>
          </div>
        </form>
      ) : (
        <div className="k2-ticket-actions">
          {(actionStage === 2 || prepares) && (
            <DesignButton
              tone={
                actionStage === 0
                  ? 'primary'
                  : actionStage === 1
                    ? 'strong'
                    : 'panel'
              }
              disabled={busy || !actionable || (actionStage === 2 && !serves)}
              title={
                actionStage === 2 && !serves ? translate.refused : undefined
              }
              onClick={() => void change(order, action)}
            >
              {actionStage === 1 && !actionable
                ? translate.stationReady
                : translate.actions[actionStage]}
            </DesignButton>
          )}
          {actionStage === 0 && prepares && (
            <DesignButton onClick={() => setRefusing(true)} disabled={busy}>
              {translate.refuse}
            </DesignButton>
          )}
        </div>
      )}
    </article>
  );
}

function KitchenBoard({
  token,
  scope,
  role,
  tools,
  automation,
  business,
  undoAvailable,
  changeLocation,
}: {
  token: string;
  scope: Scope;
  role: StaffRole;
  tools: AccountTools;
  automation: boolean;
  business: boolean;
  undoAvailable: boolean;
  changeLocation: () => void;
}) {
  const [lang, setLanguage] = useState<Language>('en');
  const [themeOverride, setDark] = useState<boolean>();
  const appearance = useRead(
    (signal) =>
      business
        ? api('appearanceSettings', { token, params: scope, signal })
        : Promise.resolve(undefined),
    scope.branchId,
  );
  const template = resolveWorkspaceTemplate(appearance.data?.appearance);
  const streetMarket = template === 'street-market';
  const scheme = appearance.data?.appearance.scheme;
  const dark =
    themeOverride ??
    (streetMarket ||
      scheme === 'dark' ||
      (scheme !== 'light' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches));
  const [tab, setTab] = useState(0);
  const [station, setStation] = useState('');
  const [now, setNow] = useState(Date.now);
  const [online, setOnline] = useState(navigator.onLine);
  const [fullscreen, setFullscreen] = useState(
    Boolean(document.fullscreenElement),
  );
  const [sound, setSound] = useState(false);
  const [volume, setVolume] = useState(0.4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<Notice>();
  const [message, setMessage] = useState('');
  const [patched, setPatched] = useState<Order>();
  const [history, setHistory] = useState(false);
  const audio = useRef<AudioContext | undefined>(undefined);
  const working = useRef(false);
  const seen = useRef<Set<string> | undefined>(undefined);
  const t = copy[lang];
  const request = usePolling(
    (signal) => readBoard(token, scope, signal),
    scope.branchId,
    3500,
    { token, scope },
  );
  useEffect(() => setPatched(undefined), [request.data]);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const connectivity = () => setOnline(navigator.onLine);
    const screen = () => setFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('offline', connectivity);
    window.addEventListener('online', connectivity);
    document.addEventListener('fullscreenchange', screen);
    return () => {
      window.clearInterval(clock);
      window.removeEventListener('offline', connectivity);
      window.removeEventListener('online', connectivity);
      document.removeEventListener('fullscreenchange', screen);
      if (audio.current) void audio.current.close().catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(
      () => setNotice(undefined),
      undoSeconds * 1000,
    );
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (!request.data) return;
    const ids = new Set(
      request.data
        .filter((order) => order.status === 'submitted')
        .map(({ id }) => id),
    );
    const incoming =
      seen.current && [...ids].some((id) => !seen.current?.has(id));
    seen.current = ids;
    if (!incoming) return;
    const context = audio.current;
    if (sound && context?.state === 'running') {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 680;
      gain.gain.setValueAtTime(volume * 0.2, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.17);
    }
  }, [request.data, sound, volume]);

  const orders = request.data ?? [];
  const patchedOrder =
    patched &&
    (orders.find((order) => order.id === patched.id)?.version ?? 0) <
      patched.version
      ? patched
      : undefined;
  const all = (
    patchedOrder
      ? [...orders.filter(({ id }) => id !== patchedOrder.id), patchedOrder]
      : orders
  ).filter(({ status }) =>
    ['submitted', 'accepted', 'in_progress', 'ready'].includes(status),
  );
  const stations = [
    ...new Set([
      ...(station ? [station] : []),
      ...all.flatMap((order) => order.lines.map((line) => line.station)),
    ]),
  ].sort();
  const selectedStation = station;
  const filtered = all.filter(
    (order) =>
      !selectedStation ||
      order.lines.some((line) => line.station === selectedStation),
  );
  const shown = filtered
    .filter((order) => !tab || stage(order.status) === tab - 1)
    .sort(
      (a, b) =>
        stage(a.status) - stage(b.status) ||
        Number(b.priority) - Number(a.priority) ||
        a.createdAt.localeCompare(b.createdAt),
    );
  const totals = new Map<string, number>();
  const photos = new Map<string, string | null | undefined>();
  for (const order of filtered)
    if (stage(order.status) < 2)
      for (const line of order.lines)
        if (
          (!selectedStation || line.station === selectedStation) &&
          line.status !== 'voided' &&
          line.status !== 'served'
        ) {
          totals.set(line.name, (totals.get(line.name) ?? 0) + line.quantity);
          photos.set(line.name, line.imageUrl);
        }

  async function withProgress(task: () => Promise<void>) {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setError(undefined);
    setMessage('');
    try {
      await task();
      return true;
    } catch (failure) {
      setError(failure);
      return false;
    } finally {
      working.current = false;
      setBusy(false);
      request.reload();
    }
  }

  async function change(order: Order, action: TicketAction, reason?: string) {
    return withProgress(async () => {
      let result = order;
      const operations: string[] = [];
      setNotice(undefined);
      const params = { ...scope, orderId: order.id };
      function key() {
        return undoAvailable ? crypto.randomUUID() : undefined;
      }
      try {
        if (action === 'ready') {
          for (const line of order.lines.filter(
            (entry) => !selectedStation || entry.station === selectedStation,
          )) {
            const steps =
              line.status === 'queued'
                ? (['prepare', 'ready'] as const)
                : line.status === 'preparing'
                  ? (['ready'] as const)
                  : [];
            for (const next of steps) {
              const operation = key();
              result = await api('kitchenTicketProcessing', {
                token,
                params: { ...params, orderItemId: line.id },
                ...(operation ? { idempotencyKey: operation } : {}),
                body: { action: next, version: result.version },
              });
              if (operation) operations.push(operation);
            }
          }
        } else {
          const operation = key();
          result = await api('orderAction', {
            token,
            params,
            ...(operation ? { idempotencyKey: operation } : {}),
            body: {
              action,
              version: result.version,
              ...(reason ? { reason } : {}),
            },
          });
          if (operation) operations.push(operation);
        }
        setPatched(result);
        const text =
          action === 'accept'
            ? t.past[0]
            : action === 'reject'
              ? t.past[3]
              : action === 'serve'
                ? t.past[2]
                : result.status === 'ready'
                  ? t.past[1]
                  : t.stationReady;
        setNotice({
          table: result.tableLabel,
          text,
          orderId: result.id,
          version: result.version,
          operations,
        });
      } catch (failure) {
        if (result.version !== order.version) {
          setPatched(result);
          setNotice({
            table: result.tableLabel,
            text: t.partial,
            orderId: result.id,
            version: result.version,
            operations,
          });
        }
        throw failure;
      }
    });
  }

  function undo(action: Notice) {
    void withProgress(async () => {
      const restored = await api('kitchenUndo', {
        token,
        params: { ...scope, orderId: action.orderId },
        body: { version: action.version, operations: action.operations },
      });
      setPatched(restored);
      setNotice(undefined);
      setMessage(t.undone);
    });
  }

  async function toggleSound() {
    if (sound) {
      setSound(false);
      return;
    }
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setSound(true);
    } catch (failure) {
      setError(failure);
    }
  }

  function renderTicket(order: Order) {
    return (
      <Ticket
        key={order.id}
        order={order}
        now={now}
        translate={t}
        station={selectedStation}
        role={role}
        busy={busy || !online || request.disconnected}
        change={change}
      />
    );
  }

  return (
    <section
      className="design-v2 k2-board"
      data-theme={dark ? 'dark' : 'light'}
      data-workspace-template={template}
      lang={lang}
      aria-label={t.kitchen}
    >
      <header className="k2-toolbar">
        <h1>{t.kitchen}</h1>
        <div className="k2-tabs" role="group" aria-label={t.kitchen}>
          {t.tabs.map((label, index) => (
            <button
              type="button"
              key={label}
              aria-pressed={tab === index}
              onClick={() => {
                setTab(index);
                setHistory(false);
              }}
            >
              {label}{' '}
              <span>
                {index === 0
                  ? filtered.length
                  : filtered.filter(
                      (order) => stage(order.status) === index - 1,
                    ).length}
              </span>
            </button>
          ))}
        </div>
        <div className="k2-controls">
          <select
            value={selectedStation}
            onChange={(event) => setStation(event.currentTarget.value)}
            aria-label={t.station}
          >
            <option value="">{t.all}</option>
            {stations.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <DesignButton
            onClick={() => setLanguage(lang === 'en' ? 'hi' : 'en')}
          >
            {t.other}
          </DesignButton>
          <DesignButton aria-pressed={sound} onClick={() => void toggleSound()}>
            {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}{' '}
            {sound ? t.soundOn : t.soundOff}
          </DesignButton>
          <DesignButton
            aria-label={dark ? t.light : t.dark}
            title={dark ? t.light : t.dark}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun size={22} /> : <Moon size={22} />}
          </DesignButton>
          {document.fullscreenEnabled && (
            <DesignButton
              aria-label={fullscreen ? t.shrink : t.full}
              title={fullscreen ? t.shrink : t.full}
              onClick={() =>
                void (
                  fullscreen
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                ).catch(setError)
              }
            >
              {fullscreen ? <Minimize size={22} /> : <Maximize size={22} />}
            </DesignButton>
          )}
          <details className="k2-more">
            <summary aria-label={t.more} title={t.more}>
              <Ellipsis size={22} />
            </summary>
            <div className="k2-more-panel">
              <DesignButton
                aria-pressed={history}
                onClick={() => setHistory(!history)}
              >
                {t.history}
              </DesignButton>
              <details>
                <summary>{t.switch}</summary>
                <DesignButton onClick={changeLocation}>
                  Choose a location
                </DesignButton>
              </details>
              <DesignButton onClick={tools.recovery}>{t.recovery}</DesignButton>
              <Field
                label={t.volume}
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(event) =>
                  setVolume(Number(event.currentTarget.value))
                }
              />
              {automation && (
                <Suspense fallback={null}>
                  <Notifications token={token} scope={scope} />
                </Suspense>
              )}
            </div>
          </details>
          <DesignButton onClick={tools.signOut} disabled={tools.busy}>
            {t.exit}
          </DesignButton>
        </div>
      </header>
      {!online && (
        <p role="status" className="k2-warning">
          {t.offline}
        </p>
      )}
      {online && request.reconnected && (
        <p role="status" className="k2-warning">
          {t.reconnected}
        </p>
      )}
      {online && request.disconnected && (
        <div role="alert" className="k2-warning">
          {t.readError}{' '}
          <DesignButton onClick={request.reload}>{t.retry}</DesignButton>
        </div>
      )}
      {error != null && (
        <div className="k2-warning">
          {lang === 'en' ? (
            <ErrorNotice error={error} />
          ) : (
            <p role="alert">{t.error}</p>
          )}
        </div>
      )}
      {history ? (
        <div className="k2-history">
          <Suspense fallback={<Loading label={t.loading} />}>
            <OrderFeed
              token={token}
              scope={scope}
              role={role}
              kitchen
              initialHistory
            />
          </Suspense>
        </div>
      ) : (
        <div className="k2-body">
          <div
            className="k2-cards"
            data-lanes={
              streetMarket && tab === 0 && !request.pending && shown.length > 0
            }
          >
            {request.pending ? (
              <Loading label={t.loading} />
            ) : shown.length === 0 && request.error == null ? (
              <p className="k2-empty">{t.empty}</p>
            ) : streetMarket && tab === 0 ? (
              ([0, 1, 2] as const).map((lane) => {
                const tickets = shown.filter(
                  (order) => stage(order.status) === lane,
                );
                return (
                  <section
                    className="street-kitchen-lane"
                    key={lane}
                    aria-label={t.states[lane]}
                  >
                    <h2>
                      {t.states[lane]} <span>{tickets.length}</span>
                    </h2>
                    {tickets.length ? (
                      tickets.map(renderTicket)
                    ) : (
                      <p>{t.empty}</p>
                    )}
                  </section>
                );
              })
            ) : (
              shown.map(renderTicket)
            )}
          </div>
          <aside className="k2-make">
            <h2>{t.make}</h2>
            <p>{t.added}</p>
            {totals.size === 0 ? (
              <p>{t.nothing}</p>
            ) : (
              <ul>
                {[...totals]
                  .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
                  .map(([name, count]) => (
                    <li key={name}>
                      <DishThumb url={photos.get(name)} size={44} eager />
                      <span>{name}</span>
                      <strong>{count}</strong>
                    </li>
                  ))}
              </ul>
            )}
          </aside>
        </div>
      )}
      {(notice || message) && (
        <div className="k2-undo">
          <span role="status">
            {notice ? notice.table + ' ' + notice.text : message}
          </span>
          {notice && notice.operations.length > 0 && (
            <DesignButton
              onClick={() => undo(notice)}
              disabled={busy || !online || request.disconnected}
            >
              {t.undo}
            </DesignButton>
          )}
          <button
            type="button"
            aria-label={t.close}
            onClick={() => {
              setNotice(undefined);
              setMessage('');
            }}
          >
            ×
          </button>
        </div>
      )}
    </section>
  );
}

function AuthorizedBoard({
  token,
  scope,
  ...props
}: Omit<Parameters<typeof KitchenBoard>[0], 'role'>) {
  const request = useRead(
    (signal) => api('roomSummary', { token, params: scope, signal }),
    scope.branchId,
  );
  return request.data ? (
    <KitchenBoard
      token={token}
      scope={scope}
      role={request.data.role}
      {...props}
    />
  ) : (
    <Panel title="Open a kitchen location">
      <ReadStatus {...request} />
      {request.error != null && (
        <button type="button" onClick={props.changeLocation}>
          Choose another location
        </button>
      )}
      <div className="live-actions">
        <button type="button" onClick={props.tools.recovery}>
          Recovery options
        </button>
        <button type="button" onClick={props.tools.signOut}>
          Sign out
        </button>
      </div>
    </Panel>
  );
}
function UnavailableQueue({ token, scope }: { token: string; scope: Scope }) {
  const request = useRead(
    (signal) =>
      api('listTables', { token, params: scope, query: { limit: 1 }, signal }),
    scope.branchId,
  );
  const [light, setLight] = useState(false);
  return (
    <section className={'live-kitchen' + (light ? ' live-kitchen-light' : '')}>
      <header className="live-kitchen-header">
        <h2>Kitchen</h2>
        <button type="button" onClick={() => setLight(!light)}>
          {light ? 'Dark mode' : 'Light mode'}
        </button>
      </header>
      <ReadStatus {...request} />
      {request.data && (
        <>
          <p role="status">Branch connection verified</p>
          <h3>No live ticket feed</h3>
          <a href="?preview=1">Open labelled synthetic station preview</a>
        </>
      )}
    </section>
  );
}

function KitchenWorkspace({
  token,
  tools,
  ordering,
  automation,
  business,
  undoAvailable,
  workspaceDiscovery,
}: {
  token: string;
  tools: AccountTools;
  ordering: boolean;
  automation: boolean;
  business: boolean;
  undoAvailable: boolean;
  workspaceDiscovery: boolean;
}) {
  const legacyLink = initialWorkspace();
  const workspaces = useWorkspaces(
    token,
    'kitchen',
    workspaceDiscovery,
    legacyLink,
  );
  const { scope } = workspaces;
  return scope && ordering ? (
    <AuthorizedBoard
      key={scope.restaurantId + scope.branchId}
      token={token}
      tools={tools}
      scope={scope}
      automation={automation}
      business={business}
      undoAvailable={undoAvailable}
      changeLocation={workspaces.switchWorkspace}
    />
  ) : (
    <div className="live-form">
      <Panel title="Open a kitchen location">
        <WorkspaceChoices
          workspaces={workspaces}
          requestedLocation={legacyLink}
        />
        {workspaces.legacy && <ContextPicker onSelect={workspaces.select} />}
        <div className="live-actions">
          <button type="button" onClick={tools.recovery}>
            Recovery options
          </button>
          <button type="button" onClick={tools.signOut}>
            Sign out
          </button>
        </div>
      </Panel>
      {scope && !ordering && <UnavailableQueue token={token} scope={scope} />}
    </div>
  );
}

export default function KitchenApp({
  ordering,
  automation,
  business,
  undoAvailable,
  workspaceDiscovery,
}: {
  ordering: boolean;
  automation: boolean;
  business: boolean;
  undoAvailable: boolean;
  workspaceDiscovery: boolean;
}) {
  return (
    <Auth surface="kitchen" inlineTools>
      {(token, tools) => (
        <KitchenWorkspace
          token={token}
          tools={tools}
          ordering={ordering}
          automation={automation}
          business={business}
          undoAvailable={undoAvailable}
          workspaceDiscovery={workspaceDiscovery}
        />
      )}
    </Auth>
  );
}
