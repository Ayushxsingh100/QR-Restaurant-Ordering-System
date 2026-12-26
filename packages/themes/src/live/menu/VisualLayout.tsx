import type { ReactNode, CSSProperties } from 'react';
import type { Output } from '../api.ts';
type Config = Output<'visualHistory'>['items'][number]['config'];
export type VisualBlocks = Record<Config['sections'][number], ReactNode>;

export default function VisualLayout({
  config,
  blocks,
  background,
}: {
  config: Config;
  blocks: VisualBlocks;
  background?: string | undefined;
}) {
  const style = {
    '--visual-surface': config.tokens.surface,
    '--visual-ink': config.tokens.foreground,
    '--visual-accent': config.tokens.accent,
    ...(config.background === 'brand-image' && background
      ? { '--visual-image': `url("${background.replaceAll('"', '%22')}")` }
      : {}),
  } as CSSProperties;
  return (
    <div
      className="visual-theme"
      style={style}
      data-font={config.font}
      data-spacing={config.spacing}
      data-border={config.border}
      data-shadow={config.shadow}
      data-hero={config.hero}
      data-categories={config.categories}
      data-cards={config.cards}
      data-cart={config.cart}
      data-checkout={config.checkout}
      data-scheme={config.scheme}
    >
      {config.sections.map((section) => (
        <div key={section} className={'visual-section visual-' + section}>
          {blocks[section]}
        </div>
      ))}
    </div>
  );
}
