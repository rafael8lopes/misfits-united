import { Color3, Mesh, MeshBuilder, VertexData, type Scene, type StandardMaterial } from '@babylonjs/core';
import type { TeamId } from '@spf/sim';
import type { CharacterModel } from './character-model';
import type { Materials } from './materials';
import type { DecoyView, PickupView, ViewState, WallView } from './view-state';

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

/** Orbs, stars, ice walls and Mirror Images decoys. Created and removed as they appear in the view state. */
export class PropsView {
  private readonly pickups = new Map<number, Mesh>();
  private readonly walls = new Map<number, Mesh>();
  private readonly decoys = new Map<number, { model: CharacterModel; ball: Mesh }>();
  private readonly orbMaterial: StandardMaterial;
  private readonly starMaterial: StandardMaterial;
  private readonly iceMaterial: StandardMaterial;
  private readonly decoyBallMaterial: StandardMaterial;
  private clock = 0;

  constructor(
    private readonly scene: Scene,
    materials: Materials,
    private readonly makeDecoy: (team: TeamId, name: string) => CharacterModel,
  ) {
    this.orbMaterial = materials.glow('orb', new Color3(0.3, 0.9, 1));
    this.starMaterial = materials.glow('star', new Color3(1, 0.82, 0.15));
    this.iceMaterial = materials.create('ice', (m) => {
      m.diffuseColor = new Color3(0.65, 0.88, 1);
      m.emissiveColor = new Color3(0.2, 0.35, 0.5);
      m.specularColor = Color3.White();
      m.alpha = 0.6;
    });
    this.decoyBallMaterial = materials.flat('decoy-ball', Color3.White());
  }

  update(state: ViewState, dtSeconds: number): void {
    this.clock += dtSeconds;
    this.syncPickups(state.pickups);
    this.syncWalls(state.walls);
    this.syncDecoys(state.decoys, dtSeconds);
  }

  dispose(): void {
    for (const pickup of this.pickups.values()) pickup.dispose();
    for (const wall of this.walls.values()) wall.dispose();
    for (const decoy of this.decoys.values()) {
      decoy.model.dispose();
      decoy.ball.dispose();
    }
    this.pickups.clear();
    this.walls.clear();
    this.decoys.clear();
  }

  private syncPickups(pickups: readonly PickupView[]): void {
    const seen = new Set<number>();
    for (const pickup of pickups) {
      seen.add(pickup.id);
      const mesh = this.pickups.get(pickup.id) ?? this.createPickup(pickup);

      const bob = Math.sin(this.clock * BOB_SPEED + pickup.id) * 0.18;
      mesh.position.set(pickup.x, HOVER_HEIGHT + bob, pickup.z);
      mesh.rotation.y = this.clock * SPIN_SPEED;
      mesh.setEnabled(!pickup.expiring || Math.floor(this.clock * BLINK_HZ) % 2 === 0);
    }
    for (const [id, mesh] of this.pickups) {
      if (seen.has(id)) continue;
      mesh.dispose();
      this.pickups.delete(id);
    }
  }

  private createPickup(pickup: PickupView): Mesh {
    const name = `${pickup.kind}-${pickup.id}`;
    let root: Mesh;
    if (pickup.kind === 'star') {
      root = createStarMesh(this.scene, name, this.starMaterial, 0.9);
    } else {
      root = MeshBuilder.CreateSphere(name, { diameter: 0.9, segments: 12 }, this.scene);
      root.material = this.orbMaterial;
      const band = MeshBuilder.CreateTorus(`${name}-band`, { diameter: 1.4, thickness: 0.08, tessellation: 24 }, this.scene);
      band.parent = root;
      band.material = this.orbMaterial;
    }
    root.isPickable = false;
    this.pickups.set(pickup.id, root);
    return root;
  }

  private syncWalls(walls: readonly WallView[]): void {
    const seen = new Set<number>();
    for (const wall of walls) {
      seen.add(wall.id);
      if (this.walls.has(wall.id)) continue;

      const mesh = MeshBuilder.CreateBox(
        `ice-wall-${wall.id}`,
        { width: wall.maxX - wall.minX, height: wall.height, depth: wall.maxZ - wall.minZ },
        this.scene,
      );
      mesh.position.set((wall.minX + wall.maxX) / 2, wall.height / 2, (wall.minZ + wall.maxZ) / 2);
      mesh.material = this.iceMaterial;
      mesh.isPickable = false;
      this.walls.set(wall.id, mesh);
    }
    for (const [id, mesh] of this.walls) {
      if (seen.has(id)) continue;
      mesh.dispose();
      this.walls.delete(id);
    }
  }

  private syncDecoys(decoys: readonly DecoyView[], dtSeconds: number): void {
    const seen = new Set<number>();
    for (const decoy of decoys) {
      seen.add(decoy.id);
      let entry = this.decoys.get(decoy.id);
      if (!entry) {
        const ball = MeshBuilder.CreateSphere(`decoy-ball-${decoy.id}`, { diameter: 0.7, segments: 10 }, this.scene);
        ball.material = this.decoyBallMaterial;
        ball.isPickable = false;
        entry = { model: this.makeDecoy(decoy.team, `decoy-${decoy.id}`), ball };
        this.decoys.set(decoy.id, entry);
      }

      const speed = Math.hypot(decoy.vx, decoy.vz);
      const yaw = Math.atan2(decoy.vx, decoy.vz);
      entry.model.update(decoy.x, decoy.z, yaw, DECOY_POSE(speed), dtSeconds);
      entry.ball.position.set(decoy.x + Math.sin(yaw) * 0.95, 0.35, decoy.z + Math.cos(yaw) * 0.95);
    }
    for (const [id, entry] of this.decoys) {
      if (seen.has(id)) continue;
      entry.model.dispose();
      entry.ball.dispose();
      this.decoys.delete(id);
    }
  }
}

const DECOY_POSE = (speed: number) =>
  ({
    speed,
    action: 'none',
    charging: false,
    kicking: false,
    calling: false,
    down: false,
    immune: false,
    shield: false,
    star: false,
    presence: 0.55,
  }) as const;
