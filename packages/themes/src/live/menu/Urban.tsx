import type { ThemeBlocks } from './layout.ts';
export default function Urban({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="urban-bar">
        {blocks.filters}
        {blocks.categories}
      </div>
      {blocks.menu}
    </>
  );
}
