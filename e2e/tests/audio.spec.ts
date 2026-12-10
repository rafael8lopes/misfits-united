import { expect, test } from '@playwright/test';

test('audio unlocks on input, persists preferences and stops loops on pause', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const active = new Set<AudioBufferSourceNode>();
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) {
        active.add(this);
        this.addEventListener('ended', () => active.delete(this));
      }
      return start.apply(this, args);
    };
    Object.assign(window, { loops: () => active.size });
  });
  const loops = () => page.evaluate(() => (window as unknown as { loops: () => number }).loops());
  await page.goto('/');
  const sound = page.getByRole('button', { name: 'Sound' });
  await sound.click({ timeout: 30000 });
  await page.getByLabel('Announcer').fill('0');
  await page.getByLabel('Mute all').check();
  await page.reload();
  await sound.click();
  await expect(page.getByLabel('Announcer')).toHaveValue('0');
  await expect(page.getByLabel('Mute all')).toBeChecked();
  await page.getByLabel('Mute all').uncheck();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Kick off' }).click();
  await expect.poll(loops).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect.poll(loops).toBe(0);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(loops).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit to menu' }).click();
  await expect(page.getByRole('button', { name: 'Kick off' })).toBeVisible();
  await expect.poll(loops).toBe(0);
  expect(errors).toEqual([]);
});
