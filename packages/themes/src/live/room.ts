import { api } from './api.ts';
import type { Output, Scope } from './api.ts';

export type RoomTable = Output<'roomTables'>['items'][number];

/** Every table of one branch with its live dining session. */
export async function allRoomTables(
  token: string,
  scope: Scope,
  signal: AbortSignal,
) {
  const tables: RoomTable[] = [];
  let cursor: string | null = null;
  do {
    const page: Output<'roomTables'> = await api('roomTables', {
      token,
      params: scope,
      query: { limit: 50, ...(cursor ? { cursor } : {}) },
      signal,
    });
    cursor = page.nextCursor;
    tables.push(...page.items);
  } while (cursor);
  return tables;
}
