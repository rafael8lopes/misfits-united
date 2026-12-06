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
  readonly keeper?: boolean;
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
  /** Fraction of the knockdown still to go: the dizzy stars count it down. */
  readonly downLeft: number;
  /** Fraction of a missed-tackle freeze still to go: the ice block melts with it. */
  readonly frozen: number;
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
/** How fast a knocked-down character falls over and gets back up, in poses per second. */
const FALL_RATE = 7;
const GET_UP_RATE = 4;
const DIZZY_STARS = 3;
const DIZZY_RADIUS = 0.5;
const DIZZY_RATE = 5;
/** Where the head lies once the body has fallen forward. */
const FALLEN_HEAD = { y: 0.75, z: 1.5 } as const;
/** In the last part of a knockdown the character wriggles, about to get up. */
const GETTING_UP = 0.2;
const ICE_HEIGHT = 1.5;

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);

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
  private readonly dizzy: TransformNode;
  private readonly dizzyStars: Mesh[] = [];
  private readonly ice: Mesh;
  /** 0 standing to 1 flat on the ground, eased over a few frames instead of snapping. */
  private fallen = 0;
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

    const tank = look.crest === 'flat';
    const defender = look.crest === 'beanie';
    const leg = (side: -1 | 1): TransformNode => {
      const pivot = this.pivot(`${name}-leg`, side * (defender ? 0.25 : 0.21) * bulk, HIP_HEIGHT);
      this.round('thigh', pivot, [0.31 * bulk, 0.43, 0.35], [0, -0.1, 0], palette.shorts);
      this.round('sock', pivot, [0.25, 0.56, 0.26], [0, -0.47, 0], palette.kit);
      if (defender) this.box('ice-guard', pivot, [0.24, 0.34, 0.09], [0, -0.48, 0.1], palette.hair);
      this.round('cleat', pivot, [0.33, 0.22, 0.53], [0, -0.74, 0.09], palette.shorts);
      return pivot;
    };
    const arm = (side: -1 | 1): TransformNode => {
      const pivot = this.pivot(`${name}-arm`, side * 0.46 * bulk, SHOULDER_HEIGHT);
      const girth = tank ? 0.39 : 0.27;
      this.round('sleeve', pivot, [girth + 0.06, 0.38, girth + 0.04], [0, -0.07, 0], palette.kit);
      this.round('forearm', pivot, [girth, 0.47, girth], [0, -0.36, 0.045], palette.head);
      if (tank || look.keeper) {
        this.round('wrist-wrap', pivot, [girth + 0.04, 0.25, girth + 0.04], [0, -0.49, 0.06], palette.hair);
      }
      this.round('hand', pivot, [girth, look.keeper ? 0.32 : 0.24, girth], [0, -0.58, 0.11], look.keeper ? palette.shorts : palette.head);
      return pivot;
    };
    this.legs = [leg(-1), leg(1)];
    this.arms = [arm(-1), arm(1)];

    this.round('shorts', this.body, [0.84 * bulk, 0.48, 0.55], [0, 0.94, 0], palette.shorts);
    const jersey = MeshBuilder.CreateCylinder(`${name}-jersey`, {
      diameterTop: 1.02 * bulk, diameterBottom: 0.72 * bulk, height: 0.67, tessellation: 8,
    }, scene);
    jersey.scaling.z = 0.64;
    jersey.parent = this.body;
    jersey.position.y = 1.32;
    jersey.material = palette.kit;
    this.outline(jersey);
    for (const side of [-1, 1]) {
      const stripe = this.box('jersey-sash', this.body, [0.17, 0.65, 0.08], [0, 1.32, side * 0.26 * bulk], palette.hair);
      stripe.rotation.set(side * 0.13, 0, -0.53);
    }
    const head = this.round(`${name}-head`, this.body, [0.71, 0.75, 0.69], [0, 1.94, 0], palette.head);
    this.round('nose', head, [0.13, 0.13, 0.17], [0, -0.035, 0.32], palette.head);
    for (const side of [-1, 1]) {
      const brow = this.box('brow', head, [0.13, 0.048, 0.06], [side * 0.14, 0.065, 0.303], palette.shorts);
      brow.rotation.z = side * 0.22;
    }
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

    this.dizzy = new TransformNode(`${name}-dizzy`, scene);
    this.dizzy.parent = this.root;
    this.dizzy.position.set(0, FALLEN_HEAD.y + 0.55, FALLEN_HEAD.z);
    const dizzyMaterial = this.materials.glow('dizzy-star', new Color3(1, 0.9, 0.3));
    for (let i = 0; i < DIZZY_STARS; i++) {
      const star = createStarMesh(scene, `${name}-dizzy-star`, dizzyMaterial, 0.22);
      const angle = (i / DIZZY_STARS) * Math.PI * 2;
      star.parent = this.dizzy;
      star.position.set(Math.cos(angle) * DIZZY_RADIUS, 0, Math.sin(angle) * DIZZY_RADIUS);
      star.isPickable = false;
      this.dizzyStars.push(star);
    }
    this.dizzy.setEnabled(false);

    this.ice = MeshBuilder.CreateBox(`${name}-ice`, { width: 1.2, height: 1, depth: 1.0 }, scene);
    this.ice.parent = this.root;
    this.ice.material = this.materials.create('ice-block', (m) => {
      m.diffuseColor = new Color3(0.75, 0.9, 1);
      m.emissiveColor = new Color3(0.4, 0.65, 1);
      m.specularColor = Color3.White();
      m.alpha = 0.55;
    });
    this.ice.renderOutline = true;
    this.ice.outlineColor = new Color3(0.85, 0.95, 1);
    this.ice.outlineWidth = OUTLINE_WIDTH;
    this.ice.isPickable = false;
    this.ice.setEnabled(false);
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
    this.poseFall(pose, dtSeconds, lean, drop, [legL, legR], [armL, armR]);
    this.poseFrozen(pose.frozen);

    this.shieldBubble.setEnabled(pose.shield);
    this.starMarker.setEnabled(pose.star);
    this.starMarker.rotation.y += dtSeconds * 3;

    this.callMarker.setEnabled(pose.calling && !pose.down);
    this.callMarker.position.y = (pose.star ? 3.9 : 3.2) + Math.sin(this.clock * 8) * 0.15;
    this.setPresence(pose.immune ? Math.min(pose.presence, 0.6) : pose.presence);
  }

  /**
   * Falls flat on the front over a few frames, arms and legs splayed, with dizzy stars circling the head. One star
   * goes out each third of the knockdown, so the stars count down to getting up.
   */
  private poseFall(
    pose: Pose,
    dtSeconds: number,
    lean: number,
    drop: number,
    legs: readonly [number, number],
    arms: readonly [number, number],
  ): void {
    const target = pose.down ? 1 : 0;
    const rate = pose.down ? FALL_RATE : GET_UP_RATE;
    this.fallen = target > this.fallen ? Math.min(target, this.fallen + dtSeconds * rate) : Math.max(target, this.fallen - dtSeconds * rate);
    const t = easeOut(this.fallen);
    const wriggle = pose.down && pose.downLeft < GETTING_UP ? Math.sin(this.clock * 30) * 0.08 : 0;

    this.body.rotation.x = lean + (Math.PI / 2 - lean) * t;
    this.body.rotation.z = wriggle;
    this.body.position.y = drop + (0.65 - drop) * t;
    this.body.position.z = -0.4 * t;
    this.legs[0].rotation.x = legs[0] * (1 - t);
    this.legs[1].rotation.x = legs[1] * (1 - t);
    this.legs[0].rotation.z = -0.35 * t;
    this.legs[1].rotation.z = 0.35 * t;
    this.arms[0].rotation.x = arms[0] * (1 - t) - 2.2 * t;
    this.arms[1].rotation.x = arms[1] * (1 - t) - 2.2 * t;
    this.arms[0].rotation.z = 0.5 * t;
    this.arms[1].rotation.z = -0.5 * t;

    this.dizzy.setEnabled(pose.down);
    if (!pose.down) return;
    this.dizzy.rotation.y = this.clock * DIZZY_RATE;
    const lit = Math.ceil(pose.downLeft * DIZZY_STARS);
    this.dizzyStars.forEach((star, i) => star.setEnabled(i < lit));
  }

  /** An ice block around the legs that melts down as the freeze wears off. */
  private poseFrozen(frozen: number): void {
    this.ice.setEnabled(frozen > 0);
    if (frozen <= 0) return;
    const height = ICE_HEIGHT * Math.max(0.15, frozen);
    this.ice.scaling.y = height;
    this.ice.position.y = height / 2;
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

  private round(
    name: string, parent: TransformNode, size: readonly [number, number, number],
    position: readonly [number, number, number], material: StandardMaterial,
  ): Mesh {
    const mesh = MeshBuilder.CreateSphere(name, {
      diameterX: size[0], diameterY: size[1], diameterZ: size[2], segments: 6,
    }, this.root.getScene());
    mesh.parent = parent;
    mesh.position.set(...position);
    mesh.material = material;
    this.outline(mesh);
    return mesh;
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

    // Tapered locks project beyond the skull so the cut reads from the overhead camera.
    const lock = (x: number, y: number, z: number, length: number, pitch: number, roll: number): void => {
      add(MeshBuilder.CreateCylinder(`${name}-lock`, {
        diameterTop: 0, diameterBottom: 0.33, height: length, tessellation: 4,
      }, scene), x, y, z, pitch, roll);
    };
    switch (crest) {
      case 'spikes':
        this.round('flame-crown', head, [0.75, 0.46, 0.78], [0, 0.17, -0.07], material);
        for (const side of [-1, 1]) lock(side * 0.28, 0.08, -0.28, 0.82, -2.05, side * 0.55);
        lock(0, 0.29, -0.34, 0.76, -1.32, 0);
        break;
      case 'bolt':
        this.round('swept-fringe', head, [0.73, 0.38, 0.71], [0, 0.21, 0], material);
        lock(0.13, 0.42, -0.16, 0.74, -0.86, -0.56);
        lock(-0.15, 0.31, -0.26, 0.68, -1.18, 0.46);
        break;
      case 'flat':
        add(MeshBuilder.CreateCylinder(`${name}-flat-top`, {
          diameterTop: 0.93, diameterBottom: 0.76, height: 0.29, tessellation: 4,
        }, scene), 0, 0.26, 0);
        break;
      case 'halo':
        this.round('bob', head, [0.83, 0.72, 0.66], [0, 0.05, -0.13], material);
        this.round('side-fringe', head, [0.29, 0.54, 0.36], [-0.28, 0.02, 0.12], material);
        add(MeshBuilder.CreateTorus(`${name}-halo`, { diameter: 0.91, thickness: 0.085, tessellation: 24 }, scene), 0, 0.57, 0, 0.14, -0.16);
        break;
      case 'beanie':
        this.round('knit-cap', head, [0.76, 0.59, 0.76], [0, 0.17, 0], material);
        add(MeshBuilder.CreateCylinder(`${name}-cuff`, { diameter: 0.78, height: 0.14, tessellation: 12 }, scene), 0, 0.14, 0);
        this.round('pom', head, [0.29, 0.29, 0.29], [0, 0.50, -0.06], material);
        break;
      case 'none':
        break;
    }
  }
}
