import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  Armchair,
  Bell,
  ChefHat,
  Clock3,
  LayoutDashboard,
  Moon,
  Palette,
  ReceiptText,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ThemeViewProps } from '@dineflow/theme-engine';
import {
  Badge,
  Mark,
  Metric,
  PreviewButton,
  PreviewLabel,
} from './primitives.tsx';
import { ThemeStudio } from './studio.tsx';

type SectionLink = { href: string; label: string; Icon: LucideIcon };

function Workspace({
  heading,
  venue,
  links,
  children,
}: {
  heading: string;
  venue: string;
  links: readonly SectionLink[];
  children: ReactNode;
}) {
  return (
    <div className="df-preview staff-layout">
      <a className="skip-preview" href="#staff-workspace">
        Skip to workspace
      </a>
      <aside className="staff-sidebar">
        <div className="preview-title">
          <Mark />
          <div>
            <strong>DineFlow QR</strong>
            <p>{venue}</p>
          </div>
        </div>
        <nav aria-label={`${heading} sections`}>
          {links.map(({ href, label, Icon }) => (
            <a key={href} href={href}>
              <Icon size={17} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>
      </aside>
      <main id="staff-workspace" className="staff-workspace" tabIndex={-1}>
        <header className="staff-topbar">
          <span>{venue}</span>
          <PreviewLabel />
        </header>
        <div className="staff-content">
          <div className="staff-heading">
            <h1>{heading}</h1>
            <p>
              {heading === 'Restaurant administration'
                ? 'Eleven & Olive · Dehradun branch'
                : 'DineFlow QR · Themes and release governance'}
            </p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

const restaurantLinks = [
  {
    href: '#service-overview',
    label: 'Service overview',
    Icon: LayoutDashboard,
  },
  { href: '#service-queue', label: 'Service requests', Icon: Bell },
  { href: '#recent-orders', label: 'Recent orders', Icon: ReceiptText },
  { href: '#floor-plan', label: 'Tables and floor plan', Icon: Armchair },
] satisfies readonly SectionLink[];

const orderRows = [
  {
    id: '#108',
    table: 'Table 08',
    items: '3 items',
    state: 'Preparing',
    tone: 'warning',
  },
  {
    id: '#107',
    table: 'Table 03',
    items: '2 items',
    state: 'Ready to serve',
    tone: 'success',
  },
  {
    id: '#106',
    table: 'Table 12',
    items: '5 items',
    state: 'Accepted',
    tone: 'info',
  },
] as const;

export function RestaurantFoundation({ heading }: { heading: string }) {
  return (
    <Workspace heading={heading} venue="Eleven & Olive" links={restaurantLinks}>
      <section id="service-overview" aria-labelledby="overview-title">
        <div className="section-heading">
          <h2 id="overview-title">Service overview</h2>
          <span>Dinner service</span>
        </div>
        <dl className="metric-grid">
          <Metric
            name="Orders received"
            value="126"
            note="Operational orders"
          />
          <Metric
            name="Tables occupied"
            value="8 of 12"
            note="Current service"
          />
          <Metric
            name="Median prep time"
            value="11m 24s"
            note="Ticket to ready"
          />
          <Metric
            name="Estimated order value"
            value="₹24,680"
            note="Operational estimate"
          />
        </dl>
      </section>
      <div className="restaurant-overview-grid">
        <section className="work-panel" aria-labelledby="order-volume-title">
          <header className="panel-heading">
            <div>
              <h2 id="order-volume-title">Orders by hour</h2>
              <p>Operational order count</p>
            </div>
          </header>
          <ol className="order-chart" aria-label="Dinner orders by hour">
            {[10, 18, 27, 35, 30, 21, 12].map((count, index) => (
              <li key={index}>
                <div className="order-chart-track">
                  <span
                    style={{ height: `${(count / 40) * 100}%` }}
                    aria-hidden="true"
                  />
                </div>
                <span className="sr-only">{count} orders at </span>
                <small>{index + 4} pm</small>
              </li>
            ))}
          </ol>
        </section>
        <section
          id="service-queue"
          className="work-panel"
          aria-labelledby="service-queue-title"
        >
          <header className="panel-heading">
            <div>
              <h2 id="service-queue-title">Service queue</h2>
              <p>Current branch</p>
            </div>
            <Badge tone="warning">2 open</Badge>
          </header>
          <ul className="service-queue">
            <li>
              <span className="queue-icon">
                <Clock3 size={17} aria-hidden="true" />
              </span>
              <div>
                <strong>Water requested</strong>
                <small>Table 08 · 2 min ago</small>
              </div>
            </li>
            <li>
              <span className="queue-icon">
                <ReceiptText size={17} aria-hidden="true" />
              </span>
              <div>
                <strong>Bill requested</strong>
                <small>Table 05 · 4 min ago</small>
              </div>
            </li>
          </ul>
        </section>
      </div>
      <section
        id="recent-orders"
        className="work-panel recent-orders"
        aria-labelledby="recent-title"
      >
        <header className="panel-heading">
          <div>
            <h2 id="recent-title">Recent orders</h2>
            <p>Sample orders from the dinner service</p>
          </div>
        </header>
        <div className="table-viewport">
          <table aria-label="Recent sample orders">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Table</th>
                <th scope="col">Items</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {orderRows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.id}</th>
                  <td>{row.table}</td>
                  <td>{row.items}</td>
                  <td>
                    <Badge tone={row.tone}>{row.state}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section
        id="floor-plan"
        className="work-panel"
        aria-labelledby="floor-title"
      >
        <header className="panel-heading">
          <div>
            <h2 id="floor-title">Main floor</h2>
            <p>Sample table positions and availability</p>
          </div>
        </header>
        <ul className="floor-list">
          {[
            ['01', 'Available', '2 seats'],
            ['03', 'Occupied', '4 seats'],
            ['05', 'Bill requested', '4 seats'],
            ['08', 'Occupied', '4 seats'],
            ['09', 'Cleaning', '2 seats'],
            ['12', 'Available', '6 seats'],
          ].map(([table, state, seats]) => (
            <li key={table}>
              <strong>Table {table}</strong>
              <span>{state}</span>
              <small>{seats}</small>
            </li>
          ))}
        </ul>
      </section>
    </Workspace>
  );
}

interface PreviewTicket {
  readonly id: number;
  readonly table: string;
  readonly station: string;
  readonly elapsed: string;
  readonly queue: 'Active' | 'Ready' | 'History';
  readonly overdue?: boolean;
  readonly items: readonly {
    name: string;
    quantity: number;
    instructions: string;
    status: 'Queued' | 'Preparing' | 'Ready' | 'Served';
  }[];
}

const tickets: readonly PreviewTicket[] = [
  {
    id: 108,
    table: '08',
    station: 'Tandoor',
    elapsed: '12:40',
    queue: 'Active',
    overdue: true,
    items: [
      {
        name: 'Tandoori Paneer',
        quantity: 2,
        instructions: 'Large · mint chutney on the side',
        status: 'Preparing',
      },
      {
        name: 'Crisp Aubergine Chaat',
        quantity: 1,
        instructions: 'No yoghurt',
        status: 'Ready',
      },
    ],
  },
  {
    id: 109,
    table: '12',
    station: 'Curry',
    elapsed: '7:00',
    queue: 'Active',
    items: [
      {
        name: 'Black Dal Makhani',
        quantity: 1,
        instructions: 'Regular',
        status: 'Preparing',
      },
      {
        name: 'Saffron Vegetable Biryani',
        quantity: 2,
        instructions: 'Large · extra accompaniment',
        status: 'Queued',
      },
    ],
  },
  {
    id: 110,
    table: '04',
    station: 'Bar',
    elapsed: '3:05',
    queue: 'Active',
    items: [
      {
        name: 'Cucumber Lime Cooler',
        quantity: 3,
        instructions: 'One without ice',
        status: 'Queued',
      },
    ],
  },
  {
    id: 107,
    table: '03',
    station: 'Tandoor',
    elapsed: '9:35',
    queue: 'Ready',
    items: [
      {
        name: 'Tandoori Paneer',
        quantity: 1,
        instructions: 'Regular',
        status: 'Ready',
      },
    ],
  },
  {
    id: 106,
    table: '11',
    station: 'Curry',
    elapsed: '8:30',
    queue: 'History',
    items: [
      {
        name: 'Black Dal Makhani',
        quantity: 1,
        instructions: 'Regular',
        status: 'Served',
      },
    ],
  },
];

const queues = [
  { label: 'Active tickets', value: 'Active' },
  { label: 'Ready to serve', value: 'Ready' },
  { label: 'History', value: 'History' },
] as const;

function KitchenTicket({ ticket }: { ticket: PreviewTicket }) {
  const ready = ticket.items.filter(
    ({ status }) => status === 'Ready' || status === 'Served',
  ).length;
  const state =
    ticket.queue === 'History'
      ? 'Served'
      : ticket.queue === 'Ready'
        ? 'Ready to serve'
        : ready
          ? 'Partially ready'
          : 'In queue';
  return (
    <article
      className={`kitchen-ticket${ticket.overdue ? ' ticket-overdue' : ''}`}
      aria-labelledby={`sample-ticket-${ticket.id}`}
    >
      <header>
        <div>
          <p>
            Order #{ticket.id} · {ticket.station}
          </p>
          <h3 id={`sample-ticket-${ticket.id}`}>Table {ticket.table}</h3>
        </div>
        <span
          className="ticket-time"
          aria-label={`Sample ticket age ${ticket.elapsed}`}
        >
          <Clock3 size={19} aria-hidden="true" />
          {ticket.elapsed}
        </span>
      </header>
      <div className="ticket-status">
        <div>
          <Badge tone={ready ? 'success' : 'info'}>{state}</Badge>
          {ticket.overdue && <Badge tone="danger">Overdue</Badge>}
        </div>
        <span>
          {ready}/{ticket.items.length} ready
        </span>
      </div>
      <ul>
        {ticket.items.map((item) => (
          <li key={item.name}>
            <strong className="ticket-quantity">{item.quantity}×</strong>
            <div>
              <strong>{item.name}</strong>
              <p>{item.instructions}</p>
            </div>
            <Badge
              tone={
                item.status === 'Ready' || item.status === 'Served'
                  ? 'success'
                  : item.status === 'Preparing'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {item.status}
            </Badge>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function KitchenFoundation({ heading }: { heading: string }) {
  const [light, setLight] = useState(false);
  const [station, setStation] = useState('All stations');
  const [queue, setQueue] = useState<PreviewTicket['queue']>('Active');
  const scoped = tickets.filter(
    (ticket) => station === 'All stations' || ticket.station === station,
  );
  const visible = scoped.filter((ticket) => ticket.queue === queue);
  return (
    <main
      className={`df-preview kitchen-space${light ? ' kitchen-light' : ''}`}
      aria-labelledby="kitchen-title"
    >
      <a className="skip-preview" href="#kitchen-queue">
        Skip to tickets
      </a>
      <header className="kitchen-topbar">
        <div className="preview-title">
          <span className="surface-mark">
            <ChefHat size={21} aria-hidden="true" />
          </span>
          <div>
            <h1 id="kitchen-title">{heading}</h1>
            <p>Eleven &amp; Olive · Dinner service</p>
          </div>
        </div>
        <div className="kitchen-controls">
          <PreviewLabel />
          <PreviewButton aria-pressed={light} onClick={() => setLight(!light)}>
            {light ? (
              <Moon size={19} aria-hidden="true" />
            ) : (
              <Sun size={19} aria-hidden="true" />
            )}
            <span>Light mode</span>
          </PreviewButton>
        </div>
      </header>
      <div className="kitchen-content">
        <div className="section-heading kitchen-heading">
          <div>
            <h2>Dinner service</h2>
            <p>Station workload and preparation status</p>
          </div>
          <label className="preview-select">
            Station
            <select
              value={station}
              onChange={(event) => setStation(event.currentTarget.value)}
            >
              {['All stations', 'Tandoor', 'Curry', 'Bar'].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="kitchen-workload">
          <Activity size={19} aria-hidden="true" />{' '}
          <span>
            <strong>
              {scoped.filter((ticket) => ticket.queue === 'Active').length}
            </strong>{' '}
            active
          </span>
          <span>
            <strong>{scoped.filter((ticket) => ticket.overdue).length}</strong>{' '}
            overdue
          </span>
          <span>
            <strong>
              {scoped.filter((ticket) => ticket.queue === 'Ready').length}
            </strong>{' '}
            ready to serve
          </span>
        </p>
        <div className="kitchen-queues" role="group" aria-label="Ticket queues">
          {queues.map(({ label, value }) => (
            <PreviewButton
              key={value}
              aria-pressed={queue === value}
              onClick={() => setQueue(value)}
            >
              {label}
            </PreviewButton>
          ))}
        </div>
        <section
          id="kitchen-queue"
          aria-label="Sample kitchen tickets"
          tabIndex={-1}
        >
          <p className="sr-only" role="status">
            {visible.length} sample tickets
          </p>
          {visible.length ? (
            <div className="kitchen-ticket-grid">
              {visible.map((ticket) => (
                <KitchenTicket key={ticket.id} ticket={ticket} />
              ))}
            </div>
          ) : (
            <div className="preview-empty">
              <h3>No sample tickets in this view</h3>
              <p>Choose another station or queue.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

const founderLinks = [
  { href: '#theme-studio', label: 'Theme Studio', Icon: Palette },
  { href: '#studio-workflows', label: 'Release workflows', Icon: ShieldCheck },
] satisfies readonly SectionLink[];

export function OperationsFoundation({ surface, heading }: ThemeViewProps) {
  switch (surface) {
    case 'restaurant-admin':
      return <RestaurantFoundation heading={heading} />;
    case 'kitchen':
      return <KitchenFoundation heading={heading} />;
    case 'founder':
      return (
        <Workspace
          heading={heading}
          venue="Founder Console"
          links={founderLinks}
        >
          <ThemeStudio />
        </Workspace>
      );
    case 'customer':
      return (
        <main>
          <h1>{heading}</h1>
        </main>
      );
  }
}
