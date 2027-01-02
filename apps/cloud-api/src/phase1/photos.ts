import { AsyncLocalStorage } from 'node:async_hooks';
import { mediaUrl } from './media.ts';
import { one } from './runtime.ts';
import type { Runtime, Sql } from './runtime.ts';

/*
 * Dish photographs on order lines and reports are an opt-in response addition.
 * A client sends `X-DineFlow-Media: 1`; older clients, which validate
 * responses strictly, keep receiving exactly the previous shape.
 */
const requested = new AsyncLocalStorage<Runtime>();

export function withPhotos<T>(runtime: Runtime, run: () => Promise<T>) {
  return requested.run(runtime, run);
}

export const photosRequested = () => requested.getStore() !== undefined;

/** Signs image ids inside the caller's forced-RLS tenant transaction. */
export async function photoSigner(db: Sql) {
  const runtime = requested.getStore();
  if (!runtime) return undefined;
  const scope = await one<{ restaurantId: string; branchId: string }>(
    db,
    'SELECT dineflow.current_restaurant() AS "restaurantId",dineflow.current_branch() AS "branchId"',
  );
  if (!scope?.restaurantId || !scope.branchId) return undefined;
  return (imageId: string | null) => mediaUrl(runtime, scope, imageId);
}
