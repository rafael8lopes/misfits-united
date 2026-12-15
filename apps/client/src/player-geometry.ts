import { Mesh, Vector3, VertexData, type Color3, type TransformNode, type StandardMaterial } from './babylon';

type Point = [x: number, y: number, z: number];
type Ring = [height: number, widthRadius: number, depthRadius?: number, forward?: number, sideways?: number];

/** Bake all the coloured surfaces on one joint into one draw, in joint-local coordinates. */
export class PlayerPart {
  private readonly positions: number[] = [];
  private readonly indices: number[] = [];
  private readonly colors: number[] = [];

  /** Horizontal elliptical sections, ordered from bottom to top. */
  profile(color: Color3, rings: Ring[], sides = 12): void {
    this.surface(color, rings, sides, (x, y, z) => this.positions.push(x, y, z));
  }

  oval(color: Color3, [x, y, z]: Point, [w, h, d]: Point, roll = 0): void {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    this.surface(color, [[-h, 0], [-h * 0.65, w * 0.76, d * 0.76], [0, w, d],
      [h * 0.65, w * 0.76, d * 0.76], [h, 0]], 10, (u, v, t) => {
      this.positions.push(x + u * c - v * s, y + u * s + v * c, z + t);
    });
  }

  /** A vertical ring, baked into the same mesh as the ear. */
  hoop(color: Color3, [x, y, z]: Point, radius: number, gauge: number): void {
    this.surface(
      color,
      [
        [-gauge, radius],
        [0, radius + gauge],
        [gauge, radius],
        [0, radius - gauge],
        [-gauge, radius],
      ],
      16,
      (u, v, t) => this.positions.push(x + u, y + t, z - v),
    );
  }

  /** A swept, pointed lock of hair. Offset its widest section to give the tip a bend. */
  lock(color: Color3, start: Point, tip: Point, radius: number, bend = 0): void {
    const axis = Vector3.FromArray(tip).subtract(Vector3.FromArray(start));
    const length = axis.length();
    axis.normalize();
    const right = Vector3.Cross(axis, Math.abs(axis.z) > 0.9 ? Vector3.Up() : Vector3.Forward()).normalize();
    const back = Vector3.Cross(right, axis);
    this.surface(color, [[0, 0], [length * 0.17, radius * 0.9], [length * 0.46, radius, radius * 0.78, bend],
      [length, 0]], 7, (x, y, z) => {
      this.positions.push(
        start[0] + right.x * x + axis.x * y + back.x * z,
        start[1] + right.y * x + axis.y * y + back.y * z,
        start[2] + right.z * x + axis.z * y + back.z * z,
      );
    });
  }

  private surface(color: Color3, rings: Ring[], sides: number, vertex: (x: number, y: number, z: number) => void): void {
    let previous = -1;
    let previousCount = 0;
    for (const [y, w, d = w, z = 0, x = 0] of rings) {
      const first = this.positions.length / 3;
      // Collapse each tip to one vertex so the cap has no zero-area triangles.
      const count = w === 0 ? 1 : sides;
      for (let i = 0; i < count; i++) {
        const angle = i * 2 * Math.PI / sides;
        vertex(x + w * Math.cos(angle), y, z + d * Math.sin(angle));
        this.colors.push(color.r, color.g, color.b, 1);
      }
      for (let i = 0; previous >= 0 && i < sides; i++) {
        const next = (i + 1) % sides;
        if (previousCount > 1) this.indices.push(previous + i, previous + next, first + i % count);
        if (count > 1) this.indices.push(first + i, previous + next % previousCount, first + next);
      }
      previous = first;
      previousCount = count;
    }
  }

  build(name: string, parent: TransformNode, material: StandardMaterial): Mesh {
    const mesh = new Mesh(name, parent.getScene());
    const data = new VertexData();
    data.positions = this.positions;
    data.indices = this.indices;
    data.colors = this.colors;
    data.normals = [];
    VertexData.ComputeNormals(this.positions, this.indices, data.normals);
    // Two bands of baked ink under brows, sleeves and hems. Vertex colour keeps this
    // independent of the renderer and adds no passes to the articulated meshes.
    for (let i = 0; i < this.colors.length / 4; i++) {
      const up = data.normals[i * 3 + 1]!;
      const band = up < -0.22 ? 0.69 : up > 0.56 ? 1.08 : 1;
      for (let channel = 0; channel < 3; channel++) {
        const at = i * 4 + channel;
        this.colors[at] = Math.min(1, this.colors[at]! * band);
      }
    }
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.parent = parent;
    return mesh;
  }
}
