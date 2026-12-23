import { afterEach, expect, it, vi } from 'vitest';
import { NEUTRAL_COMMAND, type SimEvent } from '@spf/sim';
import { POWER_UPS, SIGNATURES } from '@spf/content';
import { LocalMatch } from '../local-match';
import { audio } from './mixer';
import { MatchAudio, goalLine, stereo } from './match';

vi.unmock('./mixer');

afterEach(() => vi.restoreAllMocks());

function fixture() {
  const source = new LocalMatch({ seconds: 180, position: 4, team: ['tundra', 'mist', 'volt', 'ember'], seed: 3 });
  const sound = new MatchAudio(source);
  const view = source.view();
  const play = vi.spyOn(audio, 'play').mockImplementation(() => {});
  const say = vi.spyOn(audio, 'say').mockImplementation(() => {});
  const bed = vi.spyOn(audio, 'bed').mockImplementation(() => {});
  return { source, sound, view, play, say, bed };
}

it('assigns a distinct activation to every enabled power and signature', () => {
  const { source, sound, view, play } = fixture();
  const playerId = source.controlled;
  const events: SimEvent[] = [];
  for (const p of POWER_UPS) if (p.enabled) events.push({ type: 'powerUp', playerId, powerUp: p.id });
  for (const p of SIGNATURES) if (p.enabled) events.push({ type: 'signature', playerId, signature: p.id });
  sound.update(view, view, events, NEUTRAL_COMMAND);
  const cues = play.mock.calls.map(([cue]) => cue);
  for (const event of events) {
    if (event.type === 'powerUp') expect(cues).toContain(event.powerUp);
    if (event.type === 'signature') expect(cues).toContain(event.signature);
  }
});

it.each(['speedBurst', 'infiniteStamina'] as const)('plays the boost loop while running with %s', (effect) => {
  const { source, sound, bed } = fixture();
  source.fastForward(source.simulation.phaseRemainingTicks);
  const me = source.simulation.players[source.controlled]!;
  me.effects[effect] = 100;
  me.vx = 9;
  const view = source.view();
  sound.update(view, view, [], NEUTRAL_COMMAND);
  expect(bed.mock.calls.find(([cue]) => cue === 'boost')?.[2]).toBeGreaterThan(0);
});

it('warns only once for a held meteor shot without possession', () => {
  const { source, sound, play } = fixture();
  source.fastForward(source.simulation.phaseRemainingTicks);
  const me = source.simulation.players[source.controlled]!;
  me.star = true;
  me.carriedBallId = null;
  const view = source.view();
  sound.update(view, view, [], NEUTRAL_COMMAND);
  const press = { ...NEUTRAL_COMMAND, signature: true };
  sound.update(view, view, [], press);
  sound.update(view, view, [], press);
  expect(play.mock.calls.filter(([cue]) => cue === 'error')).toHaveLength(1);
});

it('does not give away an invisible opponent through speech or contact sounds', () => {
  const { source, sound, view, play, say } = fixture();
  const playerId = source.looks.findIndex((p) => p.team !== source.team);
  const hidden = { ...view, players: view.players.map((p, i) => (i === playerId ? { ...p, invisible: true } : p)) };
  sound.update(
    view,
    hidden,
    [
      { type: 'knockdown', playerId },
      { type: 'kick', playerId, kind: 'shot', speed: 30 },
    ],
    NEUTRAL_COMMAND,
  );
  expect(play.mock.calls.map(([cue]) => cue)).not.toContain('boom');
  expect(say.mock.calls.every(([line]) => /^\d+$/.test(line))).toBe(true);
});

it('uses the score and overtime flag to select a goal call', () => {
  const h = fixture().source.hud();
  expect(goalLine({ ...h, score: [1, 0] }, 0)).toContain('opening');
  expect(goalLine({ ...h, score: [1, 1] }, 1)).toContain('level');
  expect(goalLine({ ...h, score: [1, 2], goldenGoal: true }, 1)).toContain('winner');
});

it('projects world positions along camera right and limits stereo range', () => {
  const focus = { x: 0, z: 0 };
  expect(stereo({ x: 10, z: -10 }, focus)).toBe(0);
  expect(stereo({ x: -30, z: -20 }, focus)).toBe(-1);
  expect(stereo({ x: 30, z: 20 }, focus)).toBe(1);
});

it('mirrors audio for the away camera', () => {
  const point = { x: 4, z: 8 },
    focus = { x: 0, z: 0 };
  expect(stereo(point, focus, 1)).toBe(-stereo(point, focus, 0));
});

it('separates turf bounces from passes and gives a local signature its character line', () => {
  const { source, sound, view, play, say } = fixture();
  const playerId = source.controlled;
  sound.update(
    view,
    view,
    [
      { type: 'impact', ballId: 0, surface: 'grass', speed: 8 },
      { type: 'kick', playerId, kind: 'pass', speed: 15 },
      { type: 'signature', playerId, signature: 'meteorShot' },
    ],
    NEUTRAL_COMMAND,
  );
  expect(play.mock.calls.map(([cue]) => cue)).toEqual(expect.arrayContaining(['bounce', 'tap', 'meteorShot']));
  expect(say.mock.calls.some(([line, , character]) => line === 'signature' && character === 'ember')).toBe(true);
});
