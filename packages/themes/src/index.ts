import { createElement } from 'react';
import { createThemeRegistry } from '@dineflow/theme-engine';
import type {
  CompiledTheme,
  Surface,
  ThemeViewProps,
} from '@dineflow/theme-engine';

const fallback: CompiledTheme = {
  manifest: {
    id: 'emergency',
    version: '1',
    sdkVersion: 1,
    visibility: 'shared',
  },
  View({ heading, config }: ThemeViewProps) {
    return createElement(
      'main',
      {
        className: 'min-h-screen p-6 md:p-10',
        style: {
          color: config.tokens.foreground,
          backgroundColor: config.tokens.surface,
        },
      },
      createElement('h1', { className: 'text-2xl font-semibold' }, heading),
    );
  },
};

const standard: CompiledTheme = {
  manifest: {
    id: 'standard',
    version: '1',
    sdkVersion: 1,
    visibility: 'shared',
  },
  View({ heading, config }: ThemeViewProps) {
    return createElement(
      'main',
      {
        className:
          config.density === 'compact'
            ? 'min-h-screen p-4'
            : 'min-h-screen p-8 md:p-12',
        style: {
          color: config.tokens.foreground,
          backgroundColor: config.tokens.surface,
          borderTop: `4px solid ${config.tokens.accent}`,
        },
      },
      createElement('h1', { className: 'text-3xl font-semibold' }, heading),
    );
  },
};

const defaultConfig = {
  tokens: { surface: '#FFFFFF', foreground: '#161616', accent: '#214D3A' },
  density: 'comfortable',
} as const;

export const themeRegistry = createThemeRegistry(
  [standard],
  fallback,
  defaultConfig,
);

export function FoundationSurface({
  surface,
  heading,
}: {
  surface: Surface;
  heading: string;
}) {
  const { theme, config } = themeRegistry.resolve({
    restaurantId: '',
    publications: {},
  });
  return createElement(theme.View, { surface, heading, config });
}
