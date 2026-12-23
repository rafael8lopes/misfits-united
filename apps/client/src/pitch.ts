import {
  type AbstractEngine,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Matrix,
  MeshBuilder,
  Quaternion,
  Scene,
  type StandardMaterial,
  Vector3,
  VertexBuffer,
} from './babylon';
import type { StadiumDef } from '@spf/content';
import { KEEPER, type ArenaConfig } from '@spf/sim';
import { CAMERA_ALPHA } from './camera-rig';
import { Materials } from './materials';
import { buildStadium } from './stadium';

const LINE_HEIGHT = 0.02;
const BOARD_HEIGHT = 1.2;
const BOARD_THICKNESS = 0.5;
const CENTRE_CIRCLE_RADIUS = 5;
const STRIPE_LENGTH = 6;

function circlePoints(radius: number, segments: number): Vector3[] {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const angle = (i / segments) * Math.PI * 2;
    return new Vector3(Math.cos(angle) * radius, LINE_HEIGHT, Math.sin(angle) * radius);
  });
}

function stripedGrass(arena: ArenaConfig, scene: Scene, materials: Materials): StandardMaterial {
  const size = 1024;
  const texture = new DynamicTexture('pitch-turf', size, scene, true);
  const ctx = texture.getContext();
  let seed = 7391;
  function random(): number {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  }

  // Blend neighbouring mower passes through a narrow feathered edge.
  const passes = Math.max(1, Math.round((2 * arena.halfLength) / STRIPE_LENGTH));
  const grass = ctx.createLinearGradient(0, 0, 0, size);
  for (let pass = 0; pass < passes; pass++) {
    const tone = pass % 2 === 0 ? '#227149' : '#318451';
    grass.addColorStop((pass + 0.035) / passes, tone);
    grass.addColorStop((pass + 0.965) / passes, tone);
  }
  ctx.fillStyle = grass;
  ctx.fillRect(0, 0, size, size);

  // Paint in pitch metres so the patches and individual blades keep their proportions.
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(size / (2 * arena.halfWidth), size / (2 * arena.halfLength));
  function patch(x: number, z: number, radiusX: number, radiusZ: number, tint: string): void {
    ctx.save();
    ctx.translate(x, z);
    ctx.scale(radiusX, radiusZ);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, tint);
    fade.addColorStop(1, 'transparent');
    ctx.fillStyle = fade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  for (let i = 0; i < 360; i++) {
    const x = (random() * 2 - 1) * arena.halfWidth;
    const z = (random() * 2 - 1) * arena.halfLength;
    patch(x, z, 0.4 + random() * 2.4, 0.6 + random() * 2.2, i % 2 ? 'rgba(144,155,68,0.22)' : 'rgba(21,83,56,0.22)');
  }

  // Keep the most visible wear where keepers plant their feet and at kick-off.
  for (const z of [-arena.halfLength, 0, arena.halfLength]) {
    const spread = z === 0 ? 1.15 : arena.goalHalfWidth * 0.75;
    for (let i = 0; i < 40; i++) {
      patch(z === 0 ? (random() - 0.5) * spread : (random() * 2 - 1) * spread,
        z - Math.sign(z) * random() * 1.4 + (random() - 0.5) * 0.6,
        0.2 + random() * 0.9, 0.18 + random() * 0.55, 'rgba(165,141,83,0.19)');
    }
  }

  for (const tint of ['rgba(195,201,118,0.28)', 'rgba(12,66,42,0.24)']) {
    ctx.strokeStyle = tint;
    ctx.lineWidth = 0.035;
    for (let batch = 0; batch < 24; batch++) {
      ctx.beginPath();
      for (let blade = 0; blade < 1000; blade++) {
        const x = (random() * 2 - 1) * arena.halfWidth;
        const z = (random() * 2 - 1) * arena.halfLength;
        ctx.moveTo(x, z);
        ctx.lineTo(x + (random() - 0.5) * 0.10, z + 0.05 + random() * 0.10);
      }
      ctx.stroke();
    }
  }
  // Bake the pools of floodlight and the halftone border once in field coordinates.
  const { halfWidth: w, halfLength: l } = arena;
  for (const z of [-l * 0.6, 0, l * 0.6]) patch(0, z, w * 1.22, l * 0.72, 'rgba(189,221,69,.31)');
  for (const edge of [-1, 1]) {
    const shadow = ctx.createLinearGradient(edge * w * 0.62, 0, edge * w, 0);
    shadow.addColorStop(0, 'rgba(2,27,42,0)');
    shadow.addColorStop(1, 'rgba(2,27,42,.49)');
    ctx.fillStyle = shadow;
    ctx.fillRect(0, -l, edge * w, 2 * l);
    ctx.fillStyle = 'rgba(2,34,41,.35)';
    for (let i = 0; i < 9; i++) {
      for (let j = 0; j < (2 * l) / 0.34; j++) {
        ctx.beginPath();
        ctx.arc(edge * (w - i * 0.34), j * 0.34 - l + (i % 2) * 0.17, 0.14 - i * 0.014, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }
  ctx.strokeStyle = 'rgba(255,201,87,.43)';
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.arc(0, 0, CENTRE_CIRCLE_RADIUS - 0.32, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.restore();
  texture.update();

  return materials.create('grass', (m) => {
    m.diffuseTexture = texture;
    m.specularColor = Color3.Black();
  });
}

function buildCrest(scene: Scene, materials: Materials, image: HTMLImageElement) {
  // Give the lettering its own resolution without enlarging the entire turf texture.
  const size = 512;
  const paint = new DynamicTexture('crest-paint', size, scene, true);
  paint.hasAlpha = true;
  paint.getContext().drawImage(image, 0, 0, size, size);
  paint.update();

  // Compensate for the low viewing angle and leave room for the centre circle.
  const crest = MeshBuilder.CreateGround('centre-crest', { width: 6.85, height: 8.65 }, scene);
  crest.position.y = LINE_HEIGHT;
  crest.alphaIndex = 0; // Draw before player shadows and power effects.
  crest.isPickable = false;
  crest.material = materials.create('centre-crest', (m) => {
    m.diffuseTexture = paint;
    m.useAlphaFromDiffuseTexture = true;
    m.specularColor = Color3.Black();
    m.alpha = 0.62;
  });
  return crest;
}

function line(name: string, points: Vector3[], scene: Scene): void {
  MeshBuilder.CreateLines(name, { points }, scene).color = Color3.White();
}

function buildMarkings(arena: ArenaConfig, scene: Scene): void {
  const { halfWidth: w, halfLength: l } = arena;
  const y = LINE_HEIGHT;

  line(
    'touchline',
    [new Vector3(-w, y, -l), new Vector3(w, y, -l), new Vector3(w, y, l), new Vector3(-w, y, l), new Vector3(-w, y, -l)],
    scene,
  );
  // Let the white line show through the paint without cutting across the lettering.
  line('halfway', [new Vector3(-w, y / 2, 0), new Vector3(w, y / 2, 0)], scene);
  line('centre-circle', circlePoints(CENTRE_CIRCLE_RADIUS, 64), scene);

  // The painted area is exactly the box the keeper is confined to.
  const aw = KEEPER.areaHalfWidth;
  for (const side of [-1, 1]) {
    const edge = side * l;
    const inner = side * (l - KEEPER.areaDepth);
    line(
      `goal-area-${side}`,
      [new Vector3(-aw, y, edge), new Vector3(-aw, y, inner), new Vector3(aw, y, inner), new Vector3(aw, y, edge)],
      scene,
    );
  }
}

function buildBoards(arena: ArenaConfig, scene: Scene, materials: Materials): void {
  const { halfWidth: w, halfLength: l, goalHalfWidth: gw } = arena;
  const material = materials.flat('boards', Color3.FromHexString('#15202a'));

  const add = (name: string, width: number, depth: number, x: number, z: number): void => {
    const board = MeshBuilder.CreateBox(name, { width, height: BOARD_HEIGHT, depth }, scene);
    board.position.set(x, BOARD_HEIGHT / 2, z);
    board.material = material;
  };

  const sideLength = l * 2 + BOARD_THICKNESS * 2;
  const endWidth = w - gw;
  for (const side of [-1, 1]) {
    add(`side-${side}`, BOARD_THICKNESS, sideLength, side * (w + BOARD_THICKNESS / 2), 0);
    for (const half of [-1, 1]) {
      add(`end-${side}-${half}`, endWidth, BOARD_THICKNESS, half * (gw + endWidth / 2), side * (l + BOARD_THICKNESS / 2));
    }
  }
}

function buildGoals(arena: ArenaConfig, scene: Scene, materials: Materials, turf: StandardMaterial): void {
  const { halfLength: l, goalHalfWidth: gw, goalHeight: gh, goalDepth: gd } = arena;
  const frame = materials.flat('goal-frame', Color3.FromHexString('#fff3bc'), (m) => m.emissiveColor.setAll(0.18));
  const tape = materials.flat('goal-tape', Color3.FromHexString('#ec3b1a'));
  const steel = materials.flat('goal-hardware', Color3.FromHexString('#8496a5'));
  const hardware: number[] = [];
  function tube(start: Vector3, end: Vector3, diameter: number): void {
    const axis = end.subtract(start);
    const rotation = Quaternion.Identity();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), axis.normalizeToNew(), rotation);
    const scale = new Vector3(diameter, axis.length(), diameter);
    hardware.push(...Matrix.Compose(scale, rotation, Vector3.Center(start, end)).asArray());
  }

  // Match the collision box, leaving the mouth open. Only the interior cords sag.
  const across = Math.max(2, Math.round((gw * 2) / 0.24));
  const rows = Math.max(2, Math.round(gh / 0.24));
  const deep = Math.max(2, Math.round(gd / 0.24));
  for (const side of [-1, 1]) {
    const point = (x: number, y: number, depth: number) => new Vector3(x, y, side * (l + depth));
    const lines: Vector3[][] = [];
    const grass = MeshBuilder.CreateGround(`goal-turf-${side}`, { width: gw * 2, height: gd }, scene);
    grass.position.copyFrom(point(0, 0, gd / 2));
    // Mirror the adjacent strip of grass over the goal line to continue its wear pattern.
    const u = gw / (2 * arena.halfWidth);
    const v = gd / (2 * l);
    const back = side > 0 ? 1 - v : 0;
    const front = side > 0 ? 1 : v;
    grass.setVerticesData(VertexBuffer.UVKind, [0.5 - u, back, 0.5 + u, back, 0.5 - u, front, 0.5 + u, front]);
    grass.material = turf;

    for (const x of [-gw, gw]) {
      const post = MeshBuilder.CreateCylinder(`post-${side}-${x < 0 ? 'l' : 'r'}`, { diameter: 0.18, height: gh }, scene);
      post.position.copyFrom(point(x, gh / 2, 0));
      post.material = frame;
      for (const height of [0.33, gh - 0.29]) {
        const wrap = MeshBuilder.CreateCylinder('tape', { diameter: 0.199, height: 0.26, tessellation: 12 }, scene);
        wrap.position.copyFrom(point(x, height, 0));
        wrap.rotation.z = x * 0.01;
        wrap.material = tape;
      }
      tube(point(x, 0, 0), point(x, 0.13, 0), 0.23);
      tube(point(x, 0.04, 0), point(x, 0.04, gd), 0.08);
      tube(point(x, 0, gd), point(x, gh, gd), 0.065);
      tube(point(x, gh, 0), point(x, gh, gd), 0.065);
      tube(point(x, gh * 0.76, gd), point(x, gh, gd * 0.76), 0.05);
      tube(point(x, 0, gd), point(x, 0.09, gd), 0.25);
      for (let row = 1; row < rows; row++) {
        const y = gh * row / rows;
        lines.push([point(x, y, 0), point(x, y, gd)]);
      }
    }
    const bar = MeshBuilder.CreateCylinder(`bar-${side}`, { diameter: 0.18, height: gw * 2 }, scene);
    bar.rotation.z = Math.PI / 2;
    bar.position.copyFrom(point(0, gh, 0));
    bar.material = frame;
    for (const y of [0.04, gh]) tube(point(-gw, y, gd), point(gw, y, gd), 0.065);

    const roof: Vector3[][] = [];
    for (let i = 0; i <= deep; i++) {
      const depth = gd * i / deep;
      const sag = 0.12 * Math.sin(Math.PI * i / deep);
      const strand = Array.from({ length: across + 1 }, (_, j) =>
        point(gw * (2 * j / across - 1), gh - sag * Math.sin(Math.PI * j / across), depth));
      roof.push(strand);
      if (i > 0 && i < deep) lines.push([point(-gw, 0, depth), ...strand, point(gw, 0, depth)]);
    }
    for (let j = 1; j < across; j++) {
      const x = gw * (2 * j / across - 1);
      lines.push([...roof.map(strand => strand[j]!), point(x, 0, gd)]);
    }
    for (let row = 1; row < rows; row++) {
      const y = gh * row / rows;
      lines.push([point(-gw, y, gd), point(gw, y, gd)]);
    }
    const net = MeshBuilder.CreateLineSystem(`net-${side}`, { lines, useVertexAlpha: true }, scene);
    net.color = new Color3(0.88, 0.93, 0.95);
    net.alpha = 0.55;
    net.isPickable = false;
  }
  const supports = MeshBuilder.CreateCylinder('goal-supports', { diameter: 1, height: 1, tessellation: 12 }, scene);
  supports.material = steel;
  supports.thinInstanceSetBuffer('matrix', new Float32Array(hardware), 16, true);
  supports.isPickable = false;
}

export interface Pitch {
  scene: Scene;
  faceCrest: (alpha: number) => void;
}

class PitchScene extends Scene {
  override attachControl(): void {
    // GameInput and the DOM own input. Babylon's default canvas listeners also
    // query gamepads during scene construction, which can throw on restricted pages.
  }
}

export function buildPitchScene(engine: AbstractEngine, stadium: StadiumDef, crestImage: HTMLImageElement | null): Pitch {
  const arena = stadium.arena;
  const scene = new PitchScene(engine);
  scene.fogColor = Color3.FromHexString('#102a40');
  scene.clearColor = Color4.FromColor3(scene.fogColor, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = 56;
  scene.fogEnd = 112;

  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.73;
  ambient.diffuse = Color3.FromHexString('#adc9fa');
  ambient.groundColor = Color3.FromHexString('#432c4c');
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -1, 0.3), scene);
  sun.intensity = 0.78;
  sun.diffuse = Color3.FromHexString('#ffe1a3');

  const ground = MeshBuilder.CreateGround('pitch', { width: arena.halfWidth * 2, height: arena.halfLength * 2 }, scene);
  // The pitch lives as long as the scene, so these materials are never disposed separately.
  const materials = new Materials(scene);
  const turf = stripedGrass(arena, scene, materials);
  ground.material = turf;
  const crest = crestImage && buildCrest(scene, materials, crestImage);
  function faceCrest(alpha: number) {
    if (crest) crest.rotation.y = -Math.PI / 2 - alpha;
  }
  faceCrest(CAMERA_ALPHA);

  buildMarkings(arena, scene);
  buildBoards(arena, scene, materials);
  buildGoals(arena, scene, materials, turf);
  buildStadium(stadium, scene, materials);
  return { scene, faceCrest };
}
