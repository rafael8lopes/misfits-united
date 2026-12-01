import { expect, test, type Browser, type Page } from '@playwright/test';

const SERVER = 'ws://localhost:2568';

async function open(browser: Browser, query: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/?server=${encodeURIComponent(SERVER)}${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return page;
}

const stamina = (page: Page): Promise<number> => page.locator('#hud-stamina').evaluate((bar) => parseFloat((bar as HTMLElement).style.width));

test.describe('online', () => {
  test('two browsers meet in a room, play a match through the server and go back to the lobby', async ({ browser }) => {
    test.setTimeout(180_000);

    const host = await open(browser, '');
    await host.getByRole('button', { name: 'Play with friends' }).click();
    await host.getByRole('textbox', { name: 'Nickname' }).fill('Hosty');
    await host.getByRole('button', { name: 'Create room' }).click();
    await expect(host.getByTestId('lobby')).toBeVisible();
    const code = (await host.getByTestId('room-code').textContent()) ?? '';
    expect(code).toMatch(/^[A-Z2-9]{4}$/);

    // The invite link opens on the join form with the code filled in.
    const friend = await open(browser, `&room=${code}`);
    await expect(friend.getByTestId('online-menu')).toBeVisible();
    await expect(friend.getByRole('textbox', { name: 'Room code' })).toHaveValue(code);
    await friend.getByRole('textbox', { name: 'Nickname' }).fill('Friendly');
    await friend.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(friend.getByTestId('lobby')).toBeVisible();
    await expect(host.getByTestId('members')).toHaveText('Hosty (host), Friendly');

    await host.getByTestId('seat-0-1').getByRole('button', { name: 'Sit here' }).click();
    await expect(friend.getByTestId('seat-0-1')).toContainText('Hosty');
    // Two players cannot take one seat.
    await expect(friend.getByTestId('seat-0-1').getByRole('button')).toHaveCount(0);
    await friend.getByTestId('seat-1-1').getByRole('button', { name: 'Sit here' }).click();
    await expect(host.getByTestId('seat-1-1')).toContainText('Friendly');
    await expect(friend.getByRole('button', { name: 'Kick off' })).toHaveCount(0);

    await host.getByRole('button', { name: 'Kick off' }).click();
    for (const page of [host, friend]) {
      await expect(page.getByTestId('scoreboard')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('scoreboard')).toContainText('(you)');
    }

    // What the player presses reaches the server, and the result comes back in the HUD: sprinting spends stamina.
    expect(await stamina(host)).toBeGreaterThan(95);
    await host.keyboard.down('Shift');
    await host.keyboard.down('KeyW');
    await expect.poll(() => stamina(host), { timeout: 20_000 }).toBeLessThan(80);
    await host.keyboard.up('KeyW');
    await host.keyboard.up('Shift');

    // Both see the same final score.
    for (const page of [host, friend]) await expect(page.getByTestId('result')).toBeVisible({ timeout: 150_000 });
    const score = await host.getByTestId('final-score').textContent();
    await expect(friend.getByTestId('final-score')).toHaveText(score ?? '');
    await expect(host.getByRole('heading', { level: 1 })).toHaveText(/You win!|You lose|Draw/);

    await host.getByRole('button', { name: 'Back to the lobby' }).click();
    await expect(host.getByTestId('lobby')).toBeVisible();
    await expect(friend.getByTestId('lobby')).toBeVisible();
    await expect(friend.getByTestId('seat-1-1')).toContainText('Friendly');

    await friend.getByRole('button', { name: 'Leave room' }).click();
    await expect(friend.getByRole('button', { name: 'Kick off' })).toBeVisible();
    await expect(host.getByTestId('members')).toHaveText('Hosty (host)');
  });

  test('refuses a server the link names that is not a Cloudflare tunnel', async ({ page }) => {
    await page.goto('/?server=wss://evil.example.com&room=ABCD');
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
    await expect(page.getByRole('alert')).toContainText('does not trust');
    await expect(page.getByRole('button', { name: 'Create room' })).toBeDisabled();
  });
});
