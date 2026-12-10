import { expect, it } from 'vitest';
import { TEAM_TRIM } from './team-trim';

function luminance(hex: string): number {
  const linear = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

it('keeps home trim dark and away trim light in greyscale', () => {
  const [home, away] = TEAM_TRIM.map(luminance);
  expect((away! + 0.05) / (home! + 0.05)).toBeGreaterThanOrEqual(7);
});
