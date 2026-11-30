import type { MatchSnapshot } from './simulation';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const PHASES = ['countdown', 'playing', 'goal', 'ended'] as const;
const ACTIONS_BY_INDEX = ['none', 'standing', 'slide', 'shoulder', 'dash', 'spin'] as const;

/** Stable 32-bit FNV-1a hash of a snapshot, for replay regression tests. Hex string. */
export function hashSnapshot(snapshot: MatchSnapshot): string {
  const buffer = new DataView(new ArrayBuffer(8));
  let hash = FNV_OFFSET;

  const mix = (value: number): void => {
    buffer.setFloat64(0, value);
    for (let i = 0; i < 8; i++) {
      hash ^= buffer.getUint8(i);
      hash = Math.imul(hash, FNV_PRIME) >>> 0;
    }
  };

  mix(snapshot.tick);
  mix(snapshot.rng);
  mix(snapshot.score[0]);
  mix(snapshot.score[1]);
  mix(PHASES.indexOf(snapshot.phase));
  mix(snapshot.phaseTicks);
  mix(snapshot.clockTicks);
  mix(snapshot.goldenGoal ? 1 : 0);
  mix(snapshot.lastScorer ?? -1);
  mix(snapshot.physics.nextBallId);
  for (const ball of snapshot.physics.balls) {
    [ball.id, ball.x, ball.y, ball.z, ball.vx, ball.vy, ball.vz].forEach(mix);
  }
  for (const player of snapshot.players) {
    [
      player.id,
      player.team,
      player.slot,
      player.x,
      player.z,
      player.vx,
      player.vz,
      player.facingX,
      player.facingZ,
      player.stamina,
      player.sprintLocked ? 1 : 0,
      player.health,
      player.shootCharge,
      player.passHeld ? 1 : 0,
      player.shootHeld ? 1 : 0,
      player.lobHeld ? 1 : 0,
      player.trickHeld ? 1 : 0,
      player.calling ? 1 : 0,
      player.kickLockout,
      player.carriedBallId ?? -1,
      ACTIONS_BY_INDEX.indexOf(player.action),
      player.actionTicks,
      player.actionDirX,
      player.actionDirZ,
      player.recovery,
      player.immunity,
      player.stumble,
      player.down,
    ].forEach(mix);
  }

  return hash.toString(16).padStart(8, '0');
}
