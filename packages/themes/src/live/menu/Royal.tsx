import type { ThemeBlocks } from './layout.ts';
export default function Royal({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="royal-course">
        <div className="royal-course-index">
          {blocks.categories}
          <details className="royal-menu-search">
            <summary>Search and dietary filters</summary>
            {blocks.filters}
          </details>
        </div>
        {blocks.menu}
      </div>
    </>
  );
}
