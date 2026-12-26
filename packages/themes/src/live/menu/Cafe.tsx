import type { ThemeBlocks } from './layout.ts';
export default function Cafe({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <div className="cafe-spread">
      <div>{blocks.hero}</div>
      <div>
        {blocks.filters}
        {blocks.categories}
        {blocks.menu}
      </div>
    </div>
  );
}
