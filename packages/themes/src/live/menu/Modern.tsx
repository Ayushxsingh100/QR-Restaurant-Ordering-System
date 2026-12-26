import type { ThemeBlocks } from './layout.ts';
export default function Modern({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="modern-menu-index">
        {blocks.categories}
        {blocks.filters}
      </div>
      {blocks.menu}
    </>
  );
}
