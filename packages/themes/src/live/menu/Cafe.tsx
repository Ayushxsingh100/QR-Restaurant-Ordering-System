import type { ThemeBlocks } from './layout.ts';
export default function Cafe({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <div className="cafe-spread">
      <div className="cafe-house">
        {blocks.hero}
        {blocks.categories}
      </div>
      <div>
        {blocks.filters}
        {blocks.menu}
      </div>
    </div>
  );
}
