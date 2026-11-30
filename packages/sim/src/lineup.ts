import { CHARACTERS } from '@spf/content';
import type { Lineups } from './simulation';
import { Rng } from './rng';

/** Outfield slots on a team (the keeper is always generic). */
const OUTFIELD_SLOTS = 4;

/** Four different characters picked at random from the roster, in slot order. */
export function randomLineup(rng: Rng): string[] {
  const pool = CHARACTERS.map((character) => character.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
  }
  return pool.slice(0, OUTFIELD_SLOTS);
}

/** Lineups for a match: the human's chosen team against a random one. */
export function lineupsFor(seed: number, humanTeam: readonly string[]): Lineups {
  return [humanTeam, randomLineup(new Rng(seed ^ 0x51ed270b))];
}
