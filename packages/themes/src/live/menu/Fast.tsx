import type { ThemeBlocks } from './layout.ts';
export default function Fast({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="quick-menu-bar">
        {blocks.categories}
        {blocks.filters}
      </div>
      {blocks.menu}
    </>
  );
}
