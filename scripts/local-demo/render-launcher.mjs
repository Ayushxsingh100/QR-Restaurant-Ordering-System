import { Buffer } from 'node:buffer';
import process from 'node:process';
import { URL, URLSearchParams } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

if (!process.argv[2])
  throw new Error('Provide the local DineFlow Demo folder.');
const demoDirectory = resolve(process.argv[2]);
const config = JSON.parse(
  await readFile(join(demoDirectory, 'private/demo.json'), 'utf8'),
);
const menu = new URL(config.customerUrl);
const display = new URL(config.displayUrl);
if (
  !/^https?:$/.test(menu.protocol) ||
  menu.hostname !== '127.0.0.1' ||
  display.origin !== menu.origin
) {
  throw new Error('The launcher requires a loopback demo.');
}
const access = new URLSearchParams({
  restaurant: config.restaurantId,
  location: config.branchId,
});
const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
      })[character],
  );

let venue = 'Demo restaurant';
let hero = '';
try {
  const response = await globalThis.fetch(new URL('/v1/public/menu', menu), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrToken: config.qrToken }),
    signal: globalThis.AbortSignal.timeout(5000),
  });
  if (response.ok) {
    const payload = await response.json();
    venue =
      payload.restaurant?.branding?.displayName ||
      payload.restaurant?.name ||
      venue;
    const photos = (payload.menu?.items ?? []).filter((item) => item.imageUrl);
    const pictures = [...photos.slice(1, 5), ...photos.slice(0, 1)]
      .map((item) => new URL(item.imageUrl, menu))
      .filter(
        (picture) =>
          picture.origin === menu.origin &&
          /^\/v1\/public\/media\/[a-f0-9-]{36}$/i.test(picture.pathname),
      );
    for (const picture of pictures) {
      const response = await globalThis.fetch(picture, {
        signal: globalThis.AbortSignal.timeout(2500),
      });
      const mime = response.headers.get('content-type')?.split(';')[0] ?? '';
      if (
        response.ok &&
        ['image/jpeg', 'image/png', 'image/webp'].includes(mime)
      ) {
        const photo = Buffer.from(await response.arrayBuffer());
        if (photo.byteLength <= 2 * 1024 * 1024) {
          hero =
            '<img alt="" src="data:' +
            mime +
            ';base64,' +
            photo.toString('base64') +
            '" fetchpriority="high">';
          break;
        }
        continue;
      }
      await response.body?.cancel();
    }
  }
} catch {
  // The launcher remains usable while the menu service starts.
}

const fields = {
  NAME: escapeHtml(venue),
  HERO: hero,
  MENU: escapeHtml(menu.pathname + menu.hash),
  OWNER: escapeHtml('/restaurant/?' + access),
  WAITER: escapeHtml('/restaurant/?role=waiter&' + access),
  KITCHEN: escapeHtml('/kitchen/?' + access),
  DISPLAY: escapeHtml(display.pathname + display.search),
};
const template = await readFile(
  new URL('launcher.html', import.meta.url),
  'utf8',
);
await writeFile(
  join(demoDirectory, 'Demo links.html'),
  template.replace(/{{([A-Z]+)}}/g, (_, key) => fields[key]),
  'utf8',
);
