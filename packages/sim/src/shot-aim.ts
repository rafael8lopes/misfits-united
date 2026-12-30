import type { DigitalAim, PlayerCommand } from './commands';
import { clamp } from './math';
import { SHOT_AIM, STICK_DEAD_ZONE } from './tuning';
import type { PlayerState, ShotAim } from './types';

export function cancelShot(player: PlayerState): void {
  player.shootCharge = 0;
  player.shotAim = null;
}

function digitalTurn(state: ShotAim, aim: DigitalAim | 'repeat'): number {
  let step = 0;
  // During a network gap finish the tap without counting missing samples as a longer hold.
  if (aim !== 'repeat') {
    const { turn, advance } = aim;
    state.advancing = advance;
    if (turn && Math.sign(state.heldTicks) !== turn) {
      if (state.pending * turn < 0) state.pending = 0;
      state.pending += turn * SHOT_AIM.tapTicks;
      state.heldTicks = 0;
    }
    state.heldTicks = turn ? state.heldTicks + turn : 0;
    if (Math.abs(state.heldTicks) > SHOT_AIM.repeatDelayTicks) step = turn;
  }
  if (state.pending) {
    step = Math.sign(state.pending);
    state.pending -= step;
  }
  return step * SHOT_AIM.radiansPerTick;
}

/** Adjust the shared facing vector. Movement, the carried ball, the arrow and the kick all use it. */
export function steerShot(player: Pick<PlayerState, 'shotAim' | 'vx' | 'vz' | 'facingX' | 'facingZ'>, command: PlayerCommand, inputLength: number): void {
  const state = (player.shotAim ??= { heldTicks: 0, pending: 0, advancing: player.vx !== 0 || player.vz !== 0 });
  let delta: number;
  if (command.aim && command.aim !== 'bot') {
    delta = digitalTurn(state, command.aim);
  } else {
    state.heldTicks = state.pending = 0;
    // Undo the radial filter. Round to whole percentages so 8-bit axes agree at the boundaries.
    const travel = Math.round(100 * (STICK_DEAD_ZONE + inputLength * (1 - STICK_DEAD_ZONE)));
    if (travel >= SHOT_AIM.startRunPercent) state.advancing = true;
    if (travel <= SHOT_AIM.stopRunPercent) state.advancing = false;
    if (!inputLength) return;
    // Signed shortest angle, including across the -π / π boundary.
    const { facingX: x, facingZ: z } = player;
    const angle = Math.atan2(z * command.moveX - x * command.moveZ, x * command.moveX + z * command.moveZ);
    delta = clamp(angle, -SHOT_AIM.radiansPerTick, SHOT_AIM.radiansPerTick);
  }
  if (!delta) return;
  const yaw = Math.atan2(player.facingX, player.facingZ) + delta;
  player.facingX = Math.sin(yaw);
  player.facingZ = Math.cos(yaw);
}
