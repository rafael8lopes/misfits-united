import { Color3, StandardMaterial, Texture, type Scene } from './babylon';

/** Owns the materials a view creates, so they are shared between meshes and disposed once with the view. */
export class Materials {
  private readonly all: StandardMaterial[] = [];
  private readonly decals = new Map<string, StandardMaterial>();

  constructor(private readonly scene: Scene) {}

  /** A flat, unlit-looking material: the toon look comes from flat colour plus black outlines. */
  flat(name: string, colour: Color3, configure?: (material: StandardMaterial) => void): StandardMaterial {
    return this.create(name, (material) => {
      material.diffuseColor = colour;
      material.specularColor = Color3.Black();
      configure?.(material);
    });
  }

  glow(name: string, colour: Color3, alpha = 1): StandardMaterial {
    return this.create(name, (material) => {
      material.emissiveColor = colour;
      material.disableLighting = true;
      material.alpha = alpha;
    });
  }

  /** Share the same transparent print across pitch props and player markers. */
  decal(name: string, src: string): StandardMaterial {
    const cached = this.decals.get(src);
    if (cached) return cached;
    const material = this.create(name, (m) => {
      const texture = new Texture(src, this.scene);
      texture.hasAlpha = true;
      texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      m.diffuseTexture = texture;
      m.useAlphaFromDiffuseTexture = true;
      m.emissiveColor = Color3.White();
      m.disableLighting = true;
    });
    this.decals.set(src, material);
    return material;
  }

  create(name: string, configure: (material: StandardMaterial) => void): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    configure(material);
    this.all.push(material);
    return material;
  }

  dispose(): void {
    for (const decal of this.decals.values()) decal.diffuseTexture?.dispose();
    this.decals.clear();
    for (const material of this.all) material.dispose();
    this.all.length = 0;
  }
}
