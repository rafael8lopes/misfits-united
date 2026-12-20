import { findSignature } from '@spf/content';
import { BALL, clamp, DEFAULT_ARENA, NEUTRAL_COMMAND, PICKUP_KINDS, type PlayerCommand, type SimEvent, type TeamId, type ViewState } from '@spf/sim';
import { isEffect, type Announcement, type PlayerLine } from './samples';
import type { MatchSource } from '../match-source';
import type { HudState } from '../store';
import { audio, type Cue } from './mixer';

type Point = { x: number; z: number };
const MIX_INTERVAL_MS = 45;
const PICKUP_RANGE = 6;

export function stereo(point: Point, focus: Point, team: TeamId = 0) {
  const offset = (point.x - focus.x + point.z - focus.z) / 24;
  return clamp(team === 0 ? offset : -offset, -1, 1);
}

export function goalLine(hud: HudState, team: TeamId): Announcement {
  const [a, b] = hud.score;
  if (hud.goldenGoal) return 'winner';
  if (a + b === 1) return 'opening';
  if (a === b) return 'level';
  if (hud.score[team] === hud.score[team === 0 ? 1 : 0] + 1) return 'lead';
  return 'goal';
}

/** Spatial cues share one listening position and the same visibility rules for a frame. */
function soundFrame(source: MatchSource, view: ViewState) {
  const { controlled: id, looks, team } = source;
  const ball = view.balls[0];
  const me = id === null ? undefined : view.players[id];
  const focus = ball && me ? { x: ball.x * 0.72 + me.x * 0.28, z: ball.z * 0.72 + me.z * 0.28 } : (ball ?? me ?? { x: 0, z: 0 });
  const position = (point: Point) => stereo(point, focus, team);
  const hidden = (i: number) => view.players[i]?.invisible && looks[i]?.team !== team;
  const pan = (i: number) => position(view.players[i] ?? focus);
  const voice = (i: number, line: PlayerLine, rank = 1) => {
    if (!hidden(i)) audio.say(line, rank, looks[i]?.characterId, undefined, pan(i));
  };
  return { view, ball, me, focus, hidden, position, pan, voice, hud: source.hud(), now: performance.now() };
}

type SoundFrame = ReturnType<typeof soundFrame>;

function announceClock(hud: HudState, old: HudState | undefined, events: readonly SimEvent[]) {
  if (hud.countdown && hud.countdown !== old?.countdown) {
    audio.play('tick');
    if (hud.score[0] + hud.score[1] === 0) audio.say(hud.countdown === 2 ? '2' : '1', 3);
  }
  if (hud.phase === 'playing' && old && hud.clockSeconds !== old.clockSeconds) {
    const seconds = hud.clockSeconds;
    if ((seconds === 60 || seconds === 30 || seconds === 10) && !events.some((e) => e.type === 'goldenGoal')) {
      audio.play('ready');
      audio.say(`${seconds}`, 2);
    } else if (seconds > 0 && seconds < 10) audio.play('tick', 'Gameplay', 0.42);
  }
}

export class MatchAudio {
  private hud: HudState | undefined;
  private input = NEUTRAL_COMMAND;
  private nextStep = 0;
  private dribbled = false;
  private nextDecoy = 0;
  private lastMix = 0;
  private nextReaction = 0;
  private nextFoot = 0;
  private nextWall = 0;
  private shotInFlight = false;

  constructor(private readonly source: MatchSource) {}

  update(before: ViewState, view: ViewState, events: readonly SimEvent[], input: PlayerCommand) {
    const frame = soundFrame(this.source, view);
    const { hud, now } = frame;
    if (!this.hud || this.hud.phase !== hud.phase || now - this.lastMix > MIX_INTERVAL_MS) {
      this.lastMix = now;
      this.mixLoops(frame);
    }
    announceClock(hud, this.hud, events);
    if (hud.phase === 'playing') {
      this.playControls(frame, before, input);
      this.playPitch(frame, before, events);
    }
    this.hud = hud;
    this.input = input;
    if (events.length) this.playEvents(frame, events);
  }

  private mixLoops({ hud, now, view, ball, me, hidden, position }: SoundFrame) {
    const playing = hud.phase === 'playing';
    const danger = ball ? Math.min(1, Math.abs(ball.z) / DEFAULT_ARENA.halfLength) : 0;
    const tension = hud.goldenGoal || hud.clockSeconds <= 30;
    const intensity = playing
      ? danger ** 3 + (tension ? 0.4 : 0) + (view.players.some((p, i) => p.charging && !hidden(i)) ? 0.22 : 0)
      : 0;
    const live = hud.phase !== 'ended';
    if (playing && now >= this.nextReaction) {
      this.nextReaction = now + 9000 + Math.random() * 16000;
      audio.play('applause', 'Crowd', 0.28, Math.random() * 1.6 - 0.8);
    }
    audio.bed('stands', 'Crowd', live ? 0.32 + intensity * 0.12 : 0);
    audio.bed('surge', 'Crowd', live ? 0.03 + intensity * 0.53 : 0);
    audio.bed('distance', 'Stadium', live ? 0.23 : 0);
    const speed = ball ? Math.hypot(ball.vx, ball.vz) : 0;
    const flying = playing && ball && speed > 10;
    audio.bed(
      'flight',
      'Gameplay',
      flying && !ball.meteor ? speed * 0.006 : 0,
      ball && ball.y > BALL.radius + 0.1 ? 1.12 : 0.61,
      ball ? position(ball) : 0,
    );
    audio.bed('flame', 'Powers', flying && ball.meteor ? 0.46 : 0, 1, ball ? position(ball) : 0);
    audio.bed('charge', 'Gameplay', playing && hud.charge > 0 ? 0.12 + hud.charge * 0.25 : 0, 0.68 + 1.48 * hud.charge);
    audio.bed('shieldHum', 'Powers', playing && me?.shield ? 0.068 : 0);
    const boosting = hud.effects.includes('speedBurst');
    audio.bed(
      'boost',
      'Powers',
      playing && me && me.speed > 7 && (boosting || hud.effects.includes('infiniteStamina')) ? 0.19 : 0,
      boosting ? 1.18 : 0.84,
    );
    for (const kind of PICKUP_KINDS) {
      const item = me && view.pickups.find((p) => p.kind === kind && Math.hypot(p.x - me.x, p.z - me.z) < PICKUP_RANGE);
      const proximity = me && item ? 1 - Math.hypot(item.x - me.x, item.z - me.z) / PICKUP_RANGE : 0;
      audio.bed(`${kind}Hum`, 'Powers', playing ? 0.21 * proximity : 0, 1, item ? position(item) : 0);
    }
  }

  private playControls({ hud, now, me, pan }: SoundFrame, before: ViewState, input: PlayerCommand) {
    const id = this.source.controlled;
    if (!me || id === null) return;
    const old = this.hud;
    const prev = before.players[id];
    const noOrb = input.power && !this.input.power && !old?.orb;
    const wantsSignature = input.signature && !this.input.signature;
    const canFire = old?.signature?.ready && (old.signature.kind !== 'meteorShot' || prev?.carrying);
    if (noOrb || (wantsSignature && !canFire)) audio.play('error', 'Interface');
    if (hud.charge >= 1 && (old?.charge ?? 0) < 1) audio.play('snap');
    if (old?.charge && !hud.charge && !me.kicking) audio.play('breath', 'Players');
    if (old && old.sprintLocked !== hud.sprintLocked) audio.play(hud.sprintLocked ? 'breath' : 'air', 'Players');
    if (me.speed > 1 && !me.down && now >= this.nextStep) {
      this.nextStep = now + Math.max(172, 1420 / me.speed);
      audio.play('foot', 'Gameplay', me.speed > 8 ? 0.71 : 0.45, pan(id));
      this.dribbled = me.carrying && !this.dribbled;
      if (this.dribbled) audio.play('tap', 'Gameplay', 0.19, pan(id), 0.05);
    }
    if (prev && prev.speed < 8 && me.speed >= 8) audio.play('rush', 'Gameplay', 0.43);
    if (prev && prev.speed > 6 && (me.speed < 2 || prev.facingX * me.facingX + prev.facingZ * me.facingZ < 0.5)) audio.play('skid');
    if (old?.effects.some((e) => !hud.effects.includes(e))) audio.play('spin', 'Powers', 0.5);
  }

  private playPitch({ view, now, hidden, focus, pan, position, voice }: SoundFrame, before: ViewState, events: readonly SimEvent[]) {
    const { controlled: id, looks, team } = this.source;
    view.players.forEach((p, i) => {
      const prev = before.players[i];
      if (!prev || hidden(i)) return;
      const fx = (cue: Cue) => audio.play(cue, 'Gameplay', i === id ? 1 : 0.55, pan(i));
      if (i !== id && p.speed > 3 && !p.down && now >= this.nextFoot && Math.hypot(p.x - focus.x, p.z - focus.z) < 8) {
        audio.play('foot', 'Gameplay', 0.225, pan(i), 0.012);
        this.nextFoot = now + 195;
      }
      if (p.calling && !prev.calling && looks[i]?.team === team) voice(i, 'call', i === id ? 2 : 1);
      if (p.action !== prev.action && ['slide', 'standing'].includes(p.action)) fx(p.action === 'slide' ? 'skid' : 'rush');
      if (p.frozen && !prev.frozen) fx('spin');
      if (prev.down && !p.down) {
        audio.play('breath', 'Players', i === id ? 1 : 0.45, pan(i));
        if (i === id) voice(i, 'recover');
      }
      if (p.speed < prev.speed - 2 && prev.speed > 4) {
        if (view.walls.some((w) => p.x >= w.minX - 0.7 && p.x <= w.maxX + 0.7 && p.z >= w.minZ - 0.7 && p.z <= w.maxZ + 0.7)) fx('crack');
        else if (Math.abs(p.x) > DEFAULT_ARENA.halfWidth - 1 || Math.abs(p.z) > DEFAULT_ARENA.halfLength - 1) fx('board');
      }
      if (prev.shield && !p.shield) fx('crack');
      if (prev.invisible && !p.invisible) fx('rush');
      if (prev.action === 'lightning' && p.action !== 'lightning') fx('snap');
    });
    if (view.walls.length && now >= this.nextWall) {
      this.nextWall = now + 1800;
      audio.play('crack', 'Powers', 0.19);
    }
    if (before.balls.some((b) => b.meteor && !view.balls.some((a) => a.id === b.id && a.meteor))) audio.play('air', 'Powers');
    if (view.walls.length < before.walls.length) audio.play('crack', 'Powers');
    if (view.balls.length > before.balls.length) audio.play('doubleBall', 'Powers');
    if (view.balls.length < before.balls.length || view.decoys.length < before.decoys.length) audio.play('spin', 'Powers');
    if (view.decoys.length && now >= this.nextDecoy) {
      this.nextDecoy = now + 185;
      for (const d of view.decoys) audio.play('foot', 'Gameplay', 0.54, position(d), 0.01 + Math.random() * 0.07);
    }
    for (const item of before.pickups)
      if (!view.pickups.some((p) => p.id === item.id) && !events.some((e) => e.type === 'pickupTaken' && e.kind === item.kind))
        audio.play('air', 'Powers');
  }

  private playEvents({ view, hud, ball, hidden, pan, position, voice }: SoundFrame, events: readonly SimEvent[]) {
    const { controlled: id, looks, team } = this.source;
    const crowd = (cue: Cue, level = 1) => audio.play(cue, 'Crowd', level);
    const whistle = (delay = 0, short = false) => audio.play(short ? 'shortWhistle' : 'whistle', 'Gameplay', 0.62, 0, delay, 4);
    const reply = (line: PlayerLine) => (id === null ? undefined : { line, character: looks[id]?.characterId ?? 'keeper' });
    for (const e of events) {
      if ('playerId' in e && hidden(e.playerId)) continue;
      const pos = 'playerId' in e ? pan(e.playerId) : 0;
      switch (e.type) {
        case 'phase':
          if (e.phase === 'playing') {
            whistle();
            if (!hud.score[0] && !hud.score[1]) audio.say('play', 3);
            else audio.say('restart');
          }
          break;
        case 'kick': {
          const shot = e.kind === 'shot';
          audio.play(shot ? 'kick' : 'tap', 'Gameplay', Math.min(1.25, 0.48 + e.speed / 42), pos, 0, 3);
          if (e.kind === 'lob') audio.play('rush', 'Gameplay', 0.67, pos);
          if (shot) {
            this.shotInFlight = true;
            if (e.playerId === id) audio.play('breath', 'Players', 0.81, pos);
            if (e.speed >= 24) {
              audio.play('boom', 'Gameplay', e.speed / 74, pos);
              crowd('gasp', 0.69);
              if (e.playerId === id) voice(id, 'shoot');
            }
          } else if (e.playerId === id || (looks[e.playerId]?.team === team && looks[e.playerId]?.keeper)) {
            voice(e.playerId, 'feed');
          }
          if (looks[e.playerId]?.keeper) audio.play('glove', 'Gameplay', 0.6, pos);
          break;
        }
        case 'impact': {
          const b = view.balls.find((b) => b.id === e.ballId);
          audio.play(
            e.surface === 'grass' ? 'bounce' : e.surface === 'ice' ? 'crack' : e.surface,
            'Gameplay',
            Math.min(1.12, e.speed / 17),
            b ? position(b) : 0,
          );
          if (
            this.shotInFlight &&
            e.surface === 'board' &&
            b &&
            Math.abs(b.z) > DEFAULT_ARENA.halfLength - 1 &&
            Math.abs(b.x) < DEFAULT_ARENA.goalHalfWidth + 2
          ) {
            crowd('groan');
            audio.say('close');
            this.shotInFlight = false;
          }
          if (e.surface === 'post' || e.surface === 'bar') {
            crowd('groan');
            audio.say(e.surface);
          }
          break;
        }
        case 'receive':
          if (looks[e.playerId]?.keeper) {
            audio.play('glove', 'Gameplay', 1, pos);
            if (e.speed > 17) {
              crowd('applause');
              audio.say('save', 2);
            } else voice(e.playerId, 'claim');
          } else audio.play(e.speed > 12 ? 'glove' : 'tap', 'Gameplay', 0.55, pos);
          this.shotInFlight = false;
          break;
        case 'steal':
          audio.play('snap', 'Gameplay', 0.8, pos);
          if (e.playerId === id) voice(e.playerId, 'steal');
          break;
        case 'tackle':
          if (!hidden(e.loserId) && !hidden(e.tacklerId) && !hidden(e.targetId)) {
            if (e.loserId === id) voice(id, 'hit');
            if (e.tacklerId === id) audio.play('breath', 'Players', 1.25);
            audio.play('tackle', 'Gameplay', 0.87, pan(e.loserId));
            audio.play('skid', 'Gameplay', 0.8, pan(e.loserId));
          }
          break;
        case 'knockdown':
          audio.play('boom', 'Gameplay', 0.8, pos);
          crowd('gasp', 0.65);
          voice(e.playerId, 'hit');
          break;
        case 'pickupSpawn':
          audio.play(e.kind, 'Powers', 0.55);
          if (e.kind === 'star') audio.say('star');
          break;
        case 'cursed':
          voice(e.playerId, 'curse');
          break;
        case 'pickupTaken':
          audio.play(e.kind, 'Powers', 1, pos);
          audio.play('snap', 'Powers', 0.8, pos, 0.09);
          if (e.kind === 'curse') break;
          if (e.playerId === id) {
            if (e.kind === 'star') {
              audio.play('ready', 'Powers', 1, 0, 0.18);
              audio.say('ready', 2);
            } else voice(e.playerId, 'pickup');
          }
          break;
        case 'powerUp':
          audio.play(isEffect(e.powerUp) ? e.powerUp : 'rush', 'Powers', 1, pos, 0, 3);
          break;
        case 'signature': {
          const spec = findSignature(e.signature)?.kind;
          if (!spec) break;
          audio.play(spec, 'Powers', 1, pos, 0, 3);
          crowd('gasp', 0.7);
          if (e.playerId === id) voice(e.playerId, 'signature', 2);
          else audio.say(spec, 2);
          break;
        }
        case 'goal':
          audio.play('net', 'Gameplay', 1, ball ? position(ball) : 0, 0, 4);
          audio.play('boom', 'Gameplay', 0.75, 0, 0, 4);
          whistle(0.2, true);
          crowd('cheer', 1.18);
          audio.say(goalLine(hud, e.team), 5, '', hud.goldenGoal ? undefined : reply(e.team === team ? 'score' : 'concede'));
          this.shotInFlight = false;
          break;
        case 'goldenGoal':
          whistle();
          audio.play('boom');
          audio.say('golden', 4);
          break;
        case 'matchEnd':
          whistle(0, true);
          whistle(0.36, true);
          whistle(0.72);
          if (!hud.goldenGoal || e.winner === null)
            crowd(e.winner === null ? 'applause' : e.winner === team || hud.spectating ? 'cheer' : 'groan');
          audio.say(
            e.winner === null ? 'draw' : hud.spectating ? (e.winner === 0 ? 'home' : 'away') : e.winner === team ? 'win' : 'loss',
            6,
            '',
            reply(e.winner === null ? 'draw' : e.winner === team ? 'win' : 'loss'),
          );
          break;
      }
    }
  }
}
