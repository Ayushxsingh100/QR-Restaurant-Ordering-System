import { api, ApiError } from './api.ts';
import type { Scope } from './api.ts';

export async function uploadImage(file: File, token: string, scope: Scope) {
  if (file.size > 2 * 1024 * 1024)
    throw new ApiError('TOO_LARGE', 'Choose an image of 2 MiB or smaller.');
  const cloud =
    (import.meta as ImportMeta & { env?: Record<string, string> }).env
      ?.VITE_DINEFLOW_CLOUD === '1';
  const image = cloud ? await toJpeg(file) : file;
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new ApiError('INVALID_INPUT', 'This file could not be read.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(image);
  });
  return api('uploadMedia', {
    token,
    params: scope,
    body: { filename: file.name, data },
  });
}

async function toJpeg(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ApiError('INVALID_INPUT', 'This image could not be read.');
  }
  try {
    const factor = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context)
      throw new ApiError('INVALID_INPUT', 'Image conversion is unavailable.');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.76, 0.55, 0.35]) {
      const result = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      );
      if (!result || result.type !== 'image/jpeg')
        throw new ApiError(
          'INVALID_INPUT',
          'This browser cannot convert images to JPEG.',
        );
      if (result.size <= 1_048_576) return result;
    }
    throw new ApiError('TOO_LARGE', 'Choose a smaller image.');
  } finally {
    bitmap.close();
  }
}
