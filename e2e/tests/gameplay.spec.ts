import { expect, test, type Page } from '@playwright/test';

interface SimProbe {
  carrying: boolean;
  charge: number;
  goals: number;
  playerZ: number;
}

/** Reads the simulation exposed by the dev build. Polling it keeps the test independent of frame rate. */
function probe(page: Page): Promise<SimProbe> {
  return page.evaluate(() => {
    const { sim } = (
      window as unknown as {
        __spf: {
          sim: {
            players: { carriedBallId: number | null; shootCharge: number; z: number }[];
            goals: [number, number];
          };
        };
      }
    ).__spf;
    const player = sim.players[0];
    if (!player) throw new Error('no player');
    return { carrying: player.carriedBallId !== null, charge: player.shootCharge, goals: sim.goals[0], playerZ: player.z };
  });
}

test('a player can pick up the ball, charge a shot and score', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });

  // With the fixed 45 degree camera, up + right moves straight down the pitch toward the goal.
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await expect.poll(async () => (await probe(page)).carrying, { timeout: 15_000 }).toBe(true);

  await page.keyboard.down('KeyK');
  await expect.poll(async () => (await probe(page)).charge, { timeout: 15_000 }).toBeGreaterThanOrEqual(54);
  await page.keyboard.up('KeyK');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyD');

  await expect.poll(async () => (await probe(page)).goals, { timeout: 15_000 }).toBe(1);
  await expect(page.locator('#hud-goals')).toHaveText('1');
});

test('moves up the pitch when W and D are held', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });

  const before = (await probe(page)).playerZ;
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await expect.poll(async () => (await probe(page)).playerZ, { timeout: 15_000 }).toBeGreaterThan(before + 2);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyD');
});
