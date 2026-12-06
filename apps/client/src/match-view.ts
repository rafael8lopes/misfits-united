import { Color3, type DynamicTexture, Space, Vector3, Mesh, MeshBuilder, Scene, TransformNode, VertexData, type StandardMaterial } from '@babylonjs/core';
import { findCharacter, KEEPER as KEEPER_CHARACTER, type CharacterDef } from '@spf/content';
import { BALL, PLAYER, type PlayerLook, type PlayerView, type TeamId, type ViewState } from '@spf/sim';
import { CharacterModel, CREST_BY_CHARACTER, type Palette } from './character-model';
import { createFootballTexture } from './football-texture';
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

    const cache = new Map<string, StandardMaterial>();
    const shared = (key: string, make: () => StandardMaterial): StandardMaterial => {
      let found = cache.get(key);
      if (!found) cache.set(key, (found = make()));
      return found;
    };
    const palette = (team: TeamId, keeper: boolean, character: CharacterDef | typeof KEEPER_CHARACTER): Palette => {
      const colour = (keeper ? KEEPER_COLOURS : OUTFIELD_COLOURS)[team];
      const skin = Color3.FromHexString(SKIN_TONES[character.id] ?? '#bd896a');
      return {
        kit: shared(`kit-${team}-${keeper}`, () => materials.flat(`kit-${team}-${keeper}`, colour)),
        shorts: shared(`shorts-${team}-${keeper}`, () => materials.flat(`shorts-${team}-${keeper}`, Color3.FromHexString('#243639'))),
        head: shared(`head-${character.id}`, () => materials.flat(`head-${character.id}`, skin)),
        hair: shared(`hair-${character.id}`, () => materials.flat(`hair-${character.id}`, Color3.FromHexString(character.color))),
      };
    };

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

  update(previous: ViewState, current: ViewState, alpha: number, dtSeconds: number): void {
    current.players.forEach((player, index) => {
      const meshes = this.players[index];
      const before = previous.players[index] ?? player;
      if (!meshes) return;

      const t = blend(before, player, alpha);
      const x = lerp(before.x, player.x, t);
      const z = lerp(before.z, player.z, t);

      const presence = this.presence(meshes.team, player);
      const yaw = Math.atan2(player.facingX, player.facingZ);
      meshes.model.update(x, z, yaw, { ...player, presence }, dtSeconds);
      meshes.shadow.position.set(x, 0.03, z);
      meshes.shadow.setEnabled(presence > 0);
      meshes.ring?.position.set(x, 0.05, z);
      if (meshes.aim) {
        meshes.aim.setEnabled(player.carrying && !player.down);
        meshes.aim.position.set(x, AIM_HEIGHT, z);
        meshes.aim.rotation.y = yaw;
      }
      meshes.nameplate?.place(x, nameplateHeight(player), z, presence);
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

    this.props.update(current, dtSeconds);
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
