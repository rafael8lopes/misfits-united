import { Color3, Mesh, MeshBuilder, Scene, type StandardMaterial } from '@babylonjs/core';
import { findCharacter, KEEPER as KEEPER_CHARACTER, type CharacterDef } from '@spf/content';
import { BALL, PLAYER, type TeamId } from '@spf/sim';
import { CharacterModel, CREST_BY_CHARACTER, type Palette } from './character-model';
import { Materials } from './materials';
import { PropsView } from './props';
import type { PlayerView, ViewState } from './view-state';

export { captureView, type ViewState } from './view-state';

export interface PlayerLook {
  readonly team: TeamId;
  readonly keeper: boolean;
  /** Id of the character in `@spf/content`. */
  readonly characterId: string;
}

const TELEPORT_DISTANCE = 4;
const OUTLINE_WIDTH = 0.02;

const OUTFIELD_COLOURS = [new Color3(1, 0.55, 0.1), new Color3(0.2, 0.55, 1)] as const;
const KEEPER_COLOURS = [new Color3(0.25, 0.85, 0.35), new Color3(0.75, 0.35, 0.95)] as const;
/** How visible a player's own team sees them while invisible. Opponents see nothing. */
const OWN_INVISIBLE_PRESENCE = 0.3;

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
  readonly model: CharacterModel;
  readonly team: TeamId;
  readonly shadow: Mesh;
  readonly ring: Mesh | undefined;
}

interface BallMeshes {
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
  private readonly ballMaterial: StandardMaterial;
  private readonly meteorMaterial: StandardMaterial;
  private readonly shadowMaterial: StandardMaterial;
  private readonly ghostPalette: [Palette, Palette];

  /** `viewerTeam` is the team of the human, who cannot see opponents that are invisible. */
  constructor(
    private readonly scene: Scene,
    looks: readonly PlayerLook[],
    controlled: number,
    private readonly viewerTeam: TeamId,
  ) {
    const materials = (this.materials = new Materials(scene));
    this.ballMaterial = materials.flat('ball', Color3.White());
    this.meteorMaterial = materials.glow('meteor', new Color3(1, 0.45, 0.1));
    this.shadowMaterial = materials.create('shadow', (m) => {
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.alpha = 0.35;
      m.backFaceCulling = false;
      m.disableLighting = true;
    });
    const ringMaterial = materials.glow('ring', Color3.Yellow());

    const cache = new Map<string, StandardMaterial>();
    const shared = (key: string, make: () => StandardMaterial): StandardMaterial => {
      let found = cache.get(key);
      if (!found) cache.set(key, (found = make()));
      return found;
    };
    const palette = (team: TeamId, keeper: boolean, character: CharacterDef | typeof KEEPER_CHARACTER): Palette => {
      const colour = (keeper ? KEEPER_COLOURS : OUTFIELD_COLOURS)[team];
      const head = Color3.FromHexString(character.color);
      return {
        kit: shared(`kit-${team}-${keeper}`, () => materials.flat(`kit-${team}-${keeper}`, colour)),
        shorts: shared(`shorts-${team}-${keeper}`, () => materials.flat(`shorts-${team}-${keeper}`, colour.scale(0.55))),
        head: shared(`head-${character.id}`, () => materials.flat(`head-${character.id}`, head)),
        hair: shared(`hair-${character.id}`, () => materials.flat(`hair-${character.id}`, head.scale(0.6))),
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
          crest: CREST_BY_CHARACTER[character.id] ?? 'none',
          bulk: 1 + (strength + health - 10) * 0.035,
          height: 1 + (speed - 5) * 0.02,
        },
        `player-${index}`,
      );

      let ring: Mesh | undefined;
      if (index === controlled) {
        ring = MeshBuilder.CreateTorus(`ring-${index}`, { diameter: PLAYER.radius * 2.6, thickness: 0.12, tessellation: 32 }, scene);
        ring.material = ringMaterial;
      }
      this.players.push({ model, team: look.team, shadow: blobShadow(scene, PLAYER.radius, this.shadowMaterial), ring });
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

      meshes.model.update(x, z, Math.atan2(player.facingX, player.facingZ), { ...player, presence: this.presence(meshes.team, player) }, dtSeconds);
      meshes.shadow.position.set(x, 0.03, z);
      meshes.shadow.setEnabled(this.presence(meshes.team, player) > 0);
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
      entry.mesh.material = ball.meteor ? this.meteorMaterial : this.ballMaterial;
      entry.shadow.position.set(x, 0.04, z);
      entry.shadow.scaling.setAll(1 / (1 + Math.max(0, y - BALL.radius) * 0.25));
    }

    for (const [id, entry] of this.balls) {
      if (seen.has(id)) continue;
      entry.mesh.dispose();
      entry.shadow.dispose();
      this.balls.delete(id);
    }

    this.props.update(current, dtSeconds);
  }

  /** Removes everything this view added to the scene. */
  dispose(): void {
    for (const { model, shadow, ring } of this.players) {
      model.dispose();
      shadow.dispose();
      ring?.dispose();
    }
    for (const entry of this.balls.values()) {
      entry.mesh.dispose();
      entry.shadow.dispose();
    }
    this.props.dispose();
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
    const mesh = MeshBuilder.CreateSphere(`ball-${id}`, { diameter: BALL.radius * 2, segments: 16 }, this.scene);
    mesh.material = this.ballMaterial;
    mesh.renderOutline = true;
    mesh.outlineColor = Color3.Black();
    mesh.outlineWidth = OUTLINE_WIDTH;
    const entry = { mesh, shadow: blobShadow(this.scene, BALL.radius, this.shadowMaterial) };
    this.balls.set(id, entry);
    return entry;
  }
}
