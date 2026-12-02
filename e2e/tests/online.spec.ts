import { expect, test, type Browser, type Page } from '@playwright/test';

const SERVER = 'ws://localhost:2568';
/** The same server with 100 ms of round-trip delay added. */
const SLOW_SERVER = 'ws://localhost:2569';
/** As long as a nickname may be. */
const HOST = 'Hosty McHostface 123';

async function open(browser: Browser, query: string, server = SERVER): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/?server=${encodeURIComponent(server)}${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return page;
}

/** The host opens the page, makes a room and waits in its lobby. */
async function createRoom(browser: Browser, server = SERVER): Promise<{ host: Page; code: string }> {
  const host = await open(browser, '', server);
  await host.getByRole('button', { name: 'Play with friends' }).click();
  await host.getByRole('textbox', { name: 'Nickname' }).fill(HOST);
  await host.getByRole('button', { name: 'Create room' }).click();
  await expect(host.getByTestId('lobby')).toBeVisible();
  return { host, code: (await host.getByTestId('room-code').textContent()) ?? '' };
}

/** A friend opens the invite link, which lands on the join form with the code filled in, and joins. */
async function joinRoom(browser: Browser, code: string, server = SERVER): Promise<Page> {
  const friend = await open(browser, `&room=${code}`, server);
  await expect(friend.getByRole('textbox', { name: 'Room code' })).toHaveValue(code);
  await friend.getByRole('textbox', { name: 'Nickname' }).fill('Friendly');
  await friend.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(friend.getByTestId('lobby')).toBeVisible();
  return friend;
}

async function expectSameResult(host: Page, friend: Page): Promise<void> {
  for (const page of [host, friend]) await expect(page.getByTestId('result')).toBeVisible({ timeout: 150_000 });
  const score = await host.getByTestId('final-score').textContent();
  await expect(friend.getByTestId('final-score')).toHaveText(score ?? '');
}

type DevWindow = { __spf: { scene: { meshes: { name: string; isEnabled(): boolean }[] } } };

/** How many nickname labels float over the pitch. */
const nameplates = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as DevWindow).__spf.scene.meshes.filter((mesh) => mesh.name === 'nameplate' && mesh.isEnabled()).length);

const stamina = (page: Page): Promise<number> => page.locator('#hud-stamina').evaluate((bar) => parseFloat((bar as HTMLElement).style.width));

test.describe('online', () => {
  test('two browsers meet in a room, play a match through the server and go back to the lobby', async ({ browser }) => {
    test.setTimeout(180_000);

    const { host, code } = await createRoom(browser);
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    const friend = await joinRoom(browser, code);
    await expect(host.getByTestId('members')).toHaveText(`${HOST} (host), Friendly`);

    await host.getByTestId('seat-0-1').getByRole('button', { name: 'Sit here' }).click();
    await expect(friend.getByTestId('seat-0-1')).toContainText(HOST);
    // Two players cannot take one seat.
    await expect(friend.getByTestId('seat-0-1').getByRole('button')).toHaveCount(0);
    await friend.getByTestId('seat-1-1').getByRole('button', { name: 'Sit here' }).click();
    await expect(host.getByTestId('seat-1-1')).toContainText('Friendly');
    await expect(friend.getByRole('button', { name: 'Kick off' })).toHaveCount(0);

    await host.getByRole('button', { name: 'Kick off' }).click();
    for (const page of [host, friend]) {
      await expect(page.getByTestId('scoreboard')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('scoreboard')).toContainText('(you)');
      // Both humans carry their nickname over their character; the bots have none.
      await expect.poll(() => nameplates(page)).toBe(2);
    }

    // What the player presses reaches the server, and the result comes back in the HUD: sprinting spends stamina.
    expect(await stamina(host)).toBeGreaterThan(95);
    await host.keyboard.down('Shift');
    await host.keyboard.down('KeyW');
    await expect.poll(() => stamina(host), { timeout: 20_000 }).toBeLessThan(80);
    await host.keyboard.up('KeyW');
    await host.keyboard.up('Shift');

    await expectSameResult(host, friend);
    await expect(host.getByRole('heading', { level: 1 })).toHaveText(/You win!|You lose|Draw/);

    await host.getByRole('button', { name: 'Back to the lobby' }).click();
    await expect(host.getByTestId('lobby')).toBeVisible();
    await expect(friend.getByTestId('lobby')).toBeVisible();
    await expect(friend.getByTestId('seat-1-1')).toContainText('Friendly');

    await friend.getByRole('button', { name: 'Leave room' }).click();
    await expect(friend.getByRole('button', { name: 'Kick off' })).toBeVisible();
    await expect(host.getByTestId('members')).toHaveText(`${HOST} (host)`);
  });

  test('refuses a server the link names that is not a Cloudflare tunnel', async ({ page }) => {
    await page.goto('/?server=wss://evil.example.com&room=ABCD');
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
    await expect(page.getByRole('alert')).toContainText('does not trust');
    await expect(page.getByRole('button', { name: 'Create room' })).toBeDisabled();
  });

  test('plays through a connection with 100 ms of round-trip delay, and the controls still answer', async ({ browser }) => {
    test.setTimeout(180_000);

    const { host, code } = await createRoom(browser, SLOW_SERVER);
    const friend = await joinRoom(browser, code, SLOW_SERVER);
    await host.getByTestId('seat-0-1').getByRole('button', { name: 'Sit here' }).click();
    await friend.getByTestId('seat-1-1').getByRole('button', { name: 'Sit here' }).click();
    await expect(host.getByTestId('seat-1-1')).toContainText('Friendly');
    await host.getByRole('button', { name: 'Kick off' }).click();

    await expect(host.getByTestId('scoreboard')).toBeVisible({ timeout: 15_000 });
    await expect(host.getByTestId('banner')).toHaveCount(0, { timeout: 15_000 });

    // Pressing sprint and a direction is seen in the HUD within a fraction of a second of the round trip, not seconds later.
    await host.keyboard.down('Shift');
    await host.keyboard.down('KeyW');
    const pressed = Date.now();
    await expect.poll(() => stamina(host), { timeout: 20_000, intervals: [50] }).toBeLessThan(97);
    expect(Date.now() - pressed).toBeLessThan(2000);
    await host.keyboard.up('KeyW');
    await host.keyboard.up('Shift');

    await expectSameResult(host, friend);
  });
});
