import { expect, test } from '@playwright/test';

const surfaces = [
  [4171, 'From the table straight to the kitchen'],
  [4172, 'Restaurant administration'],
  [4173, 'Kitchen display'],
  [4174, 'Founder administration'],
] as const;

for (const [port, heading] of surfaces) {
  test(`${heading} renders within the viewport`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}`);
    await expect(
      page.getByRole('heading', { name: heading, level: 1 }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}
