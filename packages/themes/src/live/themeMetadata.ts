import { customerConcepts } from '../frontend/concepts.ts';
import type { Body, Output } from './api.ts';

type Registry = Output<'themeRegistry'>;
type Theme = Body<'assignTheme'>['theme'];
export const keyOf = (theme: Theme) => theme.themeId + '@' + theme.version;
export const themeName = (themeId: string) =>
  customerConcepts.find((concept) => concept.id === themeId)?.name ??
  (themeId === 'standard' ? 'Standard' : themeId);
export const eligible = (registry: Registry, restaurantId: string) =>
  registry.releases.filter(
    (release) =>
      release.status === 'published' &&
      registry.compiled.some((theme) => keyOf(theme) === keyOf(release)) &&
      (release.visibility === 'shared' ||
        release.exclusiveRestaurantId === restaurantId),
  );
