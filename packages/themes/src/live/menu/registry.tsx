import { presentationSchema, themeKey } from '@dineflow/theme-engine';
import { customerThemeCatalogue, emergencyManifest } from '../../catalogue.ts';
import { studioStarterManifest } from '../../catalogue.ts';
import { contrast } from '../../frontend/contrast.ts';
import type { Output } from '../api.ts';

/*
 * A compiled theme is a reviewed layout preset. Colours and density arrive from
 * the published release; ordering behaviour is shared so no theme can break it.
 * Add a theme by registering its manifest in the catalogue and a preset here,
 * with any extra styling scoped to `.g-app[data-theme='<id>']` in guest.css.
 */
export interface ThemePreset {
  layout: 'list' | 'grid' | 'compact';
  headings: 'sans' | 'serif' | 'condensed';
  scheme?: 'dark';
}
const presets: Record<string, ThemePreset> = {
  [studioStarterManifest.id]: { layout: 'list', headings: 'sans' },
  'modern-minimal': { layout: 'list', headings: 'sans' },
  'royal-luxury': { layout: 'list', headings: 'serif' },
  'traditional-indian': { layout: 'grid', headings: 'serif' },
  'fast-food': { layout: 'grid', headings: 'condensed' },
  'cafe-classic': { layout: 'compact', headings: 'serif' },
  'urban-dark': { layout: 'grid', headings: 'sans', scheme: 'dark' },
};
const standard: ThemePreset = { layout: 'list', headings: 'sans' };

export const themePreset = (themeId: string): ThemePreset =>
  Object.hasOwn(presets, themeId) ? presets[themeId]! : standard;

export function liveTheme(theme: Output<'publicMenu'>['theme']) {
  const key = themeKey(theme.themeId, theme.version);
  const compiled = customerThemeCatalogue.find(
    (item) => item.sdkVersion === 1 && themeKey(item.id, item.version) === key,
  );
  const appearance = presentationSchema.safeParse(theme.config);
  const readable =
    appearance.success &&
    contrast(
      appearance.data.tokens.surface,
      appearance.data.tokens.foreground,
    ) >= 4.5;
  const themeId =
    compiled && readable && theme.source !== 'emergency'
      ? compiled.id
      : emergencyManifest.id;
  return { themeId, fallback: themeId === emergencyManifest.id };
}
