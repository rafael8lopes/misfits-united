import { Color3, DynamicTexture, MeshBuilder, type Scene } from '@babylonjs/core';
import type { ArenaConfig } from '@spf/sim';
import { Materials } from './materials';

/** Bake the paving, ironwork and paint into one surface at stadium scale. */
export function buildConcourse(arena: ArenaConfig, scene: Scene, materials: Materials): void {
  const { halfWidth: w, halfLength: l, goalDepth } = arena;
  const outerX = w + 16;
  const outerZ = l + goalDepth + 15;
  const texture = new DynamicTexture('concourse-surface', 2048, scene, true);
  const ctx = texture.getContext();
  ctx.translate(1024, 1024);
  ctx.scale(1024 / outerX, 1024 / outerZ);
  let seed = 12037;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  // Stagger the joints and vary individual precast slabs.
  ctx.fillStyle = '#60656a';
  ctx.fillRect(-outerX, -outerZ, outerX * 2, outerZ * 2);
  for (let row = 0; row * 1.15 < outerZ * 2; row++) {
    for (let x = -outerX - (row % 2) * 1.1; x < outerX; x += 2.2) {
      const grey = 122 + Math.floor(random() * 12);
      ctx.fillStyle = `rgb(${grey},${grey + 3},${grey + 5})`;
      ctx.fillRect(x, -outerZ + row * 1.15, 2.16, 1.11);
    }
  }

  // A darker service apron separates the boards from the public walkways.
  ctx.fillStyle = '#606770';
  ctx.fillRect(-w - 3.8, -l - goalDepth - 2.3, (w + 3.8) * 2, (l + goalDepth + 2.3) * 2);
  for (let i = 0; i < 70000; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(230,225,209,0.12)' : 'rgba(20,25,32,0.14)';
    ctx.fillRect((random() * 2 - 1) * outerX, (random() * 2 - 1) * outerZ, 0.06, 0.04);
  }

  for (const side of [-1, 1]) {
    const benchZ = side * l * 0.32;
    ctx.fillStyle = '#424b55';
    ctx.fillRect(-w - 3.85, benchZ - 4.9, 3.05, 9.8);
    ctx.strokeStyle = '#cecfc6';
    ctx.lineWidth = 0.09;
    ctx.setLineDash([0.6, 0.32]);
    ctx.strokeRect(-w - 3.75, benchZ - 4.8, 2.85, 9.6);
    ctx.setLineDash([]);

    // A continuous drainage channel runs behind each goal.
    const drainZ = side * (l + goalDepth + 1.4);
    ctx.fillStyle = '#373e45';
    ctx.fillRect(-w, drainZ - 0.18, w * 2, 0.36);
    ctx.fillStyle = '#949b9c';
    for (let x = -w + 0.08; x < w; x += 0.22) ctx.fillRect(x, drainZ - 0.14, 0.075, 0.28);

    // Crossing stripes lead through the rear stand entrances.
    ctx.fillStyle = '#dad9c8';
    for (let n = 0; n < 5; n++) {
      const offset = n * 0.56;
      ctx.fillRect(side * (w + 12.6 + offset) - 0.15, -1.35, 0.3, 2.7);
      ctx.fillRect(-1.35, side * (l + goalDepth + 11.6 + offset) - 0.15, 2.7, 0.3);
    }
    for (const end of [-1, 1]) {
      // Keep-clear hatching on the service pads at the four corners.
      ctx.save();
      ctx.translate(side * (w + 2.5), end * (l + 2));
      ctx.beginPath();
      ctx.rect(-1.6, -1, 3.2, 2);
      ctx.clip();
      ctx.strokeStyle = '#c9ac63';
      ctx.lineWidth = 0.13;
      ctx.beginPath();
      for (let x = -4; x < 2; x += 0.72) {
        ctx.moveTo(x, -1);
        ctx.lineTo(x + 2, 1);
      }
      ctx.stroke();
      ctx.restore();

      const coverX = side * (w + 2.25), coverZ = end * l * 0.62;
      ctx.fillStyle = '#303941';
      ctx.fillRect(coverX - 0.42, coverZ - 0.57, 0.84, 1.14);
      ctx.fillStyle = '#798187';
      ctx.fillRect(coverX - 0.36, coverZ - 0.51, 0.72, 1.02);
      ctx.fillStyle = '#48515b';
      for (let n = -2; n <= 2; n++) ctx.fillRect(coverX - 0.25, coverZ + n * 0.16, 0.5, 0.06);
    }
  }

  texture.update();
  const floor = MeshBuilder.CreateGround('concourse', { width: outerX * 2, height: outerZ * 2 }, scene);
  floor.position.y = -0.02;
  floor.isPickable = false;
  floor.material = materials.create('concourse-paving', m => {
    m.diffuseTexture = texture;
    m.specularColor = Color3.Black();
  });
  floor.freezeWorldMatrix();
}
