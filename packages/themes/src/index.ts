import { createElement } from 'react';
import { createThemeRegistry } from '@dineflow/theme-engine';
import type {
  CompiledTheme,
  Surface,
  ThemeViewProps,
} from '@dineflow/theme-engine';
import type { CustomerConcept } from './frontend/concepts.ts';
import {
  compiledCustomerThemes,
  CustomerFoundation,
} from './frontend/customer.tsx';
import { OperationsFoundation } from './frontend/operations.tsx';
import './frontend/base.css';
import './frontend/customer.css';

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

const operations: CompiledTheme = {
  manifest: {
    id: 'operations-foundation',
    version: '1',
    sdkVersion: 1,
    visibility: 'shared',
  },
  View: OperationsFoundation,
};

export const themeRegistry = createThemeRegistry(
  [standard, operations, ...compiledCustomerThemes],
  fallback,
  defaultConfig,
);

// Registry inputs for this visual preview only. Real publication and scope
// will come from the application layer once its read contracts are available.
const previewPublications = Object.fromEntries(
  [operations, ...compiledCustomerThemes].map(({ manifest }) => [
    `${manifest.id}@${manifest.version}`,
    { status: 'published' as const },
  ]),
);

function renderPreview(
  surface: Surface,
  heading: string,
  themeId: string,
  configOverride: ThemeViewProps['config'],
) {
  const { theme, config } = themeRegistry.resolve({
    restaurantId: 'design-preview',
    restaurantAssignment: {
      themeId,
      version: '1',
      config: configOverride,
    },
    publications: previewPublications,
  });
  return createElement(theme.View, { surface, heading, config });
}

export function FoundationSurface({
  surface,
  heading,
}: {
  surface: Surface;
  heading: string;
}) {
  if (surface === 'customer') {
    return createElement(CustomerFoundation, {
      heading,
      render: (concept: CustomerConcept) =>
        renderPreview(surface, heading, concept.id, concept.config),
    });
  }
  return renderPreview(surface, heading, operations.manifest.id, defaultConfig);
}
