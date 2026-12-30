import { expect, test, type Page } from '@playwright/test';

// Start with a new player's preferences and let the game persist changes across reloads.
test.use({ storageState: { cookies: [], origins: [] } });

declare global {
  interface Window {
    playback(): { music: number; total: number; loaded: string[]; played: string[] };
  }
}

async function openWithAudio(page: Page, url = '/') {
  await page.addInitScript(() => {
    const musicBanks = ['rhythm', 'anthem'];
    const files = new WeakMap<ArrayBuffer, string>();
    const decoded = new Map<AudioBuffer, string>();
    const read = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function () {
      const data = await read.call(this);
      const bank = this.url.match(/\/banks\/(\w+)\.mp3/)?.[1];
      if (bank) files.set(data, bank);
      return data;
    };
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    OfflineAudioContext.prototype.decodeAudioData = async function (data, ...callbacks) {
      const buffer = await decode.call(this, data, ...callbacks);
      const name = files.get(data);
      if (name) decoded.set(buffer, name);
      return buffer;
    };
    const active = new Set<AudioBufferSourceNode>();
    const start = AudioBufferSourceNode.prototype.start;
    const played = new Set<string>();
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) {
        active.add(this);
        this.addEventListener('ended', () => active.delete(this));
      } else if (this.buffer) {
        const rate = this.buffer.sampleRate;
        const offset = Math.floor((args[1] ?? 0) * rate);
        const data = this.buffer.getChannelData(0).subarray(offset, offset + Math.floor((args[2] ?? 0) * rate));
        const name = decoded.get(this.buffer);
        if (name && data.some((x) => Math.abs(x) > 0.05)) played.add(name);
      }
      return start.apply(this, args);
    };
    window.playback = () => ({
      music: [...active].filter(
        ({ buffer, context }) => context.state === 'running' && buffer && musicBanks.includes(decoded.get(buffer) ?? ''),
      ).length,
      total: active.size,
      loaded: [...decoded.values()],
      played: [...played],
    });
  });
  // Playwright's DOM checks can activate Chromium. Let the game try autoplay before inspecting the page.
  const music = page.waitForRequest((req) => req.resourceType() === 'fetch' && req.url().includes('/banks/rhythm.mp3'));
  await Promise.all([music, page.goto(url)]);
  return () => page.evaluate(() => window.playback());
}

test('menu music starts without input when autoplay is allowed', async ({ playwright, launchOptions, baseURL }) => {
  const browser = await playwright.chromium.launch({
    ...launchOptions,
    args: [...(launchOptions.args ?? []), '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const page = await browser.newPage();
    const playback = await openWithAudio(page, baseURL);
    await expect.poll(async () => (await playback()).music, { timeout: 20_000 }).toBe(2);
  } finally {
    await browser.close();
  }
});

test('audio unlocks on input, persists preferences and separates music, dialogue and match loops', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const playback = await openWithAudio(page);
  const music = async () => (await playback()).music;
  const loops = async () => (await playback()).total;
  const sound = page.getByRole('button', { name: 'Sound' });
  const mute = page.getByLabel('Mute all');
  await expect(sound).toBeVisible({ timeout: 30000 });
  // Chromium's default policy requires a gesture. An ordinary keypress should be enough.
  await expect
    .poll(async () => (await playback()).loaded, { timeout: 20_000, message: 'menu music banks decoded' })
    .toEqual(expect.arrayContaining(['rhythm', 'anthem']));
  expect(await loops()).toBe(0);
  await page.keyboard.press('Tab');
  await expect.poll(music).toBe(2);
  await sound.click();
  await expect(mute).not.toBeChecked();
  await page.getByLabel('Music').fill('0');
  await expect.poll(loops).toBe(0);
  await page.getByLabel('Announcer').fill('0');
  await mute.check();
  await page.reload();
  await sound.click();
  await expect(page.getByLabel('Music')).toHaveValue('0');
  await expect(page.getByLabel('Announcer')).toHaveValue('0');
  await expect(mute).toBeChecked();
  expect((await playback()).loaded).toEqual([]);
  await mute.uncheck();
  await expect
    .poll(async () => (await playback()).loaded, { timeout: 20_000, message: 'all audio banks decoded after unmuting' })
    .toEqual(expect.arrayContaining(['rhythm', 'anthem', 'players', 'effects', 'announcer', 'crowd']));
  expect(await music()).toBe(0);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(music).toBe(2);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Play offline' }).click();
  await page.getByTestId('character-volt').click();
  await page.getByTestId('character-brick').click();
  await expect.poll(async () => (await playback()).played).toContain('players');
  await page.getByRole('button', { name: 'Kick off' }).click();
  await expect.poll(loops).toBeGreaterThanOrEqual(5);
  await expect.poll(async () => (await playback()).played).toEqual(expect.arrayContaining(['effects', 'players', 'announcer']));
  await page.keyboard.press('Escape');
  await expect.poll(loops).toBe(0);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(loops).toBeGreaterThanOrEqual(5);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit to menu' }).click();
  await expect(page.getByRole('button', { name: 'Play offline' })).toBeVisible();
  await expect.poll(loops).toBe(2);
  expect(await music()).toBe(2);
  expect(errors).toEqual([]);
});
