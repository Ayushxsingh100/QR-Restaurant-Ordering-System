import { api, ApiError } from './api.ts';
import type { Scope } from './api.ts';

export async function uploadImage(file: File, token: string, scope: Scope) {
  if (file.size > 2 * 1024 * 1024)
    throw new ApiError('TOO_LARGE', 'Choose an image of 2 MiB or smaller.');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new ApiError('INVALID_INPUT', 'This file could not be read.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
  return api('uploadMedia', {
    token,
    params: scope,
    body: { filename: file.name, data },
  });
}
