import { DynamicTexture, Vector3, type Scene } from '@babylonjs/core';

function panelPlanes() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices: Vector3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-phi, phi]) {
      vertices.push(new Vector3(0, a, b), new Vector3(a, b, 0), new Vector3(b, 0, a));
    }
  }

  // Truncate each vertex a third of the way along its edges. The cuts form the
  // twelve pentagons and leave twenty hexagons in the original face planes.
  const adjacent = (a: Vector3, b: Vector3) => Math.abs(Vector3.DistanceSquared(a, b) - 4) < 1e-6;
  const panels = vertices.map((vertex) => {
    const normal = vertex.normalizeToNew();
    const neighbour = vertices.find((other) => adjacent(vertex, other))!;
    const corner = Vector3.Lerp(vertex, neighbour, 1 / 3);
    return { plane: normal.scale(1 / Vector3.Dot(normal, corner)), dark: true };
  });
  for (const [i, a] of vertices.entries()) {
    for (const [j, b] of vertices.entries()) {
      if (j <= i || !adjacent(a, b)) continue;
      for (const c of vertices.slice(j + 1)) {
        if (!adjacent(a, c) || !adjacent(b, c)) continue;
        const normal = a.add(b).addInPlace(c).normalize();
        panels.push({ plane: normal.scale(1 / Vector3.Dot(normal, a)), dark: false });
      }
    }
  }
  return panels;
}

/** Project the panel layout onto Babylon's sphere UVs, with recessed seams and fine leather grain. */
export function createFootballTexture(scene: Scene): DynamicTexture {
  const width = 512;
  const height = 256;
  const texture = new DynamicTexture('football-leather', { width, height }, scene, true);
  const ctx = texture.getContext();
  const pixels = new ImageData(width, height);
  const panels = panelPlanes();
  let seed = 1403;
  for (let row = 0; row < height; row++) {
    const polar = Math.PI * (1 - (row + 0.5) / height);
    const y = Math.cos(polar);
    const ring = Math.sin(polar);
    for (let column = 0; column < width; column++) {
      const longitude = (2 * Math.PI * (column + 0.5)) / width;
      const x = ring * Math.cos(longitude);
      const z = -ring * Math.sin(longitude);
      let nearest = -Infinity;
      let next = -Infinity;
      let dark = false;
      for (const panel of panels) {
        const { plane } = panel;
        const score = x * plane.x + y * plane.y + z * plane.z;
        if (score > nearest) {
          next = nearest;
          nearest = score;
          dark = panel.dark;
        } else {
          next = Math.max(next, score);
        }
      }

      const gap = nearest - next;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = (seed / 0x100000000 - 0.5) * 13;
      const seam = Math.min(1, gap / 0.009);
      const stitch = gap > 0.009 && gap < 0.013 ? Math.max(0, Math.sin((x + 1.4 * y + 0.9 * z) * 275)) : 0;
      const leather = dark ? 43 : 238;
      const tone = Math.round(34 + (leather - 34) * seam + grain + stitch * (dark ? 25 : -36));
      const offset = (row * width + column) * 4;
      pixels.data[offset] = tone + (dark ? -4 : 2);
      pixels.data[offset + 1] = tone;
      pixels.data[offset + 2] = tone + (dark ? 8 : -8);
      pixels.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  texture.update();
  return texture;
}
