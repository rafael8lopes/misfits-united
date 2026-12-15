import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene } from './babylon';
import type { Materials } from './materials';

const TEXTURE_HEIGHT = 96;
const FONT = `800 64px Barlow, system-ui, sans-serif`;
const PADDING = 24;
/** Text baseline that centres a 60px font in the texture. */
const BASELINE = 70;
/** Height of the label in metres. Its width follows the length of the name. */
const PLATE_HEIGHT = 0.8;

/** A nickname that floats over a character and always faces the camera. */
export class Nameplate {
  private readonly mesh: Mesh;
  private readonly texture: DynamicTexture;

  constructor(scene: Scene, materials: Materials, name: string, colour: Color3) {
    const measure = new DynamicTexture('nameplate-measure', { width: 8, height: 8 }, scene);
    const measureContext = measure.getContext();
    measureContext.font = FONT;
    const textWidth = Math.ceil(measureContext.measureText(name).width);
    const width = textWidth + PADDING * 2;
    measure.dispose();

    this.texture = new DynamicTexture(`nameplate-${name}`, { width, height: TEXTURE_HEIGHT }, scene, false);
    this.texture.hasAlpha = true;
    const context = this.texture.getContext();
    context.clearRect(0, 0, width, TEXTURE_HEIGHT);
    context.font = FONT;
    context.fillStyle = '#06151b';
    context.beginPath();
    context.moveTo(12, 0);
    context.lineTo(width, 0);
    context.lineTo(width - 12, TEXTURE_HEIGHT);
    context.lineTo(0, TEXTURE_HEIGHT);
    context.fill();
    context.fillStyle = Color3.Lerp(colour, Color3.White(), 0.35).toHexString();
    context.fillText(name, PADDING, BASELINE);
    this.texture.update();

    this.mesh = MeshBuilder.CreatePlane('nameplate', { width: (PLATE_HEIGHT * width) / TEXTURE_HEIGHT, height: PLATE_HEIGHT }, scene);
    this.mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.mesh.isPickable = false;
    this.mesh.material = materials.create(`nameplate-${name}`, (material) => {
      material.diffuseTexture = this.texture;
      material.useAlphaFromDiffuseTexture = true;
      material.emissiveColor = Color3.White();
      material.disableLighting = true;
      material.backFaceCulling = false;
    });
  }

  /** `presence` follows the character: translucent while a teammate is invisible, hidden for an invisible opponent. */
  place(x: number, y: number, z: number, presence: number): void {
    this.mesh.setEnabled(presence > 0);
    this.mesh.visibility = presence;
    this.mesh.position.set(x, y, z);
  }

  dispose(): void {
    this.mesh.dispose();
    this.texture.dispose();
  }
}
