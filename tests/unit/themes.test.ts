import { expect, it } from 'vitest';
import { createThemeRegistry } from '@dineflow/theme-engine';
import { themeRegistry } from '@dineflow/themes';

const config = {
  tokens: { surface: '#FFFFFF', foreground: '#111111', accent: '#225544' },
  density: 'compact',
} as const;

it('uses a published branch override and falls through to the restaurant for invalid config', () => {
  const restaurantAssignment = { themeId: 'standard', version: '1', config };
  const publications = { 'standard@1': { status: 'published' } } as const;
  const restaurant = {
    restaurantId: 'restaurant-1',
    restaurantAssignment,
    publications,
  };
  const branchAssignment = {
    ...restaurantAssignment,
    config: { ...config, density: 'comfortable' },
  };
  expect(
    themeRegistry.resolve({ ...restaurant, branchAssignment }).config.density,
  ).toBe('comfortable');
  expect(
    themeRegistry.resolve({
      ...restaurant,
      branchAssignment: {
        ...branchAssignment,
        config: {
          ...config,
          tokens: { ...config.tokens, surface: 'url(evil)' },
        },
      },
    }).config.density,
  ).toBe('compact');
});

it('restricts exclusive versions, rejects draft and withdrawn versions, and blocks unknown artifacts', () => {
  const base = {
    manifest: {
      id: 'emergency',
      version: '1',
      visibility: 'shared',
      sdkVersion: 1,
    },
    View: () => null,
  } as const;
  const exclusive = {
    ...base,
    manifest: { ...base.manifest, id: 'bespoke', visibility: 'exclusive' },
  } as const;
  const registry = createThemeRegistry([exclusive], base, config);
  const restaurantAssignment = { themeId: 'bespoke', version: '1', config };
  const context = { restaurantId: 'allowed', restaurantAssignment };
  const publication = { status: 'published', restaurantId: 'allowed' } as const;

  expect(
    registry.resolve({ ...context, publications: { 'bespoke@1': publication } })
      .theme.manifest.id,
  ).toBe('bespoke');
  expect(
    registry.resolve({
      ...context,
      restaurantId: 'other',
      publications: { 'bespoke@1': publication },
    }).theme.manifest.id,
  ).toBe('emergency');

  for (const status of ['draft', 'withdrawn'] as const) {
    expect(
      registry.resolve({
        ...context,
        publications: { 'bespoke@1': { ...publication, status } },
      }).theme.manifest.id,
    ).toBe('emergency');
  }

  expect(
    registry.resolve({
      ...context,
      restaurantAssignment: { ...restaurantAssignment, themeId: 'unknown' },
      publications: { 'unknown@1': publication },
    }).theme.manifest.id,
  ).toBe('emergency');
});
