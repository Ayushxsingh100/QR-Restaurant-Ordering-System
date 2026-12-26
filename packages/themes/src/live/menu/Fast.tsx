import type { ThemeBlocks } from './layout.ts';
export default function Fast({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="quick-menu-bar">{blocks.categories}</div>
      <details className="quick-menu-search">
        <summary>Search and dietary filters</summary>
        {blocks.filters}
      </details>
      {blocks.menu}
    </>
  );
}
