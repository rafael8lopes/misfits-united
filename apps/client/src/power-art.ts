import {
  Color3,
  DynamicTexture,
  MeshBuilder,
  TransformNode,
  Vector4,
  type Mesh,
  type Scene,
  type StandardMaterial,
} from './babylon';
import type { DecoyView, WallView } from '@spf/sim';
import type { Materials } from './materials';
import { PlayerPart } from './player-geometry';

const paint = Color3.FromHexString;
const tau = Math.PI * 2;
const ink = '#091923';
const ivory = '#fff3ce';

/** A poker chip with a hollow centre. The pitch stays legible inside the impact radius. */
function pokerChip(scene: Scene) {
  const texture = new DynamicTexture('full-house', 512, scene, true);
  texture.hasAlpha = true;
  const ctx = texture.getContext();
  ctx.translate(256, 256);
  const ring = (colour: string, radius: number, weight: number) => {
    ctx.beginPath();
    ctx.strokeStyle = colour;
    ctx.lineWidth = weight;
    ctx.arc(0, 0, radius, 0, tau);
    ctx.stroke();
  };
  ring(ink, 237, 36);
  ring('#ff4725', 237, 27);
  ring(ivory, 215, 4);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = ivory;
    ctx.fillRect(-18, -250, 36, 27);
    ctx.fillStyle = '#ffcb2b';
    ctx.beginPath();
    ctx.moveTo(0, -209);
    ctx.lineTo(13, -188);
    ctx.lineTo(0, -166);
    ctx.lineTo(-13, -188);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(tau / 16);
  }
  texture.update();
  return texture;
}

/** Disco floor reflections alternate across the path left by Ron's boots. */
function discoTiles(scene: Scene) {
  const texture = new DynamicTexture('disco-tiles', { width: 256, height: 64 }, scene, true);
  const ctx = texture.getContext();
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, 256, 64);
  for (const [i, tint] of ['#ffcc12', '#20e6f4', '#ff56b4', '#ffe758'].entries()) {
    ctx.fillStyle = tint;
    ctx.fillRect(i * 64 + 3, 3, 58, 58);
    ctx.fillStyle = '#ffffff88';
    ctx.fillRect(i * 64 + 6, 6, 52, 7);
  }
  texture.update();
  return texture;
}

type Print = { mesh: Mesh; age: number; kind: 'chip' | 'tiles' };
const STEP = 0.71;

/** Short-lived marks on the grass, shared by local play and remote matches. */
export class PitchPrints {
  private readonly chip;
  private readonly tiles;
  private readonly active = new Set<Print>();
  private readonly last = new Map<number, { x: number; z: number; reverse: boolean }>();

  constructor(
    private readonly scene: Scene,
    materials: Materials,
  ) {
    const printed = (texture: DynamicTexture) =>
      materials.create(texture.name, (m) => {
        m.emissiveTexture = texture;
        if (texture.hasAlpha) m.opacityTexture = texture;
        m.disableLighting = true;
      });
    this.chip = printed(pokerChip(scene));
    this.tiles = printed(discoTiles(scene));
  }

  stomp(x: number, z: number, radius: number) {
    const mesh = MeshBuilder.CreateGround('poker-shockwave', { width: radius * 2, height: radius * 2 }, this.scene);
    mesh.position.set(x, 0.043, z);
    mesh.isPickable = false;
    mesh.material = this.chip;
    this.active.add({ mesh, age: 0, kind: 'chip' });
  }

  dash(id: number, x: number, z: number, yaw: number, visible: boolean) {
    if (!visible) {
      this.last.delete(id);
      return;
    }
    const last = this.last.get(id);
    const distance = last ? Math.hypot(x - last.x, z - last.z) : 0;
    if (last && distance < STEP) return;
    // Fill the path travelled between renders. Never bridge a teleport or a reconnect.
    const count = last && distance < 4 ? Math.floor(distance / STEP) : 1;
    let reverse = last?.reverse ?? false;
    for (let i = 1; i <= count; i++) {
      const t = last && distance < 4 ? (i * STEP) / distance : 1;
      const cx = x + ((last?.x ?? x) - x) * (1 - t);
      const cz = z + ((last?.z ?? z) - z) * (1 - t);
      const mesh = MeshBuilder.CreateGround('dance-floor', { width: 4 * STEP, height: STEP }, this.scene);
      mesh.position.set(cx, 0.024, cz);
      mesh.rotation.y = yaw + (reverse ? Math.PI : 0);
      mesh.isPickable = false;
      mesh.material = this.tiles;
      this.active.add({ mesh, age: 0, kind: 'tiles' });
      reverse = !reverse;
      this.last.set(id, { x: cx, z: cz, reverse });
    }
  }

  update(dt: number, celebrating: boolean) {
    for (const print of this.active) {
      const { mesh, kind } = print;
      print.age += dt;
      const t = print.age / (kind === 'chip' ? 0.62 : 0.48);
      if (t >= 1 || celebrating) {
        mesh.dispose();
        this.active.delete(print);
      } else if (kind === 'chip') {
        mesh.scaling.setAll(1 - Math.pow(1 - Math.min(1, t * 1.65), 3));
        mesh.visibility = Math.min(1, (1 - t) * 2.8);
        mesh.rotation.y = t * 0.42;
      } else {
        mesh.visibility = 0.84 * (1 - t * t);
        mesh.scaling.x = 1 - t * 0.48;
      }
    }
  }

  dispose() {
    this.update(0, true);
    this.last.clear();
    this.tiles.emissiveTexture?.dispose();
    this.chip.emissiveTexture?.dispose();
  }
}

/** Three tongues of fire and flying embers in one mesh. Keep rotation independent of the spinning ball. */
export function hotSauce(scene: Scene, material: StandardMaterial) {
  const root = new TransformNode('hot-sauce', scene);
  const fire = new PlayerPart();
  const red = paint('#ff3511');
  const orange = paint('#ff8c12');
  const yellow = paint('#fff538');
  fire.lock(red, [0, 0, 0], [0.26, 0.19, -3.1], 0.42, 0.14);
  fire.lock(orange, [0, 0.02, -0.02], [-0.46, 0.4, -2.05], 0.38, -0.08);
  fire.lock(orange, [0, 0, 0], [0.58, 0.16, -1.72], 0.36, 0.06);
  fire.lock(yellow, [0, 0.08, 0], [0.02, 0.46, -1.7], 0.31);
  fire.oval(yellow, [-0.35, 0.37, -2.56], [0.085, 0.085, 0.25]);
  fire.oval(orange, [0.48, 0.12, -3.38], [0.07, 0.08, 0.23]);
  const mesh = fire.build('chilli-flame', root, material);
  mesh.isPickable = false;
  return root;
}

/** Two smoke rings roll up behind each of Ash's doubles. */
export function smokeRings(scene: Scene, material: StandardMaterial) {
  const rings = [0, 1].map(() => {
    const mesh = MeshBuilder.CreateTorus('smoke-ring', { diameter: 1, thickness: 0.15, tessellation: 14 }, scene);
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  });
  return {
    update(decoy: DecoyView, yaw: number, seconds: number) {
      for (const [index, ring] of rings.entries()) {
        const t = (seconds * 1.9 + index / 2) % 1;
        const distance = 0.35 + t * 2.6;
        ring.position.set(decoy.x - Math.sin(yaw) * distance, 0.38 + t * 1.2, decoy.z - Math.cos(yaw) * distance);
        ring.rotation.set(0.7 + 0.5 * t, yaw, Math.sin(t * tau) * 0.3);
        ring.scaling.setAll(0.54 + t);
        ring.visibility = Math.sin(t * Math.PI) * 0.8;
      }
    },
    dispose() {
      for (const ring of rings) ring.dispose();
    },
  };
}

/** A slab of cellar ice with frosted edges and a stamp on the two broad faces. */
export function frozenSign(scene: Scene) {
  const texture = new DynamicTexture('last-orders', { width: 512, height: 256 }, scene, true);
  const ctx = texture.getContext();
  const ice = ctx.createLinearGradient(0, 0, 0, 256);
  ice.addColorStop(0, '#dfffff');
  ice.addColorStop(0.25, '#65e5fd');
  ice.addColorStop(1, '#156197');
  ctx.fillStyle = ice;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#faffff';
  ctx.fillRect(0, 0, 512, 12);
  for (let x = 0; x < 512; x += 16) {
    ctx.beginPath();
    ctx.arc(x, 11, 12 + Math.sin(x) * 6, 0, tau);
    ctx.fill();
  }
  ctx.fillStyle = '#e2fffd63';
  for (const x of [51, 82, 193, 364, 474, 514]) {
    const w = x % 2 ? 38 : 14;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + w, 0);
    ctx.lineTo(x + w - 98, 256);
    ctx.lineTo(x - 98, 256);
    ctx.fill();
  }
  ctx.font = '85px Bangers, Impact, sans-serif';
  const label = 'LAST ORDERS';
  const left = 256 - Math.min(ctx.measureText(label).width, 420) * 0.5;
  ctx.fillStyle = '#07426a';
  ctx.fillText(label, left + 6, 171, 420);
  ctx.fillStyle = '#faffff';
  ctx.fillText(label, left, 162, 420);
  texture.update();
  return texture;
}

export function iceWall(scene: Scene, wall: WallView, material: StandardMaterial) {
  const x = wall.maxX - wall.minX,
    z = wall.maxZ - wall.minZ;
  const end = new Vector4(0, 0, 0.08, 1);
  const top = new Vector4(0, 0.93, 1, 1);
  const face = new Vector4(0, 0, 1, 1);
  const mesh = MeshBuilder.CreateBox(
    'ice-wall-' + wall.id,
    {
      width: Math.max(x, z),
      height: wall.height,
      depth: Math.min(x, z),
      faceUV: [face, face, end, end, top, top],
    },
    scene,
  );
  mesh.rotation.y = x < z ? Math.PI / 2 : 0;
  mesh.position.set((wall.minX + wall.maxX) / 2, wall.height / 2, (wall.minZ + wall.maxZ) / 2);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}
