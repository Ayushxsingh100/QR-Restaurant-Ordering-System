import type { ThemeBlocks } from './layout.ts';
export default function Urban({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      <div className="guest-rail">
        <aside>{blocks.categories}</aside>
        <div>
          {blocks.filters}
          {blocks.menu}
        </div>
      </div>
    </>
  );
}
