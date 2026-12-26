import type { ThemeBlocks } from './layout.ts';
export default function Royal({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="royal-course">
        {blocks.categories}
        <details className="royal-menu-search">
          <summary>Search and dietary filters</summary>
          {blocks.filters}
        </details>
        {blocks.menu}
      </div>
    </>
  );
}
