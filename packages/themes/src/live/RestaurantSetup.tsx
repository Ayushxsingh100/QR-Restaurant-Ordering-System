import { api } from './api.ts';
import type { Output, Scope } from './api.ts';
import { brandPhoto, sampleTablePhotoAlt } from '../brand-photography.ts';
import { ReadStatus, useRead } from './ui.tsx';
import './public-auth.css';

export const setupSteps = [
  {
    id: 'profile',
    label: 'Restaurant information',
    description:
      'Check the restaurant name, contact details and opening hours.',
  },
  {
    id: 'branding',
    label: 'Branding',
    description: 'Set your display name and upload your restaurant logo.',
  },
  {
    id: 'menu',
    label: 'Menu and dishes',
    description:
      'Add categories, dishes, prices and photos using the menu editor.',
  },
  {
    id: 'tables',
    label: 'Tables and QR codes',
    description:
      'Add tables and issue a permanent QR code for each table you want to serve.',
  },
  {
    id: 'staff',
    label: 'Staff',
    description: 'Invite the team members who need access to this location.',
  },
  {
    id: 'ready',
    label: 'Readiness',
    description: 'Review the saved setup for this location.',
  },
] as const;

export type SetupStep = (typeof setupSteps)[number]['id'];

export function SetupNavigation({
  current,
  choose,
  close,
}: {
  current: SetupStep;
  choose: (step: SetupStep) => void;
  close: () => void;
}) {
  const step = setupSteps.find((option) => option.id === current);
  return (
    <section className="brand-setup" aria-labelledby="setup-title">
      <h2 id="setup-title">Set up your restaurant</h2>
      <nav aria-label="Restaurant setup">
        <ol>
          {setupSteps.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => choose(option.id)}
                aria-current={current === option.id ? 'step' : undefined}
              >
                {option.label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <p>{step?.description}</p>
      <button type="button" onClick={close}>
        Back to workspace
      </button>
    </section>
  );
}

export function SetupReadiness({
  token,
  scope,
}: {
  token: string;
  scope: Scope;
}) {
  const request = useRead(async (signal) => {
    const restaurant = await api('getRestaurant', {
      token,
      params: scope,
      branchId: scope.branchId,
      signal,
    });
    const menu = await api('listMenu', { token, params: scope, signal });
    let teamJoined: boolean;
    let staffCursor: string | null = null;
    do {
      const staff: Output<'listStaff'> = await api('listStaff', {
        token,
        params: scope,
        query: { limit: 50, ...(staffCursor ? { cursor: staffCursor } : {}) },
        signal,
      });
      teamJoined = staff.items.some(
        (member) => member.active && member.role !== 'owner',
      );
      staffCursor = staff.nextCursor;
    } while (staffCursor && !teamJoined);
    let hasTable: boolean;
    let cursor: string | null = null;
    do {
      const tables: Output<'listTables'> = await api('listTables', {
        token,
        params: scope,
        query: { limit: 50, ...(cursor ? { cursor } : {}) },
        signal,
      });
      hasTable = tables.items.some((table) => table.active && table.available);
      cursor = tables.nextCursor;
    } while (cursor && !hasTable);
    return {
      restaurant,
      menuSaved: menu.items.length > 0,
      hasTable,
      teamJoined,
    };
  }, scope.branchId);
  return (
    <section
      className="brand-setup"
      data-result={request.data ? '' : undefined}
    >
      <div className="brand-setup-details">
        <h2>Saved setup</h2>
        <ReadStatus {...request} />
        {request.data && (
          <ul>
            <li>Restaurant profile: {request.data.restaurant.name}</li>
            <li>
              Display name:{' '}
              {request.data.restaurant.branding.displayName ||
                'Uses the restaurant name'}
            </li>
            <li>
              Menu: {request.data.menuSaved ? 'Dishes saved' : 'Add a dish'}
            </li>
            <li>
              Tables:{' '}
              {request.data.hasTable
                ? 'An available table exists. Check its printable QR in Tables & QR.'
                : 'Add and enable a table'}
            </li>
            <li>
              Staff:{' '}
              {request.data.teamJoined
                ? 'A staff member has joined'
                : 'No additional staff have joined'}
            </li>
          </ul>
        )}
        <p>
          Before opening service, scan a printed QR at the table and place a
          test order.
        </p>
      </div>
      {request.data && (
        <img
          className="brand-setup-image"
          {...brandPhoto('table-code', '(max-width: 860px) 92vw, 420px')}
          loading="lazy"
          decoding="async"
          alt={sampleTablePhotoAlt}
        />
      )}
    </section>
  );
}
