import { CHARACTERS } from '@spf/content';
import { OUTFIELD_SLOTS, type TeamId } from './formation';
import { Rng } from './rng';
import type { Lineups } from './simulation';

/** Mixed into a match seed for the lineup draw, so it does not repeat the simulation's own random numbers. */
const LINEUP_SALT = 0x51ed270b;

/** A character a human picked for one outfield slot (1 to 4). */
export interface LineupPick {
  readonly team: TeamId;
  readonly slot: number;
  readonly character: string;
}

/** The roster in random order, leaving out `taken`. */
function shuffledRoster(rng: Rng, taken: readonly string[] = []): string[] {
  const pool = CHARACTERS.map((character) => character.id).filter((id) => !taken.includes(id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
  }
  return pool;
}

/** Four different characters picked at random from the roster, in slot order. */
export function randomLineup(rng: Rng): string[] {
  return shuffledRoster(rng).slice(0, OUTFIELD_SLOTS);
}

/** Lineups for a match: the human's chosen team against a random one. */
export function lineupsFor(seed: number, humanTeam: readonly string[]): Lineups {
  return [humanTeam, randomLineup(new Rng(seed ^ LINEUP_SALT))];
}

/** Lineups where humans picked some slots. Every other slot gets a different character, drawn from the seed. */
export function lineupsFromPicks(seed: number, picks: readonly LineupPick[]): Lineups {
  const rng = new Rng(seed ^ LINEUP_SALT);
  const lineup = (team: TeamId): string[] => {
    const chosen = picks.filter((pick) => pick.team === team);
    const spare = shuffledRoster(rng, chosen.map((pick) => pick.character));
    return Array.from({ length: OUTFIELD_SLOTS }, (_, at) => chosen.find((pick) => pick.slot === at + 1)?.character ?? (spare.pop() as string));
  };
  return [lineup(0), lineup(1)];
}
