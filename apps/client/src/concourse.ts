import { Color3, DynamicTexture, MeshBuilder, type Scene } from '@babylonjs/core';
import type { ArenaConfig } from '@spf/sim';
import { Materials } from './materials';

export function concourseBounds(arena: ArenaConfig) {
  return { outerX: arena.halfWidth + 16, outerZ: arena.halfLength + arena.goalDepth + 15 };
}

/** Bake the paving, ironwork and paint into one surface at stadium scale. */
export function buildConcourse(arena: ArenaConfig, scene: Scene, materials: Materials): void {
  const { halfWidth: w, halfLength: l, goalDepth } = arena;
  const { outerX, outerZ } = concourseBounds(arena);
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

  // Lay rubber panels in local coordinates, moving outwards from each board.
  function apron(length: number, depth: number, behindGoal: boolean): void {
    const count = Math.ceil(length / 2.5);
    const panel = length / count;
    for (let i = 0; i < count; i++) {
      const start = i * panel - length / 2;
      const grey = 87 + Math.floor(random() * 10);
      ctx.fillStyle = `rgb(${grey},${grey + 7},${grey + 16})`;
      ctx.fillRect(start, 0, panel, depth);
      ctx.fillStyle = '#434b55';
      ctx.fillRect(start, 0, 0.048, depth);
      ctx.fillStyle = '#77808a';
      ctx.fillRect(start + 0.05, 0, 0.035, depth);
      for (let fleck = 0; fleck < 430; fleck++) {
        ctx.fillStyle = fleck % 2 ? 'rgba(220,221,205,0.19)' : 'rgba(20,25,35,0.22)';
        ctx.fillRect(start + random() * panel, random() * depth, 0.045, 0.04);
      }
      // Short, paired scuffs left by equipment wheels.
      ctx.save();
      ctx.translate(start + panel / 2, 1.4 + random() * 1.3);
      ctx.rotate((random() - 0.5) * 0.7);
      ctx.fillStyle = 'rgba(29,34,42,0.20)';
      ctx.fillRect(-0.4, 0, 0.75, 0.045);
      ctx.fillRect(-0.28, 0.11, 0.55, 0.055);
      ctx.restore();
    }

    const shade = ctx.createLinearGradient(0, 0.5, 0, 1.1);
    shade.addColorStop(0, 'rgba(15,25,36,0.48)');
    shade.addColorStop(1, 'rgba(15,25,36,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-length / 2, 0.5, length, 0.6);
    ctx.fillStyle = '#d4b263';
    ctx.fillRect(-length / 2, depth - 0.14, length, 0.08);

    if (!behindGoal) {
      ctx.fillStyle = '#303943';
      ctx.fillRect(-length / 2, 0.62, length, 0.22);
      ctx.fillStyle = '#808891';
      for (let x = -length / 2; x < length / 2; x += 0.19) ctx.fillRect(x, 0.65, 0.07, 0.16);
      return;
    }
    // Faded corner brackets frame each photographer's working area.
    for (const flank of [-1, 1]) {
      const centre = flank * (arena.goalHalfWidth + 3);
      ctx.fillStyle = '#404c59';
      ctx.fillRect(centre - 1.32, 1.35, 2.64, 2.15);
      ctx.fillStyle = '#63717b';
      for (let x = -1.2; x <= 1.2; x += 0.15) ctx.fillRect(centre + x, 1.46, 0.04, 1.93);
      ctx.fillStyle = '#ddd9c2';
      for (const edge of [-1, 1]) {
        const x = centre + edge * 1.32;
        ctx.fillRect(x, 1.35, -edge * 0.48, 0.09);
        ctx.fillRect(x, 3.41, -edge * 0.48, 0.09);
        ctx.fillRect(x, 1.35, -edge * 0.09, 0.44);
        ctx.fillRect(x, 3.5, -edge * 0.09, -0.44);
      }
    }
  }

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(0, side * l);
    ctx.scale(1, side);
    apron(2 * w, goalDepth + 2.3, true);
    ctx.restore();
    ctx.save();
    ctx.translate(side * w, 0);
    ctx.rotate(-side * Math.PI / 2);
    apron(2 * l, 3.8, false);
    ctx.restore();


    const benchZ = side * l * 0.32;
    ctx.fillStyle = '#424b55';
    ctx.fillRect(-w - 3.85, benchZ - 4.9, 3.05, 9.8);
    // Recessed strips beneath the seats and a clear lane for the coach.
    ctx.fillStyle = '#343f49';
    ctx.fillRect(-w - 3.56, benchZ - 3.65, 1.63, 7.3);
    ctx.fillStyle = '#505d66';
    for (let offset = -3.55; offset < 3.6; offset += 0.17) {
      ctx.fillRect(-w - 3.49, benchZ + offset, 1.49, 0.055);
    }
    ctx.fillStyle = side > 0 ? '#dc894f' : '#55b4bc';
    ctx.fillRect(-w - 1.94, benchZ - 3.65, 0.1, 7.3);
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
