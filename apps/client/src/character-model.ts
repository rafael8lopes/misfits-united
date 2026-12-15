import { Color3, DynamicTexture, Vector3, Mesh, MeshBuilder, TransformNode, type Scene, type StandardMaterial } from './babylon';
import type { CurseEffectId } from '@spf/content';
import { CURSE, type ActionKind } from '@spf/sim';
import type { GoalPose } from './goal-reactions';
import { goalProp } from './goal-props';
import { Materials } from './materials';
import { playerFace, playerHead } from './player-head';
import { arm, leg, torso } from './player-kit';
import { createStarMesh } from './props';

export type Crest = 'none' | 'ponytail' | 'quiff' | 'bouffant' | 'bucket' | 'beanie';

/** Silhouette details for each roster character. The simulation never reads these. */
export const CREST_BY_CHARACTER: Readonly<Record<string, Crest>> = {
  volt: 'quiff',
  brick: 'bouffant',
  ember: 'ponytail',
  mist: 'bucket',
  tundra: 'beanie',
};

export interface Palette {
  readonly fabric: StandardMaterial;
  readonly kit: Color3;
  readonly trim: Color3;
  readonly skin: Color3;
  readonly accent: Color3;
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
export const CELEBRATION_POSE: Pose = {
  speed: 0, action: 'none', charging: false, kicking: false, calling: false, down: false, downLeft: 0,
  frozen: 0, immune: false, shield: false, star: false, curse: null, vomiting: false, presence: 1,
};
const THIGH_LENGTH = 0.47;
const SHIN_LENGTH = 0.45;
const SHOULDER_HEIGHT = 1.625;
const OUTLINE_WIDTH = 0.025;
const STRIDE_RATE = 1.5;
/** How fast a knocked-down character falls over and gets back up, in poses per second. */
const FALL_RATE = 7;
const GET_UP_RATE = 4;
const DIZZY_STARS = 3;
const DIZZY_RADIUS = 0.5;
const DIZZY_RATE = 5;
/** Where the head lies once the body has fallen forward. */
const FALLEN_HEAD = { y: 0.4, z: 1.5 } as const;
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

/** Distance from hip to the lower of the heel and toe, using the boot profile in player-kit. */
function bootReach(pitch: number, shin: number, stance: number, foot: number): number {
  const reach = THIGH_LENGTH * Math.cos(pitch) + SHIN_LENGTH * Math.cos(shin);
  const sole = 0.118 * Math.cos(foot) + Math.sin(foot) * (foot < 0 ? -0.122 : 0.298);
  return reach * Math.cos(stance) + sole;
}

/** Procedural footballer with articulated limbs and roster-specific accessories. */
export class CharacterModel {
  private readonly shirtTexture?: DynamicTexture;
  private readonly root: TransformNode;
  private readonly materials: Materials;
  private readonly body: TransformNode;
  private readonly upperBody: TransformNode;
  private readonly head: Mesh;
  private readonly faces: Record<'normal' | GoalPose['expression'], Mesh>;
  private readonly keeper: boolean;
  private readonly legs: readonly [TransformNode, TransformNode];
  private readonly knees: TransformNode[] = [];
  private readonly boots: Mesh[] = [];
  private readonly elbows: TransformNode[] = [];
  private readonly arms: readonly [TransformNode, TransformNode];
  private readonly prop: Mesh | undefined;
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

  constructor(scene: Scene, look: CharacterLook, name: string) {
    // A decoy can disappear many times during one match. Only the fabric is shared.
    this.materials = new Materials(scene);
    const { palette, bulk, height } = look;
    this.height = height;
    this.clock = (look.shirtNumber ?? 0) * 0.63;
    this.root = new TransformNode(name, scene);
    this.root.scaling.set(1, height, 1);
    this.body = new TransformNode(`${name}-body`, scene);
    this.body.parent = this.root;
    this.upperBody = new TransformNode(name + '-upper', scene);
    this.upperBody.parent = this.body;
    this.upperBody.setPivotPoint(new Vector3(0, HIP_HEIGHT, 0));

    this.keeper = !!look.keeper;
    const { fabric } = palette;
    const buildLeg = (side: -1 | 1): TransformNode => {
      const hip = this.pivot(name + '-leg', side * 0.147 * bulk, HIP_HEIGHT);
      const knee = this.pivot('knee', 0, -THIGH_LENGTH, hip);
      this.knees.push(knee);
      const [thigh, shin, foot] = leg(look, side);
      this.register(thigh.build('thigh', hip, fabric));
      this.register(shin.build('shin', knee, fabric));
      const boot = foot.build('boot', knee, fabric);
      boot.position.y = -SHIN_LENGTH;
      this.boots.push(boot);
      this.register(boot);
      return hip;
    };
    const buildArm = (side: -1 | 1): TransformNode => {
      const shoulder = this.pivot(name + '-arm', side * 0.335 * bulk, SHOULDER_HEIGHT, this.upperBody);
      const elbow = this.pivot('elbow', 0, -0.38, shoulder);
      this.elbows.push(elbow);
      const [upper, lower] = arm(look);
      this.register(upper.build('upper-arm', shoulder, fabric));
      this.register(lower.build('forearm', elbow, fabric));
      return shoulder;
    };
    this.legs = [buildLeg(-1), buildLeg(1)];
    this.arms = [buildArm(-1), buildArm(1)];
    this.prop = goalProp(look.crest)?.build(name + '-goal-prop', this.elbows[1]!, fabric);
    if (this.prop) {
      this.prop.position.set(0, -0.392, 0.023);
      this.prop.renderOutline = true;
      this.prop.outlineWidth = 0.009;
      this.prop.outlineColor = Color3.FromHexString('#101421');
      this.prop.setEnabled(false);
      this.register(this.prop);
    }
    this.register(torso(look).build('torso', this.upperBody, fabric));

    const waist = look.crest === 'bouffant' ? 0.37 : look.crest === 'bucket' || look.crest === 'ponytail' ? 0.241 : 0.295;
    const jersey = MeshBuilder.CreateLathe('jersey', {
      shape: [[1.12, 0], [1.12, 0.307], [1.17, 0.302], [1.28, waist], [1.51, 0.349],
        [1.625, 0.383], [1.701, 0.339], [1.756, 0.161], [1.756, 0]]
        .map(([y, radius]) => new Vector3(radius, y, 0)),
      tessellation: 24, invertUV: true,
    }, scene);
    jersey.parent = this.upperBody;
    jersey.scaling.set(bulk, 1, 0.7);
    this.register(jersey);
    if (look.shirtNumber !== undefined) {
      this.shirtTexture = this.printNumber(jersey, look.shirtNumber, look);
    } else {
      const colors: number[] = [];
      for (let i = 0; i < jersey.getTotalVertices(); i++) colors.push(palette.kit.r, palette.kit.g, palette.kit.b, 1);
      jersey.setVerticesData('color', colors);
      jersey.material = fabric;
    }

    this.head = playerHead(look).build(name + '-head', this.upperBody, fabric);
    this.head.position.set(0, 2.013, 0.046);
    const scale = look.crest === 'bouffant' ? 1.53 : 1.43;
    this.head.scaling.set(scale, 1.36, scale);
    // Keep an ink silhouette even when a player turns away from the lamps.
    for (const mesh of [this.head, jersey]) {
      mesh.renderOutline = true;
      mesh.outlineWidth = 0.014;
      mesh.outlineColor = Color3.FromHexString('#101421');
    }
    this.register(this.head);
    const face = (expression: keyof typeof this.faces): Mesh => {
      const mesh = playerFace(look, expression).build(name + '-' + expression, this.head, fabric);
      this.register(mesh);
      mesh.setEnabled(expression === 'normal');
      return mesh;
    };
    this.faces = { normal: face('normal'), happy: face('happy'), upset: face('upset') };
    this.shieldBubble = MeshBuilder.CreateSphere(`${name}-shield`, { diameter: 2.6, segments: 16 }, scene);
    this.shieldBubble.parent = this.root;
    this.shieldBubble.position.y = 1.1;
    this.shieldBubble.material = this.materials.glow('shield-bubble', new Color3(0.45, 0.85, 1), 0.28);
    this.shieldBubble.isPickable = false;
    this.shieldBubble.setEnabled(false);

    this.starMarker = createStarMesh(scene, `${name}-star`, this.materials.glow('star-marker', new Color3(1, 0.85, 0.2)), 0.35);
    this.starMarker.parent = this.root;
    this.starMarker.position.y = 3.27;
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
  update(x: number, z: number, yaw: number, pose: Pose, dtSeconds: number, reaction?: GoalPose): void {
    this.root.position.set(x, 0, z);

    if (reaction) pose = CELEBRATION_POSE;
    this.faces.normal.setEnabled(!reaction);
    this.faces.happy.setEnabled(reaction?.expression === 'happy');
    this.faces.upset.setEnabled(reaction?.expression === 'upset');
    this.clock += dtSeconds;
    this.phase += pose.speed * dtSeconds * STRIDE_RATE;
    this.root.rotation.y = yaw;
    if (reaction) this.poseReaction(reaction);
    else this.poseBody(pose, dtSeconds);
    this.prop?.setEnabled(!!reaction?.showProp);
    if (this.prop && reaction?.showProp) {
      // Move with the fist while the wrist compensates for the arm swing, keeping the pint upright.
      const shoulder = this.arms[1].rotation.toQuaternion();
      this.prop.rotationQuaternion = shoulder.multiply(this.elbows[1]!.rotation.toQuaternion()).conjugateInPlace();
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

  /** The upper body can swivel freely while the supporting foot stays on the grass. */
  private poseReaction(pose: GoalPose): void {
    const { lean = 0, tilt = 0, twist = 0, nod = 0, look = 0, squat = 0.18, knee = 0, jump = 0, sway = 0 } = pose;
    this.fallen = 0;
    this.size = 1;
    this.dizzy.setEnabled(false);
    this.body.rotation.setAll(0);
    this.upperBody.rotation.set(lean, twist, tilt);
    this.head.rotation.set(nod, look, -tilt * 0.5);
    this.positionHead();
    let height = 0;
    for (const [i, leg] of this.legs.entries()) {
      const side = i === 0 ? -1 : 1;
      const lift = Math.max(0, side * knee);
      const pitch = -squat - lift;
      const bend = 2 * squat + lift * 0.85;
      const stance = side * 0.21 - sway;
      leg.rotation.set(pitch, 0, stance);
      this.knees[i]!.rotation.x = bend;
      this.boots[i]!.rotation.set(-pitch - bend, 0, -stance);
      height = Math.max(height, bootReach(pitch, pitch + bend, stance, 0));

      const { raise, reach = 0, curl = 0, bend: elbow = 0 } = pose.arm(side);
      this.arms[i]!.rotation.set(reach, 0, side * raise);
      this.elbows[i]!.rotation.set(-elbow, 0, side * curl);
    }
    this.body.position.set(sway, height + jump - HIP_HEIGHT, 0);
  }

  private poseBody(pose: Pose, dtSeconds: number): void {
    this.upperBody.rotation.setAll(0);
    this.body.position.x = 0;
    this.head.rotation.z = 0;
    this.fallen = pose.down ? Math.min(1, this.fallen + dtSeconds * FALL_RATE) : Math.max(0, this.fallen - dtSeconds * GET_UP_RATE);
    const fall = easeOut(this.fallen);
    const upright = 1 - fall;
    const slide = pose.action === 'slide';
    const dash = pose.action === 'lightning';
    const strike = pose.kicking || pose.charging || pose.action === 'standing';
    const stride = slide || strike ? 0 : Math.min(1, pose.speed / 8);
    const swing = Math.sin(this.phase) * stride;
    const breath = Math.sin(this.clock * 3.4) * (1 - stride);
    const ready = this.keeper && !strike ? 1 - stride : 0;
    let lean = 0.085 + 0.2 * stride + 0.18 * ready + breath * 0.018;
    if (slide) lean = -0.98;
    else if (dash) lean = 0.65;
    else if (pose.vomiting) lean = 0.75 + Math.sin(this.clock * 14) * 0.08;
    else if (strike) lean = pose.charging ? 0.26 : -0.13;

    const stance = 0.13 + ready * 0.19 - stride * 0.07;
    let hipHeight = 0;
    for (const [i, leg] of this.legs.entries()) {
      const side = i === 0 ? -1 : 1;
      const kicking = strike && i === 1;
      const waving = pose.calling && i === 1 && pose.action === 'none';
      const recovery = Math.max(0, Math.cos(this.phase) * side);
      let pitch = -0.14 - 0.25 * ready - side * (0.74 * swing + 0.055 * (1 - stride));
      let bend = 0.22 + 0.45 * ready + stride * (1.24 * recovery - 0.12);
      if (slide) {
        pitch = i === 0 ? -1.72 : -1.4;
        bend = i === 0 ? 0.62 : 0;
      } else if (kicking) {
        pitch = pose.charging ? 0.65 : -1.34;
        bend = pose.charging ? 1.08 : 0.05;
      }

      // Rotate the torso about the hips. Leg angles stay relative to the pitch.
      leg.rotation.x = (pitch - lean) * upright;
      leg.rotation.z = side * (stance * upright + 0.35 * fall);
      this.knees[i]!.rotation.x = bend * upright;
      // Plant the sole on the supporting leg and point the toe on the backswing.
      const shin = pitch + bend;
      const foot = slide || kicking ? shin : shin * stride * (0.35 + 0.65 * recovery);
      const boot = this.boots[i]!;
      boot.rotation.x = (foot - shin) * upright;
      boot.rotation.z = -side * stance * upright;
      hipHeight = Math.max(hipHeight, bootReach(pitch, shin, stance, foot));

      let armPitch = 0.08 + side * swing * 0.83 - ready * 0.23;
      let spread = 0.24 + 0.25 * ready + breath * 0.023;
      let elbow = -0.48 - 0.72 * stride - 0.34 * ready;
      if (waving) {
        armPitch = -2.63 + Math.sin(this.clock * 12) * 0.33;
        elbow = -0.13;
      } else if (dash || slide) {
        armPitch = dash ? 0.94 : 1.26;
        elbow = -0.14;
        spread = slide ? 0.83 : 0.45;
      } else if (strike) {
        spread = i === 0 ? 1.05 : 0.57;
        armPitch = side * (pose.charging ? -0.55 : 0.55);
      } else if (pose.vomiting) armPitch = 0.35;
      const arm = this.arms[i]!;
      arm.rotation.x = armPitch * upright - 2.2 * fall;
      arm.rotation.z = side * (spread * upright - 0.5 * fall);
      this.elbows[i]!.rotation.set(elbow * upright, 0, 0);
    }

    // Limit vertical travel during the airborne part of a sprint.
    const height = slide ? 0.293 : Math.max(0.935, hipHeight);
    const wriggle = pose.down && pose.downLeft < GETTING_UP ? Math.sin(this.clock * 30) * 0.08 : 0;
    this.body.rotation.x = lean * upright + Math.PI / 2 * fall;
    this.body.rotation.z = wriggle + (pose.vomiting ? Math.sin(this.clock * 28) * 0.07 : 0.035 * swing) * upright;
    this.body.position.y = height * upright + 0.319 * fall - HIP_HEIGHT * Math.cos(this.body.rotation.x);
    this.body.position.z = 0.64 * fall - HIP_HEIGHT * Math.sin(this.body.rotation.x);
    this.head.rotation.x = (pose.vomiting ? 0 : -lean * 0.78) * upright;
    this.head.rotation.y = (0.07 * swing + 0.065 * breath) * upright;
    this.positionHead();

    this.dizzy.setEnabled(pose.down);
    if (!pose.down) return;
    this.dizzy.rotation.y = this.clock * DIZZY_RATE;
    const lit = Math.ceil(pose.downLeft * DIZZY_STARS);
    this.dizzyStars.forEach((star, i) => star.setEnabled(i < lit));
  }

  /** Pivot below the chin so the player can look up during a slide. */
  private positionHead(): void {
    this.head.position.y = 1.83 + 0.255 * Math.cos(this.head.rotation.x);
    this.head.position.z = 0.046 + 0.255 * Math.sin(this.head.rotation.x);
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
    for (const foot of this.boots) {
      const boot = this.box(`${name}-ice-boot`, foot, [0.36, 0.3, 0.58], [0, -0.05, 0.075], iceBoot);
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
    this.materials.dispose();
    this.meshes.length = 0;
  }

  private printNumber(jersey: Mesh, number: number, { palette, crest, keeper }: CharacterLook): DynamicTexture {
    // The lathe wraps U around the torso. Map V by height so the print stays clear of the collar and hem.
    const uv = jersey.getVerticesData('uv');
    const positions = jersey.getVerticesData('position');
    if (!uv || !positions) throw new Error('Missing jersey geometry');
    for (let i = 0; i < positions.length / 3; i++) {
      uv[2 * i + 1] = (positions[3 * i + 1]! - 1.12) / 0.636;
    }
    jersey.setVerticesData('uv', uv);

    const texture = new DynamicTexture('shirt-' + number, { width: 1024, height: 512 }, jersey.getScene(), true);
    const ctx = texture.getContext();
    ctx.fillStyle = palette.kit.toHexString();
    ctx.fillRect(0, 0, 1024, 512);
    // The seams meet at the sides of the shirt. Keep the centre clear for the number.
    for (const x of [0, 512, 1024]) {
      ctx.fillStyle = palette.trim.toHexString();
      ctx.beginPath();
      ctx.moveTo(x - 126, 0);
      ctx.lineTo(x + 126, 0);
      ctx.lineTo(x + 53, 246);
      ctx.lineTo(x + 99, 512);
      ctx.lineTo(x - 99, 512);
      ctx.lineTo(x - 53, 246);
      ctx.fill();
    }
    for (const x of [256, 768]) {
      ctx.fillStyle = palette.kit.scale(0.76).toHexString();
      ctx.beginPath();
      ctx.moveTo(x - 126, 0);
      ctx.lineTo(x - 18, 0);
      ctx.lineTo(x + 98, 228);
      ctx.lineTo(x + 48, 228);
      ctx.lineTo(x + 161, 512);
      ctx.lineTo(x + 38, 512);
      ctx.lineTo(x - 86, 192);
      ctx.lineTo(x - 32, 192);
      ctx.fill();
    }
    // Tailor the front of the kit while keeping the team colour and back number visible.
    const bib = (x: number, y: number, w: number, h: number, colour: string) => {
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, w, h);
    };
    if (crest === 'bouffant') {
      for (let row = 0; row < 9; row++)
        for (let col = 0; col < 16; col++) {
          const x = col * 64 + (row % 2) * 30;
          const y = row * 60;
          ctx.fillStyle = '#402019';
          ctx.beginPath();
          ctx.arc(x, y, 18, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffa822';
          ctx.beginPath();
          ctx.arc(x + 5, y, 11, 0, Math.PI * 2);
          ctx.fill();
        }
    } else if (crest === 'ponytail' || crest === 'beanie') {
      const colour = crest === 'ponytail' ? '#fff1cb' : '#224275';
      bib(117, 192, 278, 320, colour);
      for (const x of [126, 350]) {
        bib(x, 0, 36, 205, colour);
        bib(x, 179, 36, 33, '#f3b428');
      }
    } else if (keeper || crest === 'quiff') {
      ctx.fillStyle = keeper ? '#fff5ce' : '#ffb500';
      ctx.beginPath();
      ctx.moveTo(96, 0);
      ctx.lineTo(256, 210);
      ctx.lineTo(416, 0);
      ctx.fill();
      bib(242, 0, 28, 150, keeper ? '#0c1820' : '#fff0bb');
    }
    ctx.strokeStyle = '#142130';
    ctx.fillStyle = '#ffffff';
    const digits = String(number);
    // Front at a quarter turn, back at three quarters.
    for (const [x, size] of [
      [256, 194],
      [768, 364],
    ] as const) {
      ctx.font = size + 'px Bangers, Impact, sans-serif';
      ctx.lineWidth = size * 0.085;
      const width = Math.min(ctx.measureText(digits).width, size * 0.76);
      const baseline = (x === 256 ? 316 : 240) + size * 0.35;
      ctx.strokeText(digits, x - width / 2, baseline, width);
      ctx.fillText(digits, x - width / 2, baseline, width);
    }
    texture.update();
    jersey.material = this.materials.flat('shirt-' + number, palette.fabric.diffuseColor, (material) => {
      material.emissiveColor = palette.fabric.emissiveColor;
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

  private pivot(name: string, x: number, y: number, parent = this.body): TransformNode {
    const node = new TransformNode(name, this.root.getScene());
    node.parent = parent;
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
    this.register(mesh);
    return mesh;
  }

  private register(mesh: Mesh): void {
    mesh.isPickable = false;
    this.meshes.push(mesh);
  }
}
