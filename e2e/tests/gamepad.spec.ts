import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

const layout = { A: 0, B: 1, X: 2, Y: 3, RT: 7, Menu: 9, Up: 12, Down: 13, Left: 14, Right: 15 };
type Button = keyof typeof layout;

// Keep the real animation and simulation loops. Only the browser's hardware samples are synthetic.
async function controller(page: Page) {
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
  async function hold(pressed: Button[], axes = [0, 0], connected = true) {
    await page.evaluate(
      async ({ buttons, axes, connected }) => {
        const pad = navigator.getGamepads()[1]!;
        Object.assign(pad, { axes, connected });
        pad.buttons.forEach((button, i) => Object.assign(button, { pressed: buttons.includes(i) }));
        await new Promise(requestAnimationFrame);
      },
      { buttons: pressed.map((name) => layout[name]), axes, connected },
    );
  }
  async function tap(button: Button) {
    await hold([button]);
    await hold([]);
  }
  return { hold, tap };
}

test('navigates the pub, starts a match, pauses and switches between the controller and keyboard', async ({ page }) => {
  test.setTimeout(60_000);
  const { tap, hold } = await controller(page);
  await openGame(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await tap('X');
  await expect(button('Play offline')).toBeFocused();
  await tap('Up');
  await expect(button('Controls')).toBeFocused();
  await tap('A');
  await expect(page.getByRole('dialog')).toContainText('Controller connected');
  await tap('B');
  await expect(page.getByRole('dialog')).toBeHidden();
  await tap('Right');
  await expect(button('Sound · Off')).toBeFocused();
  await tap('A');
  await tap('Down');
  const volume = page.getByRole('slider', { name: 'Master' });
  await expect(volume).toBeFocused();
  await tap('Left');
  await expect(volume).toHaveValue('75');
  await tap('B');
  await tap('Down');
  await expect(button('Play offline')).toBeFocused();
  await tap('A');
  await expect(button('Kick off')).toBeFocused();
  await tap('Up');
  await expect(page.getByRole('radio', { name: 'Random' })).toBeFocused();
  await tap('Up');
  await expect(page.getByTestId('character-tundra')).toBeFocused();
  await tap('A');
  await expect(button('Kick off')).toBeDisabled();
  await tap('A');
  await tap('Down');
  await tap('Down');
  await expect(button('Kick off')).toBeFocused();
  await tap('Left');
  await expect(button('Meet the regulars')).toBeFocused();
  await tap('A');
  await expect(button('Disco Ron')).toBeFocused();
  await tap('Right');
  await tap('A');
  await expect(page.getByRole('heading', { name: 'Big Rita' })).toBeVisible();
  await tap('B');
  await expect(button('Kick off')).toBeFocused();
  await hold(['A']);
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await expect(page.locator('.help')).toContainText('A pass');
  await page.evaluate(() => {
    const { game } = window.__spf!;
    game.fastForward(game.simulation!.phaseRemainingTicks);
  });
  await hold([]);
  const striker = () =>
    page.evaluate(() => {
      const me = window.__spf!.game.simulation!.players.find((p) => p.team === 0 && p.slot === 4)!;
      return { carrying: me.carriedBallId !== null, z: me.z };
    });
  const before = await striker();
  expect(before.carrying).toBe(true);
  await hold([], [0.8, -0.8]);
  await expect.poll(async () => (await striker()).z).toBeGreaterThan(before.z + 0.5);
  await tap('A');
  await expect.poll(async () => (await striker()).carrying).toBe(false);
  await hold(['Menu']);
  await expect(button('Resume')).toBeFocused();
  await hold([]);
  await tap('Up');
  await expect(button('Controls')).toBeFocused();
  await tap('A');
  await tap('Menu');
  await expect(page.getByRole('dialog')).toBeVisible();
  await tap('B');
  await tap('Down');
  await expect(button('Resume')).toBeFocused();
  await tap('A');
  await expect(page.getByTestId('pause')).toBeHidden();
  await page.keyboard.press('KeyW');
  await expect(page.locator('.help')).toContainText('J pass');
  await hold(['Up', 'RT']);
  await expect(page.locator('.help')).toContainText('RT sprint');
  await hold([], [0, 0], false);
  await expect(page.getByTestId('pause')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.help')).toContainText('J pass');
  await tap('Menu');
  await expect(page.getByTestId('pause')).toBeVisible();
  await tap('Down');
  await expect(button('Quit to menu')).toBeFocused();
  await tap('A');
  await expect(button('Play offline')).toBeFocused();
});

test('completes every training drill and returns to the squad using only a controller', async ({ page }) => {
  test.setTimeout(90_000);
  const { tap, hold } = await controller(page);
  await openGame(page);
  await tap('Down');
  await tap('Down');
  await tap('A');
  const hint = page.locator('.lesson kbd');
  await expect(hint).toHaveText('Left stick / D-pad');
  await hold(['Up']);
  await expect(hint).toContainText('RT', { timeout: 15_000 });
  await hold(['Up', 'RT']);
  await expect(hint).toHaveText('A', { timeout: 15_000 });
  await tap('A');
  await expect(hint).toHaveText('B', { timeout: 15_000 });
  await expect(page.locator('.lesson')).toContainText('Tilt lightly to aim');
  await hold(['B']);
  await expect
    .poll(() => page.locator('#hud-charge').evaluate((bar) => parseFloat((bar as HTMLElement).style.width)))
    .toBeGreaterThan(0);
  const shooter = () => page.evaluate(() => {
    const p = window.__spf!.game.simulation!.players.find((p) => p.team === 0 && p.slot === 4)!;
    return { x: p.x, z: p.z, yaw: Math.atan2(p.facingX, p.facingZ) };
  });
  const start = await shooter();
  await hold(['B', 'Left']);
  await hold(['B']);
  await expect.poll(async () => (await shooter()).yaw).toBeCloseTo(-Math.PI / 60, 5);
  await hold(['B'], [0.15, -0.26]);
  await expect.poll(async () => (await shooter()).yaw).toBeLessThan(-0.2);
  const pivot = await shooter();
  expect(pivot).toMatchObject({ x: start.x, z: start.z });
  await hold(['B'], [0, -0.8]);
  await expect.poll(async () => (await shooter()).z).toBeGreaterThan(start.z + 0.4);
  const running = await shooter();
  expect(running.x).toBeLessThan(start.x);
  expect(running.yaw).toBeLessThan(pivot.yaw);
  await hold([]);
  await expect(hint).toHaveText('X', { timeout: 15_000 });
  await tap('X');
  await expect(hint).toHaveText('Y', { timeout: 15_000 });
  await tap('Y');
  await expect(page.getByRole('heading', { name: 'Ready!' })).toBeVisible({ timeout: 15_000 });
  await tap('A');
  await expect(page.getByRole('button', { name: 'Kick off' })).toBeFocused();
});

test('sends controller commands to a friends room and keeps playing on disconnect', async ({ page }) => {
  test.setTimeout(60_000);
  const { tap, hold } = await controller(page);
  await openGame(page, '?server=ws://localhost:2568');
  await page.getByRole('button', { name: 'Play with friends' }).click();
  await page.getByLabel('Nickname').fill('Keeper');
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.getByTestId('seat-1-1').getByRole('button', { name: 'Sit here' }).click();
  await page.getByRole('button', { name: 'Kick off' }).click();
  await expect(page.getByTestId('scoreboard')).toContainText('Away (you)');
  await tap('Menu');
  await hold(['RT'], [0, -1]);
  const hints = page.locator('.help');
  await expect(hints).toContainText('RT sprint');
  await expect(hints).not.toContainText('pause');
  await expect
    .poll(() => page.locator('#hud-stamina').evaluate((bar) => parseFloat((bar as HTMLElement).style.width)), { timeout: 15_000 })
    .toBeLessThan(95);
  await hold([], [0, 0], false);
  await expect(hints).toContainText('Shift sprint');
  await expect(page.getByTestId('pause')).toBeHidden();
});

test('keeps keyboard play available if the browser blocks controller access', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        throw new DOMException('Gamepads blocked', 'SecurityError');
      },
    });
  });
  await openGame(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Controls').click();
  await button('Controller').click();
  await expect(page.getByRole('dialog')).toContainText('Controller access is unavailable');
  await button('Done').click();
  await button('Play offline').click();
  await button('Kick off').click();
  await expect(page.locator('.help')).toContainText('J pass');
  await page.keyboard.press('Escape');
  await expect(button('Resume')).toBeVisible();
});
