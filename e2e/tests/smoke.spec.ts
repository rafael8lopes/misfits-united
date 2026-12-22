import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('opens the pub with WebGL 2 by default', async ({ page }, testInfo) => {
  const errors = collectErrors(page);

  await openGame(page);
  await expect(page.locator('body')).toHaveAttribute('data-renderer', 'webgl2');

  await expect(page).toHaveTitle('Misfits United');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Misfits United');
  const crest = page.getByRole('heading', { name: 'Misfits United' }).getByRole('img');
  await expect(crest).toBeVisible();
  await crest.evaluate((image: HTMLImageElement) => image.decode());
  await expect(page.getByRole('button', { name: 'Play offline' })).toBeVisible();
  await testInfo.attach('pub', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

test('lets guests use the menus while the 3D pitch is downloading', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/src/runtime.ts*', async (route) => {
    await held;
    await route.continue();
  });
  try {
    await page.goto('/?room=ABCD', { waitUntil: 'domcontentloaded' });
    await expect(page.getByLabel('Room code')).toHaveValue('ABCD');
    await page.getByLabel('Nickname').fill('Early bird');
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    const waiting = page.getByRole('dialog', { name: 'Getting the pitch ready' });
    await waiting.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByLabel('Nickname')).toHaveValue('Early bird');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Play offline' }).click();
    await page.getByRole('radio', { name: '5 min' }).click();
    await page.getByRole('button', { name: 'Kick off' }).click();
    await expect(waiting).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(waiting).toBeHidden();
    await page.getByRole('button', { name: 'Meet the regulars' }).click();
    await expect(waiting).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'Disco Ron' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Back to squad' }).click();
  await expect(page.getByRole('radio', { name: '5 min' })).toBeChecked();
  expect(errors).toEqual([]);
});
