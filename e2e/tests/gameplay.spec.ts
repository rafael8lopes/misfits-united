import { expect, test, type Page } from '@playwright/test';

interface Probe {
  phase: string;
  clock: number;
  playerZ: number;
  carrying: boolean;
}

type DevWindow = {
  __spf: {
    game: {
      simulation: {
        phase: string;
        clockSeconds: number;
        players: { team: number; slot: number; z: number; carriedBallId: number | null }[];
      };
      fastForward(ticks: number): void;
    };
    scene: { materials: unknown[]; meshes: unknown[] };
  };
};

function sceneCounts(page: Page): Promise<{ materials: number; meshes: number }> {
  return page.evaluate(() => {
    const { scene } = (window as unknown as DevWindow).__spf;
    return { materials: scene.materials.length, meshes: scene.meshes.length };
  });
}

/** Reads the simulation exposed by the dev build. Polling it keeps tests independent of frame rate. */
function probe(page: Page, team0Slot = 4): Promise<Probe> {
  return page.evaluate((slot) => {
    const { game } = (window as unknown as DevWindow).__spf;
    const sim = game.simulation;
    const me = sim.players.find((p) => p.team === 0 && p.slot === slot);
    if (!me) throw new Error('player not found');
    return { phase: sim.phase, clock: sim.clockSeconds, playerZ: me.z, carrying: me.carriedBallId !== null };
  }, team0Slot);
}

async function openMenu(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Kick off' })).toBeVisible();
}

test.describe('menu', () => {
  test('lets the player pick a match length and a position, and shows the controls', async ({ page }) => {
    await openMenu(page);

    await page.getByRole('radio', { name: '5 min' }).click();
    await expect(page.getByRole('radio', { name: '5 min' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('radio', { name: '3 min' })).toHaveAttribute('aria-checked', 'false');

    await page.getByRole('radio', { name: 'Defender' }).click();
    await expect(page.getByRole('radio', { name: 'Defender' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('radio', { name: 'Striker' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('The goalkeeper is always a bot')).toBeVisible();
  });
});

test.describe('a match', () => {
  test('counts down, then plays with the clock running and the human holding the ball at kick-off', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();

    await expect(page.getByTestId('scoreboard')).toBeVisible();
    await expect(page.getByTestId('banner')).toHaveText(/^[12]$/);
    expect((await probe(page)).carrying).toBe(true);

    await expect.poll(async () => (await probe(page)).phase, { timeout: 15_000 }).toBe('playing');
    const start = (await probe(page)).clock;
    await expect.poll(async () => (await probe(page)).clock, { timeout: 15_000 }).toBeLessThan(start);
    await expect(page.getByTestId('clock')).toContainText('0:');
  });

  test('moves the controlled player up the pitch with W and D', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await expect.poll(async () => (await probe(page)).phase, { timeout: 15_000 }).toBe('playing');

    const before = (await probe(page)).playerZ;
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await expect.poll(async () => (await probe(page)).playerZ, { timeout: 15_000 }).toBeGreaterThan(before + 1.5);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyD');
  });

  test('pauses with Escape, freezing the clock, and resumes', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await expect.poll(async () => (await probe(page)).phase, { timeout: 15_000 }).toBe('playing');

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause')).toBeVisible();
    const frozen = (await probe(page)).clock;
    await page.waitForTimeout(1500);
    expect((await probe(page)).clock).toBe(frozen);

    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('pause')).toBeHidden();
    await expect.poll(async () => (await probe(page)).clock, { timeout: 15_000 }).toBeLessThan(frozen);
  });

  test('plays to full time, shows the result and starts a rematch', async ({ page }) => {
    await openMenu(page, '?matchSeconds=5');
    await page.getByRole('button', { name: 'Kick off' }).click();

    await page.evaluate(() => (window as unknown as DevWindow).__spf.game.fastForward(60 * 80));

    await expect(page.getByTestId('result')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('final-score')).toHaveText(/Home \d+ : \d+ Away/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/You win!|You lose|Draw/);

    await page.getByRole('button', { name: 'Rematch' }).click();
    await expect(page.getByTestId('result')).toBeHidden();
    await expect(page.getByTestId('banner')).toBeVisible();
    await expect(page.getByTestId('score')).toHaveText('0 : 0');
  });

  test('frees the previous match from the scene on rematch', async ({ page }) => {
    await openMenu(page, '?matchSeconds=5');
    await page.getByRole('button', { name: 'Kick off' }).click();
    const first = await sceneCounts(page);

    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => (window as unknown as DevWindow).__spf.game.fastForward(60 * 80));
      await page.getByRole('button', { name: 'Rematch' }).click();
      await expect(page.getByTestId('result')).toBeHidden();
    }
    expect(await sceneCounts(page)).toEqual(first);
  });

  test('returns to the menu from the pause screen', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Quit to menu' }).click();
    await expect(page.getByRole('button', { name: 'Kick off' })).toBeVisible();
  });
});
