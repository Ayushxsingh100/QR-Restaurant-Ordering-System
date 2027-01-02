import { useState } from 'react';
import { api, ApiError } from './api.ts';
import type { Output, Scope } from './api.ts';
import { Loading, ReadStatus, useRead } from './ui.tsx';
import './public-auth.css';

type Location = Output<'staffWorkspaces'>['items'][number];
export type WorkspaceRole = 'owner' | 'waiter' | 'kitchen' | 'restaurant';
const eligibleRoles = {
  owner: ['owner', 'manager'],
  restaurant: ['owner', 'manager', 'waiter'],
  waiter: ['owner', 'manager', 'waiter'],
  kitchen: ['owner', 'manager', 'kitchen'],
};

export function workspaceMatches(a: Scope | undefined, b: Scope) {
  return a?.restaurantId === b.restaurantId && a?.branchId === b.branchId;
}

export function useWorkspaces(
  token: string,
  role: WorkspaceRole,
  enabled: boolean,
  legacyLink?: Scope,
) {
  const storageKey = 'dineflow-workspace:' + role;
  const [selection, choose] = useState<Scope | null>();
  const [remembered] = useState(() => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const request = useRead(
    async (signal) => {
      if (!enabled) return undefined;
      const { items } = await api('staffWorkspaces', { token, signal });
      return items.filter((item) =>
        item.roles.some((level) => eligibleRoles[role].includes(level)),
      );
    },
    role + ':' + enabled,
  );
  const locations = request.data ?? [];
  const legacy =
    !enabled ||
    (request.error instanceof ApiError &&
      ['NOT_FOUND', 'CAPABILITY_UNAVAILABLE'].includes(request.error.code));
  const scope =
    selection === null
      ? undefined
      : legacy
        ? (selection ?? legacyLink)
        : selection
          ? locations.find((item) => workspaceMatches(selection, item))
          : legacyLink
            ? locations.find((item) => workspaceMatches(legacyLink, item))
            : (locations.find((item) => item.branchId === remembered) ??
              (locations.length === 1 ? locations[0] : undefined));
  function select(next: Scope) {
    choose(next);
    if (enabled && !locations.some((item) => workspaceMatches(next, item)))
      request.reload();
    try {
      localStorage.setItem(storageKey, next.branchId);
    } catch {
      /* Storage is optional. */
    }
  }
  function switchWorkspace() {
    choose(null);
    request.reload();
  }
  return { request, locations, legacy, scope, select, switchWorkspace };
}

export function WorkspaceChoices({
  workspaces,
  requestedLocation,
}: {
  workspaces: ReturnType<typeof useWorkspaces>;
  requestedLocation?: Scope | undefined;
}) {
  const { request, locations, select } = workspaces;
  return (
    <section
      className="brand-workspace"
      aria-labelledby="brand-workspace-title"
    >
      <img
        src="/dineflow/logo/dineflow-lockup-light.svg"
        alt="DineFlow"
        width={160}
      />
      <h2 id="brand-workspace-title">Choose a location</h2>
      {request.pending && <Loading label="Checking your restaurant access" />}
      {request.error != null && !workspaces.legacy && (
        <ReadStatus {...request} />
      )}
      {!!request.data && (
        <>
          {requestedLocation &&
            !locations.some((location) =>
              workspaceMatches(requestedLocation, location),
            ) && (
              <p role="status">
                This link points to a location you cannot open.
              </p>
            )}
          {locations.length ? (
            <ul>
              {locations.map((location: Location) => (
                <li key={location.branchId}>
                  <button type="button" onClick={() => select(location)}>
                    <strong>{location.branchName}</strong>
                    <span>
                      {location.restaurantName} ·{' '}
                      {location.timezone.replaceAll('_', ' ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              Your account has no access to this workspace. If you have an
              invitation, accept it before signing in. Ask your restaurant owner
              or manager if you still need access.
            </p>
          )}
        </>
      )}
    </section>
  );
}
