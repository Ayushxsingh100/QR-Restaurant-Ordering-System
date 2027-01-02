import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';

const previews = 'docs/acceptance/frontend-previews';
const concepts = [
  ['modern-minimal', 'Modern Minimal', 3],
  ['royal-luxury', 'Royal Luxury', 1],
  ['traditional-indian', 'Traditional Indian', 2],
  ['fast-food', 'Fast Food', 3],
  ['cafe-classic', 'Café Classic', 2],
  ['urban-dark', 'Urban Dark', 1],
] as const;

async function verifyAccessibility(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    result.violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ target, failureSummary }) => ({
        target,
        failureSummary,
      })),
    })),
  ).toEqual([]);
}

async function verifyNoViewportOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  project = 'desktop',
) {
  if (
    process.env.DINEFLOW_CAPTURE_PREVIEWS !== '1' ||
    info.project.name !== project
  )
    return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: `${previews}/${name}.jpg`,
    type: 'jpeg',
    quality: 79,
    fullPage: true,
    animations: 'disabled',
  });
}

test('customer renders each compiled concept with accessible navigation and fixture filters', async ({
  page,
}, info) => {
  await page.goto('http://127.0.0.1:4171/?preview=1');
  const selector = page.getByRole('combobox', { name: 'Customer theme' });
  await expect(selector).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to menu' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'The menu' })).toBeFocused();
  await page.getByRole('heading', { name: 'DineFlow QR', level: 1 }).click();

  for (const [id, label, desktopColumns] of concepts) {
    await selector.selectOption({ label });
    const list = page.getByRole('list', { name: 'Menu items' });
    await expect(list).toHaveAttribute('data-layout', id);
    await expect(list.getByRole('listitem')).toHaveCount(6);
    await expect(list.locator('.menu-photo')).toHaveCount(
      id === 'cafe-classic' ? 0 : 6,
    );
    if (info.project.name === 'desktop') {
      expect(
        await list.evaluate(
          (element) =>
            getComputedStyle(element).gridTemplateColumns.split(' ').length,
        ),
      ).toBe(desktopColumns);
    }
    await verifyNoViewportOverflow(page);
    if (info.project.name === 'desktop' || id === 'modern-minimal') {
      await verifyAccessibility(page);
    }
    await capture(page, info, `customer-${id}`);
    if (id === 'modern-minimal')
      await capture(page, info, 'customer-mobile', 'mobile');
  }

  await page.getByRole('button', { name: 'Vegan only' }).click();
  await expect(
    page.getByRole('list', { name: 'Menu items' }).getByRole('listitem'),
  ).toHaveCount(2);
  await page
    .getByRole('searchbox', { name: 'Search sample dishes' })
    .fill('no-match');
  await expect(
    page.getByRole('heading', { name: 'No matching dishes' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(
    page.getByRole('list', { name: 'Menu items' }).getByRole('listitem'),
  ).toHaveCount(6);
});

test('restaurant workspace exposes accessible operational summaries and table states', async ({
  page,
}, info) => {
  await page.goto('http://127.0.0.1:4172');
  await expect(
    page.getByRole('heading', { name: 'Service overview' }),
  ).toBeVisible();
  await expect(
    page.getByText('Operational estimate', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('table', { name: 'Recent sample orders' }),
  ).toBeVisible();
  await verifyAccessibility(page);
  await verifyNoViewportOverflow(page);
  await capture(page, info, 'restaurant-administration');
  await page.getByRole('link', { name: 'Tables and floor plan' }).click();
  await expect(page).toHaveURL(/#floor-plan$/);
  await expect(
    page.getByRole('region', { name: 'Main floor' }),
  ).toBeInViewport();
});

test('kitchen has accessible modes, station queues and explicit fixture states', async ({
  page,
}, info) => {
  await page.goto('http://127.0.0.1:4173');
  await expect(page.getByText('Overdue', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Partially ready', { exact: true }),
  ).toBeVisible();
  await verifyAccessibility(page);
  await verifyNoViewportOverflow(page);
  await capture(page, info, 'kitchen-display');
  await capture(page, info, 'kitchen-tablet', 'tablet');
  await page.getByRole('combobox', { name: 'Station' }).selectOption('Bar');
  await expect(
    page
      .getByRole('region', { name: 'Sample kitchen tickets' })
      .getByRole('article'),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Ready to serve' }).click();
  await expect(
    page.getByRole('heading', { name: 'No sample tickets in this view' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Light mode' }).click();
  await expect(
    page.getByRole('button', { name: 'Light mode' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await verifyAccessibility(page);
});

test('founder studio offers accessible local preview controls and no release mutations', async ({
  page,
}, info) => {
  await page.goto('http://127.0.0.1:4174');
  await expect(
    page.getByRole('heading', { name: 'Founder Theme Studio' }),
  ).toBeVisible();
  await expect(
    page.getByText('Local preview only', { exact: true }),
  ).toBeVisible();
  await verifyAccessibility(page);
  await verifyNoViewportOverflow(page);
  await capture(page, info, 'founder-theme-studio');

  await page.getByRole('button', { name: /Urban Dark/ }).click();
  await page.getByRole('button', { name: 'Preview tablet' }).click();
  await expect(
    page.getByRole('figure', { name: 'tablet sample preview' }),
  ).toHaveClass(/sample-urban-dark/);
  await page
    .getByRole('combobox', { name: 'Layout preset' })
    .selectOption('cafe-classic');
  await expect(
    page.getByRole('figure', { name: 'tablet sample preview' }),
  ).toHaveClass(/sample-cafe-classic/);
  await page
    .getByRole('combobox', { name: 'Component density' })
    .selectOption('comfortable');
  await expect(
    page.getByRole('figure', { name: 'tablet sample preview' }),
  ).toHaveAttribute('data-density', 'comfortable');
  await page.getByRole('button', { name: 'Reset preview' }).click();
  await expect(
    page.getByRole('figure', { name: 'tablet sample preview' }),
  ).toHaveClass(/sample-urban-dark/);
  await expect(
    page.getByRole('figure', { name: 'tablet sample preview' }),
  ).toHaveAttribute('data-density', 'compact');
  await expect(
    page.getByRole('button', { name: /^(publish|save|assign|rollback)/i }),
  ).toHaveCount(0);
});
