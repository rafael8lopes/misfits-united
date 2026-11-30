import {
  AbstractEngine,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import type { ArenaConfig } from '@spf/sim';

const LINE_HEIGHT = 0.02;
const BOARD_HEIGHT = 1.2;
const BOARD_THICKNESS = 0.5;
const CENTRE_CIRCLE_RADIUS = 5;
const GOAL_AREA_DEPTH = 5;
const GOAL_AREA_HALF_WIDTH = 8;
const STRIPE_LENGTH = 6;

function flat(name: string, colour: Color3, scene: Scene): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = colour;
  material.specularColor = Color3.Black();
  return material;
}

function circlePoints(radius: number, segments: number): Vector3[] {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const angle = (i / segments) * Math.PI * 2;
    return new Vector3(Math.cos(angle) * radius, LINE_HEIGHT, Math.sin(angle) * radius);
  });
}

function stripedGrass(arena: ArenaConfig, scene: Scene): StandardMaterial {
  const stripes = Math.ceil((arena.halfLength * 2) / STRIPE_LENGTH);
  const texture = new DynamicTexture('grass-stripes', { width: 8, height: stripes * 8 }, scene, false);
  const context = texture.getContext();
  for (let i = 0; i < stripes; i++) {
    context.fillStyle = i % 2 === 0 ? '#2f8f43' : '#38a04d';
    context.fillRect(0, i * 8, 8, 8);
  }
  texture.update();

  const material = new StandardMaterial('grass', scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  return material;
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
  line('halfway', [new Vector3(-w, y, 0), new Vector3(w, y, 0)], scene);
  line('centre-circle', circlePoints(CENTRE_CIRCLE_RADIUS, 64), scene);

  for (const side of [-1, 1]) {
    const edge = side * l;
    const inner = side * (l - GOAL_AREA_DEPTH);
    line(
      `goal-area-${side}`,
      [
        new Vector3(-GOAL_AREA_HALF_WIDTH, y, edge),
        new Vector3(-GOAL_AREA_HALF_WIDTH, y, inner),
        new Vector3(GOAL_AREA_HALF_WIDTH, y, inner),
        new Vector3(GOAL_AREA_HALF_WIDTH, y, edge),
      ],
      scene,
    );
  }
}

function buildBoards(arena: ArenaConfig, scene: Scene): void {
  const { halfWidth: w, halfLength: l, goalHalfWidth: gw } = arena;
  const material = flat('boards', new Color3(0.12, 0.2, 0.42), scene);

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

function buildGoals(arena: ArenaConfig, scene: Scene): void {
  const { halfLength: l, goalHalfWidth: gw, goalHeight: gh, goalDepth: gd } = arena;
  const frame = flat('goal-frame', Color3.White(), scene);
  const net = new StandardMaterial('goal-net', scene);
  net.diffuseColor = Color3.White();
  net.emissiveColor = new Color3(0.6, 0.6, 0.6);
  net.wireframe = true;

  const post = (name: string, x: number, z: number): void => {
    const mesh = MeshBuilder.CreateCylinder(name, { diameter: 0.18, height: gh }, scene);
    mesh.position.set(x, gh / 2, z);
    mesh.material = frame;
  };

  for (const side of [-1, 1]) {
    const z = side * l;
    post(`post-${side}-l`, -gw, z);
    post(`post-${side}-r`, gw, z);

    const bar: Mesh = MeshBuilder.CreateCylinder(`bar-${side}`, { diameter: 0.18, height: gw * 2 }, scene);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, gh, z);
    bar.material = frame;

    const netMesh = MeshBuilder.CreateBox(`net-${side}`, { width: gw * 2, height: gh, depth: gd }, scene);
    netMesh.position.set(0, gh / 2, side * (l + gd / 2));
    netMesh.material = net;
  }
}

export function buildPitchScene(engine: AbstractEngine, arena: ArenaConfig): Scene {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.04, 0.06, 0.1, 1);

  const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.75;
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -1, 0.3), scene);
  sun.intensity = 0.6;

  const ground = MeshBuilder.CreateGround('pitch', { width: arena.halfWidth * 2, height: arena.halfLength * 2 }, scene);
  ground.material = stripedGrass(arena, scene);

  buildMarkings(arena, scene);
  buildBoards(arena, scene);
  buildGoals(arena, scene);
  return scene;
}
