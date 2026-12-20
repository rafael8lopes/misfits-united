import { afterEach, expect, it, vi } from 'vitest';
import { readPreference, readSettings, savePreference } from './preferences';

afterEach(() => vi.unstubAllGlobals());

it('keeps plain text intact and only accepts objects for structured settings', () => {
  const saved = new Map<string, string>();
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  savePreference('nickname', '007');
  expect(readPreference('nickname')).toBe('007');
  expect(readSettings('missing')).toEqual({});
  for (const raw of ['{', 'null', '[]', '123', '"text"']) {
    savePreference('audio', raw);
    expect(readSettings('audio')).toEqual({});
  }
  savePreference('audio', '{"Music":0}');
  expect(readSettings('audio')).toEqual({ Music: 0 });
});

it('lets the game run when storage access is denied', () => {
  const denied = () => {
    throw new Error('Storage unavailable');
  };
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied });
  expect(readPreference('nickname')).toBeNull();
  expect(readSettings('keys')).toEqual({});
  expect(() => savePreference('shake', 'true')).not.toThrow();
});
