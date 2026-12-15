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
        phaseRemainingTicks: number;
        clockSeconds: number;
        players: { team: number; slot: number; z: number; x: number; characterId: string; carriedBallId: number | null }[];
        world: { pickups: { id: number; kind: string; x: number; z: number; ticksLeft: number }[] };
      };
      fastForward(ticks: number): void;
    };
    scene: {
      getFrameId(): number;
      particleSystems: { name: string; getActiveCount(): number }[];
      materials: unknown[];
      meshes: unknown[];
      getMeshByName(name: string): { isEnabled(): boolean } | null;
    };
  };
};

function frameId(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as DevWindow).__spf.scene.getFrameId());
}

/** Give freshly compiled materials a chance to appear before checking idle rendering. */
async function expectStillFrame(page: Page): Promise<void> {
  await expect.poll(() =>
    page.evaluate(async () => {
      const { scene } = (window as unknown as DevWindow).__spf;
      const before = scene.getFrameId();
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      return scene.getFrameId() === before;
    }),
  ).toBe(true);
}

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

async function finishKickoff(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { game } = (window as unknown as DevWindow).__spf;
    if (game.simulation.phase === 'countdown') game.fastForward(game.simulation.phaseRemainingTicks);
  });
  expect((await probe(page)).phase).toBe('playing');
}

async function openMenu(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Play offline' }).click();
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
  test('browses the regulars without starting a match or changing the squad', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openMenu(page);
    await page.getByRole('radio', { name: '5 min' }).click();
    await page.getByRole('radio', { name: 'Defender' }).click();
    await page.getByTestId('character-volt').click();
    const baseline = await sceneCounts(page);
    await page.getByRole('button', { name: 'Meet the regulars' }).click();
    await expect(page.getByRole('heading', { name: 'Disco Ron' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play dance' })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as DevWindow).__spf.scene.getMeshByName('regular-goal-prop')?.isEnabled()))
      .toBe(true);
    await expectStillFrame(page);
    const portrait = await frameId(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => frameId(page)).toBeGreaterThan(portrait);
    await expectStillFrame(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('heading', { name: 'Bouncer' })).toBeVisible();
    await page.getByRole('button', { name: 'Ash', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Secondhand Smoke' })).toBeVisible();
    await page.getByRole('button', { name: 'Play dance' }).click();
    await expect(page.getByRole('button', { name: 'Pause dance' })).toBeVisible();
    const dancing = await frameId(page);
    await expect.poll(() => frameId(page)).toBeGreaterThan(dancing + 1);
    await page.getByRole('button', { name: 'Hear voice' }).click();
    expect(await page.evaluate(() => !!(window as unknown as DevWindow).__spf.game.simulation)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Your team (3/4)' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Defender' })).toBeChecked();
    await expect(page.getByRole('radio', { name: '5 min' })).toBeChecked();
    await expect(page.getByTestId('character-volt')).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Kick off' })).toBeDisabled();
    expect(await sceneCounts(page)).toEqual(baseline);
  });

  test('picks four of the five characters and shows what each one does', async ({ page }) => {
    await openMenu(page);

    for (const [id, name] of Object.entries({
      volt: 'Disco Ron',
      brick: 'Big Rita',
      ember: 'Pepper',
      mist: 'Ash',
      tundra: 'Frosty',
    })) {
      await expect(page.getByTestId(`character-${id}`)).toContainText(name);
    }
    await expect(page.getByTestId('character-brick')).toContainText('Full House');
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
    await page.setViewportSize({ width: 320, height: 568 });
    const score = page.getByTestId('score');
    await expect(score).toBeVisible();
    expect(await score.evaluate((el) => el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1)).toBe(true);
  });
});

test.describe('a match', () => {
  test('shows an edge arrow only while the controlled player is out of view', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await finishKickoff(page);
    await expect(page.locator('#offscreen-arrow')).toHaveAttribute('hidden', '');

    // Teleport the human far from the ball; the camera follows the ball, so they leave the screen.
    await page.evaluate(() => {
      const { game } = (window as unknown as DevWindow).__spf;
      const sim = game.simulation as unknown as {
        players: { team: number; slot: number; x: number; z: number }[];
        restore(s: unknown): void;
        snapshot(): { players: unknown[] };
      };
      const snap = sim.snapshot();
      sim.restore({
        ...snap,
        players: (snap.players as { team: number; slot: number; x: number; z: number }[]).map((p) =>
          p.team === 0 && p.slot === 4 ? { ...p, x: -18, z: -28 } : p,
        ),
      });
    });
    await expect(page.locator('#offscreen-arrow')).not.toHaveAttribute('hidden', '');
  });

  test('shows a marker over the human while J asks for a pass', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();

    const marker = (): Promise<boolean> =>
      page.evaluate(() => (window as unknown as DevWindow).__spf.scene.getMeshByName('player-4-call')?.isEnabled() ?? false);

    // J calls only while a teammate has possession. Mute the bot so it can't immediately answer.
    await page.evaluate(() => {
      const { game } = (window as unknown as DevWindow).__spf;
      const sim = game.simulation as unknown as {
        restore(s: unknown): void;
        snapshot(): { players: { team: number; slot: number; carriedBallId: number | null; effects: { mute: number } }[] };
      };
      const snap = sim.snapshot();
      const human = snap.players.find((p) => p.team === 0 && p.slot === 4);
      const teammate = snap.players.find((p) => p.team === 0 && p.slot === 2);
      if (!human || human.carriedBallId === null || !teammate) throw new Error('Expected human kickoff possession');
      teammate.carriedBallId = human.carriedBallId;
      teammate.effects.mute = 600;
      human.carriedBallId = null;
      sim.restore(snap);
    });
    await finishKickoff(page);
    expect(await marker()).toBe(false);
    await page.keyboard.down('KeyJ');
    await expect.poll(marker).toBe(true);
    await page.keyboard.up('KeyJ');
    await expect.poll(marker).toBe(false);
  });

  test('shows an aim arrow while the human has the ball, and hides it after a pass', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();

    const arrow = (): Promise<boolean> =>
      page.evaluate(() => (window as unknown as DevWindow).__spf.scene.getMeshByName('aim-arrow')?.isEnabled() ?? false);

    expect((await probe(page)).carrying).toBe(true);
    await expect.poll(arrow).toBe(true);

    await finishKickoff(page);
    await page.keyboard.press('KeyJ');
    await expect.poll(async () => (await probe(page)).carrying).toBe(false);
    await expect.poll(arrow).toBe(false);
  });

  test('announces orb and star pickups and lets the player use the orb', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await finishKickoff(page);
    await expect(page.getByTestId('orb-slot')).toContainText('No power-up');

    // Keep the bots away so the human is certain to be the one who claims the orb.
    await page.evaluate(() => {
      const { game } = (window as unknown as DevWindow).__spf;
      const sim = game.simulation as unknown as {
        players: { team: number; slot: number; x: number; z: number }[];
        world: { pickups: unknown[] };
        restore(s: unknown): void;
        snapshot(): { players: { team: number; slot: number; x: number; z: number }[] };
      };
      const snap = sim.snapshot();
      sim.restore({
        ...snap,
        players: snap.players.map((p) =>
          p.team === 0 && p.slot === 4 ? { ...p, x: 0, z: -10 } : { ...p, x: 18, z: 28 - p.slot * 3 },
        ),
      });
      sim.world.pickups.push({ id: 9999, kind: 'orb', x: 0, z: -10, ticksLeft: 600 });
    });
    const orb = page.getByTestId('orb-slot');
    const notice = page.getByTestId('pickup-message');
    await expect(orb).not.toContainText('No power-up');
    const powerName = await orb.locator('span').innerText();
    await expect(notice).toHaveText(`Orb collected! ${powerName} · Press E`);

    await page.evaluate(() => {
      const { scene } = (window as unknown as DevWindow).__spf;
      const observeBurst = () => {
        if (scene.particleSystems.some((system) => system.name === 'powerUp' && system.getActiveCount() > 0)) {
          document.body.dataset.powerBurst = 'visible';
        } else {
          requestAnimationFrame(observeBurst);
        }
      };
      observeBurst();
    });
    await page.keyboard.press('KeyE');
    await expect(page.locator('body')).toHaveAttribute('data-power-burst', 'visible');
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as DevWindow).__spf.scene.particleSystems.some((system) => system.name === 'powerUp')),
      )
      .toBe(false);
    await expect(orb).toContainText('No power-up');
    await expect(page.locator('.slot.effect')).toHaveCount(1);

    await page.evaluate(() => {
      const { simulation } = (window as unknown as DevWindow).__spf.game;
      const me = simulation.players.find((p) => p.team === 0 && p.slot === 4);
      if (!me) throw new Error('player not found');
      simulation.world.pickups.push({ id: 10000, kind: 'star', x: me.x, z: me.z, ticksLeft: 600 });
    });
    const signature = page.getByTestId('signature-slot');
    await expect(signature).toContainText('READY');
    const specialName = await signature.locator('span').innerText();
    await expect(notice).toHaveText(`${specialName} ready! Press F`);
    await expect(notice).toBeEmpty();
  });

  test('curses the human who touches a cursed orb, shows it in the HUD, and lifts it again', async ({ page }) => {
    await openMenu(page, '?matchSeconds=60');
    await page.getByRole('button', { name: 'Kick off' }).click();
    await finishKickoff(page);
    await expect(page.getByTestId('curse-slot')).toHaveCount(0);

    // Keep the bots away so the human is certain to be the one who touches it.
    await page.evaluate(() => {
      const { game } = (window as unknown as DevWindow).__spf;
      const sim = game.simulation as unknown as {
        world: { pickups: unknown[] };
        restore(s: unknown): void;
        snapshot(): { players: { team: number; slot: number; x: number; z: number }[] };
      };
      const snap = sim.snapshot();
      sim.restore({
        ...snap,
        players: snap.players.map((p) =>
          p.team === 0 && p.slot === 4 ? { ...p, x: 0, z: -10 } : { ...p, x: 18, z: 28 - p.slot * 3 },
        ),
      });
      sim.world.pickups.push({ id: 9998, kind: 'curse', x: 0, z: -10, ticksLeft: 600 });
    });
    const curse = page.getByTestId('curse-slot');
    await expect(curse).toBeVisible();
    await expect(curse).toContainText('Cursed:');
    await expect(page.getByTestId('pickup-message')).toContainText('Cursed!');

    // Fog covers the screen; every other curse leaves it clear.
    const fog = await curse.getAttribute('data-curse');
    await expect(page.getByTestId('fog')).toHaveCount(fog === 'fog' ? 1 : 0);

    await page.evaluate(() => {
      const { simulation } = (window as unknown as DevWindow).__spf.game as unknown as {
        simulation: { players: { team: number; slot: number; effects: Record<string, number> }[] };
      };
      const me = simulation.players.find((p) => p.team === 0 && p.slot === 4);
      if (!me) throw new Error('player not found');
      for (const effect of Object.keys(me.effects)) me.effects[effect] = 0;
    });
    await expect(curse).toHaveCount(0);
    await expect(page.getByTestId('fog')).toHaveCount(0);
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
    await finishKickoff(page);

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
    await finishKickoff(page);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause')).toBeVisible();
    await expect(page.getByTestId('pause')).toContainText('Hot Sauce FC');
    await expectStillFrame(page);
    const pausedAt = await frameId(page);
    const frozen = (await probe(page)).clock;
    await page.waitForTimeout(1500);
    expect((await probe(page)).clock).toBe(frozen);
    expect(await frameId(page)).toBe(pausedAt);

    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('pause')).toBeHidden();
    await expect.poll(async () => (await probe(page)).clock, { timeout: 15_000 }).toBeLessThan(frozen);
  });

  test('shows the result, resets the score on rematch and frees match resources on return to the menu', async ({ page }) => {
    await openMenu(page, '?matchSeconds=5');
    const baseline = await sceneCounts(page);
    await page.getByRole('button', { name: 'Kick off' }).click();

    const finishMatch = async () => {
      await page.evaluate(() => (window as unknown as DevWindow).__spf.game.fastForward(60 * 80));
      await expect(page.getByTestId('result')).toBeVisible({ timeout: 15_000 });
    };
    const rematch = page.getByRole('button', { name: 'Rematch' });
    await finishMatch();
    await expect(page.getByTestId('final-score')).toHaveText(/Home \d+ : \d+ Away/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/You win!|You lose|Draw/);
    await rematch.click();
    await expect(page.getByTestId('result')).toBeHidden();
    await expect(page.getByTestId('banner')).toBeVisible();
    await expect(page.getByTestId('score')).toHaveText('0 : 0');

    await finishMatch();
    await rematch.click();
    await finishMatch();
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('button', { name: 'Play offline' })).toBeVisible();
    expect(await sceneCounts(page)).toEqual(baseline);
  });
});

test('custom controls swap, survive reload and reset while paused', async ({ page }) => {
  await openMenu(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Controls').click();
  await button('Power-up E').click();
  await page.keyboard.press('KeyF');
  await expect(button('Signature E')).toBeVisible();
  await button('Pause Esc').click();
  await page.keyboard.press('KeyP');
  await button('Done').click();
  await openMenu(page);
  await button('Controls').click();
  await expect(button('Pause P')).toBeVisible();
  await button('Done').click();
  await button('Kick off').click();
  await expect(page.locator('.help')).toContainText('F power-up');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause')).toBeHidden();
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('pause')).toBeVisible();
  await button('Controls').click();
  await button('Reset keys').click();
  await button('Done').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause')).toBeHidden();
  await expect(page.locator('.help')).toContainText('E power-up');
});

test('reduced shake persists and can be changed while paused', async ({ page }) => {
  test.setTimeout(60_000);
  const controls = page.getByRole('button', { name: 'Controls', exact: true });
  const toggle = page.getByRole('checkbox', { name: 'Reduce camera shake' });
  await openMenu(page);
  await controls.click();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await openMenu(page);
  await page.getByRole('button', { name: 'Kick off' }).click();
  await expect(page.getByTestId('scoreboard')).toBeVisible();
  await page.keyboard.press('Escape');
  await controls.click();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('pause')).toBeHidden();
});

test('teaches six drills and takes the player straight to the squad', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/');
  await page.getByRole('button', { name: 'How to play' }).click({ timeout: 30000 });
  const prompt = page.locator('.lesson h2');
  await expect(prompt).toContainText('Move');
  await page.keyboard.down('KeyW');
  await expect(prompt).toContainText('Sprint', { timeout: 15000 });
  await page.keyboard.down('Shift');
  await expect(prompt).toContainText('Pass', { timeout: 15000 });
  await page.keyboard.up('Shift');
  await page.keyboard.up('KeyW');
  for (const [key, lesson] of [
    ['KeyJ', 'Shoot'],
    ['KeyK', 'Power-up'],
    ['KeyE', 'Signature'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(prompt).toContainText(lesson, { timeout: 15000 });
  }
  await page.evaluate(() => {
    const { scene } = (window as unknown as DevWindow).__spf;
    const check = () => {
      if (scene.getMeshByName('chilli-flame')?.isEnabled()) document.body.dataset.hotSauce = 'visible';
      else requestAnimationFrame(check);
    };
    check();
  });
  await page.keyboard.press('KeyF');
  await expect(page.locator('body')).toHaveAttribute('data-hot-sauce', 'visible');
  await expect(page.getByRole('heading', { name: 'Ready!' })).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: 'Play offline' }).click();
  await expect(page.getByRole('button', { name: 'Kick off' })).toBeEnabled();
});
