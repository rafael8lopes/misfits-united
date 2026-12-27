import { type Browser, expect, type Page, test } from '@playwright/test';
import { openGame } from './helpers';

const SERVER = 'ws://localhost:2568';
/** The same server with 100 ms of round-trip delay added. */
const SLOW_SERVER = 'ws://localhost:2569';
/** As long as a nickname may be. */
const HOST = 'Hosty McHostface 123';
const READY_BACKGROUND = 'rgb(27, 88, 62)';
const UNREADY_BACKGROUND = 'rgb(113, 45, 56)';

/** The host opens the page, makes a room and waits in its lobby. */
async function createRoom(host: Page, server: string): Promise<string> {
  await openGame(host, `?server=${encodeURIComponent(server)}`);
  await host.getByRole('button', { name: 'Play with friends' }).click();
  const nickname = host.getByRole('textbox', { name: 'Nickname' });
  await nickname.pressSequentially(HOST);
  await expect(nickname).toHaveValue(HOST);
  await host.getByRole('button', { name: 'Create room' }).click();
  await expect(host.getByTestId('lobby')).toBeVisible();
  return host.getByTestId('room-code').innerText();
}

/** A friend opens the invite link, which lands on the join form with the code filled in, and joins. */
async function joinRoom(browser: Browser, code: string, server: string): Promise<Page> {
  const friend = await browser.newPage();
  await openGame(friend, `?server=${encodeURIComponent(server)}&room=${code}`);
  await expect(friend.getByRole('textbox', { name: 'Room code' })).toHaveValue(code);
  await friend.getByRole('textbox', { name: 'Nickname' }).fill('Friendly');
  await friend.getByRole('button', { exact: true, name: 'Join' }).click();
  await expect(friend.getByTestId('lobby')).toBeVisible();
  return friend;
}

async function expectSameResult(host: Page, friend: Page): Promise<void> {
  for (const page of [host, friend]) await expect(page.getByTestId('result')).toBeVisible({ timeout: 150_000 });
  const score = await host.getByTestId('final-score').textContent();
  await expect(friend.getByTestId('final-score')).toHaveText(score ?? '');
}

/** How many nickname labels float over the pitch. */
const nameplates = (page: Page): Promise<number> =>
  page.evaluate(() => window.__spf!.scene.meshes.filter((mesh) => mesh.name === 'nameplate' && mesh.isEnabled()).length);

const stamina = (page: Page): Promise<number> => page.locator('#hud-stamina').evaluate((bar) => parseFloat((bar as HTMLElement).style.width));

test.describe('online', () => {
  test('a settled aiming tap matches the online shot with 100 ms of delay', async ({ page: host, browser }) => {
    test.setTimeout(60_000);
    const code = await createRoom(host, SLOW_SERVER);
    const friend = await joinRoom(browser, code, SLOW_SERVER);
    // Keep the software renderers from spending kickoff compiling shaders for the crowd and players.
    // Both clients still play the real match. Only draw the meshes measured below.
    for (const page of [host, friend]) {
      await page.evaluate(() => {
        const { scene } = window.__spf!;
        const layer = 0x10000000;
        scene.activeCamera!.layerMask = layer;
        scene.onNewMeshAddedObservable.add((mesh) => {
          if (/^(aim-arrow|ball-)/.test(mesh.name)) mesh.layerMask = layer;
        });
      });
    }
    // Both strikers are human so an AI striker cannot take the ball during the latency check.
    await host.getByTestId('seat-0-4').getByRole('button', { name: 'Sit here' }).click();
    await friend.getByTestId('seat-1-4').getByRole('button', { name: 'Sit here' }).click();
    await friend.getByRole('button', { exact: true, name: 'Ready' }).click();
    await host.bringToFront();
    await host.getByRole('button', { name: 'Kick off' }).click();
    // Release on the first frame showing a completed tap, before the midfielders arrive.
    const { shown, flight } = await host.evaluate(async () => {
      const deadline = performance.now() + 10_000;
      const until = async (ready: () => boolean) => {
        while (!ready()) {
          if (performance.now() > deadline) throw new Error('Timed out waiting for ' + ready);
          await new Promise(requestAnimationFrame);
        }
      };
      await until(() => !!document.getElementById('hud-charge'));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK' }));
      await until(() => parseFloat(document.getElementById('hud-charge')!.style.width) > 0);
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyA' }));
      const pivot = window.__spf!.scene.getTransformNodeByName('aim-pivot')!;
      await until(() => pivot.isEnabled() && pivot.rotation.y < -0.052);
      const shown = pivot.rotation.y;
      const start = pivot.position.clone();
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK' }));
      // Measure the ball separately from the arrow using positions from server snapshots.
      const mesh = window.__spf!.scene.meshes.find((m) => /^ball-\d+$/.test(m.name))!;
      await until(() => !pivot.isEnabled() && mesh.position.z > start.z + 1.2);
      return { shown, flight: Math.atan2(mesh.position.x - start.x, mesh.position.z - start.z) };
    });
    expect(shown).toBeCloseTo(-Math.PI / 60, 3);
    expect(flight).toBeCloseTo(shown, 2);
    await friend.close();
  });

  test('a dropped player rejoins the running match and regains control', async ({ page: host }) => {
    test.setTimeout(60_000);
    let drop: () => Promise<void>;
    await host.routeWebSocket(/:2568\//, (socket) => {
      const server = socket.connectToServer();
      drop = async () => {
        await socket.close({ code: 1001 });
        await server.close();
      };
    });
    await createRoom(host, SERVER);
    await host.getByTestId('seat-0-1').getByRole('button', { name: 'Sit here' }).click();
    await host.getByRole('button', { name: 'Kick off' }).click();
    const board = host.getByTestId('scoreboard');
    await expect(board).toContainText('(you)');
    // Colyseus only retries connections that lasted at least five seconds.
    await host.waitForTimeout(5100);
    await drop!();
    const banner = host.getByText('Connection lost. Reconnecting…');
    await expect(banner).toBeVisible();
    await expect(banner).toBeHidden({ timeout: 10_000 });
    await expect(board).toContainText('(you)');
    const before = await stamina(host);
    await host.keyboard.down('Shift');
    await host.keyboard.down('KeyW');
    await expect.poll(() => stamina(host)).toBeLessThan(before - 5);
  });

  test('two browsers play a responsive match with 100 ms of delay and return to the lobby', async ({ page: host, browser }) => {
    test.setTimeout(180_000);

    const code = await createRoom(host, SLOW_SERVER);
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    const friend = await joinRoom(browser, code, SLOW_SERVER);
    const members = host.getByTestId('members');
    const unseatedHost = members.getByRole('listitem').filter({ hasText: HOST });
    const unseatedFriend = members.getByRole('listitem').filter({ hasText: 'Friendly' });
    const homeSeat = host.getByTestId('seat-0-1');
    const awaySeat = host.getByTestId('seat-1-1');
    const kickoff = host.getByRole('button', { name: 'Kick off' });
    const ready = friend.getByRole('button', { exact: true, name: 'Ready' });

    await expect(unseatedHost).toContainText(`${HOST} (host)`);
    await expect(unseatedHost).toHaveCSS('background-color', READY_BACKGROUND);
    await expect(unseatedFriend).toContainText('Not ready');
    await expect(unseatedFriend).toHaveCSS('background-color', UNREADY_BACKGROUND);

    await host.getByRole('radio', { name: '5 min' }).click();
    await expect(friend.getByText('Match length · 5 min')).toBeVisible();

    await homeSeat.getByRole('button', { name: 'Sit here' }).click();
    await expect(friend.getByTestId('seat-0-1')).toContainText(HOST);
    await expect(unseatedHost).toHaveCount(0);
    await expect(homeSeat).toHaveCSS('background-color', READY_BACKGROUND);
    // Two players cannot take one seat.
    await expect(friend.getByTestId('seat-0-1').getByRole('button')).toHaveCount(0);
    await expect(kickoff).toBeDisabled();
    await ready.click();
    await expect(unseatedFriend).toContainText('Ready');
    await expect(unseatedFriend).toHaveCSS('background-color', READY_BACKGROUND);

    await friend.getByTestId('seat-1-1').getByRole('button', { name: 'Sit here' }).click();
    await expect(awaySeat).toContainText('Friendly');
    await expect(awaySeat).toHaveCSS('background-color', READY_BACKGROUND);
    await expect(members).toHaveCount(0);

    await expect(friend.getByRole('button', { name: 'Kick off' })).toHaveCount(0);
    await expect(kickoff).toBeEnabled();
    await friend.getByRole('button', { name: 'Unready' }).click();
    await expect(awaySeat).toContainText('Not ready');
    await expect(awaySeat).toHaveCSS('background-color', UNREADY_BACKGROUND);
    await expect(kickoff).toBeDisabled();
    await ready.click();
    await kickoff.click();
    for (const page of [host, friend]) {
      await expect(page.getByTestId('scoreboard')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('scoreboard')).toContainText('(you)');
      // Both humans carry their nickname over their character; the bots have none.
      await expect.poll(() => nameplates(page)).toBe(2);
    }

    // Measure input on the foreground page. Losing focus clears held keys.
    await host.bringToFront();
    await expect(host.getByTestId('banner')).toHaveCount(0, { timeout: 15_000 });
    expect(await stamina(host)).toBeGreaterThan(95);
    await host.keyboard.down('Shift');
    await host.keyboard.down('KeyW');
    await expect.poll(() => stamina(host), { intervals: [50], timeout: 2000 }).toBeLessThan(97);
    await expect.poll(() => stamina(host), { timeout: 20_000 }).toBeLessThan(80);
    await host.keyboard.up('KeyW');
    await host.keyboard.up('Shift');

    await expectSameResult(host, friend);
    await expect(host.getByRole('heading', { level: 1 })).toHaveText(/You win!|You lose|Draw/);

    await host.getByRole('button', { name: 'Back to the lobby' }).click();
    await expect(host.getByTestId('lobby')).toBeVisible();
    await expect(friend.getByTestId('lobby')).toBeVisible();
    await expect(friend.getByTestId('seat-1-1')).toContainText('Friendly');
    await expect(kickoff).toBeDisabled();
    await expect(ready).toBeVisible();
    await expect(awaySeat).toHaveCSS('background-color', UNREADY_BACKGROUND);

    await friend.getByTestId('seat-1-1').getByRole('button', { name: 'Stand up' }).click();
    await expect(unseatedFriend).toHaveCSS('background-color', UNREADY_BACKGROUND);
    await expect(awaySeat).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await friend.getByRole('button', { name: 'Leave room' }).click();
    await expect(friend.getByRole('button', { name: 'Play with friends' })).toBeVisible();
    await expect(members).toHaveCount(0);
    await expect(kickoff).toBeEnabled();
    await friend.close();
  });
});
