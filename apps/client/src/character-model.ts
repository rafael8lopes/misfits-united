import { Color3, Mesh, MeshBuilder, TransformNode, type Scene, type StandardMaterial } from '@babylonjs/core';
import type { ActionKind } from '@spf/sim';
import type { Materials } from './materials';
import { createStarMesh } from './props';

export type Crest = 'none' | 'spikes' | 'bolt' | 'flat' | 'halo' | 'beanie';

/** Silhouette details for each roster character. The simulation never reads these. */
export const CREST_BY_CHARACTER: Readonly<Record<string, Crest>> = {
  volt: 'bolt',
  brick: 'flat',
  ember: 'spikes',
  mist: 'halo',
  tundra: 'beanie',
};

export interface Palette {
  readonly kit: StandardMaterial;
  readonly shorts: StandardMaterial;
  readonly head: StandardMaterial;
  readonly hair: StandardMaterial;
}

export interface CharacterLook {
  readonly palette: Palette;
  readonly crest: Crest;
  /** 1 is average. Wider for strong and tough characters. */
  readonly bulk: number;
  /** 1 is average. Taller for fast characters. */
  readonly height: number;
}

export interface Pose {
  readonly speed: number;
  readonly action: ActionKind | 'none';
  readonly charging: boolean;
  readonly kicking: boolean;
  /** Asking for a pass: waves an arm and shows a marker overhead. */
  readonly calling: boolean;
  readonly down: boolean;
  readonly immune: boolean;
  readonly shield: boolean;
  readonly star: boolean;
  /** 1 for fully visible, lower for translucent, 0 for hidden. */
  readonly presence: number;
}

const HIP_HEIGHT = 0.85;
const SHOULDER_HEIGHT = 1.5;
const OUTLINE_WIDTH = 0.025;
const STRIDE_RATE = 1.5;
const SPIN_RATE = 20;

/**
 * A stylised character built from boxes and spheres and posed in code: legs and arms swing with speed, and tackles,
 * kicks and knockdowns have their own poses. Flat colours with a black outline give the toon look. A skinned model
 * from the art track replaces this behind the same `update` call.
 */
export class CharacterModel {
  private readonly root: TransformNode;
  private readonly body: TransformNode;
  private readonly legs: readonly [TransformNode, TransformNode];
  private readonly arms: readonly [TransformNode, TransformNode];
  private readonly shieldBubble: Mesh;
  private readonly starMarker: Mesh;
  private readonly callMarker: Mesh;
  private clock = 0;
  private readonly meshes: Mesh[] = [];
  private phase = 0;
  private spin = 0;
  private appliedPresence = 1;

  constructor(
    scene: Scene,
    private readonly materials: Materials,
    look: CharacterLook,
    name: string,
  ) {
    const { palette, bulk, height } = look;
    this.root = new TransformNode(name, scene);
    this.root.scaling.set(1, height, 1);
    this.body = new TransformNode(`${name}-body`, scene);
    this.body.parent = this.root;

    const sock = this.materials.flat('sock', Color3.White());
    const boot = this.materials.flat('boot', new Color3(0.12, 0.12, 0.14));

    const leg = (side: -1 | 1): TransformNode => {
      const pivot = this.pivot(`${name}-leg`, side * 0.2 * bulk, HIP_HEIGHT);
      this.box(`${name}-shin`, pivot, [0.26, 0.7, 0.28], [0, -0.35, 0], sock);
      this.box(`${name}-boot`, pivot, [0.3, 0.16, 0.44], [0, -0.77, 0.07], boot);
      return pivot;
    };
    const arm = (side: -1 | 1): TransformNode => {
      const pivot = this.pivot(`${name}-arm`, side * 0.52 * bulk, SHOULDER_HEIGHT);
      this.box(`${name}-sleeve`, pivot, [0.22, 0.65, 0.22], [0, -0.32, 0], palette.kit);
      return pivot;
    };
    this.legs = [leg(-1), leg(1)];
    this.arms = [arm(-1), arm(1)];

    this.box(`${name}-shorts`, this.body, [0.8 * bulk, 0.34, 0.5], [0, 0.95, 0], palette.shorts);
    this.box(`${name}-torso`, this.body, [0.86 * bulk, 0.72, 0.52], [0, 1.28, 0], palette.kit);

    const head = MeshBuilder.CreateSphere(`${name}-head`, { diameter: 0.7, segments: 12 }, scene);
    head.parent = this.body;
    head.position.set(0, 1.95, 0);
    head.material = palette.head;
    this.outline(head);
    this.box(`${name}-nose`, head, [0.14, 0.14, 0.14], [0, -0.02, 0.35], palette.head);
    this.addCrest(scene, head, look.crest, palette.hair, name);

    this.shieldBubble = MeshBuilder.CreateSphere(`${name}-shield`, { diameter: 2.6, segments: 16 }, scene);
    this.shieldBubble.parent = this.root;
    this.shieldBubble.position.y = 1.1;
    this.shieldBubble.material = this.materials.glow('shield-bubble', new Color3(0.45, 0.85, 1), 0.28);
    this.shieldBubble.isPickable = false;
    this.shieldBubble.setEnabled(false);

    this.starMarker = createStarMesh(scene, `${name}-star`, this.materials.glow('star-marker', new Color3(1, 0.85, 0.2)), 0.35);
    this.starMarker.parent = this.root;
    this.starMarker.position.y = 3.1;
    this.starMarker.setEnabled(false);

    this.callMarker = MeshBuilder.CreateCylinder(
      `${name}-call`,
      { diameterTop: 1.0, diameterBottom: 0, height: 0.85, tessellation: 4 },
      scene,
    );
    this.callMarker.parent = this.root;
    this.callMarker.material = this.materials.glow('call-marker', new Color3(0.3, 1, 0.45));
    this.callMarker.isPickable = false;
    this.callMarker.setEnabled(false);
  }

  /** Places and poses the character. `yaw` is the direction it faces, in radians. */
  update(x: number, z: number, yaw: number, pose: Pose, dtSeconds: number): void {
    this.root.position.set(x, 0, z);

    this.clock += dtSeconds;
    this.phase += pose.speed * dtSeconds * STRIDE_RATE;
    const amplitude = Math.min(1, pose.speed / 8) * 0.9;
    const swing = Math.sin(this.phase) * amplitude;

    let lean = Math.min(1, pose.speed / 10) * 0.18;
    let drop = 0;
    let legR = -swing;
    const legL = swing;
    let armR = swing * 0.8;
    let armL = -swing * 0.8;

    if (pose.charging) legR = 0.9;
    if (pose.kicking) legR = -1.3;

    switch (pose.action) {
      case 'standing':
        legR = -1.2;
        lean = 0.15;
        break;
      case 'slide':
        lean = -1.15;
        drop = 0.35;
        legR = -0.3;
        break;
      case 'shoulder':
        lean = 0.5;
        armL = armR = -0.6;
        break;
      case 'dash':
        lean = 0.4;
        break;
      case 'lightning':
        lean = 0.65;
        armL = armR = 1.0;
        break;
      case 'spin':
        this.spin += dtSeconds * SPIN_RATE;
        break;
      case 'none':
        break;
    }
    if (pose.action !== 'spin') this.spin = 0;
    if (pose.calling && pose.action === 'none') armR = -2.6 + Math.sin(this.clock * 12) * 0.35;

    this.root.rotation.y = yaw + this.spin;
    this.body.rotation.x = pose.down ? Math.PI / 2 : lean;
    this.body.position.y = pose.down ? 0.65 : drop;
    this.body.position.z = pose.down ? -0.4 : 0;
    this.legs[0].rotation.x = pose.down ? 0 : legL;
    this.legs[1].rotation.x = pose.down ? 0 : legR;
    this.arms[0].rotation.x = pose.down ? 0 : armL;
    this.arms[1].rotation.x = pose.down ? 0 : armR;

    this.shieldBubble.setEnabled(pose.shield);
    this.starMarker.setEnabled(pose.star);
    this.starMarker.rotation.y += dtSeconds * 3;

    this.callMarker.setEnabled(pose.calling && !pose.down);
    this.callMarker.position.y = (pose.star ? 3.9 : 3.2) + Math.sin(this.clock * 8) * 0.15;
    this.setPresence(pose.immune ? Math.min(pose.presence, 0.6) : pose.presence);
  }

  dispose(): void {
    this.root.dispose();
    this.meshes.length = 0;
  }

  private setPresence(presence: number): void {
    if (presence === this.appliedPresence) return;
    this.appliedPresence = presence;
    this.root.setEnabled(presence > 0);
    for (const mesh of this.meshes) mesh.visibility = presence;
  }

  private pivot(name: string, x: number, y: number): TransformNode {
    const node = new TransformNode(name, this.root.getScene());
    node.parent = this.body;
    node.position.set(x, y, 0);
    return node;
  }

  private box(
    name: string,
    parent: TransformNode | Mesh,
    size: readonly [number, number, number],
    position: readonly [number, number, number],
    material: StandardMaterial,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, this.root.getScene());
    mesh.parent = parent;
    mesh.position.set(...position);
    mesh.material = material;
    this.outline(mesh);
    return mesh;
  }

  private outline(mesh: Mesh): void {
    mesh.renderOutline = true;
    mesh.outlineColor = Color3.Black();
    mesh.outlineWidth = OUTLINE_WIDTH;
    mesh.isPickable = false;
    this.meshes.push(mesh);
  }

  private addCrest(scene: Scene, head: Mesh, crest: Crest, material: StandardMaterial, name: string): void {
    const add = (mesh: Mesh, x: number, y: number, z: number, rotX = 0, rotZ = 0): void => {
      mesh.parent = head;
      mesh.position.set(x, y, z);
      mesh.rotation.set(rotX, 0, rotZ);
      mesh.material = material;
      this.outline(mesh);
    };

    switch (crest) {
      case 'spikes':
        for (const x of [-0.17, 0, 0.17]) {
          add(MeshBuilder.CreateCylinder(`${name}-spike`, { diameterTop: 0, diameterBottom: 0.2, height: 0.42, tessellation: 6 }, scene), x, 0.42, 0, 0, -x);
        }
        break;
      case 'bolt':
        add(MeshBuilder.CreateCylinder(`${name}-bolt`, { diameterTop: 0, diameterBottom: 0.34, height: 0.7, tessellation: 5 }, scene), 0, 0.38, -0.25, -1.1);
        break;
      case 'flat':
        add(MeshBuilder.CreateBox(`${name}-flat`, { width: 0.5, height: 0.16, depth: 0.5 }, scene), 0, 0.36, 0);
        break;
      case 'halo':
        add(MeshBuilder.CreateTorus(`${name}-halo`, { diameter: 0.6, thickness: 0.07, tessellation: 24 }, scene), 0, 0.6, 0);
        break;
      case 'beanie': {
        add(MeshBuilder.CreateSphere(`${name}-beanie`, { diameter: 0.76, segments: 10, slice: 0.5 }, scene), 0, 0.08, 0);
        add(MeshBuilder.CreateSphere(`${name}-pom`, { diameter: 0.2, segments: 8 }, scene), 0, 0.46, 0);
        break;
      }
      case 'none':
        break;
    }
  }
}
