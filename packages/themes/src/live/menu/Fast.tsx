import type { ThemeBlocks } from './layout.ts';
export default function Fast({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.categories}
      {blocks.hero}
      {blocks.filters}
      {blocks.menu}
    </>
  );
}
