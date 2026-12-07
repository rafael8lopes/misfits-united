import { buildArenaBoxes, type ArenaConfig, type Box } from '../arena';
import { clamp } from '../math';
import { BALL } from '../tuning';
import type { BallState, ImpactReporter, PhysicsSnapshot, PhysicsWorld } from './world';

/** Sphere-versus-box solver for balls inside a static arena. Fully deterministic and trivially serialisable. */
export class CustomPhysicsWorld implements PhysicsWorld {
  private readonly boxes: readonly Box[];
  private obstacles: readonly Box[] = [];
  private ballList: BallState[] = [];
  private nextBallId = 1;

  constructor(private readonly arena: ArenaConfig) {
    this.boxes = buildArenaBoxes(arena);
  }

  get balls(): readonly BallState[] {
    return this.ballList;
  }

  addBall(x: number, y: number, z: number): number {
    const id = this.nextBallId++;
    this.ballList.push({ id, x, y, z, vx: 0, vy: 0, vz: 0 });
    return id;
  }

  removeBall(id: number): void {
    this.ballList = this.ballList.filter((ball) => ball.id !== id);
  }

  getBall(id: number): BallState | undefined {
    return this.ballList.find((ball) => ball.id === id);
  }

  setBall(id: number, position: readonly [number, number, number], velocity: readonly [number, number, number]): void {
    const ball = this.getBall(id);
    if (!ball) return;
    [ball.x, ball.y, ball.z] = position;
    [ball.vx, ball.vy, ball.vz] = velocity;
  }

  setObstacles(boxes: readonly Box[]): void {
    this.obstacles = boxes;
  }

  step(dtSeconds: number, report?: ImpactReporter): void {
    const dt = dtSeconds / BALL.substeps;
    for (let i = 0; i < BALL.substeps; i++) {
      for (const ball of this.ballList) this.stepBall(ball, dt, report);
    }
  }

  snapshot(): PhysicsSnapshot {
    return { nextBallId: this.nextBallId, balls: this.ballList.map((ball) => ({ ...ball })) };
  }

  restore(snapshot: PhysicsSnapshot): void {
    this.nextBallId = snapshot.nextBallId;
    this.ballList = snapshot.balls.map((ball) => ({ ...ball }));
  }

  private stepBall(ball: BallState, dt: number, report?: ImpactReporter): void {
    ball.vy -= BALL.gravity * dt;

    const airKeep = Math.pow(BALL.airKeepPerSecond, dt);
    ball.vx *= airKeep;
    ball.vz *= airKeep;

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt;

    let onGround = false;
    if (ball.y < BALL.radius) {
      ball.y = BALL.radius;
      if (ball.vy < -BALL.restingSpeed) {
        if (ball.vy < -1.5) report?.('grass', ball.id, -ball.vy);
        ball.vy = -ball.vy * BALL.groundRestitution;
      } else {
        ball.vy = 0;
        onGround = true;
      }
    }

    if (onGround) {
      const speed = Math.hypot(ball.vx, ball.vz);
      if (speed > 0) {
        const kept = Math.max(0, speed - BALL.rollingDeceleration * dt) / speed;
        ball.vx *= kept;
        ball.vz *= kept;
      }
    }

    for (const wall of this.boxes) this.collideBox(ball, wall, report);
    for (const wall of this.obstacles) this.collideBox(ball, wall, report);
  }

  private collideBox(ball: BallState, wall: Box, report?: ImpactReporter): void {
    const closestX = clamp(ball.x, wall.minX, wall.maxX);
    const closestY = clamp(ball.y, wall.minY, wall.maxY);
    const closestZ = clamp(ball.z, wall.minZ, wall.maxZ);

    let nx = ball.x - closestX;
    let ny = ball.y - closestY;
    let nz = ball.z - closestZ;
    const distSq = nx * nx + ny * ny + nz * nz;
    if (distSq >= BALL.radius * BALL.radius) return;

    let penetration: number;
    if (distSq > 1e-12) {
      const dist = Math.sqrt(distSq);
      nx /= dist;
      ny /= dist;
      nz /= dist;
      penetration = BALL.radius - dist;
    } else {
      // The centre is inside the box: leave through the nearest face.
      const faces: [number, number, number, number][] = [
        [ball.x - wall.minX, -1, 0, 0],
        [wall.maxX - ball.x, 1, 0, 0],
        [ball.y - wall.minY, 0, -1, 0],
        [wall.maxY - ball.y, 0, 1, 0],
        [ball.z - wall.minZ, 0, 0, -1],
        [wall.maxZ - ball.z, 0, 0, 1],
      ];
      let best = faces[0] as [number, number, number, number];
      for (const face of faces) if (face[0] < best[0]) best = face;
      [penetration, nx, ny, nz] = best;
      penetration += BALL.radius;
    }

    ball.x += nx * penetration;
    ball.y += ny * penetration;
    ball.z += nz * penetration;

    const approach = ball.vx * nx + ball.vy * ny + ball.vz * nz;
    if (approach < 0) {
      if (report && approach < -2) {
        const nearGoal = Math.abs(Math.abs(ball.z) - this.arena.halfLength) <= BALL.radius * 1.1;
        const nearPost = Math.abs(Math.abs(ball.x) - this.arena.goalHalfWidth) <= BALL.radius;
        const nearBar = Math.abs(ball.y - this.arena.goalHeight) <= BALL.radius;
        const surface = this.obstacles.includes(wall) ? 'ice'
          : nearGoal && nearPost && ball.y <= this.arena.goalHeight ? 'post'
          : nearGoal && nearBar && Math.abs(ball.x) <= this.arena.goalHalfWidth ? 'bar' : 'board';
        report(surface, ball.id, -approach);
      }
      const bounce = -(1 + BALL.wallRestitution) * approach;
      ball.vx += nx * bounce;
      ball.vy += ny * bounce;
      ball.vz += nz * bounce;
    }
  }
}
