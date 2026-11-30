import {
  AbstractEngine,
  ArcRotateCamera,
  Color3,
  Color4,
  HemisphericLight,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';

/** Pitch dimensions in metres. Stadium presets will supply these later. */
const PITCH_WIDTH = 68;
const PITCH_LENGTH = 105;
const CENTRE_CIRCLE_RADIUS = 9.15;
const LINE_HEIGHT = 0.02;

function circlePoints(radius: number, segments: number): Vector3[] {
  const points: Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    points.push(new Vector3(Math.cos(angle) * radius, LINE_HEIGHT, Math.sin(angle) * radius));
  }
  return points;
}

export function buildPitchScene(engine: AbstractEngine): Scene {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.04, 0.06, 0.1, 1);

  const camera = new ArcRotateCamera('camera', -Math.PI / 4, Math.PI / 3.4, 120, Vector3.Zero(), scene);
  camera.fov = 0.55;

  const light = new HemisphericLight('light', new Vector3(0.3, 1, 0.2), scene);
  light.intensity = 0.9;

  const grass = new StandardMaterial('grass', scene);
  grass.diffuseColor = new Color3(0.18, 0.55, 0.25);
  grass.specularColor = Color3.Black();

  const ground = MeshBuilder.CreateGround('pitch', { width: PITCH_WIDTH, height: PITCH_LENGTH }, scene);
  ground.material = grass;

  const lineColour = new Color3(1, 1, 1);
  const halfW = PITCH_WIDTH / 2;
  const halfL = PITCH_LENGTH / 2;

  MeshBuilder.CreateLines(
    'touchline',
    {
      points: [
        new Vector3(-halfW, LINE_HEIGHT, -halfL),
        new Vector3(halfW, LINE_HEIGHT, -halfL),
        new Vector3(halfW, LINE_HEIGHT, halfL),
        new Vector3(-halfW, LINE_HEIGHT, halfL),
        new Vector3(-halfW, LINE_HEIGHT, -halfL),
      ],
    },
    scene,
  ).color = lineColour;

  MeshBuilder.CreateLines(
    'halfway',
    { points: [new Vector3(-halfW, LINE_HEIGHT, 0), new Vector3(halfW, LINE_HEIGHT, 0)] },
    scene,
  ).color = lineColour;

  MeshBuilder.CreateLines('centre-circle', { points: circlePoints(CENTRE_CIRCLE_RADIUS, 64) }, scene).color =
    lineColour;

  return scene;
}
