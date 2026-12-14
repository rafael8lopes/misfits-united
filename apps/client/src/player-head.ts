import { Color3 } from '@babylonjs/core';
import type { CharacterLook } from './character-model';
import { PlayerPart } from './player-geometry';

const ink = Color3.FromHexString('#221924');
const ivory = Color3.FromHexString('#fff3db');
const sides = [-1, 1] as const;

/** Separate from the hair and head so a goal can change the expression for a few seconds. */
export function playerFace({ crest, keeper }: CharacterLook, expression: 'normal' | 'happy' | 'upset'): PlayerPart {
  const part = new PlayerPart();
  for (const s of sides) {
    // Dark rims, warm whites, pupils and a highlight keep the gaze clear in shadow.
    const brow = expression === 'upset' ? -0.32 : expression === 'happy' ? 0.06 : keeper ? 0.14 : 0.32;
    part.oval(ink, [s * 0.085, -0.01, 0.192], [0.062, 0.044, 0.03], s * 0.2);
    part.oval(ivory, [s * 0.085, -0.014, 0.198], [0.055, 0.035, 0.029], s * 0.2);
    part.oval(ink, [s * 0.073, -0.011, 0.222], [0.026, 0.033, 0.011]);
    part.oval(ivory, [s * 0.073 - 0.007, 0.001, 0.232], [0.009, 0.009, 0.004]);
    part.oval(ink, [s * 0.088, expression === 'normal' ? 0.035 : 0.05, 0.204], [0.077, crest === 'flat' ? 0.024 : 0.017, 0.024], s * brow);
  }
  if (expression === 'happy') {
    part.profile(ink, [[-0.189, 0, 0, 0.198], [-0.173, 0.056, 0.015, 0.202],
      [-0.118, 0.098, 0.014, 0.204], [-0.109, 0, 0, 0.206]]);
    part.profile(ivory, [[-0.148, 0, 0, 0.217], [-0.142, 0.055, 0.005, 0.217],
      [-0.119, 0.081, 0.006, 0.216], [-0.118, 0, 0, 0.216]]);
  } else if (expression === 'upset') {
    for (const s of sides) part.oval(ink, [s * 0.034, -0.136, 0.204], [0.05, 0.014, 0.009], -s * 0.44);
  } else {
    part.oval(ink, [0, -0.136, 0.204], [0.067, 0.009, 0.009], crest === 'halo' ? 0.14 : 0);
    if (crest === 'bolt') {
      part.oval(ink, [0, -0.137, 0.205], [0.083, 0.027, 0.012], 0.15);
      part.oval(ivory, [0, -0.133, 0.211], [0.071, 0.016, 0.009], 0.15);
    }
  }
  return part;
}

/** Local origin is at eye level. The player faces forward along +Z. */
export function playerHead({ crest, palette, keeper }: CharacterLook): PlayerPart {
  const part = new PlayerPart();
  const { skin, accent } = palette;
  const tank = crest === 'flat';
  const jaw = tank ? 0.192 : 0.145;
  part.profile(skin, [
    [-0.217, 0, 0, 0.08], [-0.206, jaw * 0.57, 0.103, 0.081], [-0.157, jaw, 0.151, 0.049],
    [-0.054, 0.204, 0.195, 0.021], [0.065, 0.213, 0.211], [0.154, 0.184, 0.184],
    [0.21, 0.124], [0.238, 0],
  ], 16);
  for (const s of sides) {
    part.oval(skin, [s * 0.205, -0.035, 0], [0.047, 0.07, 0.048], -s * 0.26);
    part.oval(skin.scale(0.65), [s * 0.222, -0.033, 0.032], [0.019, 0.038, 0.016]);
  }
  part.profile(skin, [[-0.096, 0, 0, 0.202], [-0.081, 0.034, 0.031, 0.218],
    [-0.064, 0.029, 0.039, 0.219], [-0.013, 0, 0, 0.209]], 8);

  const shade = accent.scale(0.62);
  const light = Color3.Lerp(accent, ivory, 0.28);
  switch (crest) {
    case 'bolt':
      part.oval(ink, [0, 0.07, -0.046], [0.225, 0.174, 0.212]);
      part.oval(accent, [0, 0.166, -0.008], [0.245, 0.134, 0.245]);
      part.lock(shade, [0.06, 0.12, -0.04], [-0.34, 0.125, -0.316], 0.122);
      part.lock(accent, [0.104, 0.126, 0.02], [-0.26, 0.33, -0.403], 0.142, 0.031);
      part.lock(accent, [0.125, 0.147, 0.04], [-0.197, 0.437, -0.143], 0.126);
      part.lock(light, [0.143, 0.145, 0.093], [-0.309, 0.259, 0.133], 0.103, 0.045);
      part.lock(accent, [0.092, 0.174, 0.143], [-0.211, 0.033, 0.265], 0.086, 0.035);
      break;
    case 'flat':
      part.profile(ink, [[0.065, 0.21, 0.211], [0.117, 0.237, 0.233], [0.165, 0.212]]);
      part.profile(accent, [[0.117, 0.24, 0.236], [0.269, 0.274, 0.254], [0.298, 0.25, 0.235], [0.299, 0]], 12);
      part.oval(ivory, [0, -0.061, 0.247], [0.053, 0.015, 0.008]);
      break;
    case 'spikes':
      part.oval(shade, [0, 0.064, -0.091], [0.239, 0.211, 0.209]);
      part.oval(accent, [0, 0.174, 0], [0.238, 0.132, 0.228]);
      for (const s of sides) {
        part.lock(shade, [0, 0.119, -0.075], [s * 0.173, -0.212, -0.412], 0.128);
        part.lock(accent, [0, 0.134, 0], [s * 0.35, -0.019, -0.34], 0.121);
        part.lock(accent, [0, 0.17, 0.034], [s * 0.287, 0.241, -0.335], 0.115);
        part.lock(accent, [0, 0.156, 0.137], [s * 0.293, -0.03, 0.159], 0.079, 0.043);
        part.oval(ivory, [s * 0.227, -0.124, 0.019], [0.023, 0.046, 0.023]);
      }
      part.lock(accent, [0, 0.164, 0.127], [0, 0.078, -0.554], 0.153, 0.085);
      part.lock(light, [0, 0.18, 0.14], [0.096, 0.408, -0.238], 0.098, 0.042);
      break;
    case 'halo':
      part.profile(shade, [[-0.177, 0, 0, -0.12], [-0.153, 0.257, 0.171, -0.102],
        [0.051, 0.265, 0.198, -0.084], [0.207, 0.206, 0.172, -0.044], [0.267, 0]]);
      part.oval(accent, [0, 0.166, 0], [0.244, 0.128, 0.227]);
      for (const s of sides) {
        part.lock(accent, [s * 0.154, 0.201, 0], [s * 0.356, -0.138, -0.064], 0.106);
        part.lock(accent, [s * 0.169, 0.156, 0.056], [s * 0.291, -0.181, 0.129], 0.086);
      }
      part.lock(accent, [0.129, 0.175, 0.096], [-0.209, -0.043, 0.213], 0.094, 0.038);
      break;
    case 'beanie': {
      const blond = Color3.FromHexString('#ffda89');
      for (const s of sides) {
        part.lock(blond, [s * 0.084, 0.159, 0.123], [s * 0.267, -0.066, 0.087], 0.064, 0.04);
        for (let i = 0; i < 5; i++) {
          const x = s * (0.157 + 0.017 * i);
          part.oval(i % 2 ? blond.scale(0.87) : blond, [x, -0.077 * i, -0.156 - i * 0.022],
            [0.078 - 0.006 * i, 0.078, 0.067], s * (i % 2 ? -0.6 : 0.6));
        }
        part.lock(blond, [s * 0.227, -0.325, -0.24], [s * 0.269, -0.479, -0.243], 0.05);
      }
      part.oval(accent, [0, 0.133, -0.018], [0.25, 0.212, 0.253]);
      part.profile(shade, [[0.065, 0.274], [0.184, 0.274], [0.187, 0.229]]);
      part.profile(light, [[0.08, 0.276], [0.159, 0.276]]);
      part.oval(ivory, [0, 0.358, -0.085], [0.106, 0.106, 0.106]);
      break;
    }
    case 'none':
      part.oval(ink, [0, 0.135, -0.018], [0.223, 0.155, 0.224]);
      part.profile(keeper ? palette.kit : accent, [[0.056, 0.243], [0.119, 0.249], [0.119, 0.204]]);
      break;
  }
  return part;
}
