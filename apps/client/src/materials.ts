import { Color3, StandardMaterial, type Scene } from '@babylonjs/core';

/** Owns the materials a view creates, so they are shared between meshes and disposed once with the view. */
export class Materials {
  private readonly all: StandardMaterial[] = [];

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

  create(name: string, configure: (material: StandardMaterial) => void): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    configure(material);
    this.all.push(material);
    return material;
  }

  dispose(): void {
    for (const material of this.all) material.dispose();
    this.all.length = 0;
  }
}
