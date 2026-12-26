import type { ThemeBlocks } from './layout.ts';

export default function Urban({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <div className="urban-catalogue">
      {blocks.hero}
      <div className="urban-catalogue-index">
        {blocks.filters}
        {blocks.categories}
      </div>
      {blocks.menu}
    </div>
  );
}
