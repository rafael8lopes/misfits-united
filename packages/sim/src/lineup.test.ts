import { describe, expect, it } from 'vitest';
import { OUTFIELD_SLOTS } from './formation';
import { lineupsFromPicks } from './lineup';

describe('lineupsFromPicks', () => {
  it('gives humans their pick and fills the rest of each team with different characters', () => {
    const lineups = lineupsFromPicks(3, [{ team: 0, slot: 2, character: 'ember' }]);
    expect(lineups[0][1]).toBe('ember');
    for (const lineup of lineups) {
      expect(lineup).toHaveLength(OUTFIELD_SLOTS);
      expect(new Set(lineup).size).toBe(OUTFIELD_SLOTS);
    }
  });

  it('draws the same lineups from the same seed', () => {
    expect(lineupsFromPicks(9, [])).toEqual(lineupsFromPicks(9, []));
  });
});
