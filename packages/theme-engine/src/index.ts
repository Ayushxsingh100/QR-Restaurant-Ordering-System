import type { ComponentType } from 'react';
import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9-]{1,63}$/);
const version = z.string().regex(/^[1-9]\d{0,8}$/);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const themeManifestSchema = z.strictObject({
  id,
  version,
  sdkVersion: z.literal(1),
  visibility: z.enum(['shared', 'exclusive']),
});

export const presentationSchema = z.strictObject({
  tokens: z.strictObject({
    surface: color,
    foreground: color,
    accent: color,
  }),
  density: z.enum(['comfortable', 'compact']),
});

export const themeAssignmentSchema = z.strictObject({
  themeId: id,
  version,
  config: z.unknown(),
});

export type ThemeManifest = z.infer<typeof themeManifestSchema>;
export type ThemeConfig = z.infer<typeof presentationSchema>;
export type ThemeAssignment = z.infer<typeof themeAssignmentSchema>;
export type Surface = 'customer' | 'restaurant-admin' | 'kitchen' | 'founder';

export interface ThemeViewProps {
  readonly surface: Surface;
  readonly heading: string;
  readonly config: ThemeConfig;
}

export interface CompiledTheme {
  readonly manifest: ThemeManifest;
  readonly View: ComponentType<ThemeViewProps>;
}

interface Publication {
  readonly status: 'draft' | 'published' | 'withdrawn';
  readonly restaurantId?: string;
}

interface ResolutionInput {
  readonly restaurantId: string;
  readonly branchAssignment?: unknown;
  readonly restaurantAssignment?: unknown;
  readonly publications: Readonly<Record<string, Publication>>;
}

export function themeKey(id: string, version: string): string {
  return `${id}@${version}`;
}

export function themeCanBeAssigned(
  manifest: ThemeManifest,
  publication: Publication,
  restaurantId: string,
) {
  return (
    publication.status === 'published' &&
    (manifest.visibility === 'shared' ||
      publication.restaurantId === restaurantId)
  );
}

export function createThemeRegistry(
  themes: readonly CompiledTheme[],
  emergency: CompiledTheme,
  fallback: ThemeConfig,
) {
  const registry = new Map<string, CompiledTheme>();
  const emergencyTheme = {
    ...emergency,
    manifest: themeManifestSchema.parse(emergency.manifest),
  };
  const fallbackConfig = presentationSchema.parse(fallback);
  for (const theme of themes) {
    const manifest = themeManifestSchema.parse(theme.manifest);
    const key = themeKey(manifest.id, manifest.version);
    if (registry.has(key)) throw new Error(`Duplicate compiled theme: ${key}`);
    registry.set(key, { ...theme, manifest });
  }

  return {
    resolve(input: ResolutionInput): {
      theme: CompiledTheme;
      config: ThemeConfig;
    } {
      for (const candidate of [
        input.branchAssignment,
        input.restaurantAssignment,
      ]) {
        const assignment = themeAssignmentSchema.safeParse(candidate);
        if (!assignment.success) continue;

        const key = themeKey(assignment.data.themeId, assignment.data.version);
        const theme = registry.get(key);
        const publication = input.publications[key];
        if (
          !theme ||
          !publication ||
          !themeCanBeAssigned(theme.manifest, publication, input.restaurantId)
        )
          continue;

        const config = presentationSchema.safeParse(assignment.data.config);
        if (config.success) return { theme, config: config.data };
      }

      return { theme: emergencyTheme, config: fallbackConfig };
    },
  };
}
