import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { AxeBuilder } from '@axe-core/playwright';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { buildApp } from '../../apps/cloud-api/src/app.ts';
import {
  digest,
  hashPassword,
  newSecret,
} from '../../apps/cloud-api/src/phase1/secrets.ts';
import type { Transaction } from '../../apps/cloud-api/src/phase1/runtime.ts';
import { customerThemeCatalogue } from '@dineflow/themes/catalogue';
import { phase1Endpoints, phase1Fixtures } from '@dineflow/contracts';

test.use({ actionTimeout: 15_000, navigationTimeout: 15_000 });

const ports = {
  customer: 4171,
  restaurant: 4172,
  kitchen: 4173,
  founder: 4174,
};
const at = (surface: keyof typeof ports) =>
  'http://127.0.0.1:' + ports[surface];
const password = 'Synthetic browser fixture passphrase 1!';
const founder = 'founder@example.test';
const owner = 'owner@example.test';
const requireApi = createRequire(
  new URL('../../apps/cloud-api/package.json', import.meta.url),
);
const { URI } = requireApi('otpauth') as {
  URI: { parse: (uri: string) => { generate: () => string } };
};
const sharp = requireApi('sharp') as (input: Buffer) => {
  extract(options: {
    left: number;
    top: number;
    width: number;
    height: number;
  }): {
    resize(width: number): { jpeg(): { toBuffer(): Promise<Buffer> } };
  };
  metadata(): Promise<{ width: number; height: number }>;
};

async function setup(context: BrowserContext) {
  const db = new PGlite();
  for (const migration of ['0001_foundation', '0002_phase1']) {
    await db.exec(
      await readFile(
        new URL(
          '../../infrastructure/migrations/' + migration + '.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
  }
  const setupCode = newSecret();
  await db.query(
    "INSERT INTO dineflow.identities (email,kind,password_hash,mfa_setup_digest) VALUES ($1,'founder',$2,$3)",
    [founder, await hashPassword(password), digest(setupCode)],
  );
  const role =
    (name: 'dineflow_runtime' | 'dineflow_lookup'): Transaction =>
    (operation) =>
      db.transaction(async (client) => {
        await client.query('SET LOCAL ROLE ' + name);
        return operation(client);
      });
  const images = new Map<string, Uint8Array>();
  const app = await buildApp(false, {
    run: role('dineflow_runtime'),
    lookup: role('dineflow_lookup'),
    key: Buffer.alloc(32, 11),
    publicUrl: new URL(at('customer')),
    media: {
      async put(id, bytes) {
        images.set(id, bytes);
      },
      async get(id) {
        return images.get(id);
      },
      async remove(id) {
        images.delete(id);
      },
    },
  });
  await context.route('**/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const payload = req.postDataBuffer();
    const response = await app.inject({
      method: req.method() as 'GET' | 'POST' | 'PUT' | 'DELETE',
      url: url.pathname + url.search,
      headers: Object.fromEntries(
        Object.entries(await req.allHeaders()).filter(([key]) =>
          [
            'authorization',
            'content-type',
            'idempotency-key',
            'x-dineflow-branch',
          ].includes(key),
        ),
      ),
      ...(payload ? { payload } : {}),
    });
    await route.fulfill({
      status: response.statusCode,
      contentType: String(
        response.headers['content-type'] ?? 'application/json',
      ),
      body: response.rawPayload,
    });
  });
  return {
    app,
    setupCode,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

async function signIn(page: Page, email: string) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function reflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

async function accessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (
    process.env.DINEFLOW_CAPTURE_PHASE1 !== '1' ||
    info.project.name !== 'desktop'
  )
    return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: 'docs/acceptance/phase-1-previews/' + name + '.jpg',
    type: 'jpeg',
    quality: 78,
    animations: 'disabled',
    fullPage: true,
  });
}

test('four Phase 1 shells complete a live API and database workflow', async ({
  context,
  page,
}, info) => {
  test.setTimeout(120_000);
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 320, height: 720 });
  const backend = await setup(context);
  try {
    await page.goto(at('founder') + '/?live=1');
    await expect(
      page.getByRole('heading', { name: 'Founder sign in' }),
    ).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('link', { name: 'Skip to content' }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
      'type',
      'text',
    );
    await signIn(page, founder);
    await page.getByLabel('Founder setup code').fill(backend.setupCode);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const uri = await page.locator('output').textContent();
    if (!uri) throw new Error('Authenticator setup URI is missing');
    await page
      .getByLabel('Six-digit authenticator code')
      .fill(URI.parse(uri.trim()).generate());
    const founderResponse = page.waitForResponse((response) =>
      response.url().endsWith('/v1/auth/mfa/verify'),
    );
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const founderSession = phase1Endpoints.verifyMfa.response.parse(
      await (await founderResponse).json(),
    );
    const headers = { authorization: 'Bearer ' + founderSession.accessToken };
    await expect(
      page.getByRole('heading', { name: 'Restaurant directory' }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Onboard restaurant', exact: true })
      .click();
    await page
      .getByLabel('Restaurant name', { exact: true })
      .fill('Eleven & Olive');
    await page.getByLabel('Public slug').fill('eleven-and-olive');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Branch name').fill('Dehradun Dining Room');
    await page.getByLabel('Owner full name').fill('Fixture Owner');
    await page.getByLabel('Owner email').fill(owner);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page
      .getByLabel('Display name', { exact: true })
      .fill('Eleven & Olive');
    await page.getByLabel('Tagline').fill('Contemporary Indian kitchen');
    await page.getByRole('button', { name: 'Add time window' }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const receiptResponse = page.waitForResponse((response) =>
      response.url().endsWith('/v1/restaurants'),
    );
    await page.getByRole('button', { name: 'Create restaurant' }).click();
    const receipt = phase1Endpoints.onboard.response.parse(
      await (await receiptResponse).json(),
    );
    await expect(
      page.getByRole('heading', { name: 'Restaurant created' }),
    ).toBeVisible();
    await reflow(page);
    const restaurantPath = '/v1/restaurants/' + receipt.restaurant.id;
    const branchPath = restaurantPath + '/branches/' + receipt.branch.id;
    await page
      .getByRole('button', { name: 'Theme Studio', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Founder Theme Studio' }),
    ).toBeVisible();
    await page
      .getByLabel('Compiled theme version')
      .selectOption('modern-minimal@1');
    await page.getByRole('button', { name: 'Save theme draft' }).click();
    await page
      .getByRole('button', { name: 'Publish saved theme version' })
      .click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await page.getByLabel('Published version').selectOption('modern-minimal@1');
    await page
      .getByRole('button', { name: 'Replace theme assignment' })
      .click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(
      page.getByText('Restaurant default: modern-minimal@1'),
    ).toBeVisible();
    if (info.project.name === 'desktop') {
      const preview = page.getByRole('figure', {
        name: 'mobile sample preview',
      });
      const mobile = await preview.evaluate(
        (element) => element.getBoundingClientRect().width,
      );
      await page.getByLabel('Preview viewport').selectOption('desktop');
      const desktop = await page
        .getByRole('figure', { name: 'desktop sample preview' })
        .evaluate((element) => element.getBoundingClientRect().width);
      expect(desktop).toBeGreaterThan(mobile);
      await page.getByLabel('Preview viewport').selectOption('mobile');
    }
    await reflow(page);
    if (info.project.name === 'desktop') await accessibility(page);
    await capture(page, info, 'founder-theme-studio');

    const staff = await context.newPage();
    if (info.project.name === 'mobile')
      await staff.setViewportSize({ width: 320, height: 720 });
    await staff.goto(at('restaurant') + '/?live=1');
    await staff.getByRole('button', { name: 'Accept invitation' }).click();
    await staff
      .getByLabel('Invitation token')
      .fill(receipt.ownerInvitation.invitationToken);
    await staff.getByLabel('Password', { exact: true }).fill(password);
    const acceptance = staff.waitForResponse((response) =>
      response.url().endsWith('/v1/auth/invitations/accept'),
    );
    await staff
      .getByRole('button', { name: 'Accept invitation', exact: true })
      .click();
    expect((await acceptance).ok()).toBe(true);
    await expect(
      staff.getByText('Invitation accepted. Sign in with your account.'),
    ).toBeVisible();
    const ownerResponse = staff.waitForResponse((response) =>
      response.url().endsWith('/v1/auth/login'),
    );
    await signIn(staff, owner);
    const ownerSession = phase1Endpoints.login.response.parse(
      await (await ownerResponse).json(),
    );
    if (ownerSession.status !== 'authenticated')
      throw new Error('Expected staff login');
    const ownerHeaders = {
      authorization: 'Bearer ' + ownerSession.accessToken,
    };
    await staff.getByLabel('Restaurant ID').fill(receipt.restaurant.id);
    await staff.getByLabel('Branch ID').fill(receipt.branch.id);
    await staff.getByRole('button', { name: 'Open workspace' }).click();
    await staff.getByRole('button', { name: 'Menu', exact: true }).click();
    await staff
      .getByRole('button', { name: 'Categories', exact: true })
      .click();
    await staff.getByText('Add menu category', { exact: true }).click();
    await staff.getByLabel('Category name').fill('Small plates');
    await staff.getByRole('button', { name: 'Create category' }).click();
    await expect(staff.getByText('Small plates · Visible')).toBeVisible();
    await staff.getByRole('button', { name: 'Menu items' }).click();
    await staff.getByText('Add menu item', { exact: true }).click();
    await staff.getByLabel('Item name').fill('Tandoori Paneer');
    await staff
      .getByLabel('Category', { exact: true })
      .selectOption({ label: 'Small plates' });
    await staff.getByLabel('Price in minor units').fill('32500');
    await staff.getByLabel('Dietary classification').selectOption('vegetarian');
    await staff.getByLabel('Allergens (comma separated)').fill('Milk');
    await staff
      .getByLabel('Description')
      .fill('Charred cottage cheese with fresh mint chutney.');
    const sheet = sharp(
      await readFile(
        new URL(
          '../../packages/themes/src/frontend/assets/menu-contact-sheet.png',
          import.meta.url,
        ),
      ),
    );
    const dimensions = await sheet.metadata();
    const image = await sheet
      .extract({
        left: 0,
        top: 0,
        width: Math.floor(dimensions.width / 3),
        height: Math.floor(dimensions.height / 2),
      })
      .resize(480)
      .jpeg()
      .toBuffer();
    await staff.getByLabel('Choose image (up to 2 MiB)').setInputFiles({
      name: 'fixture-paneer.jpg',
      mimeType: 'image/jpeg',
      buffer: image,
    });
    await staff.getByRole('button', { name: 'Upload image' }).click();
    await expect(
      staff.getByText('Image uploaded. Save the item to attach it.'),
    ).toBeVisible();
    await staff.getByRole('button', { name: 'Add variant' }).click();
    await staff.getByLabel('Variant name 1').fill('Large');
    await staff.getByLabel('Price adjustment in minor units').fill('7500');
    await staff.getByRole('button', { name: 'Create item' }).click();
    await expect(staff.getByText('Tandoori Paneer · Available')).toBeVisible();
    await staff.getByRole('button', { name: 'Tables & QR' }).click();
    await staff.getByText('Add table', { exact: true }).click();
    await staff.getByLabel('Table label').fill('Table 08');
    await staff.getByLabel('Seats').fill('4');
    await staff.getByLabel('Floor position X (%)').fill('40');
    await staff.getByLabel('Floor position Y (%)').fill('30');
    const tableResponse = staff.waitForResponse(
      (response) =>
        response.url().endsWith('/tables') &&
        response.request().method() === 'POST',
    );
    await staff.getByRole('button', { name: 'Create table' }).click();
    const table = phase1Endpoints.createTable.response.parse(
      await (await tableResponse).json(),
    );
    await staff.getByText('Table 08 · 4 seats · Active').click();
    await staff
      .getByRole('button', { name: 'Check QR status and preview' })
      .click();
    await expect(
      staff.getByRole('img', { name: 'Scannable QR for Table 08' }),
    ).toBeVisible();
    await expect(
      staff.getByRole('link', { name: 'Download QR image' }),
    ).toHaveAttribute('href', /^data:image\/gif;base64,/);
    const link = phase1Endpoints.getQr.response.parse(
      (
        await backend.app.inject({
          url: branchPath + '/tables/' + table.id + '/qr',
          headers: ownerHeaders,
        })
      ).json(),
    );
    await reflow(staff);
    if (info.project.name === 'desktop') await accessibility(staff);
    await staff.getByText('Add table', { exact: true }).click();
    await capture(staff, info, 'restaurant-tables');

    const guest = await context.newPage();
    if (info.project.name === 'mobile')
      await guest.setViewportSize({ width: 320, height: 720 });
    await guest.goto(link.url);
    await expect(guest.getByText('Dining session closed')).toBeVisible();
    await expect(guest).not.toHaveURL(/#qr=/);
    const diningResponse = staff.waitForResponse(
      (response) =>
        response.url().endsWith('/sessions') &&
        response.request().method() === 'POST',
    );
    await staff.getByRole('button', { name: 'Open dining session' }).click();
    const dining = phase1Endpoints.openDining.response.parse(
      await (await diningResponse).json(),
    );
    await guest.goto(link.url);
    await guest.getByLabel('Temporary guest PIN').fill(dining.joinPin ?? '');
    await guest.getByRole('button', { name: 'Join table' }).click();
    await expect(
      guest.getByText(/Guest access granted for Table 08/),
    ).toBeVisible();
    await guest.getByText('Details and options').click();
    await expect(guest.getByText('Allergens: Milk')).toBeVisible();
    await guest.getByLabel('Variant').selectOption({ index: 1 });
    await guest.getByRole('button', { name: 'Add to cart preview' }).click();
    await expect(guest.getByText(/Estimated total.*400/)).toBeVisible();
    await expect(
      guest.getByText(/Order submission becomes available in Phase 2/),
    ).toBeVisible();

    let revision = 0;
    const themeConfigs = {
      'modern-minimal': ['#F8F7F2', '#202820', '#213A2E'],
      'royal-luxury': ['#181411', '#F5E5CC', '#D7AD6E'],
      'traditional-indian': ['#FFF1DC', '#412619', '#933D24'],
      'fast-food': ['#FFF9E9', '#25231E', '#A52D21'],
      'cafe-classic': ['#F7ECDD', '#37291E', '#69472E'],
      'urban-dark': ['#151A1F', '#EAF1F4', '#B7EB6C'],
    };
    for (const item of customerThemeCatalogue.filter(
      (item) => item.id in themeConfigs,
    )) {
      const theme = { themeId: item.id, version: item.version };
      if (item.id !== 'modern-minimal') {
        const [surface, foreground, accent] =
          themeConfigs[item.id as keyof typeof themeConfigs];
        const draft = await backend.app.inject({
          method: 'PUT',
          url: '/v1/themes/draft',
          headers,
          payload: {
            ...theme,
            visibility: 'shared',
            exclusiveRestaurantId: null,
            config: {
              tokens: { surface, foreground, accent },
              density: 'comfortable',
            },
          },
        });
        expect(draft.statusCode).toBe(200);
        expect(
          (
            await backend.app.inject({
              method: 'POST',
              url: '/v1/themes/publish',
              headers,
              payload: theme,
            })
          ).statusCode,
        ).toBe(200);
      }
      const assigned = await backend.app.inject({
        method: 'PUT',
        url: restaurantPath + '/theme-assignments',
        headers,
        payload: {
          branchId: receipt.branch.id,
          expectedRevision: revision++,
          theme,
        },
      });
      expect(assigned.statusCode).toBe(200);
      await guest.goto(link.url);
      await expect(guest.locator('article[data-theme]')).toHaveAttribute(
        'data-theme',
        item.id,
      );
      await expect(
        guest.getByRole('heading', { name: 'Tandoori Paneer' }),
      ).toBeVisible();
      await expect(guest.locator('.menu-photo')).toHaveJSProperty(
        'complete',
        true,
      );
      await reflow(guest);
      if (info.project.name === 'desktop') await accessibility(guest);
      await capture(guest, info, 'customer-' + item.id);
    }
    await staff.getByRole('button', { name: 'Revoke QR', exact: true }).click();
    await staff.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(staff.getByText('QR revoked', { exact: true })).toBeVisible();
    await guest.goto(link.url);
    await expect(
      guest.getByRole('heading', { name: 'Table QR unavailable' }),
    ).toBeVisible();

    const kitchen = await context.newPage();
    if (info.project.name === 'mobile')
      await kitchen.setViewportSize({ width: 320, height: 720 });
    await kitchen.goto(at('kitchen') + '/?live=1');
    await signIn(kitchen, owner);
    await kitchen.getByLabel('Restaurant ID').fill(receipt.restaurant.id);
    await kitchen.getByLabel('Branch ID').fill(receipt.branch.id);
    await kitchen.getByRole('button', { name: 'Open workspace' }).click();
    await expect(kitchen.getByText('Branch connection verified')).toBeVisible();
    await expect(kitchen.getByText('No live ticket feed')).toBeVisible();
    await kitchen.getByRole('button', { name: 'Light mode' }).click();
    await reflow(kitchen);
    if (info.project.name === 'desktop') await accessibility(kitchen);
    await capture(kitchen, info, 'kitchen-display');
    await kitchen.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      kitchen.getByRole('heading', { name: 'Staff sign in' }),
    ).toBeVisible();
  } finally {
    await backend.close();
  }
});

test('loading, API errors, scoped navigation and the emergency menu are explicit', async ({
  page,
}, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 320, height: 720 });
  const fixtureId = '10000000-0000-4000-8000-000000000020';
  let menuAttempts = 0;
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/capabilities')) {
      await route.fulfill({
        json: { contractVersion: '1.0.0', release: 'ready', capabilities: {} },
      });
      return;
    }
    if (path.endsWith('/public/menu')) {
      if (menuAttempts++ === 0) {
        await route.fulfill({
          status: 503,
          json: {
            code: 'UNAVAILABLE',
            message: 'Menu service is temporarily unavailable.',
            requestId: 'fixture-unavailable',
          },
        });
      } else {
        const menu = structuredClone(phase1Fixtures.publicMenu);
        await route.fulfill({
          json: {
            ...menu,
            theme: { ...menu.theme, themeId: 'emergency', source: 'emergency' },
            guest: { canJoin: false, pinRequired: false },
          },
        });
      }
      return;
    }
    if (path.endsWith('/auth/login')) {
      await route.fulfill({
        json: {
          status: 'authenticated',
          kind: 'staff',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          accessToken: 's'.repeat(43),
        },
      });
      return;
    }
    if (path.endsWith('/tables')) {
      await route.fulfill({ json: { items: [], nextCursor: null } });
      return;
    }
    await route.fulfill({
      status: 403,
      json: {
        code: 'FORBIDDEN',
        message: 'Permission denied.',
        requestId: 'fixture-denied',
      },
    });
  });
  await page.goto(at('customer') + '/#qr=' + 'q'.repeat(43));
  await expect(page.getByRole('alert')).toContainText(
    'temporarily unavailable',
  );
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(
    page.getByText('Showing the accessible fallback menu.'),
  ).toBeVisible();
  await expect(page.getByText('Dining session closed')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Tandoori Paneer' }),
  ).toBeVisible();
  await reflow(page);
  await page.goto(at('customer') + '/?live=1&fixture=invalid#qr=invalid');
  await expect(
    page.getByRole('heading', { name: 'Invalid table QR' }),
  ).toBeVisible();
  await page.goto(at('restaurant') + '/?live=1');
  await signIn(page, owner);
  await page.getByLabel('Restaurant ID').fill(fixtureId);
  await page.getByLabel('Branch ID').fill(fixtureId);
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await expect(
    page.getByRole('heading', { name: 'Tables & QR' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Menu', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Profile & branding' }),
  ).toHaveCount(0);
  await expect(page.getByText('Add table', { exact: true })).toHaveCount(0);
  await reflow(page);
});
