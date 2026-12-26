import type { ThemeBlocks } from './layout.ts';
export default function Traditional({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="traditional-columns">
        <aside>{blocks.categories}</aside>
        <div>
          {blocks.filters}
          {blocks.menu}
        </div>
      </div>
    </>
  );
}
