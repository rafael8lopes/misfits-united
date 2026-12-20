import type { Box } from '../arena';
import type { Surface } from '../types';

export type ImpactReporter = (surface: Surface, ballId: number, speed: number) => void;

export interface BallState {
  readonly id: number;
  /** Player who last kicked or dropped this ball. Survives bounces and replay restores. */
  releasedBy?: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface PhysicsSnapshot {
  readonly nextBallId: number;
  readonly balls: readonly BallState[];
}

/**
 * The narrow physics surface the simulation depends on. The default implementation is the custom
 * solver; a Havok implementation can be swapped in behind the same interface.
 */
export interface PhysicsWorld {
  readonly balls: readonly BallState[];
  addBall(x: number, y: number, z: number): number;
  removeBall(id: number): void;
  getBall(id: number): BallState | undefined;
  /** Overwrites a ball's position and velocity, used for carrying and kick-offs. */
  setBall(id: number, position: readonly [number, number, number], velocity: readonly [number, number, number]): void;
  /** Replaces the temporary boxes (such as ice walls) that balls bounce off. They are not part of a snapshot. */
  setObstacles(boxes: readonly Box[]): void;
  step(dtSeconds: number, report?: ImpactReporter): void;
  snapshot(): PhysicsSnapshot;
  restore(snapshot: PhysicsSnapshot): void;
}
