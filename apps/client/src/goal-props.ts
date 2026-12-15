import { Color3 } from './babylon';
import type { Crest } from './character-model';
import { PlayerPart } from './player-geometry';

const paint = Color3.FromHexString;
const cream = paint('#fff5d5');
const gold = paint('#ffbf19');
const scarlet = paint('#ee321c');
const ink = paint('#181525');
const steel = paint('#97b8c2');

/** One coloured mesh per prop. The origin is the centre of the player's fist. */
export function goalProp(crest: Crest): PlayerPart | undefined {
  const part = new PlayerPart();
  switch (crest) {
    case 'quiff': {
      // A pint with a glass handle and a head running over the rim.
      part.hoop(cream, [0.04, 0.015, 0.024], 0.105, 0.024);
      part.profile(paint('#d5680b'), [
        [-0.18, 0, 0, 0, 0.21],
        [-0.16, 0.13, 0.13, 0, 0.21],
        [0.17, 0.15, 0.15, 0, 0.21],
        [0.18, 0, 0, 0, 0.21],
      ]);
      part.profile(gold, [
        [-0.12, 0.138, 0.138, 0, 0.21],
        [0.15, 0.157, 0.157, 0, 0.21],
      ]);
      part.oval(cream, [0.21, 0.185, 0], [0.178, 0.072, 0.176]);
      part.oval(cream, [0.255, 0.225, 0], [0.101, 0.084, 0.092]);
      part.oval(cream, [0.148, 0.102, 0.146], [0.034, 0.107, 0.027]);
      part.oval(cream, [0.287, 0.024, 0.127], [0.018, 0.099, 0.012]);
      break;
    }
    case 'bouffant': {
      // A fanned hand of three cards, with a red diamond on the face card.
      for (const i of [-1, 0, 1]) {
        const z = 0.065 + 0.035 * i;
        const x = 0.133 * i;
        part.profile(ink, [
          [0, 0.103, 0.014, z],
          [0.35, 0.103, 0.014, z, x],
        ]);
        part.profile(cream, [
          [0.012, 0.09, 0.014, z + 0.009],
          [0.335, 0.09, 0.014, z + 0.009, x],
        ]);
        const suit = i === 0 ? ink : scarlet;
        part.profile(
          suit,
          [
            [0.158, 0, 0, z + 0.025, x * 0.47],
            [0.231, 0.051, 0.012, z + 0.025, x * 0.66],
            [0.304, 0, 0, z + 0.025, x * 0.86],
          ],
          6,
        );
      }
      break;
    }
    case 'ponytail':
      // Pepper's house hot sauce. The narrow neck meets her hand.
      part.profile(scarlet, [
        [-0.087, 0],
        [-0.075, 0.1],
        [0.215, 0.1],
        [0.285, 0.052],
        [0.36, 0.047],
        [0.37, 0],
      ]);
      part.profile(cream, [
        [0.012, 0.102],
        [0.18, 0.102],
      ]);
      part.oval(scarlet, [0, 0.094, 0.101], [0.043, 0.062, 0.013], -0.32);
      part.profile(gold, [
        [0.31, 0.063],
        [0.375, 0.063],
        [0.38, 0.01],
        [0.495, 0],
      ]);
      break;
    case 'bucket':
      // A slice balanced on the wing of Ash's aeroplane.
      part.profile(gold, [
        [-0.03, 0, 0, 0.07],
        [0.403, 0.205, 0.041, 0.07],
        [0.41, 0, 0, 0.07],
      ]);
      part.oval(paint('#c56017'), [0, 0.421, 0.071], [0.233, 0.05, 0.052]);
      for (const [x, y] of [
        [0, 0.17],
        [-0.077, 0.292],
        [0.074, 0.332],
      ] as const)
        part.oval(scarlet, [x, y, 0.074 + y * 0.087], [0.046, 0.047, 0.014]);
      break;
    case 'beanie':
      // Frosty's oversized spanner, ring at one end and a pair of steel jaws at the other.
      part.hoop(steel, [0, -0.196, 0.03], 0.07, 0.025);
      part.profile(steel, [
        [-0.14, 0.039, 0.025, 0.03],
        [0.375, 0.045, 0.025, 0.03],
        [0.438, 0.124, 0.031, 0.03],
        [0.481, 0.105, 0.031, 0.03],
      ]);
      for (const s of [-1, 1]) {
        part.profile(steel, [
          [0.432, 0.065, 0.029, 0.03, s * 0.073],
          [0.523, 0.039, 0.032, 0.03, s * 0.107],
          [0.606, 0.017, 0.019, 0.03, s * 0.086],
        ]);
      }
      part.oval(cream, [0.016, 0.23, 0.054], [0.009, 0.135, 0.01]);
      break;
    default:
      return undefined;
  }
  return part;
}
