import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { workspaceDefaults, workspaceTemplate } from '@dineflow/contracts';
import { contrast } from '../frontend/contrast.ts';
import type { Output } from './api.ts';
import { Field, Select, value } from './ui.tsx';

export type Appearance = Output<'appearanceSettings'>['appearance'];
type Template = NonNullable<Appearance['template']>;
export const workspaceTemplates = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'The DineFlow default: calm, clear and food-first.',
  },
  {
    id: 'street-market',
    name: 'Street Market',
    description: 'Warm paper, navy navigation and bold orange actions.',
  },
] as const satisfies ReadonlyArray<{
  id: Template;
  name: string;
  description: string;
}>;
export function resolveWorkspaceTemplate(appearance?: Appearance): Template {
  return workspaceTemplate.catch('classic').parse(appearance?.template);
}

export function BusinessStyle({
  appearance = workspaceDefaults,
  children,
}: {
  appearance?: Appearance | undefined;
  children: ReactNode;
}) {
  const template = resolveWorkspaceTemplate(appearance);
  const accent = template === 'street-market' ? '#F28C0F' : appearance.accent;
  const onAccent = contrast(accent, '#FFFFFF') >= 4.5 ? '#ffffff' : '#14191b';
  return (
    <div
      className="business-style"
      data-workspace-template={template}
      data-scheme={template === 'street-market' ? 'light' : appearance.scheme}
      data-density={appearance.density}
      data-navigation={appearance.navigation}
      data-font={appearance.font}
      style={
        {
          '--df-accent': accent,
          '--business-accent-text':
            template === 'street-market' ? '#14213D' : onAccent,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
function TemplatePreview({ template }: { template: Template }) {
  return (
    <span
      className="workspace-template-preview"
      data-preview-template={template}
      aria-hidden="true"
    >
      <span className="template-preview-rail">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="template-preview-body">
        <span className="template-preview-title">Today</span>
        <span className="template-preview-stats">
          <i />
          <i />
          <i />
        </span>
        <span className="template-preview-panel">
          <b>Tables</b>
          <span>
            <i />
            <i />
            <i />
          </span>
          <span className="template-preview-action">View orders</span>
        </span>
      </span>
    </span>
  );
}

export function AppearanceFields({ appearance }: { appearance: Appearance }) {
  const [selected, select] = useState<Template>(
    resolveWorkspaceTemplate(appearance),
  );
  return (
    <>
      <fieldset className="workspace-template-picker">
        <legend>Workspace design</legend>
        <p className="live-muted">
          Choose the design used by this workspace. Your menu, orders and
          settings stay the same.
        </p>
        <div className="workspace-template-options">
          {workspaceTemplates.map((template) => (
            <label className="workspace-template-option" key={template.id}>
              <input
                type="radio"
                name="workspaceTemplate"
                value={template.id}
                checked={selected === template.id}
                onChange={() => select(template.id)}
              />
              <TemplatePreview template={template.id} />
              <strong>
                {template.name}
                {template.id === resolveWorkspaceTemplate(appearance) && (
                  <span className="df-status" data-state="ready">
                    Active
                  </span>
                )}
              </strong>
              <small>{template.description}</small>
            </label>
          ))}
        </div>
      </fieldset>
      <details open={selected === 'classic'}>
        <summary>Classic appearance settings</summary>
        <div className="live-grid">
          <Field
            label="Dashboard accent"
            type="color"
            name="accent"
            defaultValue={appearance.accent}
          />
          <Select
            label="Dashboard font"
            name="font"
            defaultValue={appearance.font}
          >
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
          {/* Navigation is one responsive layout; the stored value is kept. */}
          <input
            type="hidden"
            name="navigation"
            value={appearance.navigation}
          />
        </div>
      </details>
    </>
  );
}
export function readAppearance(data: FormData): Appearance {
  const template = workspaceTemplate
    .catch('classic')
    .parse(value(data, 'workspaceTemplate'));
  return {
    ...(template === 'street-market' ? { template } : {}),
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
