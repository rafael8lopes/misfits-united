import type { ActionKind } from './tuning';
import type { Role, TeamId } from './formation';

export const PHASES = ['countdown', 'playing', 'goal', 'ended'] as const;
export type Phase = (typeof PHASES)[number];

export interface PlayerState {
  readonly id: number;
  readonly team: TeamId;
  /** Formation slot: 0 is the goalkeeper, 1 to 4 are the outfield players. */
  readonly slot: number;
  readonly role: Role;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Unit vector the player faces and kicks along. */
  facingX: number;
  facingZ: number;
  stamina: number;
  sprintLocked: boolean;
  health: number;
  /** Ticks the shoot button has been held while carrying the ball. */
  shootCharge: number;
  passHeld: boolean;
  shootHeld: boolean;
  lobHeld: boolean;
  trickHeld: boolean;
  /** True while the player asks a teammate for a pass. */
  calling: boolean;
  /** Ticks until this player can pick up a ball again after kicking one. */
  kickLockout: number;
  carriedBallId: number | null;
  action: ActionKind | 'none';
  /** Ticks left in the current tackle or trick. */
  actionTicks: number;
  actionDirX: number;
  actionDirZ: number;
  /** Ticks before another action can start. */
  recovery: number;
  /** Ticks during which tackles and shoulder charges pass through this player. */
  immunity: number;
  /** Ticks of slowed movement after winning a body contact. */
  stumble: number;
  /** Ticks left knocked down. */
  down: number;
}

export type SimEvent =
  | { readonly type: 'goal'; readonly team: TeamId; readonly tick: number }
  | { readonly type: 'kick'; readonly playerId: number; readonly kind: 'pass' | 'shot' | 'lob'; readonly speed: number }
  | { readonly type: 'steal'; readonly playerId: number; readonly fromId: number | null }
  | { readonly type: 'tackle'; readonly tacklerId: number; readonly targetId: number; readonly loserId: number }
  | { readonly type: 'knockdown'; readonly playerId: number }
  | { readonly type: 'trick'; readonly playerId: number; readonly kind: ActionKind }
  | { readonly type: 'phase'; readonly phase: Phase }
  | { readonly type: 'goldenGoal' }
  | { readonly type: 'matchEnd'; readonly winner: TeamId | null };
