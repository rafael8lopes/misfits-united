import { expect, test } from '@playwright/test';

test('audio unlocks on input, persists preferences and separates music, dialogue and match loops', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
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
    Object.assign(window, {
      playback: () => ({
        music: [...active].filter((v) => v.loopEnd - v.loopStart === 60).length,
        total: active.size,
        loaded: decoded.size,
        played: [...played],
      }),
    });
  });
  const playback = () =>
    page.evaluate(() =>
      (window as unknown as { playback: () => { music: number; total: number; loaded: number; played: string[] } }).playback(),
    );
  const music = async () => (await playback()).music;
  const loops = async () => (await playback()).total;
  await page.goto('/');
  const sound = page.getByRole('button', { name: 'Sound' });
  await expect(sound).toBeVisible({ timeout: 30000 });
  expect(await loops()).toBe(0);
  await sound.click();
  await expect.poll(music).toBe(2);
  await page.getByLabel('Music').fill('0');
  await expect.poll(loops).toBe(0);
  await page.getByLabel('Announcer').fill('0');
  await page.getByLabel('Mute all').check();
  await page.reload();
  await sound.click();
  await expect(page.getByLabel('Music')).toHaveValue('0');
  await expect(page.getByLabel('Announcer')).toHaveValue('0');
  await expect(page.getByLabel('Mute all')).toBeChecked();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(async () => (await playback()).loaded).toBe(6);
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
