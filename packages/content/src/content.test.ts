import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTE_BUDGET,
  CHARACTERS,
  CURSE_EFFECT_IDS,
  CURSES,
  KEEPER,
  parseContent,
  PICKUP_SETTINGS,
  POWER_UPS,
  SIGNATURES,
} from './index';
import { RAW_CONTENT } from './data';

describe('shipped content', () => {
  it('has five characters that each spend the full attribute budget', () => {
    expect(CHARACTERS).toHaveLength(5);
    for (const character of [...CHARACTERS, KEEPER]) {
      const total = Object.values(character.attributes).reduce((sum, value) => sum + value, 0);
      expect(total, character.id).toBe(ATTRIBUTE_BUDGET);
    }
  });

  it('makes Ash the fastest and weakest regular, with Rita strongest and Pepper the hardest shot', () => {
    const rank = (key: 'speed' | 'strength' | 'powerShot') => [...CHARACTERS].sort((a, b) => b.attributes[key] - a.attributes[key]);
    expect(rank('speed')[0]?.name).toBe('Ash');
    expect(rank('strength').at(-1)?.name).toBe('Ash');
    expect(rank('strength')[0]?.name).toBe('Big Rita');
    expect(rank('powerShot')[0]?.name).toBe('Pepper');
  });

  it('gives every character a different signature power', () => {
    const ids = CHARACTERS.map((c) => c.signature);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SIGNATURES).toHaveLength(5);
  });

  it('ships five power-ups and the spec spawn rhythm', () => {
    expect(POWER_UPS.filter((p) => p.enabled)).toHaveLength(5);
    expect(PICKUP_SETTINGS).toEqual({ orbIntervalSeconds: 10, starIntervalSeconds: 20, curseIntervalSeconds: 4, expirySeconds: 15 });
  });
});

describe('curses', () => {
  it('ships one curse for each effect the simulation can run', () => {
    expect(CURSES.map((c) => c.effect).sort()).toEqual([...CURSE_EFFECT_IDS].sort());
    expect(CURSES.every((c) => c.enabled)).toBe(true);
  });
});

describe('content validation', () => {
  const withCharacter = (patch: object) => ({
    ...RAW_CONTENT,
    characters: [{ ...RAW_CONTENT.characters[0], ...patch }, ...RAW_CONTENT.characters.slice(1)],
  });

  it('rejects an attribute budget that does not add up', () => {
    expect(() => parseContent(withCharacter({ attributes: { strength: 10, speed: 10, stamina: 10, powerShot: 10, health: 10 } }))).toThrow(
      /add up to 25/,
    );
  });

  it('rejects a character whose signature does not exist', () => {
    expect(() => parseContent(withCharacter({ signature: 'nope' }))).toThrow(/unknown signature "nope"/);
  });

  it('rejects duplicate ids', () => {
    expect(() => parseContent(withCharacter({ id: 'brick' }))).toThrow(/duplicate character id "brick"/);
  });

  it('rejects a configuration with every power-up disabled', () => {
    const none = { ...RAW_CONTENT, powerUps: RAW_CONTENT.powerUps.map((p) => ({ ...p, enabled: false })) };
    expect(() => parseContent(none)).toThrow(/at least one power-up/);
  });

  it('rejects a configuration with every curse disabled', () => {
    const none = { ...RAW_CONTENT, curses: RAW_CONTENT.curses.map((c) => ({ ...c, enabled: false })) };
    expect(() => parseContent(none)).toThrow(/at least one curse/);
  });

  it('accepts a power-up being turned off without any engine change', () => {
    const [first, ...rest] = RAW_CONTENT.powerUps;
    const content = parseContent({ ...RAW_CONTENT, powerUps: [{ ...first, enabled: false }, ...rest] });
    expect(content.powerUps.filter((p) => p.enabled)).toHaveLength(4);
  });
});
