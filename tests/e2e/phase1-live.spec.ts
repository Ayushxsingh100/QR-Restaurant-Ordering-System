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
import {
  automationDefaults,
  defaultVisualTheme,
  phase1Endpoints,
  phase1Fixtures,
  policyDefaults,
} from '@dineflow/contracts';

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

async function setup(
  context: BrowserContext,
  ordering = false,
  business = false,
  automation = false,
) {
  const db = new PGlite();
  for (const migration of [
    '0001_foundation',
    '0002_phase1',
    ...(ordering ? ['0003_phase2_ordering'] : []),
    ...(business ? ['0004_phase3_business'] : []),
    ...(automation ? ['0005_phase4_automation'] : []),
    ...(automation ? ['0006_phase5_release'] : []),
  ]) {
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
  let loseOrderResponse = false;
  let delayCapabilities: Promise<void> | undefined;
  const app = await buildApp(false, {
    ordering,
    business,
    automation,
    releaseStorage: automation,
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
    if (url.pathname === '/v1/capabilities' && delayCapabilities) {
      const delay = delayCapabilities;
      delayCapabilities = undefined;
      await delay;
    }
    const payload = req.postDataBuffer();
    const response = await app.inject({
      method: req.method() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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
    if (
      loseOrderResponse &&
      url.pathname === '/v1/public/guests/orders' &&
      req.method() === 'POST' &&
      response.statusCode === 201
    ) {
      loseOrderResponse = false;
      await route.abort('connectionreset');
      return;
    }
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
    dropNextOrderResponse: () => {
      loseOrderResponse = true;
    },
    delayNextCapabilities: (delay: Promise<void>) => {
      delayCapabilities = delay;
    },
    close: async () => {
      await context.unrouteAll({ behavior: 'wait' });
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
    const founderNavigation = page.getByRole('button', {
      name: 'Open navigation',
    });
    if (await founderNavigation.isVisible()) await founderNavigation.click();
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
      .getByLabel('Invitation code')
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
    const staffNavigation = staff.getByRole('button', {
      name: 'Open navigation',
    });
    if (await staffNavigation.isVisible()) await staffNavigation.click();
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
    await staff.getByLabel('Price', { exact: true }).fill('325');
    await staff.getByLabel('Dietary classification').selectOption('vegetarian');
    await staff.getByText('Advanced options', { exact: true }).click();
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
    await staff.getByLabel('Choose photo (up to 2 MB)').setInputFiles({
      name: 'fixture-paneer.jpg',
      mimeType: 'image/jpeg',
      buffer: image,
    });
    await expect(
      staff.getByText('Image uploaded. Save the item to attach it.'),
    ).toBeVisible();
    await staff.getByRole('button', { name: 'Add variant' }).click();
    await staff.getByLabel('Variant name 1').fill('Large');
    await staff.getByLabel('Price adjustment').fill('75');
    await staff.getByRole('button', { name: 'Create item' }).click();
    await expect(staff.getByText('Menu item created.')).toBeVisible();
    await staff.getByRole('button', { name: 'Close New menu item' }).click();
    await expect(
      staff.getByRole('switch', { name: 'Accept orders for Tandoori Paneer' }),
    ).toBeChecked();
    if (await staffNavigation.isVisible()) await staffNavigation.click();
    await staff.getByRole('button', { name: 'Tables & QR' }).click();
    await staff.getByText('Add table', { exact: true }).click();
    await staff.getByLabel('Table label').fill('Table 08');
    await staff.getByLabel('Seats').fill('4');
    const tableResponse = staff.waitForResponse(
      (response) =>
        response.url().endsWith('/tables') &&
        response.request().method() === 'POST',
    );
    await staff.getByRole('button', { name: 'Create table' }).click();
    const table = phase1Endpoints.createTable.response.parse(
      await (await tableResponse).json(),
    );
    const tableCard = staff.getByRole('button', { name: /^Table 08/ });
    await tableCard.click();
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
    await staff.getByRole('button', { name: 'Close Table 08' }).click();
    await staff.getByText('Add table', { exact: true }).click();
    await capture(staff, info, 'restaurant-tables');

    const guest = await context.newPage();
    if (info.project.name === 'mobile')
      await guest.setViewportSize({ width: 320, height: 720 });
    await guest.goto(link.url);
    await expect(guest.getByText('Dining session closed')).toBeVisible();
    await expect(guest).not.toHaveURL(/#qr=/);
    const dining = phase1Endpoints.openDining.response.parse(
      (
        await backend.app.inject({
          method: 'POST',
          url: branchPath + '/tables/' + table.id + '/sessions',
          headers: ownerHeaders,
          payload: { durationMinutes: 90, requirePin: true },
        })
      ).json(),
    );
    await guest.goto(link.url);
    await guest.getByRole('button', { name: 'Enter table PIN' }).click();
    await guest.getByLabel('Temporary guest PIN').fill(dining.joinPin ?? '');
    await guest.getByRole('button', { name: 'Join table' }).click();
    await expect(guest.getByText('Joined Table 08')).toBeVisible();
    await guest.getByRole('button', { name: 'Open Tandoori Paneer' }).click();
    await expect(guest.getByText('Allergens: Milk')).toBeVisible();
    await guest.getByRole('radio', { name: /Large/ }).check();
    await guest.getByRole('button', { name: /^Add to order/ }).click();
    await guest.getByRole('button', { name: /View cart/ }).click();
    await expect(guest.getByText(/Estimated total.*400/)).toBeVisible();
    await expect(
      guest.getByText(/Order submission is not available yet/),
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
      await expect(guest.locator('.menu-photo img')).toHaveJSProperty(
        'complete',
        true,
      );
      await reflow(guest);
      if (info.project.name === 'desktop') await accessibility(guest);
      await capture(guest, info, 'customer-' + item.id);
    }
    await tableCard.click();
    await staff
      .getByText('QR security (only if compromised)', { exact: true })
      .click();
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
      kitchen.getByRole('heading', { name: 'Kitchen sign in' }),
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

test('Phase 2 persists a QR order through kitchen and service with safe retries', async ({
  context,
  page,
}, info) => {
  test.skip(
    info.project.name !== 'desktop',
    'The customer is resized to 320 px within this workflow.',
  );
  test.setTimeout(120_000);
  const backend = await setup(context, true, true, true);
  try {
    async function call<K extends keyof typeof phase1Endpoints>(
      key: K,
      url: string = phase1Endpoints[key].path,
      payload?: object,
      token?: string,
      extra: Record<string, string> = {},
    ): Promise<ReturnType<(typeof phase1Endpoints)[K]['response']['parse']>> {
      const endpoint = phase1Endpoints[key];
      const response = await backend.app.inject({
        method: endpoint.method,
        url,
        headers: {
          ...extra,
          ...(token ? { authorization: 'Bearer ' + token } : {}),
        },
        ...(payload ? { payload } : {}),
      });
      expect(response.statusCode, response.body).toBe(
        'code' in endpoint ? endpoint.code : 200,
      );
      return endpoint.response.parse(response.json()) as ReturnType<
        (typeof phase1Endpoints)[K]['response']['parse']
      >;
    }
    const login = await call('login', undefined, { email: founder, password });
    if (login.status === 'authenticated')
      throw new Error('Expected founder enrollment');
    const setup = await call('enrollMfa', undefined, {
      challenge: login.challenge,
      setupCode: backend.setupCode,
    });
    const platform = await call('verifyMfa', undefined, {
      challenge: login.challenge,
      code: URI.parse(setup.uri).generate(),
    });
    const profile = {
      name: 'Ordering Test',
      slug: 'ordering-test',
      contactEmail: null,
      contactPhone: null,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      language: 'en-IN',
      hours: [],
      branding: {
        displayName: 'Ordering Test',
        tagline: '',
        logoMediaId: null,
      },
    };
    const branch = {
      name: 'Main room',
      timezone: 'Asia/Kolkata',
      active: true,
    };
    const org = await call(
      'onboard',
      undefined,
      {
        profile,
        branch,
        owner: { email: owner, name: 'Test owner' },
        mode: 'standalone',
      },
      platform.accessToken,
      { 'idempotency-key': 'order-workflow-onboard-1' },
    );
    await call('acceptInvite', undefined, {
      invitationToken: org.ownerInvitation.invitationToken,
      password,
    });
    const staff = await call('login', undefined, { email: owner, password });
    if (staff.status !== 'authenticated')
      throw new Error('Expected staff session');
    const base = '/v1/restaurants/' + org.restaurant.id;
    const scoped = base + '/branches/' + org.branch.id;
    const other = await call(
      'createBranch',
      base + '/branches',
      { ...branch, name: 'Other room' },
      staff.accessToken,
      { 'x-dineflow-branch': org.branch.id },
    );
    const accounts = {
      kitchen: 'cook@example.test',
      waiter: 'waiter@example.test',
    } as const;
    for (const [role, email] of Object.entries(accounts)) {
      const invite = await call(
        'inviteStaff',
        scoped + '/staff/invitations',
        { email, name: role, role },
        staff.accessToken,
      );
      await call('acceptInvite', undefined, {
        invitationToken: invite.invitationToken,
        password,
      });
    }
    const waiter = await call('login', undefined, {
      email: accounts.waiter,
      password,
    });
    if (waiter.status !== 'authenticated')
      throw new Error('Expected waiter session');
    const category = await call(
      'createCategory',
      scoped + '/menu/categories',
      { name: 'Hot kitchen', sortOrder: 0, visible: true },
      staff.accessToken,
    );
    const itemBody = {
      categoryId: category.id,
      name: 'Paneer bowl',
      description: 'Rice and paneer',
      priceMinor: 25000,
      sortOrder: 0,
      diet: 'vegetarian',
      allergens: ['Milk'],
      imageId: null,
      visible: true,
      available: true,
      unavailableUntil: null,
      weeklyAvailability: [],
      variants: [{ name: 'Large', priceDeltaMinor: 5000 }],
      modifierGroups: [
        {
          name: 'Sauce',
          minimum: 1,
          maximum: 1,
          options: [{ name: 'Mint', priceDeltaMinor: 1000 }],
        },
      ],
    };
    const item = await call(
      'createItem',
      scoped + '/menu/items',
      itemBody,
      staff.accessToken,
    );
    await call(
      'setItemStation',
      scoped + '/menu/items/' + item.id + '/station',
      { station: 'Tandoor' },
      staff.accessToken,
    );
    const table = await call(
      'createTable',
      scoped + '/tables',
      {
        label: 'Table 1',
        seats: 4,
        active: true,
        available: true,
        sortOrder: 0,
        floor: null,
      },
      staff.accessToken,
    );
    const qr = await call(
      'getQr',
      scoped + '/tables/' + table.id + '/qr',
      undefined,
      staff.accessToken,
    );
    const dining = await call(
      'openDining',
      scoped + '/tables/' + table.id + '/sessions',
      { durationMinutes: 45, requirePin: true },
      staff.accessToken,
    );
    const pin = dining.joinPin;
    if (!pin) throw new Error('Expected a guest PIN');

    await page.setViewportSize({ width: 320, height: 740 });
    let resumeCapabilities!: () => void;
    const pendingCapabilities = new Promise<void>((resolve) => {
      resumeCapabilities = resolve;
    });
    backend.delayNextCapabilities(pendingCapabilities);
    try {
      await page.goto(qr.url);
      await expect(page.getByText('Checking table access…')).toBeVisible();
      await expect(page.getByLabel('Temporary guest PIN')).toHaveCount(0);
    } finally {
      resumeCapabilities();
    }
    await page.getByRole('button', { name: 'Enter table PIN' }).click();
    await page.getByLabel('Temporary guest PIN').fill(pin);
    const admitted = page.waitForResponse((response) =>
      response.url().endsWith('/v1/public/guests/join'),
    );
    await page.getByRole('button', { name: 'Join table' }).click();
    const guest = phase1Endpoints.joinDining.response.parse(
      await (await admitted).json(),
    );
    await page.getByRole('button', { name: 'हिन्दी' }).click();
    await expect(page.getByText('कार्ट', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await page
      .getByRole('button', { name: /^Open / })
      .first()
      .click();
    await page.getByRole('radio', { name: /Large/ }).check();
    await page.getByRole('checkbox', { name: /Mint/ }).check();
    await page.getByRole('button', { name: /^Add one / }).click();
    await page.getByLabel('Cooking instructions').fill('No garnish');
    await page.getByRole('button', { name: /^Add to order/ }).click();
    await page.getByRole('button', { name: /View cart/ }).click();
    await expect(page.getByText(/Order total.*620/)).toBeVisible();
    await reflow(page);

    const kitchen = await context.newPage();
    await kitchen.goto(at('kitchen') + '/?live=1');
    await signIn(kitchen, accounts.kitchen);
    await kitchen.getByLabel('Restaurant ID').fill(org.restaurant.id);
    await kitchen.getByLabel('Branch ID').fill(org.branch.id);
    await kitchen.getByRole('button', { name: 'Open workspace' }).click();
    await expect(
      kitchen.getByText('Nothing here. New orders show up with a sound.'),
    ).toBeVisible();

    backend.dropNextOrderResponse();
    await page.getByRole('button', { name: /^Send to kitchen/ }).click();
    await expect(
      page.getByRole('button', { name: /^Retry same order/ }),
    ).toBeEnabled();
    await expect(page.getByText(/Order received · DF-/)).toHaveCount(0);
    const confirmed = page.waitForResponse(
      (response) =>
        response.url().endsWith('/v1/public/guests/orders') &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /^Retry same order/ }).click();
    const order = phase1Endpoints.orderSubmission.response.parse(
      await (await confirmed).json(),
    );
    expect(order.totalMinor).toBe(62000);
    expect(order.lines[0]).toMatchObject({
      quantity: 2,
      unitMinor: 31000,
      choices: ['Large', 'Mint'],
      instructions: 'No garnish',
      station: 'Tandoor',
    });
    const firstHistory = await call(
      'guestOrders',
      undefined,
      undefined,
      guest.guestToken,
    );
    expect(firstHistory.items.map((o) => o.id)).toEqual([order.id]);
    const occupancy = await call(
      'roomTables',
      scoped + '/operations/tables',
      undefined,
      waiter.accessToken,
    );
    expect(occupancy.items[0]?.session).toMatchObject({
      id: dining.id,
      orderCount: 1,
      unfinished: 1,
      orderedMinor: 62000,
    });
    await expect(
      page.getByText('Order received · ' + order.reference),
    ).toBeVisible();
    const track = page.getByRole('status').filter({ hasText: order.reference });
    await expect(
      kitchen.getByRole('article', { name: 'Order ' + order.reference }),
    ).toBeVisible({ timeout: 15000 });
    await reflow(kitchen);

    const close = await backend.app.inject({
      method: 'POST',
      url: scoped + '/sessions/' + dining.id + '/close',
      headers: { authorization: 'Bearer ' + staff.accessToken },
    });
    expect(close.statusCode).toBe(409);
    const acceptBody = { action: 'accept', version: order.version };
    for (const [scope, token, denied] of [
      [scoped, waiter.accessToken, 403],
      [base + '/branches/' + other.id, staff.accessToken, 404],
      [
        '/v1/restaurants/10000000-0000-4000-8000-000000000001/branches/20000000-0000-4000-8000-000000000001',
        staff.accessToken,
        403,
      ],
    ] as const) {
      const result = await backend.app.inject({
        method: 'POST',
        url: scope + '/orders/' + order.id + '/action',
        headers: { authorization: 'Bearer ' + token },
        payload: acceptBody,
      });
      expect(result.statusCode).toBe(denied);
    }
    const ticket = kitchen.getByRole('article', {
      name: 'Order ' + order.reference,
    });
    await expect(ticket.getByText('No garnish')).toBeVisible();
    await ticket.getByRole('button', { name: 'Refuse', exact: true }).click();
    await expect(
      ticket.getByText('Refuse this order? The table will be told.'),
    ).toBeVisible();
    await expect(ticket.getByLabel('Reason')).toHaveAttribute('required', '');
    await ticket.getByLabel('Reason').fill('Out of ingredients');
    const refused = kitchen.waitForResponse(
      (response) =>
        response.url().endsWith('/orders/' + order.id + '/action') &&
        response.ok(),
    );
    await ticket.getByRole('button', { name: 'Yes, refuse' }).click();
    expect(
      phase1Endpoints.orderAction.response.parse(await (await refused).json())
        .status,
    ).toBe('rejected');
    const undoneRefusal = kitchen.waitForResponse(
      (response) =>
        response.url().endsWith('/orders/' + order.id + '/kitchen-undo') &&
        response.ok(),
    );
    await kitchen.getByRole('button', { name: 'Undo', exact: true }).click();
    const restored = phase1Endpoints.kitchenUndo.response.parse(
      await (await undoneRefusal).json(),
    );
    expect(restored.status).toBe('submitted');
    expect(restored.lines.map((line) => line.status)).toEqual(['queued']);
    await ticket.getByRole('button', { name: 'Start cooking' }).click();
    const cook = await call('login', undefined, {
      email: accounts.kitchen,
      password,
    });
    if (cook.status !== 'authenticated')
      throw new Error('Expected kitchen session');
    const accepted = await call(
      'staffOrders',
      scoped + '/orders',
      undefined,
      cook.accessToken,
    );
    const acceptedOrder = accepted.items.find((entry) => entry.id === order.id);
    if (!acceptedOrder?.lines[0])
      throw new Error('Expected an accepted kitchen item');
    const kitchenPath =
      scoped +
      '/orders/' +
      order.id +
      '/items/' +
      acceptedOrder.lines[0].id +
      '/action';
    const prepare = { action: 'prepare', version: acceptedOrder.version };
    const replayKey = { 'idempotency-key': 'phase-five-kitchen-prepare' };
    const prepared = await call(
      'kitchenTicketProcessing',
      kitchenPath,
      prepare,
      cook.accessToken,
      replayKey,
    );
    const replayed = await call(
      'kitchenTicketProcessing',
      kitchenPath,
      prepare,
      cook.accessToken,
      replayKey,
    );
    expect(replayed).toEqual(prepared);
    const wrongReplay = await backend.app.inject({
      method: 'POST',
      url: kitchenPath,
      payload: { action: 'ready', version: prepared.version },
      headers: { ...replayKey, authorization: 'Bearer ' + cook.accessToken },
    });
    expect(wrongReplay.statusCode).toBe(409);
    await expect(ticket).toHaveAttribute(
      'data-order-version',
      String(prepared.version),
      { timeout: 15000 },
    );
    await ticket.getByRole('button', { name: 'Food is ready' }).click();
    await expect(
      ticket.getByText('Ready to serve', { exact: true }),
    ).toBeVisible();

    await expect(
      ticket.getByRole('button', { name: 'Served', exact: true }),
    ).toBeDisabled();

    const service = await context.newPage();
    await service.setViewportSize({ width: 390, height: 820 });
    await service.goto(at('restaurant') + '/?live=1');
    await signIn(service, accounts.waiter);
    await service.getByLabel('Restaurant ID').fill(org.restaurant.id);
    await service.getByLabel('Branch ID').fill(org.branch.id);
    await service.getByRole('button', { name: 'Open workspace' }).click();
    const waiterTicket = service.getByRole('article', {
      name: 'Order ' + order.reference,
    });
    await waiterTicket
      .getByRole('button', { name: 'Mark item served' })
      .click();
    await expect(
      track.getByRole('listitem').filter({ hasText: 'Served' }),
    ).toHaveAttribute('aria-current', 'step', { timeout: 16000 });
    await page.getByRole('button', { name: /^Table service/ }).click();

    const water = page.waitForResponse(
      (response) =>
        response.url().endsWith('/v1/public/guests/service-requests') &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /^Request water/ }).click();
    const requested = phase1Endpoints.requestService.response.parse(
      await (await water).json(),
    );
    const duplicate = await call(
      'requestService',
      undefined,
      { kind: 'water' },
      guest.guestToken,
    );
    expect(duplicate.id).toBe(requested.id);
    const staffFeed = await call(
      'staffNotifications',
      scoped + '/automation/notifications',
      undefined,
      staff.accessToken,
    );
    expect(
      staffFeed.items.filter((item) => item.reference === requested.id),
    ).toEqual([
      expect.objectContaining({ kind: 'service_request', read: false }),
    ]);
    const guestFeed = await call(
      'guestNotifications',
      undefined,
      undefined,
      guest.guestToken,
    );
    const ready = guestFeed.items.find((item) => item.kind === 'kitchen_ready');
    expect(ready).toBeTruthy();
    if (!ready) throw new Error('Expected a kitchen ready notification');
    await call(
      'guestReadNotification',
      undefined,
      { id: ready.id },
      guest.guestToken,
    );
    expect(
      (
        await call('guestNotifications', undefined, undefined, guest.guestToken)
      ).items.find((item) => item.id === ready.id)?.read,
    ).toBe(true);
    await service
      .getByRole('button', { name: 'Service requests', exact: true })
      .click();
    await service
      .getByRole('button', { name: 'Acknowledge', exact: true })
      .click();
    await service
      .getByRole('button', { name: 'Complete request', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: /^Request water.*Completed/ }),
    ).toBeVisible({ timeout: 20000 });
    const bill = await call(
      'requestService',
      undefined,
      { kind: 'bill' },
      guest.guestToken,
    );
    expect(bill.kind).toBe('bill');
    const billPath = scoped + '/service-requests/' + bill.id + '/action';
    await call(
      'serviceAction',
      billPath,
      { action: 'acknowledge' },
      waiter.accessToken,
    );
    expect(
      (
        await call(
          'serviceAction',
          billPath,
          { action: 'complete' },
          waiter.accessToken,
        )
      ).status,
    ).toBe('fulfilled');
    await reflow(service);

    const guestB = await call('joinDining', undefined, {
      qrToken: qr.token,
      pin,
    });
    expect(
      (
        await call(
          'guestNotifications',
          undefined,
          undefined,
          guestB.guestToken,
        )
      ).items,
    ).toHaveLength(0);
    const lines = [
      {
        itemId: item.id,
        variantId: item.variants[0]?.id ?? null,
        optionIds: [item.modifierGroups[0]?.options[0]?.id],
        quantity: 1,
        instructions: '',
      },
    ];
    const quote = await call(
      'orderQuote',
      undefined,
      { lines },
      guest.guestToken,
    );
    const valid = {
      lines,
      revision: quote.revision,
      expectedTotalMinor: quote.totalMinor,
    };
    const round = await call(
      'orderSubmission',
      undefined,
      valid,
      guest.guestToken,
      { 'idempotency-key': 'second-round-first-guest' },
    );
    const again = await call(
      'orderSubmission',
      undefined,
      valid,
      guest.guestToken,
      { 'idempotency-key': 'second-round-first-guest' },
    );
    expect(again.id).toBe(round.id);
    const otherOrder = await call(
      'orderSubmission',
      undefined,
      valid,
      guestB.guestToken,
      { 'idempotency-key': 'first-round-second-guest' },
    );
    expect(
      (
        await call('guestOrders', undefined, undefined, guestB.guestToken)
      ).items.map((o) => o.id),
    ).toEqual([otherOrder.id]);
    const wrongPrice = await backend.app.inject({
      method: 'POST',
      url: phase1Endpoints.orderSubmission.path,
      headers: {
        authorization: 'Bearer ' + guestB.guestToken,
        'idempotency-key': 'invalid-price-second-guest',
      },
      payload: { ...valid, expectedTotalMinor: 1 },
    });
    expect(wrongPrice.statusCode).toBe(409);
    await call(
      'updateItem',
      scoped + '/menu/items/' + item.id,
      { ...itemBody, available: false },
      staff.accessToken,
    );
    const stale = await backend.app.inject({
      method: 'POST',
      url: phase1Endpoints.orderQuote.path,
      headers: { authorization: 'Bearer ' + guestB.guestToken },
      payload: { lines },
    });
    expect(stale.statusCode).toBe(409);
    expect(
      (await call('guestOrders', undefined, undefined, guest.guestToken)).items,
    ).toHaveLength(2);
    await call(
      'submitFeedback',
      undefined,
      { rating: 5, comment: 'Synthetic fixture' },
      guest.guestToken,
    );
    const override = await call(
      'closeDiningException',
      scoped + '/sessions/' + dining.id + '/close-exception',
      { reason: 'Synthetic venue closure test' },
      staff.accessToken,
    );
    expect(override.status).toBe('closed');
    const closed = await backend.app.inject({
      url: phase1Endpoints.guestOrders.path,
      headers: { authorization: 'Bearer ' + guest.guestToken },
    });
    expect(closed.statusCode).toBe(409);
    const regular = await call(
      'openDining',
      scoped + '/tables/' + table.id + '/sessions',
      {
        durationMinutes: 60,
        requirePin: false,
      },
      staff.accessToken,
    );
    expect(
      (
        await call(
          'closeDining',
          scoped + '/sessions/' + regular.id + '/close',
          undefined,
          staff.accessToken,
        )
      ).status,
    ).toBe('closed');
    expect(
      (
        await call(
          'getQr',
          scoped + '/tables/' + table.id + '/qr',
          undefined,
          staff.accessToken,
        )
      ).token,
    ).toBe(qr.token);
  } finally {
    await backend.close();
  }
});

test('Phase 3 manages a restaurant on the verified operational and publishing APIs', async ({
  context,
  page,
}, info) => {
  test.skip(
    info.project.name !== 'desktop',
    'This workflow includes a 320 px customer check and desktop administration.',
  );
  test.setTimeout(120_000);
  const backend = await setup(context, true, true, true);
  try {
    async function call<K extends keyof typeof phase1Endpoints>(
      key: K,
      url: string = phase1Endpoints[key].path,
      payload?: object,
      token?: string,
      headers: Record<string, string> = {},
    ): Promise<ReturnType<(typeof phase1Endpoints)[K]['response']['parse']>> {
      const endpoint = phase1Endpoints[key];
      const response = await backend.app.inject({
        url,
        method: endpoint.method,
        headers: {
          ...headers,
          ...(token ? { authorization: 'Bearer ' + token } : {}),
        },
        ...(payload ? { payload } : {}),
      });
      expect(response.statusCode, response.body).toBe(
        'code' in endpoint ? endpoint.code : 200,
      );
      return endpoint.response.parse(response.json()) as ReturnType<
        (typeof phase1Endpoints)[K]['response']['parse']
      >;
    }
    await page.goto(at('founder') + '/?live=1');
    await signIn(page, founder);
    await page.getByLabel('Founder setup code').fill(backend.setupCode);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const uri = await page.locator('output').textContent();
    if (!uri) throw new Error('MFA enrollment URI unavailable');
    await page
      .getByLabel('Six-digit authenticator code')
      .fill(URI.parse(uri.trim()).generate());
    const auth = page.waitForResponse((r) =>
      r.url().endsWith('/v1/auth/mfa/verify'),
    );
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const platform = phase1Endpoints.verifyMfa.response.parse(
      await (await auth).json(),
    );
    await expect(
      page.getByRole('heading', { name: 'Restaurants', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Platform dashboard' }),
    ).toBeVisible();

    const profile = {
      name: 'Studio Test Cafe',
      slug: 'studio-test-cafe',
      contactEmail: null,
      contactPhone: null,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      language: 'en-IN',
      hours: [],
      branding: {
        displayName: 'Studio Test Cafe',
        tagline: '',
        logoMediaId: null,
      },
    };
    const branch = {
      name: 'Main branch',
      timezone: 'Asia/Kolkata',
      active: true,
    };
    const add = async (slug: string, email: string) =>
      call(
        'onboard',
        undefined,
        {
          profile: { ...profile, slug },
          branch,
          owner: { email, name: 'Test owner' },
          mode: 'standalone',
        },
        platform.accessToken,
        { 'idempotency-key': 'studio-onboard-' + slug },
      );
    const org = await add(profile.slug, owner);
    const second = await add('other-studio-test', 'other-owner@example.test');
    await call('acceptInvite', undefined, {
      invitationToken: org.ownerInvitation.invitationToken,
      password,
    });
    const staff = await call('login', undefined, { email: owner, password });
    if (staff.status !== 'authenticated')
      throw new Error('Expected restaurant owner');
    const base = '/v1/restaurants/' + org.restaurant.id;
    const scope = base + '/branches/' + org.branch.id;
    const platformTenant =
      '/v1/business/founder/restaurants/' + org.restaurant.id;
    const founderHeaders = { authorization: 'Bearer ' + platform.accessToken };
    const ownerHeaders = { authorization: 'Bearer ' + staff.accessToken };
    const setupProvider = await call(
      'saveOwnerIntegration',
      scope + '/automation/integration',
      {
        organizationRef: 'test-org',
        branchRef: 'test-branch',
        secretAlias: 'SYNTHETIC_PROVIDER_ALIAS',
        enabled: true,
      },
      staff.accessToken,
    );
    expect(setupProvider.health).toBe('unverified');
    expect(JSON.stringify(setupProvider)).not.toContain(
      'SYNTHETIC_PROVIDER_ALIAS',
    );
    const checkedProvider = await call(
      'checkOwnerIntegration',
      scope + '/automation/integration/check',
      undefined,
      staff.accessToken,
    );
    expect(checkedProvider.checkedAt).not.toBeNull();
    expect(
      checkedProvider.capabilities.every(
        (item) => item.status === 'unverified',
      ),
    ).toBe(true);
    const unrelated = await backend.app.inject({
      method: 'GET',
      url:
        '/v1/restaurants/' +
        second.restaurant.id +
        '/branches/' +
        second.branch.id +
        '/automation/integration',
      headers: ownerHeaders,
    });
    expect(unrelated.statusCode).toBe(403);
    const unqualified = await backend.app.inject({
      method: 'PUT',
      url:
        '/v1/founder/restaurants/' +
        org.restaurant.id +
        '/branches/' +
        org.branch.id +
        '/integration/mode',
      headers: founderHeaders,
      payload: { mode: 'smartdukaan' },
    });
    expect(unqualified.statusCode).toBe(409);
    await call(
      'saveAutomation',
      scope + '/automation',
      {
        ...automationDefaults,
        displayEnabled: true,
        whatsapp: '+919876543210',
        message: 'Hello from the synthetic menu',
      },
      staff.accessToken,
    );
    const automation = await call(
      'branchAutomation',
      scope + '/automation',
      undefined,
      staff.accessToken,
    );
    expect(automation.displayUrl).toBeNull();
    expect(automation.settings.displayEnabled).toBe(false);
    expect(automation.settings.recommendations).toEqual([]);
    const retiredDisplay = await backend.app.inject({
      url: '/v1/public/displays/' + org.branch.id,
    });
    expect(retiredDisplay.statusCode).toBe(404);
    await call(
      'saveFounderDemo',
      undefined,
      { enabled: true },
      platform.accessToken,
    );
    expect(await call('publicDemo')).toEqual({ enabled: true });
    const stations = { names: ['Grill', 'Cold station'] };
    await call(
      'setKitchenStations',
      scope + '/business/kitchen-stations',
      stations,
      staff.accessToken,
    );
    expect(
      await call(
        'listKitchenStations',
        scope + '/business/kitchen-stations',
        undefined,
        staff.accessToken,
      ),
    ).toEqual(stations);
    const branchOwners = await call(
      'branchOwners',
      platformTenant + '/branches/' + org.branch.id + '/owners',
      undefined,
      platform.accessToken,
    );
    expect(branchOwners.items).toEqual([
      expect.objectContaining({ email: owner, active: true }),
    ]);
    const table = await call(
      'createTable',
      scope + '/tables',
      {
        label: 'Window 1',
        seats: 4,
        active: true,
        available: true,
        sortOrder: 0,
        floor: null,
      },
      staff.accessToken,
    );
    await call(
      'floorLayout',
      scope + '/business/floor',
      { id: table.id, x: 28, y: 42 },
      staff.accessToken,
    );
    const tables = await call(
      'listTables',
      scope + '/tables',
      undefined,
      staff.accessToken,
    );
    expect(tables.items[0]?.floor).toEqual({ x: 28, y: 42 });
    const bulk = await call(
      'bulkQr',
      scope + '/business/qr',
      { ids: [table.id] },
      staff.accessToken,
    );
    const qr = await call(
      'getQr',
      scope + '/tables/' + table.id + '/qr',
      undefined,
      staff.accessToken,
    );
    expect(bulk.cards[0]?.url).toBe(qr.url);
    const policy = {
      ...policyDefaults,
      maxTables: 1,
      delegateThemes: true,
      hidePlatformAllowed: true,
    };
    const forbidden = await backend.app.inject({
      method: 'PUT',
      url: platformTenant + '/entitlements',
      payload: policy,
      headers: ownerHeaders,
    });
    expect(forbidden.statusCode).toBe(403);
    await call(
      'putBusinessPolicy',
      platformTenant + '/entitlements',
      policy,
      platform.accessToken,
    );
    const limited = await backend.app.inject({
      method: 'POST',
      url: scope + '/tables',
      payload: {
        label: 'Another table',
        seats: 2,
        active: true,
        available: true,
        sortOrder: 0,
        floor: null,
      },
      headers: ownerHeaders,
    });
    expect(limited.statusCode).toBe(409);

    const dashboard = await context.newPage();
    await dashboard.goto(at('restaurant') + '/?live=1');
    await signIn(dashboard, owner);
    await dashboard.getByLabel('Restaurant ID').fill(org.restaurant.id);
    await dashboard.getByLabel('Branch ID').fill(org.branch.id);
    await dashboard.getByRole('button', { name: 'Open workspace' }).click();
    await expect(
      dashboard.getByRole('heading', {
        name: 'Order value today',
        exact: true,
      }),
    ).toBeVisible();
    await expect(dashboard.locator('.business-style')).toHaveAttribute(
      'data-workspace-template',
      'classic',
    );
    await dashboard
      .getByRole('button', { name: 'Appearance', exact: true })
      .click();
    await dashboard.getByRole('radio', { name: /Street Market/ }).check();
    await dashboard.getByRole('button', { name: 'Save appearance' }).click();
    await expect(dashboard.locator('.business-style')).toHaveAttribute(
      'data-workspace-template',
      'street-market',
    );
    const savedAppearance = await call(
      'appearanceSettings',
      scope + '/business/appearance',
      undefined,
      staff.accessToken,
    );
    expect(savedAppearance.appearance.template).toBe('street-market');
    const deniedAppearance = await backend.app.inject({
      method: 'PUT',
      url:
        '/v1/restaurants/' +
        second.restaurant.id +
        '/branches/' +
        second.branch.id +
        '/business/brand',
      payload: { appearance: savedAppearance.appearance },
      headers: ownerHeaders,
    });
    expect(deniedAppearance.statusCode).toBe(403);
    await dashboard.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(
      dashboard.getByRole('heading', { name: 'Tables right now' }),
    ).toBeVisible();
    await reflow(dashboard);
    await capture(dashboard, info, 'street-market-owner');
    await dashboard.setViewportSize({ width: 320, height: 720 });
    await reflow(dashboard);
    await capture(dashboard, info, 'street-market-owner-mobile');
    await dashboard.setViewportSize({ width: 1280, height: 720 });

    const kitchenTemplate = await context.newPage();
    await kitchenTemplate.goto(
      at('kitchen') +
        '/?live=1&restaurant=' +
        org.restaurant.id +
        '&location=' +
        org.branch.id,
    );
    await signIn(kitchenTemplate, owner);
    await expect(kitchenTemplate.locator('.k2-board')).toHaveAttribute(
      'data-workspace-template',
      'street-market',
    );
    await expect(kitchenTemplate.locator('.k2-board')).toHaveAttribute(
      'data-theme',
      'dark',
    );
    await reflow(kitchenTemplate);
    await capture(kitchenTemplate, info, 'street-market-kitchen');
    await kitchenTemplate.close();

    await dashboard
      .getByRole('button', { name: 'Appearance', exact: true })
      .click();
    await expect(
      dashboard.getByRole('radio', { name: /Street Market/ }),
    ).toBeChecked();
    await dashboard.getByRole('radio', { name: /Classic/ }).check();
    await dashboard.getByRole('button', { name: 'Save appearance' }).click();
    await expect(dashboard.locator('.business-style')).toHaveAttribute(
      'data-workspace-template',
      'classic',
    );
    await dashboard.getByRole('button', { name: 'Today', exact: true }).click();
    await dashboard
      .getByRole('button', { name: 'Analytics', exact: true })
      .click();
    await expect(
      dashboard.getByRole('heading', { name: 'Peak ordering hours' }),
    ).toBeVisible();
    await reflow(dashboard);
    const report = await call(
      'businessAnalytics',
      scope + '/business/analytics?from=2026-01-01&to=2026-01-31',
      undefined,
      staff.accessToken,
    );
    expect(report.orders).toBe(0);
    const csv = await call(
      'operationalExport',
      scope + '/business/export?from=2026-01-01&to=2026-01-31',
      undefined,
      staff.accessToken,
    );
    expect(csv.csv).toContain('Operational ordered minor units');

    const grant = await call(
      'grantSupport',
      scope + '/business/support',
      { reason: 'Review the branch operational report', minutes: 15 },
      staff.accessToken,
    );
    const support =
      platformTenant + '/branches/' + org.branch.id + '/support/' + grant.id;
    await call(
      'founderSupport',
      support,
      { from: '2026-01-01', to: '2026-01-31' },
      platform.accessToken,
    );
    await call(
      'revokeSupport',
      scope + '/business/support/' + grant.id,
      undefined,
      staff.accessToken,
    );
    const denied = await backend.app.inject({
      method: 'POST',
      url: support,
      payload: { from: '2026-01-01', to: '2026-01-31' },
      headers: founderHeaders,
    });
    expect(denied.statusCode).toBe(403);
    const audit = await call(
      'founderAudit',
      '/v1/business/founder/audit?search=support.report_accessed',
      undefined,
      platform.accessToken,
    );
    expect(audit.items).toHaveLength(1);

    await page
      .getByRole('button', { name: 'Theme Studio', exact: true })
      .click();
    await page.getByText('Theme settings', { exact: true }).click();
    await page.getByLabel('Design name').fill('Studio release');
    await page.getByRole('button', { name: 'Design', exact: true }).click();
    await page.getByLabel('Cards', { exact: true }).selectOption('list');
    await page.getByRole('button', { name: 'Move menu up' }).click();
    const draftResponse = page.waitForResponse((r) =>
      r.url().endsWith('/studio/draft'),
    );
    await page.getByRole('button', { name: 'Save visual draft' }).click();
    const draft = phase1Endpoints.saveVisualDraft.response.parse(
      await (await draftResponse).json(),
    );
    expect(draft.config.cards).toBe('list');
    await page.getByRole('button', { name: 'Publish visual version' }).click();
    const releaseResponse = page.waitForResponse((r) =>
      r.url().endsWith('/studio/release'),
    );
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    expect(
      phase1Endpoints.releaseVisual.response.parse(
        await (await releaseResponse).json(),
      ).status,
    ).toBe('published');
    const key = { themeId: draft.themeId, version: draft.version };
    const assign = (id: string, theme: typeof key, expectedRevision: number) =>
      call(
        'assignTheme',
        '/v1/restaurants/' + id + '/theme-assignments',
        { branchId: null, theme, expectedRevision },
        platform.accessToken,
      );
    await assign(org.restaurant.id, key, 0);
    const next = await call(
      'saveVisualDraft',
      undefined,
      {
        themeId: draft.themeId,
        name: draft.name,
        base: draft.base,
        exclusiveRestaurantId: null,
        config: { ...draft.config, cards: 'compact' },
      },
      platform.accessToken,
    );
    await call(
      'releaseVisual',
      undefined,
      { themeId: next.themeId, version: next.version, action: 'publish' },
      platform.accessToken,
    );
    await assign(
      org.restaurant.id,
      { themeId: next.themeId, version: next.version },
      1,
    );
    expect(
      (await call('publicPresentation', undefined, { qrToken: qr.token })).theme
        ?.cards,
    ).toBe('compact');
    await assign(org.restaurant.id, key, 2);
    const guest = await context.newPage();
    await guest.setViewportSize({ width: 320, height: 720 });
    await guest.goto(qr.url);
    await expect(guest.locator('.visual-theme')).toHaveAttribute(
      'data-cards',
      'list',
    );
    await reflow(guest);

    const exclusive = await call(
      'saveVisualDraft',
      undefined,
      {
        name: 'Exclusive test',
        base: { themeId: 'studio-starter', version: '1' },
        exclusiveRestaurantId: org.restaurant.id,
        config: defaultVisualTheme,
      },
      platform.accessToken,
    );
    await call(
      'releaseVisual',
      undefined,
      {
        themeId: exclusive.themeId,
        version: exclusive.version,
        action: 'publish',
      },
      platform.accessToken,
    );
    const cross = await backend.app.inject({
      method: 'PUT',
      url: '/v1/restaurants/' + second.restaurant.id + '/theme-assignments',
      payload: {
        branchId: null,
        theme: { themeId: exclusive.themeId, version: exclusive.version },
        expectedRevision: 0,
      },
      headers: founderHeaders,
    });
    expect(cross.statusCode).toBe(403);
    await call(
      'releaseVisual',
      undefined,
      { ...key, action: 'archive' },
      platform.accessToken,
    );
    expect(
      (await call('publicMenu', undefined, { qrToken: qr.token })).theme.source,
    ).toBe('emergency');
  } finally {
    await backend.close();
  }
});
