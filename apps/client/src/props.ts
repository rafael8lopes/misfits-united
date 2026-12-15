import { Color3, DynamicTexture, FresnelParameters, Mesh, MeshBuilder, Quaternion, Vector3, VertexData, type Scene, type StandardMaterial } from './babylon';
import { BALL, PLAYER, type DecoyView, type PickupView, type TeamId, type ViewState, type WallView } from '@spf/sim';
import type { CharacterModel, Pose } from './character-model';
import type { Materials } from './materials';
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

const BOB_SPEED = 3;
const SPIN_SPEED = 1.6;
const HOVER_HEIGHT = 1.3;
const BLINK_HZ = 8;
const ORB_DIAMETER = 1.3;
const ORB_SHADOW_HEIGHT = 0.025;
const CURSE_DIAMETER = 1.0;
const CURSE_SPIKES = 12;
const CURSE_SPIKE_LENGTH = 0.5;
/** Decoys are drawn see-through so they read as illusions to the caster's team and opponents alike. */
const DECOY_PRESENCE = 0.55;

interface PickupMeshes {
  readonly mesh: Mesh;
  readonly shadow?: Mesh;
}

function createOrbShadowTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const centre = size / 2;
  const texture = new DynamicTexture('orb-shadow', size, scene, true);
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

/** Orbs, stars, ice walls and Secondhand Smoke decoys. Created and removed as they appear in the view state. */
export class PropsView {
  private readonly pickups = new Map<number, PickupMeshes>();
  private readonly walls = new Map<number, Mesh>();
  private readonly decoys = new Map<number, { model: CharacterModel; ball: Mesh; smoke: ReturnType<typeof smokeRings> }>();
  private readonly smokeMaterial: StandardMaterial;
  private readonly orbGlass: StandardMaterial;
  private readonly orbCore: StandardMaterial;
  private readonly orbShadow: StandardMaterial;
  private readonly orbShadowTexture: DynamicTexture;
  private readonly starMaterial: StandardMaterial;
  private readonly curseCore: StandardMaterial;
  private readonly curseSpike: StandardMaterial;
  private readonly iceMaterial: StandardMaterial;
  private readonly decoyBallMaterial: StandardMaterial;
  private clock = 0;

  constructor(
    private readonly scene: Scene,
    materials: Materials,
    private readonly makeDecoy: (team: TeamId, name: string) => CharacterModel,
  ) {
    this.orbGlass = materials.create('orb-glass', (m) => {
      m.diffuseColor = new Color3(0.03, 0.29, 0.36);
      m.emissiveColor = new Color3(0.16, 0.54, 0.63);
      m.specularColor = new Color3(0.9, 0.98, 1);
      m.specularPower = 64;
      m.useSpecularOverAlpha = true;
      m.alpha = 0.04;
      // Glass is clearer face-on and more reflective at grazing angles.
      m.opacityFresnelParameters = new FresnelParameters({
        leftColor: new Color3(0.73, 0.73, 0.73),
        rightColor: new Color3(0.1, 0.1, 0.1),
        power: 2,
      });
    });
    this.orbCore = materials.create('orb-core', (m) => {
      m.diffuseColor = new Color3(0.02, 0.38, 0.43);
      m.emissiveColor = new Color3(0.09, 0.36, 0.43);
      m.specularColor = new Color3(0.4, 0.7, 0.75);
      m.specularPower = 24;
    });
    this.orbShadowTexture = createOrbShadowTexture(scene);
    this.orbShadow = materials.create('orb-shadow', (m) => {
      m.opacityTexture = this.orbShadowTexture;
      m.diffuseColor = Color3.Black();
      m.disableLighting = true;
    });
    this.starMaterial = materials.glow('star', new Color3(1, 0.82, 0.15));
    this.curseCore = materials.create('curse-core', (m) => {
      m.diffuseColor = new Color3(0.1, 0.02, 0.16);
      m.emissiveColor = new Color3(0.28, 0.04, 0.4);
      m.specularColor = new Color3(0.8, 0.4, 1);
      m.specularPower = 20;
    });
    this.curseSpike = materials.glow('curse-spike', new Color3(0.55, 0.95, 0.15));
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
    for (const { mesh } of this.pickups.values()) mesh.dispose();
    this.orbShadowTexture.dispose();
    this.iceMaterial.emissiveTexture?.dispose();
    for (const wall of this.walls.values()) wall.dispose();
    for (const decoy of this.decoys.values()) {
      decoy.model.dispose();
      decoy.ball.dispose();
      decoy.smoke.dispose();
    }
    this.pickups.clear();
    this.walls.clear();
    this.decoys.clear();
  }

  private syncPickups(pickups: readonly PickupView[]): void {
    syncById(
      this.pickups,
      pickups,
      (pickup) => this.createPickup(pickup),
      ({ mesh, shadow }, pickup) => {
        const bob = Math.sin(this.clock * BOB_SPEED + pickup.id) * 0.18;
        mesh.position.set(pickup.x, HOVER_HEIGHT + bob, pickup.z);
        mesh.rotation.y = this.clock * SPIN_SPEED;
        if (shadow) {
          shadow.position.y = ORB_SHADOW_HEIGHT - mesh.position.y;
          shadow.scaling.setAll(1 + bob * 0.35);
        }
        mesh.setEnabled(!pickup.expiring || Math.floor(this.clock * BLINK_HZ) % 2 === 0);
      },
      ({ mesh }) => mesh.dispose(),
    );
  }

  private createPickup(pickup: PickupView): PickupMeshes {
    const name = `${pickup.kind}-${pickup.id}`;
    if (pickup.kind === 'star') {
      return { mesh: createStarMesh(this.scene, name, this.starMaterial, 0.9) };
    }

    if (pickup.kind === 'curse') return this.createCurse(name);

    const mesh = MeshBuilder.CreateSphere(name, { diameter: ORB_DIAMETER, segments: 24 }, this.scene);
    mesh.material = this.orbGlass;
    mesh.isPickable = false;

    const core = MeshBuilder.CreateSphere(`${name}-core`, { diameter: ORB_DIAMETER * 0.7, segments: 20 }, this.scene);
    core.material = this.orbCore;
    core.parent = mesh;
    core.isPickable = false;

    const shadow = MeshBuilder.CreateDisc(`${name}-shadow`, { radius: 0.9, tessellation: 24 }, this.scene);
    shadow.material = this.orbShadow;
    shadow.parent = mesh;
    shadow.rotation.x = Math.PI / 2;
    shadow.isPickable = false;
    return { mesh, shadow };
  }

  /** A dark, spiky ball with sickly green spines: nothing like a friendly orb, so nobody grabs it by mistake. */
  private createCurse(name: string): PickupMeshes {
    const mesh = MeshBuilder.CreateSphere(name, { diameter: CURSE_DIAMETER, segments: 16 }, this.scene);
    mesh.material = this.curseCore;
    mesh.isPickable = false;

    // Spread the spines evenly over the sphere (a Fibonacci spiral) and point each one outward.
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < CURSE_SPIKES; i++) {
      const y = 1 - (2 * (i + 0.5)) / CURSE_SPIKES;
      const ring = Math.sqrt(1 - y * y);
      const out = new Vector3(Math.cos(golden * i) * ring, y, Math.sin(golden * i) * ring);

      const spike = MeshBuilder.CreateCylinder(
        `${name}-spike`,
        { diameterTop: 0, diameterBottom: 0.2, height: CURSE_SPIKE_LENGTH, tessellation: 6 },
        this.scene,
      );
      spike.parent = mesh;
      spike.material = this.curseSpike;
      spike.isPickable = false;
      spike.position.copyFrom(out.scale(CURSE_DIAMETER / 2 + CURSE_SPIKE_LENGTH / 2 - 0.08));
      const axis = new Vector3(out.z, 0, -out.x);
      spike.rotationQuaternion =
        axis.lengthSquared() < 1e-6
          ? Quaternion.RotationAxis(Vector3.Right(), out.y > 0 ? 0 : Math.PI)
          : Quaternion.RotationAxis(axis.normalize(), Math.acos(out.y));
    }

    const shadow = MeshBuilder.CreateDisc(`${name}-shadow`, { radius: 0.9, tessellation: 24 }, this.scene);
    shadow.material = this.orbShadow;
    shadow.parent = mesh;
    shadow.rotation.x = Math.PI / 2;
    shadow.isPickable = false;
    return { mesh, shadow };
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
        entry.model.update(decoy.x, decoy.z, yaw, decoyPose(Math.hypot(decoy.vx, decoy.vz)), dtSeconds);
        entry.ball.position.set(decoy.x + Math.sin(yaw) * PLAYER.carryDistance, BALL.radius, decoy.z + Math.cos(yaw) * PLAYER.carryDistance);
      },
      (entry) => {
        entry.model.dispose();
        entry.ball.dispose();
        entry.smoke.dispose();
      },
    );
  }
}

function decoyPose(speed: number): Pose {
  return {
    speed,
    action: 'none',
    charging: false,
    kicking: false,
    calling: false,
    down: false,
    downLeft: 0,
    frozen: 0,
    immune: false,
    shield: false,
    star: false,
    curse: null,
    vomiting: false,
    presence: DECOY_PRESENCE,
  };
}
