import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import { Simulation, type PlayerSpawn } from './simulation';
import type { PlayerState, SimEvent } from './types';

export const forward: PlayerCommand = { ...NEUTRAL_COMMAND, moveZ: 1 };

/** A scripted scenario: players at exact spots, ball on the centre spot, already in play. */
export function scenario(spawns: readonly PlayerSpawn[], seed = 1): Simulation {
  return new Simulation({ seed, players: spawns });
}

/** One outfield player for team 0 with a loose ball on the centre spot, already in play. */
export function solo(seed = 1, z = -6, x = 0): Simulation {
  return scenario([{ team: 0, slot: 1, x, z }], seed);
}

export function player(sim: Simulation, index = 0): PlayerState {
  const found = sim.players[index];
  if (!found) throw new Error(`no player ${index}`);
  return found;
}

/** Steps with the given commands (by player index) for `ticks` ticks. */
export function runAll(sim: Simulation, commands: readonly PlayerCommand[], ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...sim.step(commands));
  return events;
}

export function run(sim: Simulation, command: PlayerCommand, ticks: number): SimEvent[] {
  return runAll(sim, [command], ticks);
}

/** Overwrites fields of one player in a running simulation. */
export function patchPlayer(sim: Simulation, index: number, patch: Partial<PlayerState>): void {
  const snap = sim.snapshot();
  sim.restore({ ...snap, players: snap.players.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
}

/** Overwrites the position and velocity of the first ball. */
export function placeBall(sim: Simulation, x: number, y: number, z: number): void {
  const snap = sim.snapshot();
  const ball = snap.physics.balls[0];
  if (!ball) throw new Error('no ball');
  sim.restore({
    ...snap,
    physics: { ...snap.physics, balls: [{ ...ball, x, y, z, vx: 0, vy: 0, vz: 0 }] },
  });
}

/** Walks onto the loose centre ball so the first player is carrying it. */
export function pickUpBall(sim: Simulation): void {
  run(sim, forward, 60);
  if (player(sim).carriedBallId === null) throw new Error('expected the player to carry the ball');
}
