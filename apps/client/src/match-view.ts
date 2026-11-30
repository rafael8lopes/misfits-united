import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial } from '@babylonjs/core';
import { BALL, PLAYER, type Simulation, type TeamId } from '@spf/sim';

export interface PlayerView {
  readonly x: number;
  readonly z: number;
  readonly facingX: number;
  readonly facingZ: number;
  readonly down: boolean;
  readonly immune: boolean;
}

export interface BallView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
}

/** A cheap copy of the parts of the simulation state the renderer draws. The renderer only ever reads. */
export interface ViewState {
  readonly players: readonly PlayerView[];
  readonly balls: readonly BallView[];
}

export interface PlayerLook {
  readonly team: TeamId;
  readonly keeper: boolean;
}

export function captureView(sim: Simulation): ViewState {
  return {
    players: sim.players.map(({ x, z, facingX, facingZ, down, immunity }) => ({
      x,
      z,
      facingX,
      facingZ,
      down: down > 0,
      immune: immunity > 0,
    })),
    balls: sim.balls.map(({ id, x, y, z, vx, vz }) => ({ id, x, y, z, vx, vz })),
  };
}

const TELEPORT_DISTANCE = 4;
const PLAYER_HEIGHT = 1.8;
const BODY_RADIUS = PLAYER.radius * 0.75;

const OUTFIELD_COLOURS = [new Color3(1, 0.55, 0.1), new Color3(0.2, 0.55, 1)] as const;
const KEEPER_COLOURS = [new Color3(0.25, 0.85, 0.35), new Color3(0.75, 0.35, 0.95)] as const;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function blobShadow(scene: Scene, radius: number): Mesh {
  const shadow = MeshBuilder.CreateDisc('shadow', { radius, tessellation: 24 }, scene);
  shadow.rotation.x = Math.PI / 2;
  const material = new StandardMaterial('shadow-material', scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.alpha = 0.35;
  material.backFaceCulling = false;
  material.disableLighting = true;
  material.emissiveColor = Color3.Black();
  shadow.material = material;
  shadow.isPickable = false;
  return shadow;
}

interface PlayerMeshes {
  readonly body: Mesh;
  readonly shadow: Mesh;
  readonly ring: Mesh | undefined;
}

/** Draws players and balls, interpolating between the last two simulation states. */
export class MatchView {
  private readonly players: PlayerMeshes[] = [];
  private readonly balls = new Map<number, { mesh: Mesh; shadow: Mesh }>();
  private readonly ballMaterial: StandardMaterial;
  private readonly owned: Mesh[] = [];

  constructor(
    private readonly scene: Scene,
    looks: readonly PlayerLook[],
    controlled: number,
  ) {
    this.ballMaterial = new StandardMaterial('ball', scene);
    this.ballMaterial.diffuseColor = Color3.White();
    this.ballMaterial.specularColor = new Color3(0.3, 0.3, 0.3);

    looks.forEach((look, index) => {
      const body = MeshBuilder.CreateCapsule(`player-${index}`, { height: PLAYER_HEIGHT, radius: BODY_RADIUS }, scene);
      const material = new StandardMaterial(`player-material-${index}`, scene);
      const palette = look.keeper ? KEEPER_COLOURS : OUTFIELD_COLOURS;
      material.diffuseColor = palette[look.team];
      material.specularColor = Color3.Black();
      body.material = material;

      const nose = MeshBuilder.CreateBox(`nose-${index}`, { width: 0.3, height: 0.3, depth: 0.5 }, scene);
      nose.parent = body;
      nose.position.set(0, 0.5, BODY_RADIUS);
      nose.material = material;

      const shadow = blobShadow(scene, PLAYER.radius);
      let ring: Mesh | undefined;
      if (index === controlled) {
        ring = MeshBuilder.CreateTorus(`ring-${index}`, { diameter: PLAYER.radius * 2.6, thickness: 0.12, tessellation: 32 }, scene);
        const ringMaterial = new StandardMaterial(`ring-material-${index}`, scene);
        ringMaterial.emissiveColor = Color3.Yellow();
        ringMaterial.disableLighting = true;
        ring.material = ringMaterial;
      }

      this.players.push({ body, shadow, ring });
      this.owned.push(body, shadow, ...(ring ? [ring] : []));
    });
  }

  update(previous: ViewState, current: ViewState, alpha: number): void {
    current.players.forEach((player, index) => {
      const meshes = this.players[index];
      const before = previous.players[index] ?? player;
      if (!meshes) return;

      const jumped = Math.hypot(player.x - before.x, player.z - before.z) > TELEPORT_DISTANCE;
      const t = jumped ? 1 : alpha;
      const x = lerp(before.x, player.x, t);
      const z = lerp(before.z, player.z, t);

      meshes.body.position.set(x, player.down ? BODY_RADIUS : PLAYER_HEIGHT / 2, z);
      meshes.body.rotation.y = Math.atan2(player.facingX, player.facingZ);
      meshes.body.rotation.x = player.down ? Math.PI / 2 : 0;
      meshes.body.visibility = player.immune ? 0.55 : 1;
      meshes.shadow.position.set(x, 0.03, z);
      meshes.ring?.position.set(x, 0.05, z);
    });

    const seen = new Set<number>();
    for (const ball of current.balls) {
      seen.add(ball.id);
      const entry = this.balls.get(ball.id) ?? this.createBall(ball.id);
      const before = previous.balls.find((b) => b.id === ball.id) ?? ball;

      const jumped = Math.hypot(ball.x - before.x, ball.z - before.z) > TELEPORT_DISTANCE;
      const t = jumped ? 1 : alpha;
      const x = lerp(before.x, ball.x, t);
      const y = lerp(before.y, ball.y, t);
      const z = lerp(before.z, ball.z, t);

      entry.mesh.position.set(x, y, z);
      entry.shadow.position.set(x, 0.04, z);
      entry.shadow.scaling.setAll(1 / (1 + Math.max(0, y - BALL.radius) * 0.25));
    }

    for (const [id, entry] of this.balls) {
      if (seen.has(id)) continue;
      entry.mesh.dispose();
      entry.shadow.dispose();
      this.balls.delete(id);
    }
  }

  /** Removes everything this view added to the scene. */
  dispose(): void {
    for (const mesh of this.owned) mesh.dispose();
    for (const entry of this.balls.values()) {
      entry.mesh.dispose();
      entry.shadow.dispose();
    }
    this.balls.clear();
    this.players.length = 0;
    this.owned.length = 0;
  }

  private createBall(id: number): { mesh: Mesh; shadow: Mesh } {
    const mesh = MeshBuilder.CreateSphere(`ball-${id}`, { diameter: BALL.radius * 2, segments: 16 }, this.scene);
    mesh.material = this.ballMaterial;
    const entry = { mesh, shadow: blobShadow(this.scene, BALL.radius) };
    this.balls.set(id, entry);
    return entry;
  }
}
