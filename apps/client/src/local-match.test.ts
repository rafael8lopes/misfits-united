import { NEUTRAL_COMMAND } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import { HUMAN_TEAM, LocalMatch } from './local-match';

const config = { seconds: 5, position: 4, team: ['tundra', 'mist', 'volt', 'ember'], seed: 3 } as const;

describe('LocalMatch', () => {
  it('controls the chosen slot of the human team and describes every character', () => {
    const match = new LocalMatch(config);

    expect(match.looks).toHaveLength(10);
    expect(match.looks[match.controlled]).toMatchObject({ team: HUMAN_TEAM, characterId: 'ember', keeper: false });
    expect(match.view().players).toHaveLength(10);
    expect(match.hud()).toMatchObject({ slot: 4, characterName: 'Pepper', phase: 'countdown' });
  });

  it('advances with the human input and reports a result only after full time', () => {
    const match = new LocalMatch(config);
    expect(match.result()).toBeNull();

    match.step(NEUTRAL_COMMAND);
    expect(match.simulation.tick).toBe(1);

    // Long enough for the clock, a goal celebration or two and a full golden goal after a draw.
    match.fastForward(60 * 120);
    expect(match.result()).toMatchObject({ score: [expect.any(Number), expect.any(Number)] });
  });
});
