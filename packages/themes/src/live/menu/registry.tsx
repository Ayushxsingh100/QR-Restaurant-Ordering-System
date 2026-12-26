import { lazy, Suspense } from 'react';
import { presentationSchema, themeKey } from '@dineflow/theme-engine';
import { customerThemeCatalogue, emergencyManifest } from '../../catalogue.ts';
import { studioStarterManifest } from '../../catalogue.ts';
import { contrast } from '../../frontend/contrast.ts';
import type { Output } from '../api.ts';
import { Loading } from '../ui.tsx';
import type { ThemeBlocks } from './layout.ts';

const views = {
  [studioStarterManifest.id]: lazy(() => import('./StudioStarter.tsx')),
  'modern-minimal': lazy(() => import('./Modern.tsx')),
  'royal-luxury': lazy(() => import('./Royal.tsx')),
  'traditional-indian': lazy(() => import('./Traditional.tsx')),
  'fast-food': lazy(() => import('./Fast.tsx')),
  'cafe-classic': lazy(() => import('./Cafe.tsx')),
  'urban-dark': lazy(() => import('./Urban.tsx')),
};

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

export function ThemeLayout({
  themeId,
  blocks,
}: {
  themeId: string;
  blocks: ThemeBlocks;
}) {
  const View = Object.hasOwn(views, themeId)
    ? views[themeId as keyof typeof views]
    : undefined;
  if (!View)
    return (
      <>
        {blocks.hero}
        {blocks.filters}
        {blocks.categories}
        {blocks.menu}
      </>
    );
  return (
    <Suspense fallback={<Loading label="Loading menu design" />}>
      <View blocks={blocks} />
    </Suspense>
  );
}
