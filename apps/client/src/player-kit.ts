import { Color3 } from '@babylonjs/core';
import type { CharacterLook } from './character-model';
import { PlayerPart } from './player-geometry';

const sole = Color3.FromHexString('#192030');
const tape = Color3.FromHexString('#fff3d4');

export function torso({ palette: { trim, skin, kit }, bulk }: CharacterLook): PlayerPart {
  const part = new PlayerPart();
  part.profile(trim, [[0.945, 0, 0], [0.994, 0.295 * bulk, 0.134],
    [1.113, 0.283 * bulk, 0.188], [1.17, 0.249 * bulk, 0.164]]);
  part.profile(kit.scale(0.65), [[1.092, 0.302 * bulk, 0.21], [1.124, 0.308 * bulk, 0.218], [1.127, 0.269 * bulk, 0.189]]);
  part.profile(skin.scale(0.85), [[1.71, 0.115 * bulk], [1.807, 0.108 * bulk], [1.951, 0.131 * bulk, 0.12, 0.026]]);
  part.profile(trim, [[1.703, 0.19, 0.178], [1.769, 0.172, 0.16], [1.789, 0.134, 0.13], [1.787, 0.105]]);
  return part;
}

export function arm({ crest, palette, keeper, bulk }: CharacterLook): [PlayerPart, PlayerPart] {
  const { trim, skin, accent, kit } = palette;
  const tank = crest === 'flat';
  const r = tank ? 0.148 : 0.105 * bulk;
  const sleeve = r + 0.05;
  const upper = new PlayerPart();
  upper.profile(skin, [[-0.418, 0], [-0.385, r * 0.73], [-0.298, r, r * 1.08, 0.012],
    [-0.191, r * 1.03], [-0.103, r * 0.89]]);
  upper.profile(kit, [[-0.214, r], [-0.198, sleeve * 0.9], [-0.029, sleeve, sleeve * 1.12],
    [0.073, sleeve * 0.93], [0.131, sleeve * 0.57], [0.148, 0]]);
  upper.profile(trim, [[-0.235, r], [-0.227, sleeve * 0.91], [-0.168, sleeve * 0.945]]);
  upper.profile(accent, [[-0.18, sleeve * 0.955], [-0.149, sleeve * 0.962, sleeve * 0.985]]);

  const lower = new PlayerPart();
  const wrist = r * 0.69;
  lower.profile(skin, [[-0.348, wrist], [-0.243, wrist * 1.09], [-0.109, r, r * 1.07],
    [-0.018, r * 0.83], [0.036, r * 0.66], [0.065, 0]]);
  const wrap = tank ? tape : keeper ? sole : accent;
  lower.profile(wrap, [[-0.332, wrist], [-0.325, wrist * 1.23], [-0.211, wrist * 1.32],
    [tank ? -0.112 : -0.206, tank ? r * 1.06 : wrist]]);
  lower.profile(tank ? tape.scale(0.7) : trim, [[-0.31, wrist * 1.25], [-0.289, wrist * 1.27]]);
  const hand = keeper ? tape : skin;
  const size = keeper ? 0.136 : r * 0.87;
  lower.oval(hand, [0, -0.392, 0.023], [size * 0.91, size * 1.22, size]);
  lower.oval(hand, [0, -0.371, size * 0.95], [size * 0.58, size * 0.68, size * 0.44], 0);
  if (keeper) lower.profile(kit, [[-0.365, 0.127], [-0.315, 0.119], [-0.269, 0.107]]);
  return [upper, lower];
}

export function leg({ palette, bulk, crest }: CharacterLook, side: number): [PlayerPart, PlayerPart, PlayerPart] {
  const { trim, skin, accent, kit } = palette;
  const thigh = new PlayerPart();
  const w = 0.158 * bulk;
  thigh.profile(skin, [[-0.562, 0], [-0.531, w * 0.5, 0.075], [-0.467, w * 0.64, 0.104], [-0.373, w * 0.77, 0.124],
    [-0.251, w * 0.9, 0.155], [-0.149, w * 0.81, 0.14]]);
  thigh.profile(trim, [[-0.274, w * 0.74, 0.117], [-0.274, w, 0.181], [-0.194, w * 1.03, 0.19],
    [-0.04, w * 1.06, 0.199], [0.053, w * 0.94, 0.18], [0.097, 0]]);
  thigh.profile(kit, [[-0.279, w * 1.02, 0.183], [-0.244, w * 1.022, 0.188]]);
  thigh.profile(accent, [[-0.26, 0.013, 0.048, 0, side * w], [-0.036, 0.021, 0.055, 0, side * w * 1.03],
    [0.06, 0.011, 0.042, 0, side * w * 0.9]], 8);

  const shin = new PlayerPart();
  const calf = 0.107 * Math.sqrt(bulk);
  shin.profile(skin, [[-0.108, 0.078], [-0.012, 0.081], [0.018, 0]]);
  shin.profile(trim, [[-0.484, 0.068], [-0.347, 0.072], [-0.179, calf, 0.119, -0.012],
    [-0.071, calf, 0.108], [-0.065, 0.081]]);
  shin.profile(accent, [[-0.171, calf * 1.04, 0.122, -0.011], [-0.099, calf * 1.04, 0.116, -0.004]]);
  if (crest === 'beanie') shin.oval(accent, [0, -0.251, 0.068], [0.089, 0.162, 0.05]);

  // A low toe box, raised heel, contrast outsole and laces.
  const boot = new PlayerPart();
  boot.profile(sole, [[-0.118, 0], [-0.117, 0.103, 0.21, 0.088], [-0.074, 0.119, 0.222, 0.088]]);
  boot.profile(accent, [[-0.08, 0.119, 0.221, 0.088], [-0.033, 0.117, 0.217, 0.088],
    [0, 0.11, 0.174, 0.054], [0.053, 0.084, 0.103], [0.053, 0.065]]);
  for (let i = 0; i < 2; i++) boot.oval(sole, [0, 0.024 - i * 0.017, 0.15 + i * 0.04], [0.073, 0.012, 0.022]);
  return [thigh, shin, boot];
}
