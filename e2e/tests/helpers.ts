import { expect, type Page } from '@playwright/test';

export async function openGame(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
}

export async function connectController(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Xbox Controller',
      index: 1,
      mapping: 'standard',
      connected: true,
      axes: [0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, pad] });
  });
}
