import { CURSE_EFFECT_IDS, EFFECT_IDS, POWER_UPS } from '@spf/content';
import type { MatchSnapshot } from './simulation';
import { ACTIONS } from './tuning';
import { PHASES } from './types';

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const ACTION_CODES = ['none', ...Object.keys(ACTIONS)];
const PICKUP_CODES = ['orb', 'star', 'curse'];
const POWER_UP_CODES = POWER_UPS.map((powerUp) => powerUp.id);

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
    if (ball.releasedBy !== undefined) mix(ball.releasedBy);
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
      player.calling ? 1 : 0,
      player.kickLockout,
      player.carriedBallId ?? -1,
      ACTION_CODES.indexOf(player.action),
      player.actionTicks,
      player.actionDirX,
      player.actionDirZ,
      player.recovery,
      player.whiffTicks,
      player.immunity,
      player.stumble,
      player.down,
      player.downTicks,
      player.actionSpeed,
      ...EFFECT_IDS.map((id) => player.effects[id]),
      ...CURSE_EFFECT_IDS.map((id) => player.effects[id]),
      player.retch,
      player.retchWait,
      player.orb === null ? -1 : POWER_UP_CODES.indexOf(player.orb),
      player.star ? 1 : 0,
      player.powerHeld ? 1 : 0,
      player.signatureHeld ? 1 : 0,
    ].forEach(mix);
  }

  const { world } = snapshot;
  [world.orbTicks, world.starTicks, world.curseTicks, world.nextId].forEach(mix);
  for (const pickup of world.pickups) [pickup.id, PICKUP_CODES.indexOf(pickup.kind), pickup.x, pickup.z, pickup.ticksLeft].forEach(mix);
  for (const wall of world.walls) [wall.id, wall.minX, wall.maxX, wall.minZ, wall.maxZ, wall.ticksLeft].forEach(mix);
  for (const decoy of world.decoys) [decoy.id, decoy.team, decoy.x, decoy.z, decoy.ticksLeft].forEach(mix);
  for (const meteor of world.meteors) [meteor.ballId, meteor.team, meteor.ticksLeft].forEach(mix);
  for (const release of world.releases) [release.ballId, release.team, release.ticksLeft].forEach(mix);
  for (const spare of world.spares) [spare.ballId, spare.ticksLeft].forEach(mix);

  return hash.toString(16).padStart(8, '0');
}
