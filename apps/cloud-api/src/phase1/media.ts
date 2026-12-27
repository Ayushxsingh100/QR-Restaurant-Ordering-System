import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { id, scopeSchema } from '@dineflow/contracts';
import type { Scope } from '@dineflow/contracts';
import { z } from 'zod';
import { authorized } from './request.ts';
import type { Context } from './request.ts';
import { audit, fail, one, required } from './runtime.ts';
import type { MediaStore, Runtime, Sql } from './runtime.ts';
import { seal, unseal } from './secrets.ts';
import { limitGrowth, requireFeature } from './business-policy.ts';

export function localMedia(directory: string): MediaStore {
  const root = resolve(directory);
  const path = (key: string) => resolve(root, `${id.parse(key)}.webp`);
  return {
    async put(key, image) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(path(key), image, { flag: 'wx', mode: 0o600 });
    },
    async get(key) {
      try {
        return await readFile(path(key));
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'ENOENT'
        )
          return undefined;
        throw error;
      }
    },
    async remove(key) {
      await unlink(path(key));
    },
  };
}

let activeDecoders = 0;

export function mediaType(data: Uint8Array): 'image/jpeg' | 'image/webp' {
  return data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : 'image/webp';
}

async function optimize(data: Buffer) {
  if (data.length > 2_097_152) fail(413, 'TOO_LARGE', 'Media exceeds 2 MiB');
  const raster =
    (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) ||
    data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
    (data.toString('ascii', 0, 4) === 'RIFF' &&
      data.toString('ascii', 8, 12) === 'WEBP');
  if (!raster)
    fail(
      400,
      'INVALID_INPUT',
      'Only static JPEG, PNG and WebP images are accepted',
    );
  if (activeDecoders >= 2)
    fail(
      429,
      'RATE_LIMITED',
      'Image processing capacity reached. Retry shortly',
    );
  activeDecoders += 1;
  try {
    const { default: sharp } = await import('sharp');
    const image = sharp(data, {
      limitInputPixels: 16_000_000,
      failOn: 'warning',
    });
    const metadata = await image.metadata();
    if (
      !metadata.format ||
      !['jpeg', 'png', 'webp'].includes(metadata.format) ||
      (metadata.pages ?? 1) !== 1
    ) {
      fail(
        400,
        'INVALID_INPUT',
        'Only static JPEG, PNG and WebP images are accepted',
      );
    }
    const result = await image
      .autoOrient()
      .resize({
        width: 1600,
        height: 1600,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 76 })
      .toBuffer({ resolveWithObject: true });
    if (result.data.length > 1_048_576)
      fail(413, 'TOO_LARGE', 'Processed media exceeds 1 MiB');
    return result;
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error) throw error;
    return fail(
      400,
      'INVALID_INPUT',
      'Image is unreadable or exceeds the decode limit',
    );
  } finally {
    activeDecoders -= 1;
  }
}

export async function upload(ctx: Context<'uploadMedia'>) {
  await authorized(ctx, async () => true);
  if (ctx.runtime.enforceCapacity) {
    const measured = await ctx.runtime.capacity?.().catch(() => undefined);
    if (
      !measured ||
      Math.max(measured.database.percent ?? 0, measured.storage.percent) >= 95
    )
      fail(
        503,
        'UNAVAILABLE',
        'Uploads are paused while infrastructure capacity is reviewed',
      );
  }
  const image = await (ctx.runtime.optimizeImage ?? optimize)(
    Buffer.from(ctx.body.data, 'base64'),
  );
  const mediaId = randomUUID();
  const filename = ctx.body.filename.replace(/[^\p{L}\p{N}._ -]/gu, '_');
  return authorized(ctx, async ({ db, actor }) => {
    await requireFeature(db, 'menu', ctx.runtime.business);
    await limitGrowth(
      db,
      'maxUploadMiB',
      ctx.runtime.business,
      image.data.length,
    );
    await db.query(
      'SELECT 1 FROM dineflow.restaurants WHERE restaurant_id=dineflow.current_restaurant() FOR UPDATE',
    );
    const totals = await one<{ bytes: number }>(
      db,
      'SELECT COALESCE(sum(byte_length),0)::int AS bytes FROM dineflow.media_assets',
    );
    if ((totals?.bytes ?? 0) + image.data.length > 64 * 1024 * 1024)
      fail(409, 'CONFLICT', 'The restaurant media allowance is full');
    await ctx.runtime.media.put(mediaId, image.data);
    await db.query(
      `INSERT INTO dineflow.media_assets (restaurant_id,branch_id,media_id,filename,byte_length,width,height)
      VALUES (dineflow.current_restaurant(),dineflow.current_branch(),$1,$2,$3,$4,$5)`,
      [
        mediaId,
        filename,
        image.data.length,
        image.info.width,
        image.info.height,
      ],
    );
    await audit(db, actor, 'media.uploaded', mediaId);
    return {
      id: mediaId,
      filename,
      contentType: mediaType(image.data),
      byteLength: image.data.length,
      width: image.info.width,
      height: image.info.height,
    };
  });
}

export function mediaUrl(
  runtime: Runtime,
  scope: Scope,
  mediaId: string | null,
) {
  if (!mediaId) return null;
  const url = new URL(
    `/v1/public/media/${id.parse(mediaId)}`,
    runtime.publicUrl,
  );
  const ticket = {
    restaurantId: scope.restaurantId,
    branchId: scope.branchId,
    expires: Date.now() + 300_000,
  };
  url.searchParams.set(
    'ticket',
    seal(runtime.key, `menu-media:${mediaId}`, JSON.stringify(ticket)),
  );
  return url.href;
}

export async function logoUrl(
  runtime: Runtime,
  db: Sql,
  scope: Scope,
  mediaId: string | null,
) {
  if (!mediaId) return null;
  const row = await one<{ branch_id: string }>(
    db,
    'SELECT branch_id FROM dineflow.media_assets WHERE media_id=$1',
    [mediaId],
  );
  return row
    ? mediaUrl(runtime, { ...scope, branchId: row.branch_id }, mediaId)
    : null;
}

export function mediaScope(
  runtime: Runtime,
  mediaId: string,
  grant: string,
): Scope {
  const ticket = scopeSchema.extend({ expires: z.int() });
  try {
    const data = ticket.parse(
      JSON.parse(unseal(runtime.key, `menu-media:${mediaId}`, grant)),
    );
    if (data.expires > Date.now())
      return { restaurantId: data.restaurantId, branchId: data.branchId };
  } catch {
    // The same response covers a corrupt, misplaced or expired grant.
  }
  return fail(404, 'NOT_FOUND', 'Media unavailable');
}

export async function readMedia(runtime: Runtime, db: Sql, mediaId: string) {
  required(
    await one(
      db,
      'SELECT 1 FROM dineflow.media_assets WHERE media_id=$1 AND branch_id=dineflow.current_branch()',
      [mediaId],
    ),
    'Media unavailable',
  );
  return required(await runtime.media.get(mediaId), 'Media unavailable');
}
