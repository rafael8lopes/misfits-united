import { CURSE_EFFECT_IDS, POWER_UPS, SIGNATURES } from '@spf/content';
import {
  captureSelf,
  captureStatus,
  captureView,
  goalView,
  PHASES,
  type MatchStatus,
  type PickupKind,
  type PlayerView,
  type SelfView,
  type SimEvent,
  type Simulation,
  type TeamId,
  type ViewState,
} from '@spf/sim';
import {
  ByteReader,
  ByteWriter,
  fromFixed,
  fromFraction,
  NONE,
  ProtocolError,
  toFixed,
  toFraction,
} from './binary';
import { PLAYER_COUNT } from './messages';
import { ACTION_CODES, SNAPSHOT_MESSAGE } from './version';

/** Everything one player needs to draw the match and fill the HUD at one moment. */
export interface Snapshot {
  readonly tick: number;
  readonly status: MatchStatus;
  readonly view: ViewState;
  /** The HUD data of the character this client controls. */
  readonly self: SelfView;
  /** Indices of players whose data was withheld, such as invisible opponents. Their entries in `view` are blank. */
  readonly hidden: readonly number[];
  /** Everything that happened since the previous snapshot, so a snapshot sent less often than the simulation loses nothing. */
  readonly events: readonly SimEvent[];
}

export interface Viewer {
  readonly team: TeamId;
  /** Index of the character this viewer controls. */
  readonly index: number;
}

/** What a client sees of a player it is not allowed to see. */
const BLANK_PLAYER: PlayerView = {
  x: 0,
  z: 0,
  facingX: 0,
  facingZ: 1,
  speed: 0,
  action: 'none',
  carrying: false,
  charging: false,
  kicking: false,
  calling: false,
  down: false,
  downLeft: 0,
  frozen: 0,
  immune: false,
  shield: false,
  invisible: true,
  star: false,
  curse: null,
  vomiting: false,
};

/**
 * Takes a snapshot of a match for one viewer. Invisible opponents are left out of the data entirely, so reading
 * network traffic cannot defeat the power (plan 4.5).
 */
export function buildSnapshot(sim: Simulation, events: readonly SimEvent[], viewer: Viewer): Snapshot {
  const view = captureView(sim);
  const me = sim.players[viewer.index];
  if (!me) throw new ProtocolError(`No player at index ${viewer.index}`);

  const hidden = view.players.flatMap((player, index) => (player.invisible && sim.players[index]?.team !== viewer.team ? [index] : []));
  const players = view.players.map((player, index) => (hidden.includes(index) ? BLANK_PLAYER : player));

  return {
    tick: sim.tick,
    status: captureStatus(sim),
    view: { ...view, players },
    self: captureSelf(me),
    hidden,
    events,
  };
}

const PLAYER_FLAGS = ['carrying', 'charging', 'kicking', 'calling', 'down', 'immune', 'shield', 'invisible', 'star', 'vomiting'] as const;
/** Bit 0 of a player's flags says the rest of the entry is withheld. */
const HIDDEN_BIT = 1;
const MAX_SPEED = 31.875;
const KICK_KINDS = ['pass', 'shot', 'lob'] as const;
/** The pickup byte holds the kind in its low two bits and this flag above them. */
const EXPIRING_BIT = 4;
const PICKUP_KINDS = ['orb', 'star', 'curse'] as const satisfies readonly PickupKind[];

const index = <T>(list: readonly T[], item: T, what: string): number => {
  const found = list.indexOf(item);
  if (found < 0) throw new ProtocolError(`Unknown ${what} "${String(item)}"`);
  return found;
};
const optionalIndex = <T>(list: readonly T[], item: T | null, what: string): number => (item === null ? NONE : index(list, item, what));
const fromIndex = <T>(list: readonly T[], at: number, what: string): T => {
  const found = list[at];
  if (found === undefined) throw new ProtocolError(`Unknown ${what} code ${at}`);
  return found;
};
const optionalFromIndex = <T>(list: readonly T[], at: number, what: string): T | null => (at === NONE ? null : fromIndex(list, at, what));

const POWER_UP_IDS = POWER_UPS.map((powerUp) => powerUp.id);
const SIGNATURE_IDS = SIGNATURES.map((signature) => signature.id);
const id16 = (id: number): number => id & 0xffff;

export function encodeSnapshot(snapshot: Snapshot): Uint8Array {
  const { status, view, self, events } = snapshot;
  const w = new ByteWriter();

  w.u8(SNAPSHOT_MESSAGE).u32(snapshot.tick);
  w.u8(index(PHASES, status.phase, 'phase')).u16(status.phaseTicks).u16(status.clockSeconds);
  w.u8(status.goldenGoal ? 1 : 0).u8(status.score[0]).u8(status.score[1]).u8(status.winner ?? NONE);
  if (status.phase === 'goal') {
    if (!view.goal) throw new ProtocolError('Missing goal information');
    w.u8(view.goal.team).u8(view.goal.scorerId ?? NONE);
  }

  w.u8(toFraction(self.stamina)).u8(toFraction(self.health)).u8(toFraction(self.charge));
  w.u8((self.sprintLocked ? 1 : 0) | (self.down ? 2 : 0) | (self.frozen ? 4 : 0));
  w.u8(optionalIndex(POWER_UP_IDS, self.orb, 'power-up'));
  w.u16(self.effects.reduce((bits, effect) => bits | (1 << index(POWER_UP_IDS, effect, 'power-up')), 0));
  w.u8(optionalIndex(CURSE_EFFECT_IDS, self.curse, 'curse')).u8(toFraction(self.curseLeft));

  w.u8(view.players.length);
  view.players.forEach((player, at) => {
    if (snapshot.hidden.includes(at)) {
      w.u16(HIDDEN_BIT);
      return;
    }
    w.u16(PLAYER_FLAGS.reduce((bits, key, bit) => bits | (player[key] ? 1 << (bit + 1) : 0), 0));
    w.i16(toFixed(player.x)).i16(toFixed(player.z));
    const turn = Math.atan2(player.facingX, player.facingZ) / (2 * Math.PI);
    w.u16(Math.round((turn + 0.5) * 65536) & 0xffff);
    w.u8(Math.round(Math.min(player.speed, MAX_SPEED) * 8));
    w.u8(index(ACTION_CODES, player.action, 'action'));
    w.u8(toFraction(player.downLeft)).u8(toFraction(player.frozen));
    w.u8(optionalIndex(CURSE_EFFECT_IDS, player.curse, 'curse'));
  });

  w.u8(view.balls.length);
  for (const ball of view.balls) {
    w.u16(id16(ball.id)).i16(toFixed(ball.x)).i16(toFixed(ball.y)).i16(toFixed(ball.z));
    w.i16(toFixed(ball.vx)).i16(toFixed(ball.vz)).u8(ball.meteor ? 1 : 0);
  }

  w.u8(view.pickups.length);
  for (const pickup of view.pickups) {
    w.u16(id16(pickup.id)).u8(index(PICKUP_KINDS, pickup.kind, 'pickup') | (pickup.expiring ? EXPIRING_BIT : 0));
    w.i16(toFixed(pickup.x)).i16(toFixed(pickup.z));
  }

  w.u8(view.walls.length);
  for (const wall of view.walls) {
    w.u16(id16(wall.id)).i16(toFixed(wall.minX)).i16(toFixed(wall.maxX)).i16(toFixed(wall.minZ)).i16(toFixed(wall.maxZ));
    w.u8(Math.min(255, Math.round(wall.height * 10)));
  }

  w.u8(view.decoys.length);
  for (const decoy of view.decoys) {
    w.u16(id16(decoy.id)).u8(decoy.team).i16(toFixed(decoy.x)).i16(toFixed(decoy.z)).i16(toFixed(decoy.vx)).i16(toFixed(decoy.vz));
  }

  w.u16(events.length);
  for (const event of events) writeEvent(w, event);
  return w.toBytes();
}

export const MAX_SNAPSHOT_BYTES = 8192;
export const MAX_SNAPSHOT_EVENTS = 256;

function bounded(value: number, max: number): number {
  if (value > max) throw new ProtocolError('Snapshot value out of range');
  return value;
}

export function decodeSnapshot(bytes: Uint8Array): Snapshot {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_SNAPSHOT_BYTES) throw new ProtocolError('Invalid snapshot payload');
  const r = new ByteReader(bytes);
  if (r.u8() !== SNAPSHOT_MESSAGE) throw new ProtocolError('Not a snapshot');
  const tick = r.u32();

  const phase = fromIndex(PHASES, r.u8(), 'phase');
  const phaseTicks = r.u16();
  const clockSeconds = r.u16();
  const goldenGoal = bounded(r.u8(), 1) === 1;
  const score: [number, number] = [r.u8(), r.u8()];
  const winnerByte = r.u8();
  const winner = winnerByte === NONE ? null : (winnerByte as TeamId);
  if (winner !== null && winner !== 0 && winner !== 1) throw new ProtocolError(`Bad winner ${winnerByte}`);
  let goal = null;
  if (phase === 'goal') {
    const team = readTeam(r);
    const id = r.u8();
    goal = goalView(team, id === NONE ? null : bounded(id, PLAYER_COUNT - 1), tick, phaseTicks);
  }

  const stamina = fromFraction(r.u8());
  const health = fromFraction(r.u8());
  const charge = fromFraction(r.u8());
  const selfFlags = bounded(r.u8(), 7);
  const orb = optionalFromIndex(POWER_UP_IDS, r.u8(), 'power-up');
  const effectBits = bounded(r.u16(), (1 << POWER_UP_IDS.length) - 1);
  const effects = POWER_UP_IDS.filter((_, bit) => (effectBits & (1 << bit)) !== 0);
  const curse = optionalFromIndex(CURSE_EFFECT_IDS, r.u8(), 'curse');
  const curseLeft = fromFraction(r.u8());

  const hidden: number[] = [];
  const players: PlayerView[] = [];
  const playerCount = r.u8();
  if (playerCount !== PLAYER_COUNT) throw new ProtocolError('Invalid roster size');
  for (let at = 0; at < playerCount; at++) {
    const flags = bounded(r.u16(), (1 << (PLAYER_FLAGS.length + 1)) - 1);
    if ((flags & HIDDEN_BIT) !== 0) {
      if (flags !== HIDDEN_BIT) throw new ProtocolError('Invalid hidden player flags');
      hidden.push(at);
      players.push(BLANK_PLAYER);
      continue;
    }
    const flag = (key: (typeof PLAYER_FLAGS)[number]): boolean => (flags & (1 << (PLAYER_FLAGS.indexOf(key) + 1))) !== 0;
    const x = fromFixed(r.i16());
    const z = fromFixed(r.i16());
    const angle = (r.u16() / 65536 - 0.5) * 2 * Math.PI;
    const speed = r.u8() / 8;
    const action = fromIndex(ACTION_CODES, r.u8(), 'action');
    const downLeft = fromFraction(r.u8());
    const frozen = fromFraction(r.u8());
    const playerCurse = optionalFromIndex(CURSE_EFFECT_IDS, r.u8(), 'curse');
    players.push({
      x,
      z,
      facingX: Math.sin(angle),
      facingZ: Math.cos(angle),
      speed,
      action,
      carrying: flag('carrying'),
      charging: flag('charging'),
      kicking: flag('kicking'),
      calling: flag('calling'),
      down: flag('down'),
      downLeft,
      frozen,
      immune: flag('immune'),
      shield: flag('shield'),
      invisible: flag('invisible'),
      star: flag('star'),
      curse: playerCurse,
      vomiting: flag('vomiting'),
    });
  }

  const balls = Array.from({ length: bounded(r.u8(), 64) }, () => ({
    id: r.u16(),
    x: fromFixed(r.i16()),
    y: fromFixed(r.i16()),
    z: fromFixed(r.i16()),
    vx: fromFixed(r.i16()),
    vz: fromFixed(r.i16()),
    meteor: bounded(r.u8(), 1) === 1,
  }));

  const pickups = Array.from({ length: bounded(r.u8(), 64) }, () => {
    const id = r.u16();
    const kindByte = bounded(r.u8(), 7);
    return {
      id,
      kind: fromIndex(PICKUP_KINDS, kindByte & (EXPIRING_BIT - 1), 'pickup'),
      expiring: (kindByte & EXPIRING_BIT) !== 0,
      x: fromFixed(r.i16()),
      z: fromFixed(r.i16()),
    };
  });

  const walls = Array.from({ length: bounded(r.u8(), 64) }, () => ({
    id: r.u16(),
    minX: fromFixed(r.i16()),
    maxX: fromFixed(r.i16()),
    minZ: fromFixed(r.i16()),
    maxZ: fromFixed(r.i16()),
    height: r.u8() / 10,
  }));

  const decoys = Array.from({ length: bounded(r.u8(), 64) }, () => {
    const id = r.u16();
    const team = r.u8();
    if (team !== 0 && team !== 1) throw new ProtocolError(`Bad team ${team}`);
    return { id, team: team as TeamId, x: fromFixed(r.i16()), z: fromFixed(r.i16()), vx: fromFixed(r.i16()), vz: fromFixed(r.i16()) };
  });

  const events = Array.from({ length: bounded(r.u16(), MAX_SNAPSHOT_EVENTS) }, () => readEvent(r));
  r.finish();

  return {
    tick,
    status: { phase, phaseTicks, clockSeconds, goldenGoal, score, winner },
    view: { goal, players, balls, pickups, walls, decoys },
    self: { stamina, health, charge, sprintLocked: (selfFlags & 1) !== 0, down: (selfFlags & 2) !== 0, frozen: (selfFlags & 4) !== 0, orb, effects, curse, curseLeft },
    hidden,
    events,
  };
}

const SURFACES = ['grass', 'board', 'post', 'bar', 'ice'] as const;
const EVENT_CODES = {
  goal: 1,
  kick: 2,
  steal: 3,
  tackle: 4,
  knockdown: 5,
  pickupSpawn: 7,
  pickupTaken: 8,
  powerUp: 9,
  signature: 10,
  phase: 11,
  goldenGoal: 12,
  matchEnd: 13,
  impact: 14,
  receive: 15,
  cursed: 16,
} as const satisfies Record<SimEvent['type'], number>;

function writeEvent(w: ByteWriter, event: SimEvent): void {
  w.u8(EVENT_CODES[event.type]);
  switch (event.type) {
    case 'impact':
      w.u8(index(SURFACES, event.surface, 'surface')).u32(event.ballId).u16(Math.min(65535, Math.round(event.speed * 100)));
      break;
    case 'receive':
      w.u8(event.playerId).u16(Math.min(65535, Math.round(event.speed * 100)));
      break;
    case 'goal':
      w.u8(event.team).u32(event.tick);
      break;
    case 'kick':
      w.u8(event.playerId).u8(index(KICK_KINDS, event.kind, 'kick')).u16(Math.min(0xffff, Math.round(event.speed * 100)));
      break;
    case 'steal':
      w.u8(event.playerId).u8(event.fromId ?? NONE);
      break;
    case 'tackle':
      w.u8(event.tacklerId).u8(event.targetId).u8(event.loserId);
      break;
    case 'knockdown':
      w.u8(event.playerId);
      break;
    case 'pickupSpawn':
      w.u8(index(PICKUP_KINDS, event.kind, 'pickup'));
      break;
    case 'pickupTaken':
      w.u8(event.playerId).u8(index(PICKUP_KINDS, event.kind, 'pickup')).u8(optionalIndex(POWER_UP_IDS, event.powerUp, 'power-up'));
      break;
    case 'cursed':
      w.u8(event.playerId).u8(index(CURSE_EFFECT_IDS, event.curse, 'curse'));
      break;
    case 'powerUp':
      w.u8(event.playerId).u8(index(POWER_UP_IDS, event.powerUp, 'power-up'));
      break;
    case 'signature':
      w.u8(event.playerId).u8(index(SIGNATURE_IDS, event.signature, 'signature'));
      break;
    case 'phase':
      w.u8(index(PHASES, event.phase, 'phase'));
      break;
    case 'goldenGoal':
      break;
    case 'matchEnd':
      w.u8(event.winner ?? NONE);
      break;
  }
}

function readTeam(r: ByteReader): TeamId {
  const team = r.u8();
  if (team !== 0 && team !== 1) throw new ProtocolError(`Bad team ${team}`);
  return team;
}

function readEvent(r: ByteReader): SimEvent {
  const code = r.u8();
  switch (code) {
    case EVENT_CODES.impact:
      return { type: 'impact', surface: fromIndex(SURFACES, r.u8(), 'surface'), ballId: r.u32(), speed: r.u16() / 100 };
    case EVENT_CODES.receive:
      return { type: 'receive', playerId: bounded(r.u8(), PLAYER_COUNT - 1), speed: r.u16() / 100 };
    case EVENT_CODES.goal:
      return { type: 'goal', team: readTeam(r), tick: r.u32() };
    case EVENT_CODES.kick:
      return { type: 'kick', playerId: bounded(r.u8(), PLAYER_COUNT - 1), kind: fromIndex(KICK_KINDS, r.u8(), 'kick'), speed: r.u16() / 100 };
    case EVENT_CODES.steal: {
      const playerId = bounded(r.u8(), PLAYER_COUNT - 1);
      const from = r.u8();
      return { type: 'steal', playerId, fromId: from === NONE ? null : bounded(from, PLAYER_COUNT - 1) };
    }
    case EVENT_CODES.tackle:
      return { type: 'tackle', tacklerId: bounded(r.u8(), PLAYER_COUNT - 1), targetId: bounded(r.u8(), PLAYER_COUNT - 1), loserId: bounded(r.u8(), PLAYER_COUNT - 1) };
    case EVENT_CODES.knockdown:
      return { type: 'knockdown', playerId: bounded(r.u8(), PLAYER_COUNT - 1) };
    case EVENT_CODES.pickupSpawn:
      return { type: 'pickupSpawn', kind: fromIndex(PICKUP_KINDS, r.u8(), 'pickup') };
    case EVENT_CODES.pickupTaken:
      return {
        type: 'pickupTaken',
        playerId: bounded(r.u8(), PLAYER_COUNT - 1),
        kind: fromIndex(PICKUP_KINDS, r.u8(), 'pickup'),
        powerUp: optionalFromIndex(POWER_UP_IDS, r.u8(), 'power-up'),
      };
    case EVENT_CODES.cursed:
      return { type: 'cursed', playerId: bounded(r.u8(), PLAYER_COUNT - 1), curse: fromIndex(CURSE_EFFECT_IDS, r.u8(), 'curse') };
    case EVENT_CODES.powerUp:
      return { type: 'powerUp', playerId: bounded(r.u8(), PLAYER_COUNT - 1), powerUp: fromIndex(POWER_UP_IDS, r.u8(), 'power-up') };
    case EVENT_CODES.signature:
      return { type: 'signature', playerId: bounded(r.u8(), PLAYER_COUNT - 1), signature: fromIndex(SIGNATURE_IDS, r.u8(), 'signature') };
    case EVENT_CODES.phase:
      return { type: 'phase', phase: fromIndex(PHASES, r.u8(), 'phase') };
    case EVENT_CODES.goldenGoal:
      return { type: 'goldenGoal' };
    case EVENT_CODES.matchEnd: {
      const winner = r.u8();
      if (winner !== NONE && winner !== 0 && winner !== 1) throw new ProtocolError(`Bad winner ${winner}`);
      return { type: 'matchEnd', winner: winner === NONE ? null : winner };
    }
    default:
      throw new ProtocolError(`Unknown event code ${code}`);
  }
}
