import { useState } from 'react';
import type { CSSProperties } from 'react';
import { History, Monitor, Smartphone, Tablet } from 'lucide-react';
import type { ThemeConfig } from '@dineflow/theme-engine';
import { customerConcepts } from './concepts.ts';
import type { CustomerConcept } from './concepts.ts';
import { Badge, Photo, PreviewButton } from './primitives.tsx';

const devices = [
  { name: 'Mobile', value: 'mobile', Icon: Smartphone },
  { name: 'Tablet', value: 'tablet', Icon: Tablet },
  { name: 'Desktop', value: 'desktop', Icon: Monitor },
] as const;

const tokenLabels = {
  surface: 'Surface color',
  foreground: 'Text color',
  accent: 'Accent color',
} as const;

const tokenNames = ['surface', 'foreground', 'accent'] as const;

const definitions = [
  {
    name: 'Create and duplicate',
    detail:
      'Proposed actions create a new draft identity. Duplicate copies approved configuration and references to a new draft, never a restaurant assignment.',
  },
  {
    name: 'Draft and published versions',
    detail:
      'A draft is editable. Publication requires a reviewed compiled artifact, validation and founder authorization. A published version is immutable and assignments stay pinned.',
  },
  {
    name: 'Restaurant and branch assignment',
    detail:
      'The restaurant default is shared by eligible branches. A published branch override takes priority. An exclusive release can only be assigned to its owning restaurant.',
  },
  {
    name: 'Customization permissions',
    detail:
      'Founder-only fields and approved branding controls are separate. Restaurant operators can edit only permitted fields for their authorized scope.',
  },
  {
    name: 'Version history and rollback',
    detail:
      'Each release records its registry key, status and scope. Rollback would pin one retained eligible version after confirming the affected scope and current assignment revision.',
  },
  {
    name: 'Developer theme registration',
    detail:
      'Register reviewed React and TypeScript source with a manifest, compile it in the workspace and verify its supported SDK version before making it eligible to publish.',
  },
];

function luminance(hex: string) {
  const components = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [red = 0, green = 0, blue = 0] = components;
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(first: string, second: string) {
  const one = luminance(first);
  const two = luminance(second);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

function ThemeCanvas({
  device,
  concept,
  config,
}: {
  device: (typeof devices)[number]['value'];
  concept: CustomerConcept;
  config: ThemeConfig;
}) {
  const style = {
    '--sample-surface': config.tokens.surface,
    '--sample-text': config.tokens.foreground,
    '--sample-accent': config.tokens.accent,
  } as CSSProperties;
  return (
    <div className="studio-canvas">
      <figure
        className={`studio-sample sample-${device} sample-${concept.id}`}
        data-density={config.density}
        style={style}
        aria-label={`${device} sample preview`}
      >
        <figcaption>
          <span>Eleven &amp; Olive</span>
          <span>Table 08</span>
        </figcaption>
        <div className="studio-sample-hero">
          <Photo index={0} />
          <div>
            <p>Contemporary Indian kitchen</p>
            <strong>Good food. Good company.</strong>
          </div>
        </div>
        <ul>
          <li>
            <strong>Small plates</strong>
          </li>
          <li>
            <span>Tandoori Paneer</span>
            <strong>₹325</strong>
          </li>
          <li>
            <span>Crisp Aubergine Chaat</span>
            <strong>₹285</strong>
          </li>
        </ul>
      </figure>
    </div>
  );
}

export function ThemeStudio() {
  const initial = customerConcepts[0];
  const [selection, setSelection] = useState<string>(initial.id);
  const [layout, setLayout] = useState<string>(initial.id);
  const [device, setDevice] =
    useState<(typeof devices)[number]['value']>('mobile');
  const [config, setConfig] = useState<ThemeConfig>(initial.config);
  const chosen = customerConcepts.find(({ id }) => id === selection) ?? initial;
  const previewConcept =
    customerConcepts.find(({ id }) => id === layout) ?? chosen;
  const ratio = contrast(config.tokens.surface, config.tokens.foreground);

  function choose(concept: CustomerConcept) {
    setSelection(concept.id);
    setLayout(concept.id);
    setConfig(concept.config);
  }

  return (
    <>
      <section id="theme-studio" aria-labelledby="studio-title">
        <div className="section-heading studio-title">
          <div>
            <h2 id="studio-title">Founder Theme Studio</h2>
            <p>Theme library, responsive preview and visual settings</p>
          </div>
          <Badge tone="info">Local preview only</Badge>
        </div>
        <div className="studio-grid">
          <section
            className="work-panel studio-library"
            aria-labelledby="library-title"
          >
            <header className="panel-heading">
              <div>
                <h3 id="library-title">Theme library</h3>
                <p>Six compiled concepts</p>
              </div>
            </header>
            <ul>
              {customerConcepts.map((concept) => (
                <li key={concept.id}>
                  <PreviewButton
                    aria-pressed={selection === concept.id}
                    onClick={() => choose(concept)}
                  >
                    <span
                      className="studio-swatch"
                      style={{ backgroundColor: concept.config.tokens.accent }}
                      aria-hidden="true"
                    />
                    <span>
                      <strong>{concept.name}</strong>
                      <small>Version 1 · Sample</small>
                    </span>
                  </PreviewButton>
                </li>
              ))}
            </ul>
            <a className="studio-release-link" href="#studio-workflows">
              <History size={17} aria-hidden="true" /> Release workflows
            </a>
          </section>
          <section
            className="work-panel studio-preview-panel"
            aria-labelledby="live-preview-title"
          >
            <header className="panel-heading">
              <div>
                <h3 id="live-preview-title">Visual preview</h3>
                <p>{previewConcept.layout}</p>
              </div>
              <div
                className="studio-sizes"
                role="group"
                aria-label="Preview device"
              >
                {devices.map(({ name, value, Icon }) => (
                  <PreviewButton
                    key={value}
                    aria-label={`Preview ${name.toLowerCase()}`}
                    aria-pressed={device === value}
                    onClick={() => setDevice(value)}
                  >
                    <Icon size={17} aria-hidden="true" />
                  </PreviewButton>
                ))}
              </div>
            </header>
            <ThemeCanvas
              device={device}
              concept={previewConcept}
              config={config}
            />
            <p className="studio-sample-scope">
              Eleven &amp; Olive · Restaurant default · Synthetic assignment
              example
            </p>
          </section>
          <section
            className="work-panel studio-inspector"
            aria-labelledby="studio-settings-title"
          >
            <header className="panel-heading">
              <div>
                <h3 id="studio-settings-title">Design settings</h3>
                <p>{chosen.name}</p>
              </div>
              <Badge>Preview</Badge>
            </header>
            <div className="studio-fields">
              <fieldset>
                <legend>Color tokens</legend>
                {tokenNames.map((token) => (
                  <label className="studio-token" key={token}>
                    <span>{tokenLabels[token]}</span>
                    <span className="studio-hex" aria-hidden="true">
                      {config.tokens[token]}
                    </span>
                    <input
                      type="color"
                      value={config.tokens[token]}
                      onChange={(event) =>
                        setConfig({
                          ...config,
                          tokens: {
                            ...config.tokens,
                            [token]: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </fieldset>
              <p
                className={ratio >= 4.5 ? 'contrast-pass' : 'contrast-warning'}
                role="status"
              >
                {ratio.toFixed(2)}:1 text contrast ·{' '}
                {ratio >= 4.5 ? 'AA text target met' : 'Below AA text target'}
              </p>
              <label className="preview-select studio-field">
                Layout preset
                <select
                  value={layout}
                  onChange={(event) => setLayout(event.currentTarget.value)}
                >
                  {customerConcepts.map(({ id, layout: name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="preview-select studio-field">
                Component density
                <select
                  value={config.density}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      density:
                        event.currentTarget.value === 'compact'
                          ? 'compact'
                          : 'comfortable',
                    })
                  }
                >
                  <option value="comfortable">Comfortable</option>
                  <option value="compact">Compact</option>
                </select>
              </label>
              <p>Display type · {previewConcept.displayFont}</p>
              <PreviewButton onClick={() => choose(chosen)}>
                Reset preview
              </PreviewButton>
              <p>Changes apply to this preview until you leave the page.</p>
            </div>
          </section>
        </div>
      </section>
      <section
        id="studio-workflows"
        className="work-panel studio-workflows"
        aria-labelledby="studio-workflows-title"
      >
        <header className="panel-heading">
          <div>
            <h2 id="studio-workflows-title">Release workflows</h2>
            <p>Design specifications · Awaiting backend contracts</p>
          </div>
        </header>
        <div className="workflow-grid">
          {definitions.map(({ name, detail }) => (
            <details key={name}>
              <summary>{name}</summary>
              <p>{detail}</p>
            </details>
          ))}
        </div>
        <div className="studio-examples">
          <h3>Sample assignment and version history</h3>
          <div className="table-viewport">
            <table aria-label="Synthetic theme release and assignment examples">
              <thead>
                <tr>
                  <th scope="col">Theme</th>
                  <th scope="col">Version</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Example status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Modern Minimal</th>
                  <td>v1</td>
                  <td>Eleven &amp; Olive · Restaurant default</td>
                  <td>
                    <Badge tone="success">Published</Badge>
                  </td>
                </tr>
                <tr>
                  <th scope="row">Royal Luxury</th>
                  <td>v1</td>
                  <td>Eleven &amp; Olive · Dehradun branch override</td>
                  <td>
                    <Badge tone="info">Exclusive</Badge>
                  </td>
                </tr>
                <tr>
                  <th scope="row">Café Classic</th>
                  <td>v2</td>
                  <td>Unassigned draft</td>
                  <td>
                    <Badge tone="warning">Draft</Badge>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}
