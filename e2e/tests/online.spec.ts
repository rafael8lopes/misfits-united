import { type Browser, expect, type Page, test } from '@playwright/test';
import { connectController, openGame } from './helpers';

const SERVER = 'ws://localhost:2568';
/** The same server with configurable round-trip delay. */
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

const delay = Number(process.env.SPF_E2E_RTT ?? 100);

// Record the first rendered response after sampling, separately from the time waiting for a server kick.
async function measureControls(host: Page, controller: boolean) {
  return host.evaluate(async (pad) => {
    const probe = window.__spf!;
    const { scene } = probe;
    const deadline = performance.now() + 12_000;
    const until = async (ready: () => boolean) => {
      while (!ready()) {
        if (performance.now() > deadline) throw new Error('Timed out waiting for ' + ready);
        await new Promise(requestAnimationFrame);
      }
    };
    const press = (code: string, button: number, pressed: boolean) => {
      if (pad) Object.assign(navigator.getGamepads()[1]!.buttons[button]!, { pressed });
      else window.dispatchEvent(new KeyboardEvent(pressed ? 'keydown' : 'keyup', { code }));
    };
    let ping = 0;
    let lastSnapshot = 0;
    const snapshotGaps: number[] = [];
    const frameGaps: number[] = [];
    const outstanding: number[] = [];
    const buffered: number[] = [];
    probe.onSnapshot = (pending, lag) => {
      const now = performance.now();
      if (lastSnapshot) snapshotGaps.push(now - lastSnapshot);
      lastSnapshot = now;
      if (pending !== null) outstanding.push(pending);
      buffered.push(lag);
    };
    await until(() => !!document.getElementById('hud-charge'));
    press('KeyK', 1, true);
    await until(() => parseFloat(document.getElementById('hud-charge')!.style.width) > 0);
    // Exclude initial mesh compilation and kickoff from the open-play timing.
    snapshotGaps.length = outstanding.length = buffered.length = 0;
    lastSnapshot = 0;
    probe.ping((ms) => { ping = ms; });
    const pivot = scene.getTransformNodeByName('aim-pivot')!;
    const ring = scene.getMeshByName('ring-4')!;
    const mesh = scene.meshes.find((m) => /^ball-\d+$/.test(m.name))!;
    const start = pivot.position.clone();
    const offset = mesh.position.z - start.z;
    let frames = 0;
    let lastFrame = performance.now();
    const observer = scene.onAfterRenderObservable.add(() => {
      const now = performance.now();
      frameGaps.push(now - lastFrame);
      lastFrame = now;
      frames++;
    });
    const sample = async (code: string, button: number, pressed: boolean, visible: () => boolean) => {
      let at = 0;
      let sampled = 0;
      const event = performance.now();
      probe.onInput = (input) => {
        if (at) return;
        const active = code === 'KeyA' ? typeof input.aim === 'object' && input.aim.turn === -1
          : code === 'KeyK' ? !input.shoot : input.moveZ > 0;
        if (!active) return;
        at = performance.now();
        sampled = frames;
        // A single sampled tap stays short even with prediction switched off.
        if (pressed) press(code, button, false);
      };
      press(code, button, pressed);
      await until(() => !!at && visible());
      delete probe.onInput;
      return { frames: frames - sampled, ms: lastFrame - at, eventMs: lastFrame - event };
    };
    const aim = await sample('KeyA', 14, true, () => pivot.rotation.y < -0.01);
    await until(() => pivot.isEnabled() && pivot.rotation.y < -0.052);
    const shown = pivot.rotation.y;
    const dribbleError = Math.hypot(
      mesh.position.x - pivot.position.x - offset * Math.sin(shown),
      mesh.position.z - pivot.position.z - offset * Math.cos(shown),
    );
    const shot = await sample('KeyK', 1, false, () => !pivot.isEnabled() && mesh.position.z > start.z + offset + 0.02);
    const firstAngle = Math.atan2(mesh.position.x - start.x, mesh.position.z - start.z);
    await until(() => mesh.position.z > start.z + 1.2);
    const flight = Math.atan2(mesh.position.x - start.x, mesh.position.z - start.z);
    const move = await sample('KeyW', 12, true, () => ring.position.z > start.z + 0.00001);
    scene.onAfterRenderObservable.remove(observer);
    delete probe.onSnapshot;
    return {
      shown, flight, firstAngle, dribbleError, aim, shot, move, ping,
      maxFrameMs: Math.max(...frameGaps), maxSnapshotMs: Math.max(0, ...snapshotGaps),
      maxOutstanding: Math.max(0, ...outstanding), maxBuffered: Math.max(0, ...buffered),
    };
  }, controller);
}

test.describe('online', () => {
  for (const mode of ['online', 'offline'] as const) {
    for (const device of ['keyboard', 'controller'] as const) {
      test(`first rendered controls and shot · ${mode} · ${device} · ${mode === 'online' ? delay : 0} ms`, async ({ page: host, browser }) => {
        test.setTimeout(60_000);
        if (device === 'controller') await connectController(host);
        let friend: Page | undefined;
        if (mode === 'online') {
          const code = await createRoom(host, SLOW_SERVER);
          friend = await joinRoom(browser, code, SLOW_SERVER);
          // Keep the other striker human so a bot cannot take the ball during the check.
          await host.getByTestId('seat-0-4').getByRole('button', { name: 'Sit here' }).click();
          await friend.getByTestId('seat-1-4').getByRole('button', { name: 'Sit here' }).click();
          await friend.getByRole('button', { exact: true, name: 'Ready' }).click();
          await host.bringToFront();
        } else {
          await openGame(host);
          await host.getByRole('button', { name: 'Play offline' }).click();
        }
        // Give SwiftShader the same small scene on both paths.
        for (const page of friend ? [host, friend] : [host]) {
          await page.evaluate(() => {
            const { scene } = window.__spf!;
            const layer = 0x10000000;
            scene.activeCamera!.layerMask = layer;
            scene.onNewMeshAddedObservable.add((mesh) => {
              if (/^(aim-arrow|ball-|ring-)/.test(mesh.name)) mesh.layerMask = layer;
            });
          });
        }
        await host.getByRole('button', { name: 'Kick off' }).click();
        const result = await measureControls(host, device === 'controller');
        await test.info().attach('controls', { body: JSON.stringify(result), contentType: 'application/json' });
        if (process.env.SPF_E2E_REPORT) console.log(JSON.stringify({ mode, device, delay, ...result }));
        expect(result.shown).toBeCloseTo(-Math.PI / 60, 3);
        expect(result.flight).toBeCloseTo(result.shown, 2);
        if (mode === 'online' && process.env.VITE_PREDICTION !== 'false') {
          expect(result.firstAngle).toBeCloseTo(result.shown, 2);
          expect(result.dribbleError).toBeLessThan(0.001);
          expect(result.aim.frames).toBe(1);
          expect(result.move.frames).toBeLessThanOrEqual(2);
        }
        await friend?.close();
      });
    }
  }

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

  test('two players finish a delayed match and one watches the rematch as a spectator', async ({ page: host, browser }) => {
    test.setTimeout(270_000);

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
    await host.evaluate(() => window.dispatchEvent(new Event('blur')));
    const afterRun = await stamina(host);
    await expect.poll(() => stamina(host), { timeout: 5000 }).toBeGreaterThan(afterRun);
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
    // Starting another match must discard prediction and the old seat on the newly spectating client.
    await ready.click();
    await kickoff.click();
    await expect(friend.getByTestId('scoreboard')).toBeVisible({ timeout: 15_000 });
    await expect(friend.getByTestId('scoreboard')).not.toContainText('(you)');
    await expect(friend.locator('#hud-stamina')).toHaveCount(0);
    await expect(host.getByTestId('scoreboard')).toContainText('(you)');
    await expectSameResult(host, friend);
    await host.getByRole('button', { name: 'Back to the lobby' }).click();
    await expect(friend.getByTestId('lobby')).toBeVisible();

    await friend.getByRole('button', { name: 'Leave room' }).click();
    await expect(friend.getByRole('button', { name: 'Play with friends' })).toBeVisible();
    await expect(members).toHaveCount(0);
    await expect(kickoff).toBeEnabled();
    await friend.close();
  });
});
