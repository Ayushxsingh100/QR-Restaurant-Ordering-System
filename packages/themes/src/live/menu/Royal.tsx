import type { ThemeBlocks } from './layout.ts';
export default function Royal({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="royal-course">
        {blocks.categories}
        {blocks.filters}
        {blocks.menu}
      </div>
    </>
  );
}
