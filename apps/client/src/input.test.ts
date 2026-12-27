import { quantiseCommand } from '@spf/protocol';
import { Simulation } from '@spf/sim';
import { afterEach, expect, it } from 'vitest';
import { defaults, rebind, useBindings } from './bindings';
import { screenToWorld, teamCameraAlpha } from './camera-rig';
import { useGamepad, type PadState } from './gamepad';
import { GameInput } from './input';

afterEach(() => useGamepad.setState(useGamepad.getInitialState()));

function pad(buttons: number[] = [], axes = [0, 0], index = 0): PadState {
  return {
    id: 'Xbox Controller',
    mapping: 'standard',
    connected: true,
    index,
    axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({
      pressed: buttons.includes(i),
      touched: false,
      value: Number(buttons.includes(i)),
    })),
  };
}

function setup() {
  const target = new EventTarget();
  const input = new GameInput(target as Window);
  input.setEnabled(true);
  const key = (code: string, down = true) => target.dispatchEvent(Object.assign(new Event(down ? 'keydown' : 'keyup'), { code }));
  return { target, input, key };
}

it.each([0, 1] as const)('keeps the existing diagonal run and only turns on fresh presses for team %i', (team) => {
  const { input, key } = setup();
  const alpha = teamCameraAlpha(team);
  key('KeyW');
  key('KeyD');
  expect(input.read(alpha).moveZ).toBeCloseTo(team ? -1 : 1);
  key('KeyK');
  expect(input.read(alpha).aim).toEqual({ turn: 0, advance: true });
  key('KeyD', false);
  expect(input.read(alpha).aim).toEqual({ turn: 0, advance: true });
  key('KeyA');
  key('KeyA', false);
  expect(input.read(alpha).aim).toEqual({ turn: -1, advance: true });
  expect(input.read(alpha).aim).toEqual({ turn: 0, advance: true });
  key('KeyD');
  key('KeyW', false);
  expect(input.read(alpha).aim).toEqual({ turn: 1, advance: false });
  key('KeyA');
  expect(input.read(alpha).aim).toEqual({ turn: 0, advance: false });
  key('KeyD', false);
  expect(input.read(alpha).aim).toEqual({ turn: -1, advance: false });
  key('KeyK', false);
  expect(input.read(alpha).aim).toBeUndefined();
});

it('buffers a D-pad tap while charging and switches between a remapped key and the stick', () => {
  const { input, key } = setup();
  try {
    useBindings.setState({ keys: rebind(defaults, 'left', 0, 'KeyH') });
    input.pollGamepad([pad([12, 15])], 0);
    input.read();
    input.pollGamepad([pad([1, 12, 15])], 1);
    expect(input.read().aim).toEqual({ turn: 0, advance: true });
    input.pollGamepad([pad([1, 14])], 2);
    input.pollGamepad([pad([1])], 3);
    expect(input.read().aim).toEqual({ turn: -1, advance: false });
    expect(input.read().aim).toEqual({ turn: 0, advance: false });
    input.pollGamepad([pad([1], [0.2, -0.5])], 4);
    key('KeyH');
    expect(input.read().aim).toEqual({ turn: -1, advance: false });
    key('KeyH', false);
    const stick = input.read();
    expect(stick.aim).toBeUndefined();
    expect(stick).toEqual(quantiseCommand(stick));
  } finally {
    useBindings.setState({ keys: defaults });
  }
});

it('treats a new press of the running direction as a turn even between simulation ticks', () => {
  const { input, key } = setup();
  key('KeyD');
  input.read();
  key('KeyK');
  expect(input.read().aim).toEqual({ turn: 0, advance: true });
  key('KeyD', false);
  key('KeyD');
  expect(input.read().aim).toEqual({ turn: 1, advance: false });
  key('KeyD', false);
  key('KeyK', false);
  input.pollGamepad([pad([15])], 1);
  input.read();
  input.pollGamepad([pad([1, 15])], 2);
  expect(input.read().aim).toEqual({ turn: 0, advance: true });
  input.pollGamepad([pad([1])], 3);
  input.pollGamepad([pad([1, 15])], 4);
  expect(input.read().aim).toEqual({ turn: 1, advance: false });
});

it.each([0, 1] as const)('pivots, advances, brakes and resumes within one stick charge for team %i', (team) => {
  const { input } = setup();
  const sim = new Simulation({ seed: 1, players: [{ team, slot: 4, x: 0, z: 0 }] });
  const me = sim.players[0]!;
  me.carriedBallId = sim.balls[0]!.id;
  const sequence = [
    [0.3, false], [0.6, true], [0.5, true], [0.4, false], [0.5, false], [0.6, true],
    [0.46, true], [0.45, false], [0.54, false], [0.55, true],
  ] as const;
  for (const [travel, advance] of sequence) {
    input.pollGamepad([pad([1], [0, -travel])], sim.tick);
    for (let i = 0; i < 10; i++) sim.step([input.read(teamCameraAlpha(team))]);
    expect(me.shotAim?.advancing).toBe(advance);
    expect(Math.hypot(me.vx, me.vz) > 0).toBe(advance);
    expect(Math.sign(me.facingX)).toBe(team ? 1 : -1);
  }
  input.pollGamepad([pad([1], [0.1, 0.1])], sim.tick);
  const heading = me.facingX;
  sim.step([input.read(teamCameraAlpha(team))]);
  expect(me.facingX).toBe(heading);
  expect(me.shotAim?.advancing).toBe(false);
});

it('reads remapped movement and short taps while preserving alternate arrows', () => {
  const { target, input } = setup();
  const tap = (code: string) => {
    for (const type of ['keydown', 'keyup']) target.dispatchEvent(Object.assign(new Event(type), { code }));
    return input.read();
  };
  expect(tap('KeyJ')).toMatchObject({ pass: true, shoot: false });
  expect(tap('KeyK')).toMatchObject({ pass: false, shoot: true });
  expect(tap('KeyL')).toEqual(input.read());
  expect(tap('Space')).toEqual(input.read());
  const forward = tap('KeyW');
  expect(Math.hypot(forward.moveX, forward.moveZ)).toBeCloseTo(1);
  try {
    useBindings.setState({ keys: rebind(defaults, 'up', 0, 'KeyJ') });
    expect(tap('KeyJ')).toEqual(forward);
    expect(tap('ArrowUp')).toEqual(forward);
    expect(tap('KeyW')).toMatchObject({ moveX: 0, moveZ: 0, pass: true });
    expect(input.read().pass).toBe(false);
  } finally {
    useBindings.setState({ keys: defaults });
  }
});

it('filters radial drift, preserves partial speed and rotates both stick and D-pad with the camera', () => {
  const { input } = setup();
  input.pollGamepad([pad([], [0.12, -0.12])], 0);
  expect(input.read()).toMatchObject({ moveX: 0, moveZ: 0 });
  expect(useGamepad.getState().active).toBe(false);
  input.pollGamepad([pad([], [0, -0.59])], 1);
  for (const team of [0, 1] as const) {
    const alpha = teamCameraAlpha(team);
    const half = screenToWorld(0, 0.5, alpha);
    expect(input.read(alpha).moveX).toBeCloseTo(half.x);
    expect(input.read(alpha).moveZ).toBeCloseTo(half.z);
  }
  input.pollGamepad([pad([], [1, -1])], 2);
  const diagonal = input.read();
  expect(diagonal.moveX).toBeCloseTo(0);
  expect(diagonal.moveZ).toBeCloseTo(1);
  input.pollGamepad([pad([12, 15], [-1, 0])], 3);
  expect(input.read(teamCameraAlpha(1)).moveZ).toBeCloseTo(-1);
});

it('buffers short presses, maintains held shots, and combines keyboard and controller actions', () => {
  const { input, target } = setup();
  input.pollGamepad([pad([0, 1, 2, 3, 7])], 0);
  input.pollGamepad([pad([1])], 1);
  expect(input.read()).toMatchObject({ sprint: true, pass: true, shoot: true, power: true, signature: true });
  expect(input.read()).toMatchObject({ sprint: false, pass: false, shoot: true, power: false, signature: false });
  target.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyJ' }));
  expect(input.read()).toMatchObject({ pass: true, shoot: true });
  input.pollGamepad([pad()], 2);
  expect(input.read()).toMatchObject({ pass: true, shoot: false });
});

it('isolates menu selections from play, repeats directions and toggles pause only on a fresh press', () => {
  const { input } = setup();
  input.setEnabled(false);
  expect(input.pollGamepad([pad([13])], 0)).toBe('down');
  expect(input.pollGamepad([pad([13])], 20)).toBeNull();
  expect(input.pollGamepad([pad([13])], 400)).toBe('down');
  expect(input.pollGamepad([pad([0])], 500)).toBe('select');
  input.setEnabled(true);
  input.pollGamepad([pad([0])], 510);
  expect(input.read().pass).toBe(false);
  expect(input.pollGamepad([pad([9])], 520)).toBe('pause');
  input.setEnabled(false);
  expect(input.pollGamepad([pad([9])], 530)).toBeNull();
  input.pollGamepad([pad()], 540);
  expect(input.pollGamepad([pad([9])], 550)).toBe('pause');
});

it('picks an active standard pad in a sparse list, handles unplugging and reconnects with fresh labels', () => {
  const { input } = setup();
  const idle = input.read();
  const unknown = { ...pad([1]), mapping: '' as const };
  input.pollGamepad([unknown, null], 0);
  expect(input.read()).toEqual(idle);
  input.pollGamepad([pad(), null, { ...pad([0], [1, 0], 2), id: 'DualSense' }], 1);
  expect(input.read().pass).toBe(true);
  expect(useGamepad.getState().connected?.sprint).toBe('R2');
  expect(input.pollGamepad([pad(), null, null], 2)).toBe('disconnect');
  expect(input.read()).toEqual(idle);
  expect(useGamepad.getState().active).toBe(false);
  input.pollGamepad([pad([2])], 3);
  expect(input.read().power).toBe(true);
  expect(useGamepad.getState().connected?.power).toBe('X');
});

it('drops pending gamepad and keyboard input on blur, including buttons held over refocus', () => {
  const { target, input } = setup();
  const idle = input.read();
  target.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
  input.pollGamepad([pad([1, 7, 14])], 0);
  target.dispatchEvent(new Event('blur'));
  expect(input.read()).toEqual(idle);
  expect(input.pollGamepad([pad([1, 9])], 1)).toBeNull();
  expect(input.read()).toEqual(idle);
  input.pollGamepad([pad()], 2);
  input.pollGamepad([pad([1])], 3);
  expect(input.read().shoot).toBe(true);
});
