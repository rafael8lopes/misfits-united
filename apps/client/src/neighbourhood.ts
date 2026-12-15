import { Color3, Matrix, MeshBuilder, Quaternion, type Scene, type StandardMaterial, Vector3 } from './babylon';
import type { ArenaConfig } from '@spf/sim';
import { concourseBounds } from './concourse';
import type { Materials } from './materials';

export type FixturePaint = Color3 | StandardMaterial;

type Box = (
  material: FixturePaint,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
) => void;

export function buildNeighbourhood(arena: ArenaConfig, scene: Scene, materials: Materials, box: Box): void {
  const { outerX, outerZ } = concourseBounds(arena);
  const paint = (name: string, hex: string) => materials.flat(name, Color3.FromHexString(hex));
  const grass = paint('park-grass', '#10202b');
  const shadow = paint('tree-shade', '#131f2f');
  const bark = Color3.FromHexString('#765340');
  const leaves = ['#1a3940', '#1b3039', '#263548'].map((hex, i) => paint('foliage-' + i, hex));
  const asphalt = Color3.FromHexString('#27323a');
  const curb = Color3.FromHexString('#52535b');
  const iron = Color3.FromHexString('#344454');
  const glass = Color3.FromHexString('#142632');
  const ivory = Color3.FromHexString('#b59165');
  const clay = Color3.FromHexString('#6c322e');
  const ochre = Color3.FromHexString('#b16a29');
  const blue = Color3.FromHexString('#396a9c');
  const bulb = materials.glow('pub-windows', Color3.FromHexString('#ffbc4c'));
  const colors = [clay, ivory, blue, ochre, iron];
  const shadows: number[] = [];
  const crowns = leaves.map(() => [] as number[]);
  const ground = MeshBuilder.CreateGround('parkland', { width: 900, height: 900 }, scene);
  ground.position.y = -0.13;
  ground.material = grass;
  ground.isPickable = false;

  // Each edge uses metres along the fence and metres out from the concourse.
  for (const lateral of [true, false]) {
    const extent = lateral ? outerZ : outerX;
    const edge = lateral ? outerX : outerZ;
    for (const side of [-1, 1]) {
      const position = (along: number, out: number, y: number) => {
        const radius = side * (edge + out);
        return lateral ? new Vector3(radius, y, along) : new Vector3(along, y, radius);
      };
      function block(
        mat: FixturePaint,
        along: number,
        out: number,
        y: number,
        length: number,
        depth: number,
        height: number,
      ) {
        const p = position(along, out, y);
        box(mat, p.x, p.y, p.z, lateral ? depth : length, height, lateral ? length : depth);
      }
      function tree(along: number, out: number, size: number, index: number) {
        const scale = new Vector3(size, size * 1.12, size);
        const crown = Matrix.Compose(
          scale,
          Quaternion.RotationYawPitchRoll(index, 0.2, 0),
          position(along, out, size * 0.9),
        );
        crowns[index % leaves.length]!.push(...crown.asArray());
        block(bark, along, out, size * 0.32, 0.38, 0.38, size * 0.72);
        const shade = Matrix.Compose(
          new Vector3(size * 0.94, 0.018, size * 0.82),
          Quaternion.Identity(),
          position(along, out, -0.12),
        );
        shadows.push(...shade.asArray());
      }

      // Side roads continue through the junctions. End roads stop at the kerb.
      const roadLength = lateral ? 2 * (extent + 100) : 2 * (extent + 14);
      block(asphalt, 0, 18, -0.115, roadLength, 8, 0.08);
      block(curb, 0, 12.9, -0.08, (extent + 14) * 2, 2.2, 0.1);
      block(curb, 0, 23.3, -0.08, (extent + (lateral ? 100 : 14)) * 2, 2.6, 0.1);
      block(curb, 0, 6, -0.08, 4, 12, 0.12);
      for (let i = -4; i <= 4; i++) block(ivory, i * 0.46, 18, -0.064, 0.24, 7.1, 0.015);
      for (let d = 5; d < extent + 13; d += 5) {
        for (const sign of [-1, 1]) block(ivory, sign * d, 18, -0.065, 2.4, 0.13, 0.015);
      }

      for (const sign of [-1, 1]) {
        const middle = (sign * (extent + 2)) / 2;
        block(curb, middle, -0.2, 0.22, extent - 2, 0.38, 0.48);
        block(iron, middle, -0.2, 1.52, extent - 2, 0.12, 0.12);
        for (let d = 2; d < extent; d += 0.52) block(iron, sign * d, -0.2, 0.97, 0.065, 0.07, 1.12);
        block(iron, sign * 2, -0.2, 1.52, 0.3, 0.38, 3.1);
        for (let d = 5; d < extent + 9; d += 12) {
          block(iron, sign * d, 13.55, 2.28, 0.12, 0.12, 4.7);
          block(iron, sign * d, 14.1, 4.6, 0.25, 1.24, 0.14);
          block(ivory, sign * d, 14.45, 4.49, 0.24, 0.55, 0.1);
        }
        for (let d = 9; d < extent + 11; d += 7) {
          tree(sign * d, 2.9, 3.7 + (d % 3) * 0.58, d);
          block(shadow.diffuseColor, sign * d, 1.12, 0.39, 5.8, 1.05, 1);
        }
        // Wrecks stacked three high along the yard, with crooked roofs and exposed hubs.
        for (let stack = 0; stack < 4; stack++) {
          const along = sign * (6 + stack * 4.9);
          for (let row = 0; row < 3 + (stack % 2); row++) {
            const offset = along + Math.sin(row + stack) * 0.39;
            const y = row * 1.45 + 0.53;
            const paint = colors[(row * 2 + stack) % colors.length]!;
            block(paint, offset, 5, y, 4.14, 1.9, 0.7);
            block(glass, offset + 0.13, 5, y + 0.59, 2.38, 1.73, 0.54);
            block(paint, offset + 0.1, 5, y + 0.88, 2.49, 1.78, 0.11);
            block(paint, offset, 5, y + 0.59, 0.15, 1.8, 0.54);
            for (const axle of [-1, 1]) {
              block(iron, offset + axle * 1.29, 4.1, y - 0.16, 0.7, 0.31, 0.64);
              block(curb, offset + axle * 1.29, 3.92, y - 0.16, 0.34, 0.07, 0.32);
            }
          }
        }
        // Parked cars face the perimeter. A through lane runs behind them.
        const bays = Math.floor((extent - 7) / 3);
        block(asphalt, sign * (4 + bays * 1.5), 8.4, -0.1, bays * 3, 6.8, 0.08);
        for (let i = 0; i <= bays; i++) {
          const along = sign * (4 + 3 * i);
          block(ivory, along, 7.8, -0.05, 0.09, 5, 0.012);
          if (i === bays || i % 4 === 1) continue;
          const car = along + sign * 1.5;
          const body = colors[(i * 3 + sign + 2) % colors.length]!;
          block(body, car, 7.8, 0.57, 1.85, 4.1, 0.68);
          block(glass, car, 7.94, 1.15, 1.65, 2.48, 0.6);
          block(body, car, 7.94, 1.49, 1.68, 2.26, 0.11);
          for (const wheel of [-1, 1]) {
            block(ivory, car + wheel * 0.56, 5.73, 0.65, 0.42, 0.07, 0.19);
            for (const axle of [-1, 1]) block(iron, car + wheel * 0.86, 7.8 + axle * 1.32, 0.3, 0.23, 0.64, 0.6);
          }
        }
      }
      // Gate header and ticket window.
      block(blue, 0, -0.2, 3.05, 4.4, 0.55, 0.5);
      block(ivory, 4, 1.5, 1.24, 2.5, 2.45, 2.65);
      block(glass, 4, 1.5, 1.62, 2.55, 2.5, 1.05);
      block(blue, 4, 1.5, 2.68, 2.96, 2.88, 0.24);

      if (lateral) {
        // Team coach in a dedicated pull-in across the street.
        block(asphalt, 0, 26.5, -0.095, 14, 4, 0.08);
        block(blue, 0, 26.5, 1.53, 11, 2.7, 2.6);
        block(glass, 0, 26.5, 2.13, 11.05, 2.75, 1.12);
        block(ivory, 0, 26.5, 2.94, 11.15, 2.8, 0.24);
        for (let i = -4; i <= 4; i++) block(iron, i, 26.5, 2.13, 0.08, 2.8, 1.14);
        for (const axle of [-4, 3, 4]) block(iron, axle, 26.5, 0.4, 0.86, 2.84, 0.9);
      }
      if (!lateral) {
        // Service van beside the away entrance.
        block(asphalt, -8, 26.4, -0.095, 8, 3.6, 0.08);
        block(ivory, -8.7, 26.4, 1.35, 3.8, 2.1, 2.2);
        block(ochre, -6.1, 26.4, 0.76, 1.45, 2.08, 1.02);
        block(glass, -6.3, 26.4, 1.61, 1.05, 2.04, 0.75);
        for (const axle of [-9.6, -6.4]) block(iron, axle, 26.4, 0.31, 0.74, 2.2, 0.72);
      }
      for (let i = -5; i <= 5; i++) {
        const along = i * 12;
        if (!lateral && Math.abs(along) > extent + 6) continue;
        const floors = 2 + (Math.abs(i + side) % 3);
        const height = floors * 3;
        const facade = [curb, ivory, ochre][Math.abs(i + side) % 3]!;
        block(facade, along, 36, height / 2 - 0.1, 10, 10, height);
        block(clay, along, 36, height, 10.5, 10.5, 0.45);
        block(iron, along + 2, 36, height + 0.55, 2, 2, 0.75);
        for (let floor = 0; floor < floors; floor++) {
          for (const offset of [-3, 0, 3]) {
            block((floor + i + offset) % 3 ? glass : bulb, along + offset, 31, floor * 3 + 1.46, 1.75, 0.12, 1.62);
            block(glass, along, 36 + offset, floor * 3 + 1.46, 10.1, 1.7, 1.62);
          }
        }
        if (i % 3 === 0) {
          for (let stripe = -4; stripe <= 4; stripe++) {
            block(stripe % 2 ? clay : ivory, along + stripe, 30.34, 2.58, 1, 1.46, 0.15);
          }
        }
        tree(along + 5, 29, 4.4, i + 6);
        tree(along, 46, 7.5, i + 7);
        block(facade, along, 56, height * 0.68, 11, 12, height * 1.4);
      }
    }
  }

  const shadeMesh = MeshBuilder.CreateDisc('tree-shadows', { radius: 0.5, tessellation: 12 }, scene);
  shadeMesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2));
  shadeMesh.material = shadow;
  shadeMesh.isPickable = false;
  shadeMesh.thinInstanceSetBuffer('matrix', new Float32Array(shadows), 16, true);
  shadeMesh.freezeWorldMatrix();
  crowns.forEach((instances, i) => {
    const mesh = MeshBuilder.CreateIcoSphere('tree-canopy-' + i, { radius: 0.5, subdivisions: 2, flat: true }, scene);
    mesh.material = leaves[i]!;
    mesh.isPickable = false;
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(instances), 16, true);
    mesh.freezeWorldMatrix();
  });
}
