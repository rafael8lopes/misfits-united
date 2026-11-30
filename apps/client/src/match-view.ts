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

/** Interpolation factor between two states, snapping when the object teleported (kick-off reset, goal). */
function blend(before: { x: number; z: number }, after: { x: number; z: number }, alpha: number): number {
  return Math.hypot(after.x - before.x, after.z - before.z) > TELEPORT_DISTANCE ? 1 : alpha;
}

function blobShadow(scene: Scene, radius: number, material: StandardMaterial): Mesh {
  const shadow = MeshBuilder.CreateDisc('shadow', { radius, tessellation: 24 }, scene);
  shadow.rotation.x = Math.PI / 2;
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
  /** Shared by every mesh of the same kind and disposed once with the view. */
  private readonly materials: StandardMaterial[] = [];
  private readonly ballMaterial: StandardMaterial;
  private readonly shadowMaterial: StandardMaterial;

  constructor(
    private readonly scene: Scene,
    looks: readonly PlayerLook[],
    controlled: number,
  ) {
    this.ballMaterial = this.material('ball', (m) => {
      m.diffuseColor = Color3.White();
      m.specularColor = new Color3(0.3, 0.3, 0.3);
    });
    this.shadowMaterial = this.material('shadow', (m) => {
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.alpha = 0.35;
      m.backFaceCulling = false;
      m.disableLighting = true;
    });
    const kit = (name: string, colour: Color3): StandardMaterial =>
      this.material(name, (m) => {
        m.diffuseColor = colour;
        m.specularColor = Color3.Black();
      });
    const kits = {
      outfield: [kit('kit-home', OUTFIELD_COLOURS[0]), kit('kit-away', OUTFIELD_COLOURS[1])],
      keeper: [kit('kit-home-keeper', KEEPER_COLOURS[0]), kit('kit-away-keeper', KEEPER_COLOURS[1])],
    } as const;
    const ringMaterial = this.material('ring', (m) => {
      m.emissiveColor = Color3.Yellow();
      m.disableLighting = true;
    });

    looks.forEach((look, index) => {
      const material = kits[look.keeper ? 'keeper' : 'outfield'][look.team];
      const body = MeshBuilder.CreateCapsule(`player-${index}`, { height: PLAYER_HEIGHT, radius: BODY_RADIUS }, scene);
      body.material = material;

      const nose = MeshBuilder.CreateBox(`nose-${index}`, { width: 0.3, height: 0.3, depth: 0.5 }, scene);
      nose.parent = body;
      nose.position.set(0, 0.5, BODY_RADIUS);
      nose.material = material;

      let ring: Mesh | undefined;
      if (index === controlled) {
        ring = MeshBuilder.CreateTorus(`ring-${index}`, { diameter: PLAYER.radius * 2.6, thickness: 0.12, tessellation: 32 }, scene);
        ring.material = ringMaterial;
      }

      this.players.push({ body, shadow: blobShadow(scene, PLAYER.radius, this.shadowMaterial), ring });
    });
  }

  private material(name: string, configure: (material: StandardMaterial) => void): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    configure(material);
    this.materials.push(material);
    return material;
  }

  update(previous: ViewState, current: ViewState, alpha: number): void {
    current.players.forEach((player, index) => {
      const meshes = this.players[index];
      const before = previous.players[index] ?? player;
      if (!meshes) return;

      const t = blend(before, player, alpha);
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

      const t = blend(before, ball, alpha);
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
    for (const { body, shadow, ring } of this.players) {
      body.dispose();
      shadow.dispose();
      ring?.dispose();
    }
    for (const entry of this.balls.values()) {
      entry.mesh.dispose();
      entry.shadow.dispose();
    }
    for (const material of this.materials) material.dispose();
    this.balls.clear();
    this.players.length = 0;
    this.materials.length = 0;
  }

  private createBall(id: number): { mesh: Mesh; shadow: Mesh } {
    const mesh = MeshBuilder.CreateSphere(`ball-${id}`, { diameter: BALL.radius * 2, segments: 16 }, this.scene);
    mesh.material = this.ballMaterial;
    const entry = { mesh, shadow: blobShadow(this.scene, BALL.radius, this.shadowMaterial) };
    this.balls.set(id, entry);
    return entry;
  }
}
