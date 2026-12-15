import { Color3 } from './babylon';
import type { CharacterLook } from './character-model';
import { PlayerPart } from './player-geometry';

const hex = Color3.FromHexString;
const ink = hex('#18121e');
const ivory = hex('#fff3db');
const gold = hex('#ffc129');
const silver = hex('#fff0cb');
const ice = hex('#b8e4ed');
const red = hex('#ef3324');
const sides = [-1, 1] as const;

/** Local origin is at eye level. All accessories share the head mesh and follow the neck joint. */
export function playerHead({ crest, palette, keeper }: CharacterLook): PlayerPart {
  const part = new PlayerPart();
  const { skin, accent } = palette;
  const jaw = crest === 'bouffant' || keeper ? 0.196 : crest === 'bucket' ? 0.125 : 0.156;
  part.profile(
    skin,
    [
      [-0.217, 0, 0, 0.08],
      [-0.206, jaw * 0.57, 0.103, 0.081],
      [-0.157, jaw, 0.151, 0.049],
      [-0.054, 0.211, 0.195, 0.021],
      [0.065, 0.219, 0.211],
      [0.154, 0.19, 0.184],
      [0.21, 0.124],
      [0.238, 0],
    ],
    16,
  );
  for (const s of sides) {
    part.oval(skin, [s * 0.205, -0.035, 0], [0.047, 0.07, 0.048], -s * 0.26);
    part.oval(skin.scale(0.65), [s * 0.222, -0.033, 0.032], [0.019, 0.038, 0.016]);
    if (crest === 'bouffant' || crest === 'ponytail' || crest === 'bucket') {
      const r = crest === 'bouffant' ? 0.074 : 0.044;
      part.hoop(gold, [s * 0.235, -0.07 - r, 0.057], r, 0.012);
    }
  }
  const weathered = crest === 'beanie' || crest === 'quiff';
  part.oval(
    weathered ? hex('#db5433') : skin.scale(0.9),
    [0, -0.066, 0.22],
    weathered ? [0.055, 0.046, 0.066] : [0.033, 0.029, 0.041],
  );
  switch (crest) {
    case 'quiff':
      part.oval(hex('#ad9680'), [0, 0.104, -0.07], [0.265, 0.204, 0.212]);
      for (const s of sides) {
        part.lock(silver, [s * 0.158, 0.17, 0.086], [s * 0.269, -0.122, -0.206], 0.09);
        part.oval(silver, [s * 0.201, -0.047, 0.089], [0.05, 0.112, 0.053], -0.32 * s);
        part.oval(silver, [s * 0.081, -0.1, 0.234], [0.099, 0.039, 0.037], -s * 0.29);
        part.oval(silver, [s * 0.149, -0.145, 0.187], [0.04, 0.082, 0.046], s * 0.34);
      }
      part.oval(silver, [0, 0.2, 0], [0.255, 0.119, 0.23]);
      part.oval(silver, [0.06, 0.244, 0.08], [0.17, 0.155, 0.182], -0.69);
      part.lock(ivory, [0.082, 0.22, 0.11], [-0.205, 0.374, -0.183], 0.123, 0.042);
      break;
    case 'bouffant':
      part.oval(ink, [0, 0.195, -0.083], [0.32, 0.317, 0.291]);
      part.oval(ink, [0, 0.334, -0.056], [0.246, 0.214, 0.215]);
      for (const s of sides) {
        for (let i = 0; i < 4; i++)
          part.oval(
            i % 2 ? ink : hex('#311c25'),
            [s * (0.22 + 0.042 * Math.sin(i)), -0.128 + i * 0.147, -0.131],
            [0.122, 0.145, 0.15],
            s * 0.29,
          );
        part.oval(ink, [s * 0.157, 0.155, 0.117], [0.142, 0.1, 0.093], s * 0.76);
      }
      part.profile(accent, [
        [0.156, 0.3, 0.28, -0.05],
        [0.241, 0.316, 0.291, -0.05],
        [0.25, 0.285, 0.28, -0.05],
      ]);
      part.oval(accent, [0.106, 0.198, 0.208], [0.154, 0.059, 0.055], 0.31);
      part.oval(ink, [-0.04, 0.102, 0.164], [0.135, 0.065, 0.067], 0.38);
      part.oval(ink, [0.124, -0.086, 0.199], [0.012, 0.012, 0.012]);
      break;
    case 'ponytail': {
      const flame = hex('#ff5c12');
      part.oval(hex('#ab2114'), [0, 0.11, -0.089], [0.239, 0.211, 0.209]);
      part.oval(flame, [0, 0.171, 0], [0.242, 0.123, 0.23]);
      for (const s of sides) {
        part.lock(red, [s * 0.14, 0.16, 0.09], [s * 0.235, -0.15, 0.095], 0.054, 0.02);
        for (let i = 0; i < 3; i++)
          part.oval(hex('#b44b25'), [s * (0.061 + i * 0.031), -0.064 + (i % 2) * 0.02, 0.216 - i * 0.015], [0.009, 0.008, 0.01]);
        part.lock(flame, [0, 0.283, -0.178], [s * 0.207, 0.132, -0.49], 0.105, 0.056);
      }
      part.oval(red, [0, 0.316, -0.275], [0.172, 0.18, 0.196]);
      part.lock(flame, [0, 0.196, -0.174], [0.158, 0.483, -0.397], 0.109);
      part.lock(flame, [0, 0.33, -0.287], [0.046, -0.06, -0.55], 0.13, 0.062);
      part.profile(red, [
        [0.084, 0.238, 0.234],
        [0.154, 0.251, 0.24],
        [0.167, 0.205],
      ]);
      for (let i = -2; i <= 2; i++) part.oval(ivory, [i * 0.081, 0.122, 0.239 - 0.016 * i * i], [0.012, 0.018, 0.012], 0.46);
      break;
    }
    case 'bucket': {
      const purple = hex('#913cd7');
      part.oval(ink, [0, 0.022, -0.116], [0.233, 0.217, 0.171]);
      for (const s of sides)
        for (let i = 0; i < 3; i++)
          part.oval(ink, [s * (0.17 + 0.025 * i), 0.065 - 0.05 * i, 0.13 - 0.117 * i], [0.064, 0.082, 0.073]);
      part.oval(ink, [0, -0.196, 0.177], [0.068, 0.048, 0.048]);
      part.profile(
        purple,
        [
          [0.09, 0.23],
          [0.26, 0.227],
          [0.283, 0.21],
          [0.292, 0],
        ],
        16,
      );
      part.profile(
        ink,
        [
          [0.063, 0.329],
          [0.081, 0.333],
          [0.099, 0.235],
        ],
        18,
      );
      part.profile(
        purple,
        [
          [0.08, 0.334],
          [0.154, 0.241],
          [0.16, 0.22],
        ],
        18,
      );
      part.profile(accent, [
        [0.151, 0.238],
        [0.178, 0.237],
      ]);
      part.oval(gold, [0, 0.211, 0.222], [0.033, 0.034, 0.009]);
      break;
    }
    case 'beanie':
      part.oval(ice, [0, -0.158, 0.07], [0.237, 0.154, 0.181]);
      for (let i = -2; i <= 2; i++) {
        part.lock(i % 2 ? ice : ivory, [0.064 * i, -0.133, 0.158], [0.097 * i, -0.39 + 0.031 * i * i, 0.188 - 0.018 * i * i], 0.083);
      }
      part.oval(hex('#2567b0'), [0, 0.147, -0.026], [0.257, 0.21, 0.25]);
      part.profile(accent, [
        [0.061, 0.267],
        [0.175, 0.28],
        [0.18, 0.225],
      ]);
      part.profile(ink, [
        [0.098, 0.275],
        [0.143, 0.28],
      ]);
      for (const s of sides) {
        part.oval(ivory, [s * 0.093, -0.095, 0.257], [0.108, 0.039, 0.045], -0.28 * s);
        part.oval(gold, [s * 0.11, 0.149, 0.246], [0.11, 0.11, 0.053]);
        part.oval(ink, [s * 0.11, 0.149, 0.26], [0.092, 0.093, 0.051]);
        part.oval(ice, [s * 0.11 - 0.027, 0.171, 0.306], [0.022, 0.051, 0.012], -0.6);
      }
      part.oval(hex('#703818'), [-0.176, -0.137, 0.35], [0.156, 0.032, 0.042], 0.07);
      part.oval(hex('#ff4c11'), [-0.316, -0.126, 0.353], [0.024, 0.033, 0.038]);
      break;
    case 'none':
      if (keeper) {
        part.oval(ink, [0, -0.159, 0.064], [0.201, 0.095, 0.154]);
        for (const s of sides) part.oval(ink, [s * 0.139, -0.132, 0.131], [0.059, 0.113, 0.057], -0.6 * s);
        part.oval(ink, [0.227, -0.044, 0.009], [0.042, 0.059, 0.05]);
        part.oval(ink, [0, -0.099, 0.221], [0.095, 0.027, 0.014]);
      }
      break;
  }
  return part;
}

/** Separate expressions allow a reaction without rebuilding the hair and accessories. */
export function playerFace({ crest, keeper }: CharacterLook, expression: 'normal' | 'happy' | 'upset'): PlayerPart {
  const part = new PlayerPart();
  const sleepy = crest === 'bucket' && expression === 'normal';
  const glasses = keeper || crest === 'quiff';
  for (const s of sides) {
    const brow = expression === 'upset' ? -0.38 : expression === 'happy' ? 0 : sleepy ? -0.16 : 0.34;
    if (glasses) {
      part.oval(keeper ? ink : gold, [s * 0.093, -0.005, 0.211], [0.095, 0.076, 0.048]);
      part.oval(keeper ? hex('#21313c') : hex('#953812'), [s * 0.093, -0.005, 0.224], [0.084, 0.064, 0.043]);
      part.oval(ivory, [s * 0.093 - 0.021, 0.011, 0.264], [0.011, 0.047, 0.006], -0.64);
      part.oval(ink, [0, 0.008, 0.244], [0.022, 0.012, 0.009]);
    } else if (expression === 'happy' && (crest === 'bucket' || (crest === 'bouffant' && s === 1))) {
      for (const edge of sides) {
        part.oval(ink, [s * 0.085 + 0.028 * edge, -0.006, 0.216], [0.038, 0.013, 0.013], -edge * 0.42);
      }
    } else {
      const h = sleepy ? 0.024 : 0.042;
      part.oval(ink, [s * 0.085, -0.009, 0.197], [0.071, h + 0.008, 0.03], s * brow * 0.5);
      part.oval(sleepy ? hex('#ffaba2') : ivory, [s * 0.085, -0.012, 0.202], [0.062, h, 0.031], s * brow * 0.5);
      part.oval(ink, [s * 0.072, -0.011, 0.228], [0.028, h * 0.82, 0.013]);
      part.oval(ivory, [s * 0.072 - 0.007, -0.001, 0.241], [0.008, 0.008, 0.004]);
    }
    part.oval(
      crest === 'beanie' ? ice : ink,
      [s * 0.091, glasses ? 0.069 : sleepy ? 0.015 : 0.039, 0.21],
      [0.082, 0.02, 0.026],
      s * brow,
    );
  }
  const lip = crest === 'bouffant' ? red : ink;
  const z = crest === 'beanie' ? 0.262 : keeper ? 0.23 : 0.215;
  if (expression === 'happy') {
    // Broad at the corners, tapering to the chin. Leave a dark gap below the teeth.
    part.profile(lip, [
      [-0.205, 0, 0, z],
      [-0.181, 0.066, 0.024, z],
      [-0.111, 0.115, 0.023, z],
      [-0.105, 0, 0, z],
    ]);
    part.oval(ink, [0, -0.153, z + 0.014], [0.081, 0.038, 0.016]);
    part.oval(red, [0, -0.177, z + 0.027], [0.045, 0.013, 0.008]);
    for (const s of sides) {
      part.oval(ivory, [s * 0.039, -0.127, z + 0.022], [0.055, 0.015, 0.014], s * 0.14);
    }
  } else if (expression === 'normal' && crest === 'bouffant') {
    part.oval(lip, [0, -0.15, z], [0.097, 0.05, 0.024], 0.14);
    part.oval(ivory, [0, -0.137, z + 0.019], [0.081, 0.024, 0.011], 0.14);
  } else if (expression === 'upset') {
    for (const s of sides) part.oval(lip, [s * 0.034, -0.14, z], [0.05, 0.014, 0.015], -s * 0.44);
  } else {
    part.oval(lip, [0, -0.14, z], [0.078, 0.015, 0.013], sleepy ? 0.19 : 0);
    if (crest === 'ponytail' || crest === 'beanie') part.oval(ivory, [0, -0.137, z + 0.011], [0.059, 0.009, 0.009]);
  }
  return part;
}
