import { Color3, DynamicTexture, Mesh, MeshBuilder, VertexData, type Scene, type StandardMaterial } from './babylon';
import { BALL, PLAYER, type DecoyView, type PickupKind, type PickupView, type TeamId, type ViewState, type WallView } from '@spf/sim';
import type { CharacterModel } from './character-model';
import type { Materials } from './materials';
import { PICKUP_ART } from './pickup-art';
import { IDLE_POSE } from './player-pose';
import { frozenSign, iceWall, smokeRings } from './power-art';
import { syncById } from './sync';

const STAR_POINTS = 5;
const STAR_INNER_RATIO = 0.45;

/** A five-pointed star standing upright, with some thickness so it reads from the isometric camera. */
export function createStarMesh(scene: Scene, name: string, material: StandardMaterial, radius: number): Mesh {
  const thickness = radius * 0.35;
  const positions: number[] = [];
  const indices: number[] = [];

  const ring = Array.from({ length: STAR_POINTS * 2 }, (_, i) => {
    const angle = Math.PI / 2 + (i * Math.PI) / STAR_POINTS;
    const r = i % 2 === 0 ? radius : radius * STAR_INNER_RATIO;
    return [Math.cos(angle) * r, Math.sin(angle) * r] as const;
  });
  const count = ring.length;

  positions.push(0, 0, thickness);
  for (const [x, y] of ring) positions.push(x, y, thickness);
  positions.push(0, 0, -thickness);
  for (const [x, y] of ring) positions.push(x, y, -thickness);

  const frontCentre = 0;
  const backCentre = count + 1;
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    indices.push(frontCentre, 1 + i, 1 + next);
    indices.push(backCentre, backCentre + 1 + next, backCentre + 1 + i);
    indices.push(1 + i, backCentre + 1 + i, backCentre + 1 + next);
    indices.push(1 + i, backCentre + 1 + next, 1 + next);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const star = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.applyToMesh(star);
  star.material = material;
  star.isPickable = false;
  return star;
}

/** The same print appears on the pitch and in the row over a player's head. */
export function pickupMesh(scene: Scene, materials: Materials, name: string, kind: PickupKind, size: number): Mesh {
  const mesh = MeshBuilder.CreatePlane(name, { size }, scene);
  const art = PICKUP_ART[kind];
  mesh.material = materials.decal(art.name, art.src);
  mesh.isPickable = false;
  return mesh;
}

const HOVER_HEIGHT = 1.3;
const BLINK_HZ = 8;
const PICKUP_SIZE = { star: 1.6, orb: 1.7, curse: 1.6 };
/** Decoys are drawn see-through so they read as illusions to the caster's team and opponents alike. */
const DECOY_PRESENCE = 0.55;

interface PickupMeshes {
  readonly mesh: Mesh;
  readonly shadow: Mesh;
  readonly foam?: Mesh;
}

function disposePickup({ mesh, shadow }: PickupMeshes): void {
  mesh.dispose();
  shadow.dispose();
}

interface DecoyMeshes {
  readonly model: CharacterModel;
  readonly ball: Mesh;
  readonly smoke: ReturnType<typeof smokeRings>;
}

function disposeDecoy({ model, ball, smoke }: DecoyMeshes): void {
  model.dispose();
  ball.dispose();
  smoke.dispose();
}

function createShadowTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const centre = size / 2;
  const texture = new DynamicTexture('pickup-shadow', size, scene, true);
  const context = texture.getContext();
  const gradient = context.createRadialGradient(centre, centre, 0, centre, centre, centre);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  gradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  texture.update();
  return texture;
}

/** Pickups, ice walls and Secondhand Smoke decoys. Created and removed as they appear in the view state. */
export class PropsView {
  private readonly pickups = new Map<number, PickupMeshes>();
  private readonly walls = new Map<number, Mesh>();
  private readonly decoys = new Map<number, DecoyMeshes>();
  private readonly smokeMaterial: StandardMaterial;
  private readonly shadowMaterial: StandardMaterial;
  private readonly shadowTexture: DynamicTexture;
  private readonly foamMaterial: StandardMaterial;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly iceMaterial: StandardMaterial;
  private readonly decoyBallMaterial: StandardMaterial;
  private clock = 0;

  constructor(
    private readonly scene: Scene,
    private readonly materials: Materials,
    private readonly makeDecoy: (team: TeamId, name: string) => CharacterModel,
  ) {
    this.shadowTexture = createShadowTexture(scene);
    this.shadowMaterial = materials.create('pickup-shadow', (m) => {
      m.opacityTexture = this.shadowTexture;
      m.diffuseColor = Color3.Black();
      m.disableLighting = true;
    });
    this.foamMaterial = materials.glow('pint-foam', Color3.FromHexString('#fff0c1'));
    this.iceMaterial = materials.create('ice', (m) => {
      m.emissiveTexture = frozenSign(scene);
      m.disableLighting = true;
      m.alpha = 0.62;
    });
    this.smokeMaterial = materials.glow('smoke', Color3.FromHexString('#d7b4ff'));
    this.decoyBallMaterial = materials.flat('decoy-ball', Color3.White());
  }

  update(state: ViewState, dtSeconds: number): void {
    this.clock += dtSeconds;
    this.syncPickups(state.pickups);
    this.syncWalls(state.walls);
    this.syncDecoys(state.decoys, dtSeconds);
  }

  dispose(): void {
    for (const entry of this.pickups.values()) disposePickup(entry);
    this.shadowTexture.dispose();
    this.iceMaterial.emissiveTexture?.dispose();
    for (const wall of this.walls.values()) wall.dispose();
    for (const decoy of this.decoys.values()) disposeDecoy(decoy);
    this.pickups.clear();
    this.walls.clear();
    this.decoys.clear();
  }

  private syncPickups(pickups: readonly PickupView[]): void {
    const reduced = this.reducedMotion.matches;
    syncById(
      this.pickups,
      pickups,
      (pickup) => this.createPickup(pickup),
      ({ mesh, shadow, foam }, pickup) => {
        const phase = this.clock * 3 + pickup.id;
        const bob = reduced ? 0 : Math.sin(phase) * 0.14;
        mesh.position.set(pickup.x, HOVER_HEIGHT + bob, pickup.z);
        shadow.position.set(pickup.x, 0.025, pickup.z);
        shadow.scaling.setAll(1 - bob * 0.45);
        const visible = reduced || !pickup.expiring || Math.floor(this.clock * BLINK_HZ) % 2 === 0;
        mesh.setEnabled(visible);
        shadow.setEnabled(visible);
        mesh.visibility = reduced && pickup.expiring ? 0.55 : 1;

        if (reduced) {
          mesh.rotation.setAll(0);
          foam?.setEnabled(false);
        } else if (foam) {
          // A drop clears the left rim as the pint tips, then falls back towards the turf.
          mesh.rotation.z = Math.sin(phase) * 0.14;
          const t = (phase % (2 * Math.PI)) / 2.8;
          foam.setEnabled(t < 1);
          if (t >= 1) return;
          foam.position.set(-0.49 - 0.52 * t, 0.41 + 1.2 * t - 2.1 * t * t, -0.04);
          foam.scaling.setAll(1 - 0.7 * t);
        } else if (pickup.kind === 'orb') {
          mesh.rotation.set(0.13 * Math.sin(phase), 0.44 * Math.cos(phase), 0.11 * Math.sin(phase));
        } else {
          // Brief metallic rattle with a quiet beat between shakes.
          const shake = Math.max(0, Math.sin(phase)) ** 6;
          mesh.rotation.z = -0.1 + shake * 0.13 * Math.sin(phase * 11);
        }
      },
      disposePickup,
    );
  }

  private createPickup({ kind, id }: PickupView): PickupMeshes {
    const name = kind + '-' + id;
    const mesh = pickupMesh(this.scene, this.materials, name, kind, PICKUP_SIZE[kind]);
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const shadow = MeshBuilder.CreateDisc(name + '-shadow', { radius: 0.8, tessellation: 24 }, this.scene);
    shadow.material = this.shadowMaterial;
    shadow.rotation.x = Math.PI / 2;
    shadow.isPickable = false;
    if (kind !== 'star') return { mesh, shadow };

    const foam = MeshBuilder.CreateSphere(name + '-foam', { diameter: 0.14, segments: 6 }, this.scene);
    foam.material = this.foamMaterial;
    foam.isPickable = false;
    foam.parent = mesh;
    return { mesh, shadow, foam };
  }

  private syncWalls(walls: readonly WallView[]): void {
    syncById(
      this.walls,
      walls,
      (wall) => iceWall(this.scene, wall, this.iceMaterial),
      () => {},
      (mesh) => mesh.dispose(),
    );
  }

  private syncDecoys(decoys: readonly DecoyView[], dtSeconds: number): void {
    syncById(
      this.decoys,
      decoys,
      (decoy) => {
        const ball = MeshBuilder.CreateSphere(`decoy-ball-${decoy.id}`, { diameter: BALL.radius * 2, segments: 10 }, this.scene);
        ball.material = this.decoyBallMaterial;
        ball.isPickable = false;
        return { model: this.makeDecoy(decoy.team, `decoy-${decoy.id}`), ball, smoke: smokeRings(this.scene, this.smokeMaterial) };
      },
      (entry, decoy) => {
        const yaw = Math.atan2(decoy.vx, decoy.vz);
        entry.smoke.update(decoy, yaw, this.clock);
        const pose = { ...IDLE_POSE, speed: Math.hypot(decoy.vx, decoy.vz), presence: DECOY_PRESENCE };
        entry.model.update(decoy.x, decoy.z, yaw, pose, dtSeconds);
        entry.ball.position.set(decoy.x + Math.sin(yaw) * PLAYER.carryDistance, BALL.radius, decoy.z + Math.cos(yaw) * PLAYER.carryDistance);
      },
      disposeDecoy,
    );
  }
}
