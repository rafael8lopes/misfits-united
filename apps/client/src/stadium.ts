import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Vector3,
  type Scene,
  type StandardMaterial,
} from "@babylonjs/core";
import type { StadiumDef } from "@spf/content";
import { buildNeighbourhood } from "./neighbourhood";
import { buildConcourse } from "./concourse";
import { buildPitchside } from "./pitchside";
import { Materials } from "./materials";

/** Build static fixtures in batches so every seat and spectator doesn't cost a draw call. */
export function buildStadium(
  stadium: StadiumDef,
  scene: Scene,
  materials: Materials,
): void {
  const { halfWidth: w, halfLength: l, goalDepth } = stadium.arena;
  const concrete = materials.flat(
    "precast-concrete",
    Color3.FromHexString("#aeb5bc"),
  );
  const steel = materials.flat(
    "grandstand-steel",
    Color3.FromHexString("#26354a"),
  );
  const trim = materials.flat("club-gold", Color3.FromHexString("#ffbe43"));
  const blue = materials.flat(
    "club-seats",
    Color3.FromHexString(stadium.standColor),
  );
  const white = materials.flat("away-seats", Color3.FromHexString("#e1e9e9"));
  const coral = materials.flat(
    "supporter-red",
    Color3.FromHexString("#ce5850"),
  );
  const skin = ["#b77856", "#e7b08a", "#805238"].map((color, i) =>
    materials.flat("crowd-skin-" + i, Color3.FromHexString(color)),
  );
  const lamps = materials.glow("floodlight-lenses", new Color3(1, 0.96, 0.78));
  const batches = new Map<StandardMaterial, number[]>();
  function box(
    mat: StandardMaterial,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    tilt = 0,
  ): void {
    let instances = batches.get(mat);
    if (!instances) {
      instances = [];
      batches.set(mat, instances);
    }
    const transform = Matrix.Compose(
      new Vector3(width, height, depth),
      Quaternion.RotationAxis(Vector3.Forward(), tilt),
      new Vector3(x, y, z),
    );
    instances.push(...transform.asArray());
  }

  buildPitchside(stadium, scene, materials);

  const endApron = goalDepth + 3;
  buildConcourse(stadium.arena, scene, materials);
  buildNeighbourhood(stadium.arena, scene, materials, box);

  // Work along each stand in local metres. Positive distance points away from the grass.
  for (const touchline of [true, false]) {
    const span = (touchline ? l : w) * 2;
    const blocks = touchline ? 4 : 3;
    const bay = span / blocks;
    for (const side of [-1, 1]) {
      const front = touchline ? w + 4 : l + endApron;
      function fixture(
        mat: StandardMaterial,
        along: number,
        out: number,
        y: number,
        length: number,
        depth: number,
        height: number,
      ): void {
        const radial = side * (front + out);
        if (touchline) box(mat, radial, y, along, depth, height, length);
        else box(mat, along, y, radial, length, height, depth);
      }
      for (let row = 0; row < 6; row++) {
        const level = (row + 1) * 0.55;
        const out = row + 0.5;
        fixture(concrete, 0, out, level / 2, span, 1, level);
        for (let block = 0; block < blocks; block++) {
          const start = -span / 2 + block * bay;
          const count = Math.floor((bay - 1.8) / 0.88);
          for (let seat = 0; seat < count; seat++) {
            const along = start + 0.9 + ((seat + 0.5) * (bay - 1.8)) / count;
            const fabric = (row + block) % 5 === 0 ? white : blue;
            fixture(fabric, along, out, level + 0.13, 0.65, 0.57, 0.16);
            fixture(fabric, along, out + 0.23, level + 0.34, 0.65, 0.13, 0.4);
            const pattern = (seat * 37 + row * 17 + block * 11) % 23;
            if (pattern < 14) {
              const shirt = [blue, white, coral, trim, steel][pattern % 5]!;
              fixture(shirt, along, out - 0.05, level + 0.46, 0.44, 0.36, 0.5);
              fixture(
                skin[pattern % skin.length]!,
                along,
                out - 0.05,
                level + 0.84,
                0.26,
                0.26,
                0.26,
              );
            }
          }
          // Half steps bridge the terrace risers. Gold nosings mark the aisles.
          const aisle = start + bay;
          if (block + 1 < blocks) {
            fixture(concrete, aisle, out + 0.25, level + 0.13, 1.35, 0.5, 0.26);
            fixture(trim, aisle, out + 0.03, level + 0.27, 1.35, 0.08, 0.025);
          }
        }
      }
      // Split the rear enclosure around the concourse entrance.
      for (const half of [-1, 1]) {
        fixture(
          concrete,
          half * (span / 4 + 0.8),
          8,
          1.9,
          span / 2 - 1.6,
          0.4,
          3.8,
        );
      }
      fixture(steel, 0, 8, 3.75, span, 0.55, 0.4);
      fixture(trim, 0, 8, 4, span, 0.56, 0.12);

      // Cover the far grandstand. The camera-side terraces stay open.
      if (touchline && side === -1) {
        const seam = materials.flat("roof-seams", Color3.FromHexString("#345779"));
        const glass = materials.flat("roof-glazing", Color3.FromHexString("#97cddd"));
        const slope = 0.1;
        const roofY = (out: number) => 8.25 - (out - 0.5) * slope;
        // The sheet metal falls towards the rear gutter. All ribs follow its pitch.
        function panel(mat: StandardMaterial, along: number, out: number, length: number, depth: number, lift: number, thickness: number) {
          box(mat, -front - out, roofY(out) + lift, along, depth * Math.hypot(1, slope), thickness, length, Math.atan(slope));
        }
        panel(blue, 0, 4.5, span + 1, 8, 0, 0.18);
        const sheets = Math.ceil(span / 1.25);
        for (let i = 0; i <= sheets; i++) {
          panel(seam, (i / sheets - 0.5) * span, 4.5, 0.075, 8, 0.13, 0.1);
        }
        for (const end of [-1, 1]) {
          panel(steel, end * (span / 2 + 0.43), 4.5, 0.16, 8, -0.06, 0.42);
        }
        fixture(steel, 0, 0.5, 8.02, span + 1, 0.22, 0.63);
        fixture(trim, 0, 0.47, 7.8, span + 1, 0.29, 0.14);
        fixture(steel, 0, 8.62, 7.29, span + 1, 0.36, 0.24);
        fixture(concrete, 0, 8.78, 7.44, span + 1, 0.08, 0.15);

        for (let post = 0; post <= blocks; post++) {
          const along = -span / 2 + post * bay;
          fixture(steel, along, 7.5, 3.72, 0.3, 0.38, 7.44);
          fixture(concrete, along, 8.62, 3.6, 0.16, 0.16, 7.2);
          panel(steel, along, 4.5, 0.24, 8, -0.2, 0.23);
          panel(steel, along, 4.5, 0.19, 8, -1.05, 0.16);
          for (let strut = 0; strut < 8; strut++) {
            const out = 1 + strut;
            const rise = slope + (strut % 2 ? -0.85 : 0.85);
            box(steel, -front - out, roofY(out) - 0.625, along, Math.hypot(1, rise), 0.12, 0.14, Math.atan(rise));
          }
        }

        for (let section = 0; section < blocks; section++) {
          const centre = -span / 2 + (section + 0.5) * bay;
          const length = bay * 0.62;
          panel(steel, centre, 5.5, length + 0.24, 1.85, 0.21, 0.18);
          panel(glass, centre, 5.5, length, 1.62, 0.31, 0.06);
          for (let pane = 1; pane < 6; pane++) {
            panel(seam, centre + length * (pane / 6 - 0.5), 5.5, 0.09, 1.7, 0.36, 0.06);
          }
          for (const offset of [-0.22, 0.22]) {
            const along = centre + bay * offset;
            fixture(steel, along, 1.1, 7.55, 3.2, 0.42, 0.34);
            fixture(lamps, along, 0.87, 7.53, 2.95, 0.06, 0.16);
          }
        }
      }
    }
  }

  // Twin-column lighting towers with cross bracing and individual lamp banks.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (w + 10);
      const z = sz * (l + endApron + 3);
      box(concrete, x, 0.28, z, 2.4, 0.56, 1.6);
      for (const leg of [-1, 1])
        box(steel, x + leg * 0.68, 6, z, 0.22, 12, 0.32);
      for (let rung = 0; rung < 6; rung++) {
        box(
          steel,
          x,
          rung * 2 + 1,
          z,
          0.13,
          2.42,
          0.15,
          (rung % 2 ? 1 : -1) * 0.6,
        );
      }
      box(steel, x, 12.3, z, 4, 1.75, 0.55);
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 2; j++)
          box(
            lamps,
            x + (i - 2) * 0.76,
            11.92 + j * 0.76,
            z - sz * 0.29,
            0.61,
            0.59,
            0.1,
          );
      }
    }
  }

  for (const [material, instances] of batches) {
    const mesh = MeshBuilder.CreateBox(material.name + "-fixtures", {}, scene);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.thinInstanceSetBuffer("matrix", new Float32Array(instances), 16, true);
    mesh.freezeWorldMatrix();
  }

  const fascia = new DynamicTexture(
    "grandstand-lettering",
    { width: 1024, height: 128 },
    scene,
    false,
  );
  fascia.drawText(
    stadium.name.toUpperCase(),
    null,
    94,
    "bold 84px sans-serif",
    "#ffce67",
    "#1d314a",
    true,
  );
  const sign = MeshBuilder.CreatePlane(
    "grandstand-name",
    { width: 13, height: 1.62, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  sign.position.set(-w - 4.28, 7.55, 0);
  sign.rotation.y = -Math.PI / 2;
  sign.material = materials.create("grandstand-sign", (m) => {
    m.diffuseTexture = fascia;
    m.specularColor = Color3.Black();
  });
}
