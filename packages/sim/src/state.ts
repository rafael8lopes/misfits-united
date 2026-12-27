import { CURSE_EFFECT_IDS, EFFECT_IDS } from '@spf/content';
import type { EffectTimers, PlayerState, PowerWorld } from './types';

export const TIMED_EFFECTS = [...EFFECT_IDS, ...CURSE_EFFECT_IDS] as const;
const INITIAL_EFFECTS = Object.fromEntries(TIMED_EFFECTS.map((id) => [id, 0])) as EffectTimers;

export function emptyEffects(): EffectTimers {
  return { ...INITIAL_EFFECTS };
}

export function createPowerWorld(orbTicks: number, starTicks: number, curseTicks: number): PowerWorld {
  return { pickups: [], walls: [], decoys: [], meteors: [], spares: [], releases: [], orbTicks, starTicks, curseTicks, nextId: 1 };
}

/** Copies a player, including the parts that are objects, so a snapshot never shares state with the live match. */
export function clonePlayer(player: PlayerState): PlayerState {
  return { ...player, shotAim: player.shotAim && { ...player.shotAim }, effects: { ...player.effects } };
}

export function clonePowerWorld(world: PowerWorld): PowerWorld {
  return {
    ...world,
    pickups: world.pickups.map((p) => ({ ...p })),
    walls: world.walls.map((w) => ({ ...w })),
    decoys: world.decoys.map((d) => ({ ...d })),
    meteors: world.meteors.map((m) => ({ ...m })),
    spares: world.spares.map((s) => ({ ...s })),
    releases: world.releases.map((r) => ({ ...r })),
  };
}
