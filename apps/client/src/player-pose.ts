import type { PlayerView } from '@spf/sim';

/** Movement and effect state used by the articulated model, independent of its world position. */
export interface Pose extends Omit<PlayerView, 'x' | 'z' | 'facingX' | 'facingZ' | 'carrying' | 'invisible'> {
  /** 1 for fully visible, lower for translucent, 0 for hidden. */
  readonly presence: number;
}

export const IDLE_POSE: Pose = {
  speed: 0,
  action: 'none',
  charging: false,
  kicking: false,
  calling: false,
  down: false,
  downLeft: 0,
  frozen: 0,
  immune: false,
  shield: false,
  star: false,
  curse: null,
  vomiting: false,
  presence: 1,
};
