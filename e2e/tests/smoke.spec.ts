import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('renders the empty pitch on WebGL 2 by default', async ({ page }, testInfo) => {
  const errors = collectErrors(page);

  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl2');

  await testInfo.attach('pitch', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

test('ignores an unknown renderer parameter', async ({ page }) => {
  const errors = collectErrors(page);

  await page.goto('/?renderer=webgl');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl2');
  expect(errors).toEqual([]);
});
