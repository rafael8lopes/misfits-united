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
        players: { team: number; slot: number; z: number; x: number; characterId: string; carriedBallId: number | null }[];
        world: { pickups: { id: number; kind: string; x: number; z: number; ticksLeft: number }[] };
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

test.describe('team select', () => {
  test('picks four of the five characters and shows what each one does', async ({ page }) => {
    await openMenu(page);

    for (const name of ['Volt', 'Brick', 'Ember', 'Mist', 'Tundra']) {
      await expect(page.getByTestId(`character-${name.toLowerCase()}`)).toContainText(name);
    }
    await expect(page.getByTestId('character-brick')).toContainText('Quake Stomp');
    await expect(page.getByRole('heading', { name: 'Your team (4/4)' })).toBeVisible();
    await expect(page.getByTestId('character-brick')).toBeDisabled();

    await page.getByTestId('character-volt').click();
    await expect(page.getByRole('button', { name: 'Kick off' })).toBeDisabled();
    await page.getByTestId('character-brick').click();
    await expect(page.getByRole('button', { name: 'Kick off' })).toBeEnabled();
  });

  test('puts the chosen characters on the pitch in slot order', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    for (const id of ['tundra', 'mist', 'volt', 'ember']) await page.getByTestId(`character-${id}`).click();
    for (const id of ['brick', 'volt', 'mist', 'ember']) await page.getByTestId(`character-${id}`).click();
    await page.getByRole('button', { name: 'Kick off' }).click();

    const mine = await page.evaluate(() => {
      const { game } = (window as unknown as DevWindow).__spf;
      return game.simulation.players.filter((p) => p.team === 0 && p.slot > 0).map((p) => p.characterId);
    });
    expect(mine).toEqual(['brick', 'volt', 'mist', 'ember']);
  });
});

test.describe('a match', () => {
  test('collecting an orb fills the E slot and E uses it', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await expect.poll(async () => (await probe(page)).phase, { timeout: 15_000 }).toBe('playing');
    await expect(page.getByTestId('orb-slot')).toContainText('No power-up');

    await page.evaluate(() => {
      const { game } = (window as unknown as DevWindow).__spf;
      const me = game.simulation.players.find((p) => p.team === 0 && p.slot === 4);
      if (!me) throw new Error('player not found');
      game.simulation.world.pickups.push({ id: 9999, kind: 'orb', x: me.x, z: me.z, ticksLeft: 600 });
    });
    await expect(page.getByTestId('orb-slot')).not.toContainText('No power-up');

    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('orb-slot')).toContainText('No power-up');
    await expect(page.locator('.slot.effect')).toHaveCount(1);
  });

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

  test('frees every match mesh and material once the player is back at the menu', async ({ page }) => {
    await openMenu(page, '?matchSeconds=5');
    const baseline = await sceneCounts(page);
    await page.getByRole('button', { name: 'Kick off' }).click();

    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => (window as unknown as DevWindow).__spf.game.fastForward(60 * 80));
      await expect(page.getByTestId('result')).toBeVisible({ timeout: 15_000 });
      if (i < 2) await page.getByRole('button', { name: 'Rematch' }).click();
    }
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('button', { name: 'Kick off' })).toBeVisible();
    expect(await sceneCounts(page)).toEqual(baseline);
  });

  test('returns to the menu from the pause screen', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Quit to menu' }).click();
    await expect(page.getByRole('button', { name: 'Kick off' })).toBeVisible();
  });
});
