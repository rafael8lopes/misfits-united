import type { CurseEffectId, EffectId } from '@spf/content';
import type { ActionKind } from './tuning';
import type { Role, TeamId } from './formation';
import type { PlayerStats } from './stats';

export const PHASES = ['countdown', 'playing', 'goal', 'ended'] as const;
export type Phase = (typeof PHASES)[number];

/** Ticks left on each timed effect; zero means the effect is off. */
export type EffectTimers = Record<EffectId | CurseEffectId, number>;

export interface ShotAim {
  /** Signed duration of the current left (-) or right (+) press. */
  heldTicks: number;
  /** Signed turn steps still owed for short taps. */
  pending: number;
  advancing: boolean;
}

export interface PlayerState {
  readonly id: number;
  readonly team: TeamId;
  /** Id of the character in `@spf/content`, or `keeper` for the generic one. */
  readonly characterId: string;
  readonly stats: PlayerStats;
  /** Id of this character's signature power, or null for a generic player. */
  readonly signatureId: string | null;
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
  shotAim: ShotAim | null;
  passHeld: boolean;
  shootHeld: boolean;
  /** True while the player asks a teammate for a pass. */
  calling: boolean;
  /** Ticks until this player can pick up a ball again after kicking one. */
  kickLockout: number;
  /** Consecutive playing ticks without input, capped at the idle steal threshold. */
  idleTicks: number;
  carriedBallId: number | null;
  action: ActionKind | 'none';
  /** Ticks left in the current tackle. */
  actionTicks: number;
  actionDirX: number;
  actionDirZ: number;
  /** Metres per second the current action moves the player at. */
  actionSpeed: number;
  /** Ticks before another action can start. */
  recovery: number;
  /** Length of the current recovery when it follows a missed tackle, otherwise 0. The player is drawn frozen. */
  whiffTicks: number;
  /** Ticks during which tackles pass through this player. */
  immunity: number;
  /** Ticks of slowed movement after winning a body contact. */
  stumble: number;
  /** Ticks left knocked down. */
  down: number;
  /** Length of the current knockdown, so the time left can be shown. */
  downTicks: number;
  effects: EffectTimers;
  /** Ticks left of the current bout of throwing up (the Nausea curse). The player stands still meanwhile. */
  retch: number;
  /** Ticks until the next bout begins. Counts only while the player is free to act. */
  retchWait: number;
  /** Id of the held orb power-up, if any (A15). */
  orb: string | null;
  /** True once a star has charged this character's signature power. */
  star: boolean;
  powerHeld: boolean;
  signatureHeld: boolean;
}

export const PICKUP_KINDS = ['orb', 'star', 'curse'] as const;
export type PickupKind = (typeof PICKUP_KINDS)[number];

export interface Pickup {
  readonly id: number;
  readonly kind: PickupKind;
  readonly x: number;
  readonly z: number;
  ticksLeft: number;
}

/** A box of ice. Blocks players and balls until it melts. */
export interface Wall {
  readonly id: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly height: number;
  ticksLeft: number;
}

/** A Secondhand Smoke clone running with a fake ball. */
export interface Decoy {
  readonly id: number;
  readonly team: TeamId;
  x: number;
  z: number;
  readonly vx: number;
  readonly vz: number;
  ticksLeft: number;
}

/** A ball flying as a meteor shot. */
export interface Meteor {
  readonly ballId: number;
  readonly team: TeamId;
  readonly knockdownTicks: number;
  ticksLeft: number;
}

/** A ball a keeper has just thrown or kicked. The other team cannot touch it for a moment. */
export interface Release {
  readonly ballId: number;
  readonly team: TeamId;
  ticksLeft: number;
}

/** The extra ball of a double shot. It disappears when it expires. */
export interface Spare {
  readonly ballId: number;
  ticksLeft: number;
}

/** Everything the powers add to the match besides the players. */
export interface PowerWorld {
  pickups: Pickup[];
  walls: Wall[];
  decoys: Decoy[];
  meteors: Meteor[];
  spares: Spare[];
  releases: Release[];
  orbTicks: number;
  starTicks: number;
  curseTicks: number;
  nextId: number;
}

export const SURFACES = ['grass', 'board', 'post', 'bar', 'ice'] as const;
export type Surface = (typeof SURFACES)[number];
export const KICK_KINDS = ['pass', 'shot', 'lob'] as const;
export type KickKind = (typeof KICK_KINDS)[number];

export type SimEvent =
  | { readonly type: 'impact'; readonly surface: Surface; readonly speed: number; readonly ballId: number }
  | { readonly type: 'receive'; readonly playerId: number; readonly speed: number }
  | { readonly type: 'goal'; readonly team: TeamId; readonly tick: number }
  | { readonly type: 'kick'; readonly playerId: number; readonly kind: KickKind; readonly speed: number }
  | { readonly type: 'steal'; readonly playerId: number; readonly fromId: number | null }
  | { readonly type: 'tackle'; readonly tacklerId: number; readonly targetId: number; readonly loserId: number }
  | { readonly type: 'knockdown'; readonly playerId: number }
  | { readonly type: 'pickupSpawn'; readonly kind: PickupKind }
  | { readonly type: 'pickupTaken'; readonly playerId: number; readonly kind: PickupKind; readonly powerUp: string | null }
  | { readonly type: 'cursed'; readonly playerId: number; readonly curse: CurseEffectId }
  | { readonly type: 'powerUp'; readonly playerId: number; readonly powerUp: string }
  | { readonly type: 'signature'; readonly playerId: number; readonly signature: string }
  | { readonly type: 'phase'; readonly phase: Phase }
  | { readonly type: 'goldenGoal' }
  | { readonly type: 'matchEnd'; readonly winner: TeamId | null };
