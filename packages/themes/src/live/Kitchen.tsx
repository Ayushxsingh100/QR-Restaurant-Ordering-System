import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ChefHat,
  CircleDot,
  Maximize,
  Minimize,
  Moon,
  Sun,
} from 'lucide-react';
import { api } from './api.ts';
import type { Scope } from './api.ts';
import { Auth } from './Auth.tsx';
import { ContextPicker, initialWorkspace } from './Restaurant.tsx';
import { BusinessStyle } from './BusinessDesign.tsx';
import {
  Check,
  Field,
  Loading,
  Panel,
  ReadStatus,
  TaskStatus,
  useRead,
  useTask,
} from './ui.tsx';

const OrderFeed = lazy(() => import('./OrderFeed.tsx'));
const Notifications = lazy(() => import('./Notifications.tsx'));

function Tickets({ token, scope }: { token: string; scope: Scope }) {
  const request = useRead(
    (signal) => api('roomSummary', { token, params: scope, signal }),
    scope.branchId,
  );
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(0.4);
  const [voice, setVoice] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const task = useTask();
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => undefined);
    },
    [],
  );
  function alert(count: number) {
    const context = audio.current;
    if (!muted && context?.state === 'running') {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 680;
      gain.gain.setValueAtTime(volume * 0.2, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.17);
    }
    if (voice && 'speechSynthesis' in window) {
      const announcement = new SpeechSynthesisUtterance(
        count === 1 ? 'New kitchen order' : count + ' new kitchen orders',
      );
      announcement.volume = volume;
      window.speechSynthesis.speak(announcement);
    }
  }
  return (
    <>
      <details className="queue-preferences">
        <summary>Sound & announcements</summary>
        <div className="live-actions">
          <button
            type="button"
            aria-pressed={!muted}
            onClick={() =>
              void task.run(async () => {
                if (!muted) {
                  setMuted(true);
                  return;
                }
                audio.current ??= new AudioContext();
                await audio.current.resume();
                setMuted(false);
              })
            }
          >
            {muted ? 'Enable sound alerts' : 'Mute sound alerts'}
          </button>
          <Field
            label="Alert volume"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => setVolume(Number(e.currentTarget.value))}
          />
          {'speechSynthesis' in window && (
            <Check
              label="Voice announcements"
              checked={voice}
              onChange={(e) => setVoice(e.currentTarget.checked)}
            />
          )}
        </div>
      </details>
      <ReadStatus {...request} />
      <TaskStatus task={task} />
      {request.data && (
        <Suspense fallback={<Loading label="Loading kitchen tickets" />}>
          <OrderFeed
            token={token}
            scope={scope}
            role={request.data.role}
            kitchen
            onIncoming={alert}
          />
        </Suspense>
      )}
    </>
  );
}

function LiveQueue({
  token,
  scope,
  ordering,
  business,
  automation,
}: {
  token: string;
  scope: Scope;
  ordering: boolean;
  business: boolean;
  automation: boolean;
}) {
  const request = useRead(
    (signal) =>
      api('listTables', { token, params: scope, query: { limit: 1 }, signal }),
    scope.restaurantId + scope.branchId,
  );
  const [online, setOnline] = useState(navigator.onLine);
  const [light, setLight] = useState<boolean>();
  const appearance = useRead(
    (signal) =>
      business
        ? api('appearanceSettings', { token, params: scope, signal })
        : Promise.resolve(undefined),
    scope.branchId + business,
  );
  const scheme = appearance.data?.appearance.scheme;
  const showLight =
    light ??
    (scheme === 'light' ||
      (scheme === 'system' &&
        !window.matchMedia('(prefers-color-scheme: dark)').matches));
  const [fullscreen, setFullscreen] = useState(
    Boolean(document.fullscreenElement),
  );
  const task = useTask();
  useEffect(() => {
    const connectivity = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) request.reload();
    };
    const size = () => setFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('online', connectivity);
    window.addEventListener('offline', connectivity);
    document.addEventListener('fullscreenchange', size);
    return () => {
      window.removeEventListener('online', connectivity);
      window.removeEventListener('offline', connectivity);
      document.removeEventListener('fullscreenchange', size);
    };
    // Retry uses a stable state setter.
  }, []);
  return (
    <BusinessStyle appearance={appearance.data?.appearance}>
      <section
        className={'live-kitchen' + (showLight ? ' live-kitchen-light' : '')}
        aria-label="Kitchen workspace"
      >
        <header className="live-kitchen-header">
          <div>
            <ChefHat size={25} aria-hidden="true" />
            <div>
              <h2>Kitchen queue</h2>
              <p
                className="kitchen-connection"
                data-connected={Boolean(online && request.data)}
                role="status"
              >
                <CircleDot size={13} aria-hidden="true" />
                {!online
                  ? 'Offline'
                  : request.pending
                    ? 'Connecting…'
                    : request.data
                      ? 'Branch connection verified'
                      : 'Connection unavailable'}
              </p>
            </div>
          </div>
          <div className="live-actions">
            <button
              aria-pressed={showLight}
              onClick={() => setLight(!showLight)}
            >
              {showLight ? (
                <Moon size={17} aria-hidden="true" />
              ) : (
                <Sun size={17} aria-hidden="true" />
              )}{' '}
              {showLight ? 'Dark mode' : 'Light mode'}
            </button>
            {automation && request.data && (
              <div className="kitchen-header-notifications">
                <Suspense fallback={null}>
                  <Notifications token={token} scope={scope} />
                </Suspense>
              </div>
            )}
            {document.fullscreenEnabled && (
              <button
                aria-pressed={fullscreen}
                onClick={() =>
                  void task.run(async () => {
                    if (document.fullscreenElement)
                      await document.exitFullscreen();
                    else await document.documentElement.requestFullscreen();
                  })
                }
              >
                {fullscreen ? (
                  <Minimize size={17} aria-hidden="true" />
                ) : (
                  <Maximize size={17} aria-hidden="true" />
                )}{' '}
                {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              </button>
            )}
          </div>
        </header>
        <ReadStatus {...request} />
        <TaskStatus task={task} />
        {request.data &&
          (ordering ? (
            <Tickets token={token} scope={scope} />
          ) : (
            <div className="live-kitchen-empty">
              <h3>No live ticket feed</h3>
              <p>
                Station assignments and ticket processing arrive in Phase 2.
              </p>
              <a className="live-button" href="?preview=1">
                Open labelled synthetic station preview
              </a>
            </div>
          ))}
      </section>
    </BusinessStyle>
  );
}

function KitchenWorkspace({
  token,
  ordering,
  business,
  automation,
}: {
  token: string;
  ordering: boolean;
  business: boolean;
  automation: boolean;
}) {
  const [scope, select] = useState<Scope | undefined>(initialWorkspace);
  return (
    <>
      <details className="live-panel kitchen-branch-picker" open={!scope}>
        <summary>
          {scope ? 'Switch location' : 'Open a kitchen location'}
        </summary>
        <ContextPicker onSelect={select} />
      </details>
      {scope ? (
        <LiveQueue
          key={scope.restaurantId + scope.branchId}
          token={token}
          scope={scope}
          ordering={ordering}
          business={business}
          automation={automation}
        />
      ) : (
        <Panel
          title="Kitchen display access"
          intro="Open the kitchen link from your restaurant, or enter the workspace references from your manager."
        />
      )}
    </>
  );
}

export default function KitchenApp({
  ordering,
  business,
  automation,
}: {
  ordering: boolean;
  business: boolean;
  automation: boolean;
}) {
  return (
    <Auth surface="kitchen">
      {(token) => (
        <KitchenWorkspace
          token={token}
          ordering={ordering}
          business={business}
          automation={automation}
        />
      )}
    </Auth>
  );
}
