import { NullEngine, Scene } from '@babylonjs/core';
import { CHARACTERS } from '@spf/content';
import { captureLooks, captureView, MATCH, Simulation, TICK_RATE, type GoalView } from '@spf/sim';
import { expect, it } from 'vitest';
import { createCamera } from './camera';
import { CAMERA_BETA, teamCameraAlpha } from './camera-rig';
import { GoalCelebration } from './goal-celebration';
import { CELEBRATIONS, chooseReactions, OPPONENT_REACTIONS, TEAMMATE_REACTIONS } from './goal-reactions';

const sim = new Simulation({ seed: 1 });
const looks = captureLooks(sim);
const { players } = captureView(sim);
const goal: GoalView = { team: 1, scorerId: 7, tick: 601, elapsedTicks: 0 };

it('gives each regular a distinct scoring dance, with the same occasional chicken hop', () => {
  const choices = CHARACTERS.map(({ id }) => {
    const player = { team: goal.team, characterId: id };
    const moves = Array.from({ length: 64 }, (_, tick) => chooseReactions({ ...goal, scorerId: 0, tick }, [player])[0]!.move);
    return new Set(moves);
  });
  for (const moves of choices) expect(moves.size).toBe(2);
  expect(new Set(choices.flatMap((moves) => [...moves])).size).toBe(CHARACTERS.length + 1);
  expect(CELEBRATIONS.filter((move) => choices.every((moves) => moves.has(move)))).toHaveLength(1);
});

it('picks from the right list per player and preserves the picks across a reconnect', () => {
  const picks = chooseReactions(goal, looks);
  expect(chooseReactions({ ...goal, elapsedTicks: 70 }, looks)).toEqual(picks);
  for (const [id, pick] of picks.entries()) {
    const scoring = looks[id]!.team === goal.team;
    const pool = !scoring ? OPPONENT_REACTIONS : id === goal.scorerId ? CELEBRATIONS : TEAMMATE_REACTIONS;
    expect(pool).toContain(pick.move);
    expect(pick.expression).toBe(scoring ? 'happy' : 'upset');
  }
  const goals = Array.from({ length: 32 }, (_, tick) => chooseReactions({ ...goal, tick }, looks));
  for (const id of [1, 6, 7]) expect(new Set(goals.map((picks) => picks[id]!.move)).size).toBeGreaterThan(1);
});

it.each([0, 1] as const)('frames the scorer facing team %i’s camera and pulls back by kick-off', (team) => {
  const engine = new NullEngine();
  try {
    const camera = createCamera(new Scene(engine));
    camera.alpha = teamCameraAlpha(team);
    const start = camera.radius;
    const shot = new GoalCelebration(goal, players, looks, camera);
    shot.update(camera, 0);
    expect(camera.radius).toBe(start);
    shot.update(camera, TICK_RATE);
    const scorer = players[goal.scorerId!]!;
    expect(camera.target.x).toBeCloseTo(scorer.x);
    expect(camera.target.z).toBeCloseTo(scorer.z);
    expect(camera.radius).toBeLessThan(10);
    const { yaw } = shot.pose(goal.scorerId!, scorer, Math.PI)!;
    expect(Math.sin(yaw)).toBeCloseTo(Math.cos(camera.alpha));
    expect(Math.cos(yaw)).toBeCloseTo(Math.sin(camera.alpha));

    shot.update(camera, MATCH.celebrationTicks);
    expect(camera.target.y).toBeCloseTo(0);
    expect(camera.alpha).toBeCloseTo(teamCameraAlpha(team));
    expect(camera.beta).toBeCloseTo(CAMERA_BETA);
    expect(camera.radius).toBeCloseTo(start);
  } finally {
    engine.dispose();
  }
});
