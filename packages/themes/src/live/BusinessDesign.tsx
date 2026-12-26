import type { CSSProperties, ReactNode } from 'react';
import { workspaceDefaults } from '@dineflow/contracts';
import { contrast } from '../frontend/contrast.ts';
import type { Output } from './api.ts';
import { Field, Select, value } from './ui.tsx';

export type Appearance = Output<'appearanceSettings'>['appearance'];
export function BusinessStyle({
  appearance = workspaceDefaults,
  children,
}: {
  appearance?: Appearance | undefined;
  children: ReactNode;
}) {
  const onAccent =
    contrast(appearance.accent, '#FFFFFF') >= 4.5 ? '#ffffff' : '#14191b';
  return (
    <div
      className="business-style"
      data-scheme={appearance.scheme}
      data-density={appearance.density}
      data-navigation={appearance.navigation}
      data-font={appearance.font}
      style={
        {
          '--df-accent': appearance.accent,
          '--business-accent-text': onAccent,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
export function AppearanceFields({ appearance }: { appearance: Appearance }) {
  return (
    <div className="live-grid">
      <Field
        label="Dashboard accent"
        type="color"
        name="accent"
        defaultValue={appearance.accent}
      />
      <Select label="Dashboard font" name="font" defaultValue={appearance.font}>
        <option value="system">System</option>
        <option value="manrope">Manrope</option>
        <option value="newsreader">Newsreader</option>
      </Select>
      <Select
        label="Color scheme"
        name="scheme"
        defaultValue={appearance.scheme}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">Device setting</option>
      </Select>
      <Select
        label="Dashboard density"
        name="density"
        defaultValue={appearance.density}
      >
        <option value="comfortable">Comfortable</option>
        <option value="compact">Compact</option>
      </Select>
      <Select
        label="Dashboard navigation"
        name="navigation"
        defaultValue={appearance.navigation}
      >
        <option value="inline">Inline</option>
        <option value="sidebar">Sidebar</option>
      </Select>
    </div>
  );
}
export function readAppearance(data: FormData): Appearance {
  return {
    accent: value(data, 'accent'),
    font: value(data, 'font') as Appearance['font'],
    scheme: value(data, 'scheme') as Appearance['scheme'],
    density: value(data, 'density') as Appearance['density'],
    navigation: value(data, 'navigation') as Appearance['navigation'],
  };
}
export function downloadText(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
