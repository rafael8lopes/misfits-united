import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Vector3,
  type Scene,
  type StandardMaterial,
} from './babylon';
import type { StadiumDef } from '@spf/content';
import { Materials } from './materials';
import { sponsors } from './sponsors';

type Shape = 'box' | 'round' | 'tube';
type Point = [number, number, number];
type Role = 'coach' | 'reserve' | 'photographer' | 'attendant';

export function buildPitchside({ arena }: StadiumDef, scene: Scene, materials: Materials): void {
  const { halfWidth: w, halfLength: l, goalHalfWidth: goal } = arena;
  const flat = (name: string, color: string) => materials.flat(name, Color3.FromHexString(color));
  const navy = flat('technical-area-navy', '#23334c');
  const charcoal = flat('press-equipment', '#292a35');
  const metal = flat('dugout-aluminium', '#bccad5');
  const white = flat('kit-white', '#f4f1dc');
  const homeBibs = flat('home-bibs', '#22d36b');
  const awayBibs = flat('away-bibs', '#ff4545');
  const lime = flat('ball-crew', '#b9df35');
  const plum = flat('media-vest', '#a35498');
  const skins = ['#d99c74', '#945e43', '#edbf96'].map((c, i) => flat('technical-area-skin-' + i, c));
  const glazing = flat('dugout-glass', '#99d6ed');
  glazing.alpha = 0.26;

  const batches = new Map<Mesh, number[]>();
  const templates = new Map<string, Mesh>();
  function place(shape: Shape, mat: StandardMaterial, position: Vector3, scale: Vector3, rotation: Quaternion): void {
    const key = mat.name + '-' + shape;
    let mesh = templates.get(key);
    if (!mesh) {
      if (shape === 'round') mesh = MeshBuilder.CreateIcoSphere(key, { radius: 0.5, subdivisions: 2, flat: true }, scene);
      else if (shape === 'tube')
        mesh = MeshBuilder.CreateCylinder(key, { diameter: 1, height: 1, tessellation: 8 }, scene);
      else mesh = MeshBuilder.CreateBox(key, {}, scene);
      mesh.material = mat;
      mesh.isPickable = false;
      templates.set(key, mesh);
      batches.set(mesh, []);
    }
    batches.get(mesh)!.push(...Matrix.Compose(scale, rotation, position).asArray());
  }

  // Local +Z faces the pitch. The same poses can face either goal or touchline.
  function station(x: number, z: number, yaw: number) {
    const rot = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
    function world([u, y, v]: Point): Vector3 {
      return new Vector3(x + u * Math.cos(yaw) + v * Math.sin(yaw), y, z - u * Math.sin(yaw) + v * Math.cos(yaw));
    }
    return {
      piece(shape: Shape, mat: StandardMaterial, p: Point, size: Point) {
        place(shape, mat, world(p), new Vector3(...size), rot);
      },
      rod(mat: StandardMaterial, a: Point, b: Point, diameter: number) {
        const start = world(a),
          end = world(b);
        const axis = end.subtract(start);
        const rotation = Quaternion.Identity();
        Quaternion.FromUnitVectorsToRef(Vector3.Up(), axis.normalizeToNew(), rotation);
        place('tube', mat, Vector3.Center(start, end), new Vector3(diameter, axis.length(), diameter), rotation);
      },
    };
  }

  function person(x: number, z: number, yaw: number, role: Role, kit: StandardMaterial, skin: StandardMaterial): void {
    const { piece, rod } = station(x, z, yaw);
    const seated = role === 'reserve' || role === 'photographer';
    const hip = seated ? 0.56 : 0.89;
    for (const side of [-1, 1]) {
      const u = side * 0.15;
      const knee: Point = [u, seated ? 0.48 : 0.47, seated ? 0.38 : 0.04];
      const foot: Point = [u, 0.11, seated ? 0.38 : 0.07];
      rod(navy, [u, hip, 0], knee, 0.19);
      rod(role === 'reserve' ? kit : navy, knee, foot, 0.14);
      piece('round', charcoal, [u, 0.08, foot[2] + 0.06], [0.19, 0.14, 0.32]);
    }
    piece('round', kit, [0, hip + 0.28, 0], [0.53, 0.67, 0.37]);
    piece('round', skin, [0, hip + 0.87, 0.02], [0.34, 0.4, 0.32]);
    piece('round', charcoal, [0, hip + 1.01, -0.01], [0.35, 0.16, 0.32]);
    for (const side of [-1, 1]) {
      const shoulder: Point = [side * 0.21, hip + 0.5, 0.01];
      const elbow: Point = [side * 0.29, hip + 0.25, 0.12];
      let hand: Point = [side * 0.18, hip + 0.14, 0.32];
      if (role === 'photographer') hand = [side * 0.12, hip + 0.79, side > 0 ? 0.24 : 0.46];
      if (role === 'coach' && side > 0) hand = [0.4, hip + 0.53, 0.57];
      rod(kit, shoulder, elbow, 0.17);
      rod(skin, elbow, hand, 0.12);
    }
    if (role === 'photographer') {
      piece('box', charcoal, [0, hip + 0.83, 0.26], [0.35, 0.25, 0.19]);
      rod(white, [0, hip + 0.83, 0.33], [0, hip + 0.83, 0.87], 0.21);
      rod(charcoal, [0, hip + 0.83, 0.79], [0, hip + 0.83, 0.94], 0.24);
      rod(metal, [0, 0.03, 0.57], [0, hip + 0.78, 0.57], 0.045);
      piece('box', charcoal, [0, 0.26, -0.04], [0.44, 0.51, 0.44]);
    } else if (role === 'attendant') {
      piece('round', white, [0, hip + 0.19, 0.36], [0.34, 0.34, 0.34]);
      piece('round', navy, [0, hip + 0.24, 0.51], [0.14, 0.12, 0.06]);
    } else if (role === 'coach') {
      piece('box', metal, [-0.19, hip + 0.2, 0.32], [0.27, 0.35, 0.05]);
    }
  }

  for (const side of [-1, 1]) {
    const benchZ = side * l * 0.32;
    const kit = side < 0 ? homeBibs : awayBibs;
    const { piece, rod } = station(-w - 2.8, benchZ, Math.PI / 2);
    piece('box', navy, [0, 0.47, 0], [6.8, 0.18, 0.65]);
    piece('box', kit, [0, 0.78, -0.29], [6.8, 0.62, 0.13]);
    piece('box', glazing, [0, 1.4, -0.82], [7, 2.8, 0.06]);
    piece('box', glazing, [0, 2.8, 0], [7.2, 0.09, 1.85]);
    piece('box', kit, [0, 2.79, 0.9], [7.2, 0.1, 0.1]);
    for (const u of [-3.45, 0, 3.45]) {
      rod(metal, [u, 0, -0.8], [u, 2.8, -0.8], 0.1);
      rod(metal, [u, 2.8, -0.8], [u, 2.8, 0.92], 0.1);
      piece('box', metal, [u * 0.85, 0.22, 0], [0.11, 0.44, 0.4]);
    }
    for (let i = 0; i < 5; i++) person(-w - 2.8, benchZ + (i - 2) * 1.12, Math.PI / 2, 'reserve', kit, skins[i % 3]!);
    person(-w - 1.45, benchZ - side * 4.3, Math.PI / 2 + side * 0.3, 'coach', navy, skins[1]!);
    for (const flank of [-1, 1]) {
      const x = flank * (goal + 3);
      person(
        x,
        side * (l + 2.6),
        (side > 0 ? Math.PI : 0) + flank * side * 0.35,
        'photographer',
        plum,
        skins[1 + flank]!,
      );
      person(flank * (w + 1.65), side * l * 0.78, (-flank * Math.PI) / 2, 'attendant', lime, skins[1 - flank]!);
    }
  }

  // Match the stamps on the bar receipts. One material per sponsor on both faces.
  sponsors.forEach(({ name, paper, ink, mark }, i) => {
    const texture = new DynamicTexture(name, { width: 512, height: 64 }, scene, false);
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = ink;
    ctx.font = '48px Bangers, Impact, sans-serif';
    const width = Math.min(380, ctx.measureText(name).width);
    ctx.fillText(name, 256 - width / 2, 50, width);
    const stamp = new Path2D(mark);
    for (const x of [10, 454]) {
      ctx.save();
      ctx.translate(x, 8);
      ctx.scale(2, 2);
      ctx.fill(stamp, 'evenodd');
      ctx.restore();
    }
    texture.update();
    const ad = materials.create('ad-' + i, (m) => {
      m.diffuseTexture = texture;
      m.emissiveColor = Color3.FromHexString('#555555');
      m.specularColor = Color3.Black();
    });
    const panel = MeshBuilder.CreatePlane('perimeter-ad-' + i, {}, scene);
    panel.isPickable = false;
    panel.material = ad;
    const transforms: number[] = [];
    function face(x: number, z: number, yaw: number, width: number): void {
      transforms.push(
        ...Matrix.Compose(
          new Vector3(width, 0.92, 1),
          Quaternion.RotationYawPitchRoll(yaw, 0, 0),
          new Vector3(x, 0.62, z),
        ).asArray(),
      );
    }
    for (const side of [-1, 1]) {
      for (let slot = i; slot < 9; slot += sponsors.length) {
        const z = (slot - 4) * l * 0.215;
        face(side * (w - 0.015), z, (side * Math.PI) / 2, l * 0.204);
        face(side * (w + 0.515), z, (-side * Math.PI) / 2, l * 0.204);
      }
      // Three boards fit on either side of each goal. Offset the far end's rotation.
      const width = (w - goal) / 3;
      for (const flank of [-1, 1]) {
        for (let slot = 0; slot < 3; slot++) {
          if ((slot + (side === flank ? 2 : 0)) % sponsors.length !== i) continue;
          const x = flank * (goal + (slot + 0.5) * width);
          face(x, side * (l - 0.015), side > 0 ? 0 : Math.PI, width * 0.94);
          face(x, side * (l + 0.515), side > 0 ? Math.PI : 0, width * 0.94);
        }
      }
    }
    panel.thinInstanceSetBuffer('matrix', new Float32Array(transforms), 16, true);
    panel.freezeWorldMatrix();
  });

  for (const [mesh, instances] of batches) {
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(instances), 16, true);
    mesh.freezeWorldMatrix();
  }
}
