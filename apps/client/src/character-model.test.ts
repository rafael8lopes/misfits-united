import { Color3, NullEngine, Scene, Vector3, type AbstractMesh } from '@babylonjs/core';
import { expect, it } from 'vitest';
import { CharacterModel, type Crest } from './character-model';
import { CELEBRATIONS, TEAMMATE_REACTIONS, OPPONENT_REACTIONS } from './goal-reactions';
import { Materials } from './materials';
import { IDLE_POSE as idle } from './player-pose';

function player(crest: Crest, keeper = false) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const materials = new Materials(scene);
  const model = new CharacterModel(scene, {
    crest, keeper, bulk: 1, height: 1,
    palette: {
      fabric: materials.flat('player', Color3.White()),
      kit: Color3.Green(), trim: Color3.Black(), skin: Color3.White(), accent: Color3.Yellow(),
    },
  }, 'test', materials);
  return { scene, model, engine, materials };
}

/** Use the actual sole vertices. The corners of a rotated bounding box can be below ground. */
function groundClearance(mesh: AbstractMesh): number {
  const world = mesh.computeWorldMatrix(true);
  const vertices = mesh.getVerticesData('position')!;
  let low = Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    low = Math.min(low, Vector3.TransformCoordinates(Vector3.FromArray(vertices, i), world).y);
  }
  return low;
}

it.each([false, true])('plants both boots at rest and clears the pitch through a stride (keeper %s)', (keeper) => {
  const { scene, model, engine } = player('none', keeper);
  try {
    const boots = scene.meshes.filter((mesh) => mesh.name === 'boot');
    expect(boots).toHaveLength(2);
    model.update(0, 0, 0, idle, 0);
    for (const boot of boots) expect(Math.abs(groundClearance(boot))).toBeLessThan(0.025);
    for (let frame = 0; frame < 60; frame++) {
      model.update(0, 0, 0, { ...idle, speed: 8 }, 1 / 60);
      const clearance = Math.min(...boots.map(groundClearance));
      expect(clearance).toBeGreaterThan(-0.025);
      expect(clearance).toBeLessThan(0.18);
    }
  } finally {
    engine.dispose();
  }
});

it('grounds every goal pose, clears gameplay effects and returns to idle after the goal', () => {
  const { scene, model, engine } = player('quiff');
  try {
    const boots = scene.meshes.filter((mesh) => mesh.name === 'boot');
    const running = { ...idle, speed: 10, calling: true, star: true, shield: true, presence: 0 };
    model.update(0, 0, 0, running, 1);
    for (const move of [...CELEBRATIONS, ...TEAMMATE_REACTIONS, ...OPPONENT_REACTIONS]) {
      const expression = OPPONENT_REACTIONS.includes(move) ? 'upset' : 'happy';
      for (let frame = 0; frame < 60; frame++) {
        const pose = move(frame / 30);
        model.update(0, 0, 0, running, 1 / 30, { ...pose, expression });
        const clearance = Math.min(...boots.map(groundClearance));
        expect(Math.abs(clearance - (pose.jump ?? 0))).toBeLessThan(0.03);
      }
      expect(scene.getMeshByName('test-' + expression)?.isEnabled()).toBe(true);
      expect(scene.getMeshByName('test-goal-prop')?.isEnabled()).toBe(!!move(0).showProp);
      for (const part of ['pint', 'call', 'shield', 'normal']) expect(scene.getMeshByName('test-' + part)?.isEnabled()).toBe(false);
    }
    model.update(0, 0, 0, idle, 0);
    expect(scene.getMeshByName('test-normal')?.isEnabled()).toBe(true);
    expect(scene.getMeshByName('test-goal-prop')?.isEnabled()).toBe(false);
    expect(scene.getMeshByName('test-upset')?.isEnabled()).toBe(false);
    for (const boot of boots) expect(Math.abs(groundClearance(boot))).toBeLessThan(0.025);
  } finally {
    engine.dispose();
  }
});

it('keeps charged and cursed badges side by side, with the pass request above both', () => {
  const { scene, model, engine } = player('ponytail');
  try {
    const pint = scene.getMeshByName('test-pint')!;
    const hazard = scene.getMeshByName('test-hazard')!;
    const call = scene.getMeshByName('test-call')!;
    const marked = { ...idle, star: true, curse: 'slow' as const };
    model.update(0, 0, Math.PI, marked, 0);
    expect(pint.isEnabled()).toBe(true);
    expect(hazard.isEnabled()).toBe(true);
    expect(pint.position.x).toBeLessThan(0);
    expect(scene.getTransformNodeByName('test-curse')!.position.x).toBeGreaterThan(0);
    const height = model.nameplateHeight;
    model.update(0, 0, 0, { ...marked, calling: true }, 0);
    expect(call.isEnabled()).toBe(true);
    expect(model.nameplateHeight).toBeGreaterThan(height);
    expect(model.nameplateHeight).toBeGreaterThan(call.position.y);
    model.update(0, 0, 0, { ...idle, star: true }, 0);
    expect(hazard.isEnabled()).toBe(false);
    expect(pint.position.x).toBe(0);
    model.update(0, 0, 0, { ...idle, down: true, downLeft: 1 }, 0.3);
    expect(pint.isEnabled()).toBe(false);
    expect(scene.meshes.filter((m) => m.name === 'test-dizzy-star' && m.isEnabled())).toHaveLength(3);
  } finally {
    engine.dispose();
  }
});

it('hides the entire player, including the bucket hat, then restores and disposes it', () => {
  const { scene, model, engine, materials } = player('bucket');
  try {
    model.update(0, 0, 0, { ...idle, presence: 0 }, 0);
    expect(scene.meshes.some((mesh) => mesh.isEnabled())).toBe(false);
    model.update(0, 0, 0, { ...idle, presence: 0.3 }, 0);
    const visible = scene.meshes.filter((mesh) => mesh.isEnabled());
    expect(visible.map((mesh) => mesh.name)).toContain('test-head');
    expect(visible.every((mesh) => mesh.visibility === 0.3)).toBe(true);
    model.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials.map((m) => m.name).sort()).toEqual(['Golden Pint', 'Yard Hazard', 'player']);
    materials.dispose();
    expect(scene.materials).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
  } finally {
    engine.dispose();
  }
});
