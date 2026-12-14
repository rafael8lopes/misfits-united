import { TEAM_TRIM } from './team-trim';
import { Color4, ParticleSystem, RawTexture, Color3, type DynamicTexture, Space, Vector3, Mesh, MeshBuilder, Scene, TransformNode, VertexData, type StandardMaterial } from '@babylonjs/core';
import { findCharacter, KEEPER as KEEPER_CHARACTER, type CharacterDef } from '@spf/content';
import { attackSign, DEFAULT_ARENA, type SimEvent, BALL, PLAYER, type PlayerLook, type PlayerView, type TeamId, type ViewState } from '@spf/sim';
import { CharacterModel, CREST_BY_CHARACTER, type Palette } from './character-model';
import { createFootballTexture } from './football-texture';
import type { GoalCelebration } from './goal-celebration';
import type { MatchSource } from './match-source';
import { Materials } from './materials';
import { Nameplate } from './nameplate';
import { PropsView } from './props';
import { syncById } from './sync';

const TELEPORT_DISTANCE = 4;
const OUTLINE_WIDTH = 0.02;

const SKIN_TONES: Readonly<Record<string, string>> = {
  volt: '#a9653d', brick: '#73432e', ember: '#ce8965', mist: '#d99b82', tundra: '#edb89a',
};

const OUTFIELD_COLOURS = [Color3.FromHexString('#22d36b'), Color3.FromHexString('#ff4545')] as const;
const KEEPER_COLOURS = [Color3.FromHexString('#ffd233'), new Color3(0.75, 0.35, 0.95)] as const;
/** How visible a player's own team sees them while invisible. Opponents see nothing. */
const OWN_INVISIBLE_PRESENCE = 0.3;
/** The selection ring under the human's player. */
const MARKER_COLOUR = Color3.Yellow();

/** The aim arrow starts just past the carried ball and lies flat on the grass, above the shadows and the ring. */
const AIM_START = PLAYER.carryDistance + BALL.radius + 0.1;
const AIM_HEIGHT = 0.06;

/** Nameplate heights, raised to clear the star and the pass-call markers above a character. */
const NAMEPLATE_HEIGHT = 2.8;
const NAMEPLATE_OVER_STAR = 3.7;
const NAMEPLATE_OVER_CALL = 4.0;
const NAMEPLATE_OVER_BOTH = 4.7;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function nameplateHeight(player: PlayerView): number {
  const calling = player.calling && !player.down;
  if (calling) return player.star ? NAMEPLATE_OVER_BOTH : NAMEPLATE_OVER_CALL;
  return player.star ? NAMEPLATE_OVER_STAR : NAMEPLATE_HEIGHT;
}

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

/** A ground marker pointing along local +Z, with a dark rim and a two-tone face. */
function aimArrow(scene: Scene, materials: Materials): TransformNode {
  const pivot = new TransformNode('aim-pivot', scene);
  const arrowTriangles = [0, 1, 2, 0, 2, 4, 2, 3, 4, 0, 4, 6, 0, 6, 7, 6, 4, 5];
  const layer = (name: string, colour: Color3, height: number, points: [number, number][], indices: number[]): void => {
    const data = new VertexData();
    data.positions = points.flatMap(([x, z]) => [x, height, AIM_START + z]);
    data.indices = indices;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.material = materials.glow(name, colour);
    mesh.material.backFaceCulling = false;
    mesh.isPickable = false;
    mesh.parent = pivot;
  };

  // Both outlines run from the tip around the swept shoulders and the notched tail.
  layer('aim-arrow', Color3.FromHexString('#282018'), 0, [
    [0, 1.32], [0.43, 0.51], [0.18, 0.59], [0.11, 0], [0, 0.12], [-0.11, 0], [-0.18, 0.59], [-0.43, 0.51],
  ], arrowTriangles);
  layer('aim-arrow-face', Color3.FromHexString('#ffc52f'), 0.012, [
    [0, 1.18], [0.33, 0.60], [0.13, 0.67], [0.07, 0.12], [0, 0.19], [-0.07, 0.12], [-0.13, 0.67], [-0.33, 0.60],
  ], arrowTriangles);
  layer('aim-arrow-highlight', Color3.FromHexString('#fff3a0'), 0.024, [
    [0, 1.18], [0.33, 0.60], [0, 0.72],
  ], [0, 1, 2]);

  pivot.setEnabled(false);
  return pivot;
}

interface PlayerMeshes {
  readonly model: CharacterModel;
  readonly team: TeamId;
  readonly shadow: Mesh;
  readonly ring: Mesh | undefined;
  /** Shows where a pass or shot will go. Only the human's player has one. */
  readonly aim: TransformNode | undefined;
  /** The nickname of the human playing this character online. */
  readonly nameplate: Nameplate | undefined;
}

interface BallMeshes {
  placed: boolean;
  readonly mesh: Mesh;
  readonly shadow: Mesh;
}

function characterOf(look: PlayerLook): CharacterDef | typeof KEEPER_CHARACTER {
  return findCharacter(look.characterId) ?? KEEPER_CHARACTER;
}

/** Draws players, balls and power props, interpolating between the last two simulation states. */
export class MatchView {
  private readonly players: PlayerMeshes[] = [];
  private readonly balls = new Map<number, BallMeshes>();
  private readonly materials: Materials;
  private readonly props: PropsView;
  private readonly ballTexture: DynamicTexture;
  private readonly ballMaterial: StandardMaterial;
  private readonly meteorMaterial: StandardMaterial;
  private readonly shadowMaterial: StandardMaterial;
  private readonly ghostPalette: [Palette, Palette];

  /** `viewerTeam` is the team of the human, who cannot see opponents that are invisible. */
  constructor(
    private readonly scene: Scene,
    { looks, controlled, nicknames }: Pick<MatchSource, 'looks' | 'controlled' | 'nicknames'>,
    private readonly viewerTeam: TeamId,
  ) {
    const materials = (this.materials = new Materials(scene));
    this.ballTexture = createFootballTexture(scene);
    this.ballMaterial = materials.create('ball', (material) => {
      material.diffuseTexture = this.ballTexture;
      material.specularColor = new Color3(0.25, 0.25, 0.25);
      material.specularPower = 28;
    });
    this.meteorMaterial = materials.glow('meteor', new Color3(1, 0.45, 0.1));
    this.shadowMaterial = materials.create('shadow', (m) => {
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.alpha = 0.35;
      m.backFaceCulling = false;
      m.disableLighting = true;
    });
    const ringMaterial = materials.glow('ring', MARKER_COLOUR);

    // A soft fill keeps faces and team colours readable on the side facing away from the sun.
    const fabric = materials.flat('player', new Color3(0.65, 0.65, 0.65), (material) => {
      material.emissiveColor.setAll(0.43);
    });
    const palette = (team: TeamId, keeper: boolean, character: CharacterDef | typeof KEEPER_CHARACTER): Palette => ({
      fabric,
      kit: (keeper ? KEEPER_COLOURS : OUTFIELD_COLOURS)[team],
      trim: Color3.FromHexString(TEAM_TRIM[team]),
      skin: Color3.FromHexString(SKIN_TONES[character.id] ?? '#bd896a'),
      accent: Color3.FromHexString(character.color),
    });

    looks.forEach((look, index) => {
      const character = characterOf(look);
      const { strength, health, speed } = character.attributes;
      const model = new CharacterModel(
        scene,
        materials,
        {
          palette: palette(look.team, look.keeper, character),
          keeper: look.keeper,
          shirtNumber: index + 1,
          crest: CREST_BY_CHARACTER[character.id] ?? 'none',
          bulk: 1 + (strength + health - 10) * 0.035,
          height: 1 + (speed - 5) * 0.02,
        },
        `player-${index}`,
      );

      let ring: Mesh | undefined;
      let aim: TransformNode | undefined;
      if (index === controlled) {
        ring = MeshBuilder.CreateTorus(`ring-${index}`, { diameter: PLAYER.radius * 2.6, thickness: 0.12, tessellation: 32 }, scene);
        ring.material = ringMaterial;
        aim = aimArrow(scene, materials);
      }
      const nickname = nicknames[index];
      const nameplate = nickname ? new Nameplate(scene, materials, nickname, OUTFIELD_COLOURS[look.team]) : undefined;
      this.players.push({ model, team: look.team, shadow: blobShadow(scene, PLAYER.radius, this.shadowMaterial), ring, aim, nameplate });
    });

    this.ghostPalette = [0, 1].map((team) => palette(team as TeamId, false, KEEPER_CHARACTER)) as [Palette, Palette];
    this.props = new PropsView(scene, materials, (team, name) => this.ghost(team, name));
  }

  update(previous: ViewState, current: ViewState, alpha: number, dtSeconds: number, celebration?: GoalCelebration): void {
    current.players.forEach((player, index) => {
      const meshes = this.players[index];
      const before = previous.players[index] ?? player;
      if (!meshes) return;

      const t = blend(before, player, alpha);
      const x = lerp(before.x, player.x, t);
      const z = lerp(before.z, player.z, t);

      const presence = this.presence(meshes.team, player);
      const yaw = Math.atan2(player.facingX, player.facingZ);
      const reaction = celebration?.pose(index, player, yaw);
      meshes.model.update(x, z, reaction?.yaw ?? yaw, { ...player, presence }, dtSeconds, reaction?.pose);
      meshes.shadow.position.set(x, 0.03, z);
      meshes.shadow.setEnabled(presence > 0);
      meshes.ring?.position.set(x, 0.05, z);
      meshes.ring?.setEnabled(!celebration);
      if (meshes.aim) {
        meshes.aim.setEnabled(!celebration && player.carrying && !player.down);
        meshes.aim.position.set(x, AIM_HEIGHT, z);
        meshes.aim.rotation.y = yaw;
      }
      meshes.nameplate?.place(x, nameplateHeight(player), z, celebration ? 0 : presence);
    });

    syncById(
      this.balls,
      current.balls,
      (ball) => this.createBall(ball.id),
      (entry, ball) => {
        const before = previous.balls.find((b) => b.id === ball.id) ?? ball;
        const t = blend(before, ball, alpha);
        const x = lerp(before.x, ball.x, t);
        const y = lerp(before.y, ball.y, t);
        const z = lerp(before.z, ball.z, t);

        const dx = x - entry.mesh.position.x;
        const dz = z - entry.mesh.position.z;
        const travel = Math.hypot(dx, dz);
        if (entry.placed && travel > 0 && travel < TELEPORT_DISTANCE) {
          entry.mesh.rotate(new Vector3(dz / travel, 0, -dx / travel), travel / BALL.radius, Space.WORLD);
        }
        entry.placed = true;
        entry.mesh.position.set(x, y, z);
        entry.mesh.material = ball.meteor ? this.meteorMaterial : this.ballMaterial;
        entry.shadow.position.set(x, 0.04, z);
        entry.shadow.scaling.setAll(1 / (1 + Math.max(0, y - BALL.radius) * 0.25));
      },
      (entry) => {
        entry.mesh.dispose();
        entry.shadow.dispose();
      },
    );

    this.props.update(celebration ? { ...current, pickups: [], walls: [], decoys: [] } : current, dtSeconds);
  }

  private readonly bursts = new Set<ParticleSystem>();

  showEvents(events: readonly SimEvent[], view: ViewState): void {
    for (const event of events) {
      if (event.type === 'goal') {
        const z = attackSign(event.team) * DEFAULT_ARENA.halfLength;
        this.burst('goal', new Vector3(0, 0.6, z), OUTFIELD_COLOURS[event.team]);
        const id = view.goal?.scorerId;
        const scorer = id == null ? undefined : view.players[id];
        if (scorer) this.burst('celebration', new Vector3(scorer.x, 0.3, scorer.z), Color3.FromHexString('#ffbc22'));
      } else if (event.type === 'powerUp' || event.type === 'signature') {
        const player = view.players[event.playerId];
        const model = this.players[event.playerId];
        if (!player || !model || !this.presence(model.team, player)) continue;
        const colour = event.type === 'signature' ? Color3.FromHexString('#ffbd21') : Color3.FromHexString('#27dbff');
        this.burst(event.type, new Vector3(player.x, 0.4, player.z), colour);
      }
    }
  }

  private burst(kind: 'goal' | 'celebration' | 'powerUp' | 'signature', origin: Vector3, colour: Color3): void {
    const close = kind === 'celebration';
    const goal = kind === 'goal' || close;
    const count = { goal: 100, celebration: 54, signature: 44, powerUp: 24 }[kind];
    const particles = new ParticleSystem(kind, count, this.scene);
    this.bursts.add(particles);
    particles.onDisposeObservable.addOnce(() => this.bursts.delete(particles));
    particles.disposeOnStop = true;
    particles.manualEmitCount = count;
    particles.emitter = origin;
    // A white texel tinted by the system makes each spinning particle a slip of confetti.
    particles.particleTexture = RawTexture.CreateRGBATexture(
      new Uint8Array([255, 255, 255, 255]), 1, 1, this.scene, false,
    );
    particles.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    particles.color1 = new Color4(colour.r, colour.g, colour.b, 1);
    particles.color2 = new Color4(1, 1, 1, 1);
    particles.colorDead = new Color4(colour.r, colour.g, colour.b, 0);
    const width = close ? 2 : goal ? DEFAULT_ARENA.goalHalfWidth : 0.45;
    particles.minEmitBox = new Vector3(-width, 0, -0.35);
    particles.maxEmitBox = new Vector3(width, 0, 0.35);
    particles.direction1 = new Vector3(-3, goal ? 5 : 2, -3);
    particles.direction2 = new Vector3(3, goal ? 10 : 6, 3);
    particles.gravity = new Vector3(0, -10, 0);
    particles.minSize = close ? 0.06 : 0.12;
    particles.maxSize = close ? 0.13 : goal ? 0.32 : 0.22;
    particles.minScaleX = 0.35;
    particles.maxScaleX = 0.55;
    particles.minAngularSpeed = -9;
    particles.maxAngularSpeed = 9;
    particles.updateSpeed = 1 / 60;
    particles.minLifeTime = goal ? 0.85 : 0.3;
    particles.maxLifeTime = goal ? 1.65 : 0.65;
    particles.start();
  }

  /** Removes everything this view added to the scene. */
  dispose(): void {
    for (const { model, shadow, ring, aim, nameplate } of this.players) {
      model.dispose();
      shadow.dispose();
      ring?.dispose();
      aim?.dispose();
      nameplate?.dispose();
    }
    for (const entry of this.balls.values()) {
      entry.mesh.dispose();
      entry.shadow.dispose();
    }
    for (const burst of this.bursts) burst.dispose();
    this.props.dispose();
    this.ballTexture.dispose();
    this.materials.dispose();
    this.balls.clear();
    this.players.length = 0;
  }

  private presence(team: TeamId, player: PlayerView): number {
    if (!player.invisible) return 1;
    return team === this.viewerTeam ? OWN_INVISIBLE_PRESENCE : 0;
  }

  private ghost(team: TeamId, name: string): CharacterModel {
    const palette = this.ghostPalette[team];
    return new CharacterModel(this.scene, this.materials, { palette, crest: 'none', bulk: 1, height: 1 }, name);
  }

  private createBall(id: number): BallMeshes {
    const mesh = MeshBuilder.CreateSphere(`ball-${id}`, { diameter: BALL.radius * 2, segments: 24 }, this.scene);
    mesh.material = this.ballMaterial;
    mesh.renderOutline = true;
    mesh.outlineColor = Color3.Black();
    mesh.outlineWidth = OUTLINE_WIDTH;
    return { mesh, shadow: blobShadow(this.scene, BALL.radius, this.shadowMaterial), placed: false };
  }
}
