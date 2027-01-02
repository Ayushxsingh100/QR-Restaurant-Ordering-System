const widths = {
  'pass-wide': [640, 960, 1600, 2400],
  'pass-phone': [640, 960, 1080],
  kitchen: [640, 960, 1600, 2400],
  'kitchen-screen': [640, 960, 1600, 2400],
  'kitchen-screen-phone': [640, 960, 1410],
  'table-code': [640, 960, 1600],
  'table-plate': [640, 960, 1375],
  'cafe-booth': [640, 960, 1288],
  'guest-phone': [640, 960, 1600],
  'dining-room': [640, 960, 1600, 2400],
} as const;

export function brandPhoto(name: keyof typeof widths, sizes: string) {
  const path = `/dineflow/photos/${name}-`;
  const candidates: readonly number[] = widths[name];
  return {
    src: path + candidates[0] + '.webp',
    srcSet: candidates
      .map((width) => `${path}${width}.webp ${width}w`)
      .join(', '),
    sizes,
  };
}

export const sampleTablePhotoAlt =
  'A sample DineFlow QR stand marked Table 16 beside a vase on a restaurant table';
