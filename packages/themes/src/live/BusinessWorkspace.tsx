import OwnerToday from './OwnerToday.tsx';
import { useState } from 'react';
import { api, money } from './api.ts';
import type { Body, Output, Scope } from './api.ts';
import { DishThumb } from './thumb.tsx';
import {
  AppearanceFields,
  downloadText,
  readAppearance,
} from './BusinessDesign.tsx';
import { uploadImage } from './uploadImage.ts';
import {
  Check,
  Confirm,
  Field,
  form,
  Panel,
  ReadStatus,
  Select,
  TaskStatus,
  useRead,
  useTask,
  value,
} from './ui.tsx';

type Access = { token: string; scope: Scope };
type Report = Output<'businessAnalytics'>;
type Period = { from: string; to: string };
const localDate = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
function preset(days: number): Period {
  const end = new Date();
  const from = new Date(end);
  from.setDate(from.getDate() - days + 1);
  return { from: localDate(from), to: localDate(end) };
}
const minute = (seconds: number | null) =>
  seconds === null ? '—' : (seconds / 60).toFixed(1) + ' min';

export function ReportCards({ report }: { report: Report }) {
  return (
    <dl className="live-operation-summary">
      <div>
        <dt>Total orders</dt>
        <dd>{report.orders}</dd>
      </div>
      <div>
        <dt>Value of orders placed</dt>
        <dd>{money(report.orderedMinor, report.currency)}</dd>
      </div>
      <div>
        <dt>Average order value</dt>
        <dd>{money(report.averageOrderMinor, report.currency)}</dd>
      </div>
      <div>
        <dt>Completed orders</dt>
        <dd>{report.completed}</dd>
      </div>
      <div>
        <dt>Cancelled / rejected</dt>
        <dd>
          {report.cancelled} / {report.rejected}
        </dd>
      </div>
      <div>
        <dt>Average time to ready</dt>
        <dd>{minute(report.averagePrepSeconds)}</dd>
      </div>
    </dl>
  );
}
function Chart({
  title,
  items,
  columns = false,
}: {
  title: string;
  items: {
    label: string;
    amount: number;
    detail?: string;
    photo?: string | null | undefined;
  }[];
  columns?: boolean;
}) {
  const max = Math.max(1, ...items.map((item) => item.amount));
  return (
    <Panel title={title}>
      {!items.length ? (
        <p className="live-muted">No recorded activity in this period.</p>
      ) : (
        <ul className={columns ? 'business-columns' : 'business-chart'}>
          {items.map((item) => (
            <li key={item.label}>
              {item.photo !== undefined && (
                <DishThumb url={item.photo} size={44} />
              )}
              <span>{item.label}</span>
              <strong>{item.detail ?? item.amount}</strong>
              <i
                aria-hidden="true"
                style={{
                  [columns ? 'height' : 'width']:
                    (item.amount / max) * 100 + '%',
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
export function ReportDetails({ report }: { report: Report }) {
  return (
    <>
      <ReportCards report={report} />
      <p className="live-muted">
        Ordered value reflects operational orders, not payments.
      </p>
      <div className="business-chart-grid">
        <Chart
          title="Daily orders"
          columns
          items={report.days.slice(-31).map((day) => ({
            label: new Date(day.date + 'T12:00:00').toLocaleDateString(
              'en-IN',
              {
                day: 'numeric',
                month: 'short',
              },
            ),
            amount: day.orders,
          }))}
        />
        <Chart
          title="Peak ordering hours"
          columns
          items={report.hours.map((hour) => ({
            label: String(hour.hour).padStart(2, '0') + ':00',
            amount: hour.orders,
          }))}
        />
        <Chart
          title="Popular items"
          items={report.items.map((item) => ({
            label: item.label,
            amount: item.quantity,
            photo: item.imageUrl ?? null,
            detail:
              item.quantity +
              ' ordered · ' +
              money(item.orderedMinor, report.currency),
          }))}
        />
        <Panel title="Service and feedback">
          <dl className="live-facts">
            <div>
              <dt>Service requests</dt>
              <dd>{report.service.requests}</dd>
            </div>
            <div>
              <dt>Average acknowledgement</dt>
              <dd>{minute(report.service.averageResponseSeconds)}</dd>
            </div>
            <div>
              <dt>Customer rating</dt>
              <dd>
                {report.feedback.average == null
                  ? 'No ratings yet'
                  : report.feedback.average + '/5'}{' '}
                · {report.feedback.count} responses
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
      <details>
        <summary>More operational insights</summary>
        <div className="business-chart-grid">
          <Chart
            title="Category performance"
            items={report.categories.map((item) => ({
              label: item.label,
              amount: item.orderedMinor,
              detail: money(item.orderedMinor, report.currency),
            }))}
          />
          <Chart
            title="Table utilization"
            items={report.tables.map((item) => ({
              label: item.label,
              amount: item.occupiedMinutes,
              detail:
                item.sessions +
                ' sessions · ' +
                item.occupiedMinutes +
                ' min occupied',
            }))}
          />
          <Chart
            title="Kitchen station performance"
            items={report.stations.map((item) => ({
              label: item.label,
              amount: item.items,
              detail: item.items + ' items · ' + minute(item.averageSeconds),
            }))}
          />
        </div>
      </details>
    </>
  );
}

function Analytics({ token, scope, owner }: Access & { owner: boolean }) {
  const [period, setPeriod] = useState(preset(7));
  const [compare, setCompare] = useState(false);
  const request = useRead(
    (signal) =>
      api('businessAnalytics', { token, params: scope, query: period, signal }),
    scope.branchId + JSON.stringify(period),
  );
  const comparison = useRead(
    (signal) =>
      compare
        ? api('branchComparison', {
            token,
            params: scope,
            query: period,
            signal,
          })
        : Promise.resolve({ items: [] }),
    scope.branchId + compare + JSON.stringify(period),
  );
  const exportTask = useTask();
  return (
    <Panel title="Operational analytics">
      <div className="live-actions">
        {[
          [1, 'Today'],
          [7, 'Last 7 days'],
          [30, 'Last 30 days'],
        ].map(([days, label]) => (
          <button
            type="button"
            key={days}
            aria-pressed={
              period.from === preset(Number(days)).from &&
              period.to === preset(Number(days)).to
            }
            onClick={() => setPeriod(preset(Number(days)))}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        className="live-form"
        key={period.from + period.to}
        onSubmit={(e) => {
          const data = form(e);
          setPeriod({ from: value(data, 'from'), to: value(data, 'to') });
        }}
      >
        <div className="live-grid">
          <Field
            label="From date"
            type="date"
            name="from"
            required
            defaultValue={period.from}
          />
          <Field
            label="Through date"
            type="date"
            name="to"
            required
            defaultValue={period.to}
          />
        </div>
        <div className="live-actions">
          <button>Apply date range</button>
          <button
            type="button"
            disabled={exportTask.busy || !request.data}
            onClick={() =>
              void exportTask.run(async () => {
                const out = await api('operationalExport', {
                  token,
                  params: scope,
                  query: period,
                });
                downloadText(
                  'dineflow-orders.csv',
                  out.csv,
                  'text/csv;charset=utf-8',
                );
                if (out.truncated)
                  throw new Error(
                    'Export contains the newest 1,000 records. Narrow the date range for the rest.',
                  );
              }, 'CSV downloaded.')
            }
          >
            Export orders CSV
          </button>
          {owner && (
            <button
              type="button"
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              Compare authorized branches
            </button>
          )}
        </div>
      </form>
      <TaskStatus task={exportTask} />
      <ReadStatus {...request} />
      {request.data && <ReportDetails report={request.data} />}
      {compare && (
        <>
          <ReadStatus {...comparison} />
          {comparison.data && (
            <Chart
              title="Branch comparison"
              items={comparison.data.items.map((branch) => ({
                label: branch.name,
                amount: branch.orders,
                detail:
                  branch.orders +
                  ' orders · ' +
                  money(branch.orderedMinor, branch.currency),
              }))}
            />
          )}
        </>
      )}
    </Panel>
  );
}

function Feedback({ token, scope }: Access) {
  const [cursor, setCursor] = useState<string>();
  const [review, setReview] = useState<'all' | 'pending' | 'reviewed'>('all');
  const request = useRead(
    (signal) =>
      api('businessFeedback', {
        token,
        params: scope,
        query: { review, ...(cursor ? { cursor } : {}) },
        signal,
      }),
    scope.branchId + review + cursor,
  );
  const task = useTask();
  const recent = useRead(
    (signal) =>
      api('businessAnalytics', {
        token,
        params: scope,
        query: preset(30),
        signal,
      }),
    scope.branchId,
  );
  return (
    <Panel title="Customer feedback">
      {recent.data && (
        <p className="feedback-overview">
          <strong>{recent.data.feedback.average ?? '—'}</strong>
          <span>
            out of 5 · {recent.data.feedback.count} responses in the last 30
            days
          </span>
        </p>
      )}
      <Select
        label="Feedback filter"
        value={review}
        onChange={(e) => {
          setReview(e.currentTarget.value as typeof review);
          setCursor(undefined);
        }}
      >
        <option value="all">All feedback</option>
        <option value="pending">Needs review</option>
        <option value="reviewed">Reviewed</option>
      </Select>
      <ReadStatus {...request} />
      {request.data && !request.data.items.length && (
        <p className="df-empty">No feedback matches this view.</p>
      )}
      <ul className="feedback-list">
        {request.data?.items.map((entry) => (
          <li key={entry.id}>
            <header>
              <strong>{entry.table}</strong>
              <span role="img" aria-label={entry.rating + ' out of 5'}>
                {'★'.repeat(entry.rating) + '☆'.repeat(5 - entry.rating)}
              </span>
              <span
                className="df-status"
                data-state={entry.reviewed ? 'ready' : 'new'}
              >
                {entry.reviewed ? 'Reviewed' : 'New'}
              </span>
            </header>
            <p>{entry.comment || 'No comment provided.'}</p>
            <form
              className="live-form"
              onSubmit={(e) => {
                const data = form(e);
                void task.run(async () => {
                  await api('reviewFeedback', {
                    token,
                    params: { ...scope, feedbackId: entry.id },
                    body: {
                      note: value(data, 'note'),
                      reviewed: data.has('reviewed'),
                    },
                  });
                  request.reload();
                }, 'Feedback updated.');
              }}
            >
              <Field
                label="Internal review note"
                name="note"
                defaultValue={entry.note}
                maxLength={240}
              />
              <Check
                label="Reviewed"
                name="reviewed"
                defaultChecked={entry.reviewed}
              />
              <button disabled={task.busy}>Save review</button>
            </form>
          </li>
        ))}
      </ul>
      <div className="live-actions">
        {cursor && (
          <button onClick={() => setCursor(undefined)}>
            First feedback page
          </button>
        )}
        {request.data?.nextCursor && (
          <button
            onClick={() => setCursor(request.data?.nextCursor ?? undefined)}
          >
            Next feedback page
          </button>
        )}
      </div>
      <TaskStatus task={task} />
    </Panel>
  );
}

function BannerImage({
  token,
  scope,
  initial,
}: Access & { initial: string | null }) {
  const [image, setImage] = useState(initial ?? '');
  const [file, setFile] = useState<File>();
  const task = useTask();
  return (
    <div className="live-form">
      <input type="hidden" name="image" value={image} />
      <Field
        label="Choose banner image (up to 2 MiB)"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => setFile(event.currentTarget.files?.[0])}
      />
      <div className="live-actions">
        <button
          type="button"
          disabled={!file || task.busy}
          onClick={() => {
            if (file)
              void task.run(async () => {
                setImage((await uploadImage(file, token, scope)).id);
              }, 'Image uploaded. Save appearance to use it.');
          }}
        >
          Upload banner image
        </button>
        {image && (
          <button
            type="button"
            disabled={task.busy}
            onClick={() => setImage('')}
          >
            Remove banner image
          </button>
        )}
      </div>
      {image && <p className="live-muted">Banner image selected</p>}
      <TaskStatus task={task} />
    </div>
  );
}

export function Branding({
  token,
  scope,
  appearanceChanged,
}: Access & { appearanceChanged: () => void }) {
  const request = useRead(
    (signal) => api('restaurantBrand', { token, params: scope, signal }),
    scope.branchId,
  );
  const task = useTask();
  const data = request.data;
  return (
    <Panel
      title="Appearance"
      intro="Choose a built-in workspace design or customize the Classic theme."
    >
      <ReadStatus {...request} />
      {data && (
        <>
          <form
            className="live-form"
            onSubmit={(e) => {
              const fields = form(e);
              const appearance = readAppearance(fields);
              const branding: Body<'updateRestaurantBrand'>['branding'] = {
                welcome: {
                  en: value(fields, 'welcomeEn'),
                  hi: value(fields, 'welcomeHi'),
                },
                banner: {
                  en: value(fields, 'bannerEn'),
                  hi: value(fields, 'bannerHi'),
                },
                bannerMediaId: value(fields, 'image') || null,
                instagram: value(fields, 'instagram') || null,
                facebook: value(fields, 'facebook') || null,
                review: value(fields, 'review') || null,
                hidePlatform: fields.has('hide'),
                menuAccent: value(fields, 'menuAccent') || null,
                menuFont: value(fields, 'menuFont') as NonNullable<
                  Body<'updateRestaurantBrand'>['branding']
                >['menuFont'],
              };
              void task.run(async () => {
                await api('updateRestaurantBrand', {
                  token,
                  params: scope,
                  body: { appearance, ...(data.editable ? { branding } : {}) },
                });
                appearanceChanged();
                request.reload();
              }, 'Appearance saved.');
            }}
          >
            <AppearanceFields appearance={data.appearance} />
            {data.editable && (
              <fieldset>
                <legend>Customer branding</legend>
                <div className="live-grid">
                  <Field
                    label="Welcome message (English)"
                    name="welcomeEn"
                    maxLength={240}
                    defaultValue={data.branding.welcome.en}
                  />
                  <Field
                    label="Welcome message (Hindi)"
                    name="welcomeHi"
                    maxLength={240}
                    defaultValue={data.branding.welcome.hi}
                  />
                  <Field
                    label="Menu banner (English)"
                    name="bannerEn"
                    maxLength={240}
                    defaultValue={data.branding.banner.en}
                  />
                  <Field
                    label="Menu banner (Hindi)"
                    name="bannerHi"
                    maxLength={240}
                    defaultValue={data.branding.banner.hi}
                  />
                  <BannerImage
                    token={token}
                    scope={scope}
                    initial={data.branding.bannerMediaId}
                  />
                  <Field
                    label="Instagram URL"
                    name="instagram"
                    type="url"
                    defaultValue={data.branding.instagram ?? ''}
                  />
                  <Field
                    label="Facebook URL"
                    name="facebook"
                    type="url"
                    defaultValue={data.branding.facebook ?? ''}
                  />
                  <Field
                    label="Google review URL"
                    name="review"
                    type="url"
                    defaultValue={data.branding.review ?? ''}
                  />
                  <Field
                    label="Customer accent (optional hex color)"
                    name="menuAccent"
                    pattern="#[0-9a-fA-F]{6}"
                    defaultValue={data.branding.menuAccent ?? ''}
                  />
                  <Select
                    label="Customer brand font"
                    name="menuFont"
                    defaultValue={data.branding.menuFont}
                  >
                    <option value="theme">Theme font</option>
                    <option value="manrope">Manrope</option>
                    <option value="newsreader">Newsreader</option>
                    <option value="barlow">Barlow Condensed</option>
                    <option value="system">System</option>
                  </Select>
                </div>
                {data.hideAllowed && (
                  <Check
                    label="Hide platform branding on the customer menu"
                    name="hide"
                    defaultChecked={data.branding.hidePlatform}
                  />
                )}
              </fieldset>
            )}
            {!data.editable && (
              <p>Customer branding requires founder delegation.</p>
            )}
            <button className="live-primary" disabled={task.busy}>
              Save appearance
            </button>
          </form>
          {data.themes.length > 0 && (
            <form
              className="live-form"
              onSubmit={(e) => {
                const [themeId = '', version = ''] = value(
                  form(e),
                  'theme',
                ).split('@');
                void task.run(async () => {
                  await api('selectRestaurantTheme', {
                    token,
                    params: scope,
                    body: { themeId, version, revision: data.revision },
                  });
                  request.reload();
                }, 'Theme assignment saved.');
              }}
            >
              <Select
                label="Permitted published theme"
                name="theme"
                defaultValue={
                  data.assignment
                    ? data.assignment.themeId + '@' + data.assignment.version
                    : ''
                }
                required
              >
                <option value="">Choose a theme</option>
                {data.themes.map((theme) => (
                  <option
                    value={theme.themeId + '@' + theme.version}
                    key={theme.themeId + '@' + theme.version}
                  >
                    {theme.name} v{theme.version}
                  </option>
                ))}
              </Select>
              <button disabled={task.busy}>Assign restaurant theme</button>
            </form>
          )}
        </>
      )}
      <TaskStatus task={task} />
    </Panel>
  );
}

function Support({ token, scope }: Access) {
  const request = useRead(
    (signal) => api('supportGrants', { token, params: scope, signal }),
    scope.branchId,
  );
  const task = useTask();
  return (
    <Panel
      title="Authorize founder support"
      intro="Grant temporary access to this branch’s operational report. Each access is recorded."
    >
      <form
        className="live-form"
        onSubmit={(e) => {
          const data = form(e);
          void task.run(async () => {
            await api('grantSupport', {
              token,
              params: scope,
              body: {
                reason: value(data, 'reason'),
                minutes: Number(value(data, 'minutes')),
              },
            });
            request.reload();
          }, 'Support access granted.');
        }}
      >
        <Field
          label="Support reason"
          name="reason"
          required
          minLength={4}
          maxLength={240}
        />
        <Field
          label="Access duration (minutes)"
          name="minutes"
          type="number"
          min={5}
          max={120}
          defaultValue={30}
          required
        />
        <button className="live-primary" disabled={task.busy}>
          Authorize support
        </button>
      </form>
      <ReadStatus {...request} />
      <TaskStatus task={task} />
      {request.data && (
        <p className="live-notice">
          {request.data.items.some(
            (grant) =>
              !grant.revokedAt && new Date(grant.expiresAt) > new Date(),
          )
            ? 'Founder support access is active.'
            : 'No support access is active.'}
        </p>
      )}
      <ul className="live-list">
        {request.data?.items.map((grant) => (
          <li key={grant.id}>
            <strong>{grant.reason}</strong>
            <span>
              {grant.revokedAt
                ? 'Revoked'
                : new Date(grant.expiresAt).toLocaleString()}
            </span>
            {!grant.revokedAt && new Date(grant.expiresAt) > new Date() && (
              <Confirm
                text="Revoke access"
                action={() =>
                  void task.run(async () => {
                    await api('revokeSupport', {
                      token,
                      params: { ...scope, grantId: grant.id },
                    });
                    request.reload();
                  }, 'Access revoked.')
                }
              />
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function BusinessWorkspace({
  token,
  scope,
  owner,
  openOperations,
  initialTab = 'overview',
}: Access & {
  owner: boolean;
  openOperations: (page?: 'orders' | 'service', table?: string) => void;
  initialTab?: 'overview' | 'support';
}) {
  const [tab, setTab] = useState<string>(initialTab);
  const tabs = [
    'overview',
    'analytics',
    'feedback',
    ...(owner ? ['support'] : []),
  ];
  const navigation = (
    <nav className="live-nav" aria-label="Business management">
      {tabs.map((label) => (
        <button
          type="button"
          key={label}
          aria-current={label === tab ? 'page' : undefined}
          onClick={() => setTab(label)}
        >
          {label[0]?.toUpperCase() + label.slice(1)}
        </button>
      ))}
    </nav>
  );
  return (
    <div className="business-stack">
      {navigation}
      {tab === 'overview' && (
        <OwnerToday
          token={token}
          scope={scope}
          openOperations={openOperations}
        />
      )}
      {tab === 'analytics' && (
        <Analytics token={token} scope={scope} owner={owner} />
      )}
      {tab === 'feedback' && <Feedback token={token} scope={scope} />}
      {tab === 'support' && <Support token={token} scope={scope} />}
    </div>
  );
}
