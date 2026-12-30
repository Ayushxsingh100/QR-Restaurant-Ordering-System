import { useEffect, useId, useRef, useState } from 'react';
import type {
  FormEvent,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from 'react';
import { ApiError } from './api.ts';
import {
  ArrowDownUp,
  BookOpen,
  Building2,
  ChartNoAxesCombined,
  CirclePlus,
  ClipboardList,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Search,
  Settings2,
  UsersRound,
  Utensils,
  Workflow,
  X,
} from 'lucide-react';
export function Mark() {
  return (
    <img
      src="/dineflow/logo/dineflow-mark-light.svg"
      alt=""
      width={32}
      height={32}
    />
  );
}

export const headings = {
  customer: 'DineFlow QR',
  'restaurant-admin': 'Restaurant administration',
  kitchen: 'Kitchen display',
  founder: 'Founder administration',
};
export type AppSurface = keyof typeof headings;

const navigationIcons = {
  business: ChartNoAxesCombined,
  operations: ClipboardList,
  tables: Utensils,
  menu: BookOpen,
  staff: UsersRound,
  branches: Building2,
  profile: Settings2,
  appearance: Palette,
  automation: Workflow,
  directory: Building2,
  onboard: CirclePlus,
  policy: Settings2,
  themes: Palette,
  visual: LayoutDashboard,
  health: Workflow,
};

export function Workbench<T extends string>({
  label,
  groups,
  active,
  select,
  tools,
  children,
  context,
  actions,
  account,
}: {
  label: string;
  groups: { label: string; entries: { id: T; label: string }[] }[];
  active: T | undefined;
  select: (id: T) => void;
  tools?: ReactNode;
  children: ReactNode;
  context?: string | undefined;
  actions?: ReactNode;
  account?: ReactNode;
}) {
  const [compact, setCompact] = useState(false);
  const [mobile, setMobile] = useState(false);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const entries = groups.flatMap((group) => group.entries);
  const current = entries.find(({ id }) => id === active);
  const matches = entries.filter((entry) =>
    entry.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  useEffect(() => {
    if (mobile) {
      const activeButton = navigation.current?.querySelector<HTMLButtonElement>(
        'button[aria-current="page"]',
      );
      (
        activeButton ??
        navigation.current?.querySelector<HTMLButtonElement>(
          'button.workbench-find',
        )
      )?.focus();
    }
  }, [mobile]);
  function closeNavigation() {
    setMobile(false);
    mobileToggle.current?.focus();
  }
  function navigate(id: T) {
    select(id);
    if (mobile) closeNavigation();
    dialog.current?.close();
  }
  function openSearch() {
    setQuery('');
    dialog.current?.showModal();
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  return (
    <div
      className="workbench design-v2 v2-workbench"
      data-compact={compact}
      data-menu-open={mobile}
    >
      <button
        type="button"
        className="workbench-scrim"
        onClick={closeNavigation}
        aria-label="Close navigation"
      />
      <nav
        ref={navigation}
        className="workbench-nav"
        onKeyDown={(event) => {
          if (mobile && event.key === 'Escape') closeNavigation();
        }}
        id="management-navigation"
        aria-label={label}
      >
        <div className="workbench-identity">
          <span className="workbench-avatar" aria-hidden="true">
            {(context || label).slice(0, 1)}
          </span>
          <div>
            <strong>
              {context ||
                (label.startsWith('Founder') ? 'DineFlow' : 'Restaurant')}
            </strong>
            <small>
              {label.startsWith('Founder') ? 'Founder' : 'Restaurant'}
            </small>
          </div>
        </div>
        <button
          className="workbench-find"
          type="button"
          title="Find a page"
          onClick={openSearch}
        >
          <Search size={16} aria-hidden="true" />
          <span>Find a page</span>
          <kbd>Ctrl K</kbd>
        </button>
        {groups
          .filter(({ entries }) => entries.length)
          .map(({ label, entries }) => (
            <div className="workbench-group" key={label}>
              <p>{label}</p>
              {entries.map(({ id, label }) => {
                const Icon =
                  navigationIcons[id as keyof typeof navigationIcons] ??
                  ArrowDownUp;
                return (
                  <button
                    type="button"
                    key={id}
                    title={label}
                    aria-label={label}
                    aria-current={active === id ? 'page' : undefined}
                    onClick={() => navigate(id)}
                  >
                    <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        {(tools || account) && (
          <div className="workbench-tools">
            {tools}
            {account}
          </div>
        )}
      </nav>
      <div className="workbench-heading">
        <div>
          <button
            type="button"
            className="workbench-collapse"
            aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCompact(!compact)}
          >
            {compact ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
          <button
            type="button"
            ref={mobileToggle}
            className="workbench-mobile-toggle"
            aria-label={mobile ? 'Close navigation menu' : 'Open navigation'}
            aria-expanded={mobile}
            aria-controls="management-navigation"
            onClick={() => setMobile(!mobile)}
          >
            <Menu size={20} />
          </button>
          <span>{current?.label ?? label}</span>
        </div>
        <div className="workbench-header-actions">
          {actions}
          <button
            type="button"
            aria-label="Find a page"
            className="workbench-header-search"
            onClick={openSearch}
          >
            <Search size={19} />
          </button>
        </div>
      </div>
      <div className="workbench-content">{children}</div>
      <dialog
        ref={dialog}
        className="product-dialog workbench-search"
        aria-labelledby="workspace-search-title"
      >
        <header>
          <h2 id="workspace-search-title">Find a page</h2>
          <button
            type="button"
            aria-label="Close search"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <Field
          label="Search navigation"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <ul>
          {matches.map(({ id, label }) => (
            <li key={id}>
              <button type="button" onClick={() => navigate(id)}>
                {label}
              </button>
            </li>
          ))}
        </ul>
        {!matches.length && <p>No pages match your search.</p>}
      </dialog>
    </div>
  );
}

export function Workspace({
  surface,
  children,
  utilities,
  signIn = false,
}: {
  surface: AppSurface;
  children: ReactNode;
  utilities?: ReactNode;
  signIn?: boolean;
}) {
  return (
    <div
      className="df-live"
      data-surface={surface}
      data-sign-in={signIn || undefined}
    >
      <a className="skip-preview" href="#workspace">
        Skip to content
      </a>
      <header className="live-header">
        <div className="live-brand">
          <Mark />
          <div>
            {surface !== 'customer' && <span>DineFlow QR</span>}
            <h1>{headings[surface]}</h1>
          </div>
        </div>
        {utilities}
      </header>
      <main id="workspace" tabIndex={-1} className="live-main">
        {children}
      </main>
    </div>
  );
}

export function Panel({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <section className="live-panel">
      <h2>{title}</h2>
      {intro && <p className="live-muted">{intro}</p>}
      {children}
    </section>
  );
}

/** Modal detail view. Escape and the close button both call `close`. */
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  function dismiss() {
    dialog.current?.close();
    close();
  }
  return (
    <dialog
      ref={dialog}
      className="product-dialog detail-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        dismiss();
      }}
    >
      <header>
        <h2 id={heading}>{title}</h2>
        <button type="button" aria-label={'Close ' + title} onClick={dismiss}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function Field({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="live-field">
      {label}
      <input {...props} />
    </label>
  );
}

export function Select({
  label,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return (
    <label className="live-field">
      <span id={id}>{label}</span>
      <select aria-labelledby={id} {...props}>
        {children}
      </select>
    </label>
  );
}

export function Check({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="live-check">
      <input {...props} type="checkbox" />
      {label}
    </label>
  );
}

export function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  const message =
    error instanceof ApiError
      ? error.message
      : 'Something went wrong. Try again.';
  return (
    <div className="live-notice live-error" role="alert">
      {message}
      {error instanceof ApiError && error.requestId && (
        <small>Reference {error.requestId}</small>
      )}
    </div>
  );
}

export function Loading({ label = 'Loading workspace' }: { label?: string }) {
  return (
    <div className="live-loading" role="status">
      <span>{label}…</span>
      <i />
      <i />
      <i />
    </div>
  );
}

export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  async function run(task: () => Promise<void>, success = '') {
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await task();
      setNotice(success);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, notice, run };
}

export function TaskStatus({ task }: { task: ReturnType<typeof useTask> }) {
  return (
    <>
      <ErrorNotice error={task.error} />
      {task.busy && <p role="status">Working…</p>}
      {task.notice && (
        <p className="live-notice" role="status">
          {task.notice}
        </p>
      )}
    </>
  );
}

export function useRead<T>(
  read: (signal: AbortSignal) => Promise<T>,
  identity: string,
) {
  const [epoch, setEpoch] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data?: T;
    error?: unknown;
  }>({ key: '' });
  const key = identity + ':' + epoch;
  useEffect(() => {
    const abort = new AbortController();
    void read(abort.signal).then(
      (data) => {
        if (!abort.signal.aborted) setState({ key, data });
      },
      (error) => {
        if (!abort.signal.aborted) setState({ key, error });
      },
    );
    return () => abort.abort();
    // Identity includes the scope and query fields that affect the request.
  }, [key]);
  const current = state.key === key ? state : undefined;
  return {
    data: current?.data,
    error: current?.error,
    pending: !current,
    reload: () => setEpoch((value) => value + 1),
  };
}

export function ReadStatus({
  pending,
  error,
  reload,
}: {
  pending: boolean;
  error: unknown;
  reload: () => void;
}) {
  return (
    <>
      {pending && <Loading />}
      <ErrorNotice error={error} />
      {Boolean(error) && (
        <button type="button" onClick={reload}>
          Retry
        </button>
      )}
    </>
  );
}

export const value = (data: FormData, key: string) =>
  String(data.get(key) ?? '');

export function form(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}

export function Confirm({
  text,
  action,
  disabled,
}: {
  text: string;
  action: () => void;
  disabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        {text}
      </button>
      <dialog ref={dialog} className="product-dialog" aria-labelledby={title}>
        <header>
          <h2 id={title}>{text}?</h2>
        </header>
        <div className="live-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="live-primary"
            disabled={disabled}
            onClick={() => {
              dialog.current?.close();
              action();
            }}
          >
            Confirm
          </button>
        </div>
      </dialog>
    </>
  );
}
