import type { ThemeBlocks } from './layout.ts';

export default function StudioStarter({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <div className="studio-starter-menu">
      {blocks.categories}
      <div className="studio-starter-columns">
        <aside>{blocks.hero}</aside>
        <div>
          {blocks.filters}
          {blocks.menu}
        </div>
      </div>
    </div>
  );
}
