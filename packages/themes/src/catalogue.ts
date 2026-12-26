import type { ThemeManifest } from '@dineflow/theme-engine';
import { customerConcepts } from './frontend/concepts.ts';
import type { CustomerConcept } from './frontend/concepts.ts';

export const standardManifest = {
  id: 'standard',
  version: '1',
  sdkVersion: 1,
  visibility: 'shared',
} as const;
export const emergencyManifest = {
  id: 'emergency',
  version: '1',
  sdkVersion: 1,
  visibility: 'shared',
} as const;

export const customerManifest = (concept: CustomerConcept): ThemeManifest => ({
  id: concept.id,
  version: '1',
  sdkVersion: 1,
  visibility: 'shared',
});

// Pure metadata export for the API. It never imports React views or styles.
export const customerThemeCatalogue: readonly ThemeManifest[] = [
  standardManifest,
  ...customerConcepts.map(customerManifest),
];
