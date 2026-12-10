import { Color3, DynamicTexture, Vector3, Mesh, MeshBuilder, TransformNode, type Scene, type StandardMaterial } from '@babylonjs/core';
import type { CurseEffectId } from '@spf/content';
import { CURSE, type ActionKind } from '@spf/sim';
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
  readonly shirtNumber?: number;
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
  /** The curse the character is under: each one is drawn differently. */
  readonly curse: CurseEffectId | null;
  /** Throwing up (Nausea): bent over and spewing. */
  readonly vomiting: boolean;
  /** 1 for fully visible, lower for translucent, 0 for hidden. */
  readonly presence: number;
}

const HIP_HEIGHT = 1.04;
const SHOULDER_HEIGHT = 1.72;
const OUTLINE_WIDTH = 0.025;
const STRIDE_RATE = 1.5;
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
const VOMIT_BLOBS = 7;
const CLOUD_PUFFS = 4;
/** How quickly a shrunk character changes size, per second. */
const RESIZE_RATE = 8;
/** Heights of the curse marker over the head, clear of the star and call markers. */
const CURSE_MARKER_HEIGHT = 3.2;
const CURSE_MARKER_HEIGHT_WITH_STAR = 3.9;

interface CurseVisuals {
  readonly iceBoots: readonly Mesh[];
  readonly goo: Mesh;
  readonly vomitBlobs: readonly Mesh[];
  /** Floats over the head while any curse is on. */
  readonly marker: TransformNode;
  readonly diamond: Mesh;
  readonly noSign: TransformNode;
  readonly cloud: TransformNode;
  readonly cloudPuffs: readonly Mesh[];
}

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);

/** Procedural footballer with articulated limbs and roster-specific accessories. */
export class CharacterModel {
  private readonly shirtTexture?: DynamicTexture;
  private readonly root: TransformNode;
  private readonly body: TransformNode;
  private readonly legs: readonly [TransformNode, TransformNode];
  private readonly knees: TransformNode[] = [];
  private readonly elbows: TransformNode[] = [];
  private readonly arms: readonly [TransformNode, TransformNode];
  private readonly shieldBubble: Mesh;
  private readonly starMarker: Mesh;
  private readonly callMarker: Mesh;
  private readonly dizzy: TransformNode;
  private readonly dizzyStars: Mesh[] = [];
  private readonly ice: Mesh;
  private readonly curses: CurseVisuals;
  private readonly height: number;
  /** 1 at normal size, `CURSE.tinyScale` while shrunk, eased in between. */
  private size = 1;
  /** 0 standing to 1 flat on the ground, eased over a few frames instead of snapping. */
  private fallen = 0;
  private clock = 0;
  private readonly meshes: Mesh[] = [];
  private phase = 0;
  private appliedPresence = 1;

  constructor(
    scene: Scene,
    private readonly materials: Materials,
    look: CharacterLook,
    name: string,
  ) {
    const { palette, bulk, height } = look;
    this.height = height;
    this.root = new TransformNode(name, scene);
    this.root.scaling.set(1, height, 1);
    this.body = new TransformNode(`${name}-body`, scene);
    this.body.parent = this.root;

    const tank = look.crest === 'flat';
    // Cross sections run from bottom to top. Radius is measured across the body.
    const shape = (part: string, parent: TransformNode, material: StandardMaterial,
      depth: number, rings: [number, number][]): Mesh => {
      const mesh = MeshBuilder.CreateLathe(part, {
        shape: rings.map(([y, radius]) => new Vector3(radius, y, 0)), tessellation: 16, invertUV: true,
      }, scene);
      mesh.parent = parent;
      mesh.scaling.z = depth;
      mesh.material = material;
      this.register(mesh);
      return mesh;
    };
    const leg = (side: -1 | 1): TransformNode => {
      const hip = this.pivot(name + '-leg', side * 0.14 * bulk, HIP_HEIGHT);
      shape('shorts-leg', hip, palette.shorts, 1.14,
        [[-0.29, 0], [-0.29, 0.145], [-0.08, 0.16], [0.08, 0.12]]).scaling.x = bulk;
      this.round('thigh', hip, [0.236 * bulk, 0.46, 0.26], [0, -0.31, 0], palette.head);
      const knee = this.pivot('knee', 0, -0.47);
      knee.parent = hip;
      this.knees.push(knee);
      this.round('kneecap', knee, [0.18, 0.2, 0.19], [0, 0, 0], palette.head);
      shape('sock', knee, palette.shorts, 1.12,
        [[-0.49, 0.065], [-0.36, 0.067], [-0.19, 0.1], [-0.08, 0.09], [-0.08, 0]]);
      this.round('cleat', knee, [0.19, 0.155, 0.37], [0, -0.485, 0.075], palette.shorts);
      this.round('sole', knee, [0.19, 0.055, 0.38], [0, -0.542, 0.075], palette.hair);
      return hip;
    };
    const arm = (side: -1 | 1): TransformNode => {
      const shoulder = this.pivot(name + '-arm', side * 0.32 * bulk, SHOULDER_HEIGHT);
      const r = tank ? 0.115 : 0.09;
      shape('sleeve', shoulder, palette.shorts, 1.1,
        [[-0.22, 0], [-0.22, r + 0.02], [-0.04, r + 0.04], [0.055, r], [0.09, 0]]);
      this.round('upper-arm', shoulder, [2 * r, 0.36, 2 * r], [0, -0.265, 0], palette.head);
      const elbow = this.pivot('elbow', 0, -0.38);
      elbow.parent = shoulder;
      this.elbows.push(elbow);
      shape('forearm', elbow, palette.head, 1,
        [[-0.32, 0.055], [-0.13, r], [0, r * 0.83], [0.055, 0]]);
      if (tank || look.keeper) this.round('wrist-wrap', elbow, [0.16, 0.14, 0.16], [0, -0.28, 0], palette.hair);
      this.round('hand', elbow, look.keeper ? [0.2, 0.25, 0.21] : [0.13, 0.19, 0.15],
        [0, -0.385, 0.015], look.keeper ? palette.shorts : palette.head);
      return shoulder;
    };
    this.legs = [leg(-1), leg(1)];
    this.arms = [arm(-1), arm(1)];

    this.round('shorts', this.body, [0.59 * bulk, 0.36, 0.41], [0, 1.05, 0], palette.shorts);
    const jersey = shape('jersey', this.body, palette.kit, 0.68, [
      [1.12, 0], [1.12, 0.298], [1.19, 0.28], [1.28, 0.27], [1.57, 0.345],
      [1.7, 0.36], [1.77, 0.295], [1.82, 0.14], [1.82, 0],
    ]);
    jersey.scaling.x = bulk;
    if (look.shirtNumber !== undefined) {
      this.shirtTexture = this.printNumber(jersey, look.shirtNumber, palette.kit);
    }
    this.round('collar', this.body, [0.34, 0.09, 0.29], [0, 1.8, 0], palette.shorts);
    this.round('neck', this.body, [0.215, 0.32, 0.22], [0, 1.87, 0], palette.head);
    const head = this.round(name + '-head', this.body, [0.71, 0.75, 0.69], [0, 2.07, 0.02], palette.head);
    head.scaling.set(0.49, 0.57, 0.56);
    this.round('jaw', head, [0.54, 0.42, 0.53], [0, -0.17, 0.06], palette.head);
    this.round('nose', head, [0.1, 0.15, 0.13], [0, -0.065, 0.33], palette.head);
    const features = materials.flat(name + '-features', new Color3(0.065, 0.04, 0.035));
    this.round('mouth', head, [0.165, 0.023, 0.035], [0, -0.206, 0.318], features);
    for (const side of [-1, 1]) {
      this.round('ear', head, [0.115, 0.19, 0.12], [side * 0.337, -0.045, 0], palette.head);
      this.round('eye', head, [0.075, 0.052, 0.045], [side * 0.135, 0, 0.319], features);
      this.round('brow', head, [0.15, 0.035, 0.05], [side * 0.135, 0.065, 0.31], features).rotation.z = side * 0.15;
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

    this.curses = this.buildCurseVisuals(scene, name);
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
      case 'lightning':
        lean = 0.65;
        armL = armR = 1.0;
        break;
      case 'none':
        break;
    }
    if (pose.calling && pose.action === 'none') armR = -2.6 + Math.sin(this.clock * 12) * 0.35;
    if (pose.vomiting && pose.action === 'none') {
      lean = 0.75;
      armL = armR = 0.35;
    }

    this.root.rotation.y = yaw;
    this.poseFall(pose, dtSeconds, lean, drop, [legL, legR], [armL, armR]);
    const running = pose.action === 'none';
    const stride = running ? amplitude * (1 - this.fallen) : 0;
    for (const [i, knee] of this.knees.entries()) {
      // The trailing foot folds up during recovery, then extends before landing.
      const recovery = Math.max(0, Math.cos(this.phase) * (i === 0 ? -1 : 1));
      knee.rotation.x = i === 1 && (pose.kicking || pose.charging)
        ? (pose.charging ? 0.85 : 0) : stride * recovery * 1.25;
      const elbow = this.elbows[i];
      if (elbow) elbow.rotation.x = (pose.calling && i === 1 ? -0.1 : -0.22 - stride) * (1 - this.fallen);
    }
    if (pose.vomiting) {
      this.body.rotation.z = Math.sin(this.clock * 28) * 0.07;
      this.body.rotation.x += Math.sin(this.clock * 14) * 0.08;
    }
    this.poseFrozen(pose.frozen);
    this.poseCurse(pose, dtSeconds);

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
    this.arms[0].rotation.z = -0.115 + 0.615 * t;
    this.arms[1].rotation.z = 0.115 - 0.615 * t;

    this.dizzy.setEnabled(pose.down);
    if (!pose.down) return;
    this.dizzy.rotation.y = this.clock * DIZZY_RATE;
    const lit = Math.ceil(pose.downLeft * DIZZY_STARS);
    this.dizzyStars.forEach((star, i) => star.setEnabled(i < lit));
  }

  /**
   * Everything a curse adds to the model: ice boots for slippery, a puddle of goo for slow, a spinning diamond over
   * the head (a no-entry sign for butterfingers, a cloud for fog), green sick while throwing up, and a smaller body.
   */
  private buildCurseVisuals(scene: Scene, name: string): CurseVisuals {
    const iceBoot = this.materials.create('ice-boot', (m) => {
      m.diffuseColor = new Color3(0.75, 0.9, 1);
      m.emissiveColor = new Color3(0.3, 0.55, 0.9);
      m.specularColor = Color3.White();
      m.alpha = 0.7;
    });
    const iceBoots: Mesh[] = [];
    for (const knee of this.knees) {
      const boot = this.box(`${name}-ice-boot`, knee, [0.36, 0.3, 0.58], [0, -0.5, 0.075], iceBoot);
      boot.renderOutline = true;
      boot.outlineColor = new Color3(0.85, 0.95, 1);
      boot.outlineWidth = OUTLINE_WIDTH;
      boot.setEnabled(false);
      iceBoots.push(boot);
    }

    const goo = MeshBuilder.CreateDisc(`${name}-goo`, { radius: 0.95, tessellation: 20 }, scene);
    goo.parent = this.root;
    goo.rotation.x = Math.PI / 2;
    goo.position.y = 0.035;
    goo.material = this.materials.create('goo', (m) => {
      m.diffuseColor = new Color3(0.35, 0.1, 0.5);
      m.emissiveColor = new Color3(0.3, 0.12, 0.4);
      m.alpha = 0.8;
      m.backFaceCulling = false;
    });
    this.register(goo);
    goo.setEnabled(false);

    const vomitBlobs: Mesh[] = [];
    const sick = this.materials.glow('vomit', new Color3(0.5, 0.85, 0.1));
    for (let i = 0; i < VOMIT_BLOBS; i++) {
      const blob = MeshBuilder.CreateSphere(`${name}-vomit`, { diameter: 0.24, segments: 6 }, scene);
      blob.parent = this.root;
      blob.material = sick;
      blob.isPickable = false;
      blob.setEnabled(false);
      vomitBlobs.push(blob);
    }

    const glow = (key: string, colour: Color3): StandardMaterial => this.materials.glow(key, colour);
    const marker = new TransformNode(`${name}-curse`, scene);
    marker.parent = this.root;
    marker.setEnabled(false);

    const diamond = MeshBuilder.CreatePolyhedron(`${name}-curse-diamond`, { type: 1, size: 0.3 }, scene);
    diamond.parent = marker;
    diamond.scaling.y = 1.5;
    diamond.material = glow('curse-diamond', new Color3(0.75, 0.3, 1));
    diamond.isPickable = false;

    const noSign = new TransformNode(`${name}-no-sign`, scene);
    noSign.parent = marker;
    noSign.billboardMode = TransformNode.BILLBOARDMODE_ALL;
    const red = glow('curse-no-sign', new Color3(1, 0.2, 0.2));
    const ring = MeshBuilder.CreateTorus(`${name}-no-ring`, { diameter: 0.8, thickness: 0.1, tessellation: 20 }, scene);
    ring.parent = noSign;
    ring.rotation.x = Math.PI / 2;
    ring.material = red;
    ring.isPickable = false;
    const bar = MeshBuilder.CreateBox(`${name}-no-bar`, { width: 0.8, height: 0.1, depth: 0.08 }, scene);
    bar.parent = noSign;
    bar.rotation.z = Math.PI / 4;
    bar.material = red;
    bar.isPickable = false;

    const cloud = new TransformNode(`${name}-fog-cloud`, scene);
    cloud.parent = marker;
    const cloudPuffs: Mesh[] = [];
    const mist = glow('curse-cloud', new Color3(0.82, 0.86, 0.9));
    for (let i = 0; i < CLOUD_PUFFS; i++) {
      const puff = MeshBuilder.CreateSphere(`${name}-puff`, { diameter: 0.5 - (i % 2) * 0.12, segments: 8 }, scene);
      puff.parent = cloud;
      puff.position.set((i - (CLOUD_PUFFS - 1) / 2) * 0.28, (i % 2) * 0.1, 0);
      puff.material = mist;
      puff.isPickable = false;
      cloudPuffs.push(puff);
    }
    return { iceBoots, goo, vomitBlobs, marker, diamond, noSign, cloud, cloudPuffs };
  }

  /** Shows the visuals of the curse the character is under, and nothing else. */
  private poseCurse(pose: Pose, dtSeconds: number): void {
    const { curse } = pose;
    this.size += ((curse === 'tiny' ? CURSE.tinyScale : 1) - this.size) * Math.min(1, dtSeconds * RESIZE_RATE);
    this.root.scaling.set(this.size, this.height * this.size, this.size);

    const fx = this.curses;
    for (const boot of fx.iceBoots) boot.setEnabled(curse === 'slippery');
    fx.goo.setEnabled(curse === 'slow');

    fx.marker.setEnabled(curse !== null);
    fx.marker.position.y = (pose.star ? CURSE_MARKER_HEIGHT_WITH_STAR : CURSE_MARKER_HEIGHT) + Math.sin(this.clock * 4) * 0.1;
    fx.diamond.setEnabled(curse !== null && curse !== 'mute' && curse !== 'fog');
    fx.diamond.rotation.y += dtSeconds * 3;
    fx.noSign.setEnabled(curse === 'mute');
    fx.cloud.setEnabled(curse === 'fog');
    fx.cloudPuffs.forEach((puff, i) => (puff.position.y = (i % 2) * 0.1 + Math.sin(this.clock * 2 + i) * 0.05));

    const spewing = pose.vomiting && !pose.down;
    fx.vomitBlobs.forEach((blob, i) => {
      blob.setEnabled(spewing);
      if (!spewing) return;
      // Each blob arcs out of the mouth and splats on the grass, then starts over.
      const t = (this.clock * 1.8 + i / VOMIT_BLOBS) % 1;
      blob.position.set(Math.sin(i * 2.1) * 0.18 * t, Math.max(0.06, 1.6 + 0.5 * t - 2.5 * t * t), 0.55 + t * 1.5);
      blob.scaling.setAll(1 - 0.4 * t);
    });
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
    this.shirtTexture?.dispose();
    this.root.dispose();
    this.meshes.length = 0;
  }

  private printNumber(jersey: Mesh, number: number, kit: StandardMaterial): DynamicTexture {
    // The lathe wraps U around the torso. Map V by height so the print stays clear of the collar and hem.
    const uv = jersey.getVerticesData('uv');
    const positions = jersey.getVerticesData('position');
    if (!uv || !positions) throw new Error('Missing jersey geometry');
    for (let i = 0; i < positions.length / 3; i++) {
      uv[2 * i + 1] = (positions[3 * i + 1]! - 1.12) / 0.7;
    }
    jersey.setVerticesData('uv', uv);

    const texture = new DynamicTexture('shirt-' + number, { width: 1024, height: 512 }, jersey.getScene(), true);
    const ctx = texture.getContext();
    ctx.fillStyle = kit.diffuseColor.toHexString();
    ctx.fillRect(0, 0, 1024, 512);
    ctx.strokeStyle = '#172337';
    ctx.fillStyle = '#ffffff';
    const digits = String(number);
    // Front at a quarter turn, back at three quarters.
    for (const [x, size] of [[256, 186], [768, 348]] as const) {
      ctx.font = '900 ' + size + 'px Arial, sans-serif';
      ctx.lineWidth = size * 0.085;
      const width = Math.min(ctx.measureText(digits).width, size * 0.76);
      const baseline = 240 + size * 0.35;
      ctx.strokeText(digits, x - width / 2, baseline, width);
      ctx.fillText(digits, x - width / 2, baseline, width);
    }
    texture.update();
    jersey.material = this.materials.flat('shirt-' + number, Color3.White(), (material) => {
      material.diffuseTexture = texture;
    });
    return texture;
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
    this.register(mesh);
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
    this.register(mesh);
    return mesh;
  }

  private register(mesh: Mesh): void {
    mesh.isPickable = false;
    this.meshes.push(mesh);
  }

  private addCrest(scene: Scene, head: Mesh, crest: Crest, material: StandardMaterial, name: string): void {
    const add = (mesh: Mesh, x: number, y: number, z: number, rotX = 0, rotZ = 0): void => {
      mesh.parent = head;
      mesh.position.set(x, y, z);
      mesh.rotation.set(rotX, 0, rotZ);
      mesh.material = material;
      this.register(mesh);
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
