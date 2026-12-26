import type { ThemeBlocks } from './layout.ts';
export default function Modern({ blocks }: { blocks: ThemeBlocks }) {
  return (
    <>
      {blocks.hero}
      {blocks.filters}
      {blocks.categories}
      {blocks.menu}
    </>
  );
}
