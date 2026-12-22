import { Color3, MeshBuilder, type Scene } from './babylon';
import { KEEPER, findCharacter } from '@spf/content';
import type { TeamId } from '@spf/sim';
import { CharacterModel, CREST_BY_CHARACTER } from './character-model';
import type { Materials } from './materials';
import { TEAM_TRIM } from './team-trim';

const SKIN_TONES: Readonly<Record<string, string>> = {
  volt: '#ffac74',
  brick: '#cd7045',
  ember: '#ffc196',
  mist: '#de915e',
  tundra: '#f19967',
  keeper: '#884323',
};

export const OUTFIELD_COLOURS = [Color3.FromHexString('#22d36b'), Color3.FromHexString('#ff4545')] as const;
const KEEPER_COLOURS = [Color3.FromHexString('#ffd233'), new Color3(0.75, 0.35, 0.95)] as const;

/** The match and the roster share the same silhouettes, outfits and lighting. */
export class PlayerModels {
  private readonly shadowMaterial;
  private readonly fabric;

  constructor(
    private readonly scene: Scene,
    private readonly materials: Materials,
  ) {
    this.shadowMaterial = materials.create('shadow', (m) => {
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.alpha = 0.35;
      m.backFaceCulling = false;
      m.disableLighting = true;
    });
    this.fabric = materials.flat('player', new Color3(0.65, 0.65, 0.65), (material) => {
      material.emissiveColor.setAll(0.43);
    });
  }

  shadow(radius: number) {
    const shadow = MeshBuilder.CreateDisc('shadow', { radius, tessellation: 24 }, this.scene);
    shadow.rotation.x = Math.PI / 2;
    shadow.material = this.shadowMaterial;
    shadow.isPickable = false;
    return shadow;
  }

  player(name: string, characterId: string, team: TeamId, keeper: boolean, shirtNumber?: number) {
    const character = findCharacter(characterId) ?? KEEPER;
    const { strength, health, speed } = character.attributes;
    return new CharacterModel(
      this.scene,
      {
        palette: {
          fabric: this.fabric,
          kit: (keeper ? KEEPER_COLOURS : OUTFIELD_COLOURS)[team],
          trim: Color3.FromHexString(TEAM_TRIM[team]),
          skin: Color3.FromHexString(SKIN_TONES[character.id] ?? '#bd896a'),
          accent: Color3.FromHexString(character.color),
        },
        keeper,
        ...(shirtNumber !== undefined && { shirtNumber }),
        crest: CREST_BY_CHARACTER[character.id] ?? 'none',
        bulk: keeper ? 1.29 : 1 + (strength + health - 10) * 0.051,
        height: 1 + (speed - 5) * 0.02,
      },
      name,
      this.materials,
    );
  }
}
