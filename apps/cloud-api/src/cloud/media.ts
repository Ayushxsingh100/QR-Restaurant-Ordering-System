import { decode, encode } from 'jpeg-js';
import { mediaType } from '../phase1/media.ts';
import { id } from '@dineflow/contracts';
import { z } from 'zod';
import { fail } from '../phase1/runtime.ts';
import type { MediaStore, OptimizeImage } from '../phase1/runtime.ts';

const maxBytes = 1_048_576;
const objectList = z.array(
  z.object({
    metadata: z.object({ size: z.int().min(0).max(maxBytes) }),
  }),
);

export function privateStorage(
  project: string,
  bucket: string,
  key: string,
  budget: number,
) {
  if (
    !/^[a-z0-9]{20}$/.test(project) ||
    !/^[a-z0-9-]{3,63}$/.test(bucket) ||
    !key
  )
    throw new Error('Configure private Supabase media storage');

  const root = 'https://' + project + '.supabase.co/storage/v1';
  async function send(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (!key.startsWith('sb_secret_'))
      headers.set('Authorization', 'Bearer ' + key);
    headers.set('apikey', key);
    return fetch(root + path, {
      ...init,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
  }
  const object = (key: string) => bucket + '/' + id.parse(key) + '.webp';
  const media: MediaStore = {
    async put(key, image) {
      if (!image.length || image.length > maxBytes)
        throw new Error('Media exceeds storage limit');
      const response = await send('/object/' + object(key), {
        method: 'POST',
        headers: { 'Content-Type': mediaType(image), 'x-upsert': 'false' },
        body: Uint8Array.from(image),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Private media upload failed');
    },
    async get(key) {
      const response = await send('/object/authenticated/' + object(key));
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 404) return undefined;
        throw new Error('Private media read failed');
      }
      const length = Number(response.headers.get('Content-Length'));
      if (!Number.isSafeInteger(length) || length < 1 || length > maxBytes) {
        await response.body?.cancel();
        throw new Error('Private media size is invalid');
      }
      const image = new Uint8Array(await response.arrayBuffer());
      if (image.length !== length)
        throw new Error('Private media is truncated');
      return image;
    },
    async remove(key) {
      const response = await send('/object/' + bucket, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prefixes: [object(key).slice(bucket.length + 1)],
        }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Private media deletion failed');
    },
  };
  async function checkStorage() {
    const details = await send('/bucket/' + bucket);
    if (!details.ok) {
      await details.body?.cancel();
      throw new Error('Media bucket is unavailable');
    }
    if (
      !z
        .object({
          public: z.literal(false),
          file_size_limit: z.int().positive().max(maxBytes),
        })
        .safeParse(await details.json()).success
    )
      throw new Error('Media bucket security settings failed validation');
  }
  return {
    media,
    checkStorage,
    async storageUsage() {
      await checkStorage();
      const response = await send('/object/list/' + bucket, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prefix: '',
          limit: 1000,
          offset: 0,
          sortBy: { column: 'name', order: 'asc' },
        }),
      });
      if (!response.ok) throw new Error('Media usage is unavailable');
      const objects = objectList.parse(await response.json());
      // Refuse growth if attribution would need an unbounded bucket scan.
      const bytes =
        objects.length === 1000
          ? budget
          : objects.reduce((total, item) => total + item.metadata.size, 0);
      return { bytes, budget };
    },
  };
}

export const jpegOptimizer: OptimizeImage = async (data) => {
  if (data.length > maxBytes) fail(413, 'TOO_LARGE', 'JPEG exceeds 1 MiB');
  if (
    data.length < 4 ||
    data[0] !== 0xff ||
    data[1] !== 0xd8 ||
    data.at(-2) !== 0xff ||
    data.at(-1) !== 0xd9
  )
    fail(400, 'INVALID_INPUT', 'Choose a readable JPEG image');
  try {
    const decoded = decode(data, {
      useTArray: true,
      tolerantDecoding: false,
      maxResolutionInMP: 1,
      maxMemoryUsageInMB: 24,
    });
    if (
      !decoded.width ||
      !decoded.height ||
      decoded.width > 960 ||
      decoded.height > 960
    )
      fail(400, 'INVALID_INPUT', 'Image dimensions exceed 960 pixels');
    const image = encode(
      { data: decoded.data, width: decoded.width, height: decoded.height },
      72,
    );
    if (image.data.length > maxBytes)
      fail(413, 'TOO_LARGE', 'Processed media exceeds 1 MiB');
    return {
      data: Buffer.from(image.data),
      info: { width: image.width, height: image.height },
    };
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error) throw error;
    return fail(
      400,
      'INVALID_INPUT',
      'Image is unreadable or exceeds the decode limit',
    );
  }
};
