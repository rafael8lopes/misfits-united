import { BALL, DEFAULT_ARENA, NEUTRAL_COMMAND, type PlayerCommand, type SimEvent, type ViewState } from '@spf/sim';
import { findSignature } from '@spf/content';
import type { MatchSource } from '../match-source';
import type { HudState } from '../store';
import { audio, type Cue } from './mixer';

const signatures: Record<string, [Cue, Cue, string]> = {
  lightningDash: ['lightningDash', 'snap', 'Try to keep up!|Catch me!|Too fast!'],
  quakeStomp: ['quakeStomp', 'boom', 'Feel the ground shake!|Stand back!|Here it comes!'],
  meteorShot: ['meteorShot', 'boom', 'Here comes the heat!|Burn bright!|Fire away!'],
  mirrorImages: ['mirrorImages', 'spin', "Which one's me?|Look again!|Over here!"],
  iceWall: ['iceWall', 'crack', 'Stay right there!|Freeze!|No way through!'],
};
const powers: Record<string, Cue> = {
  invisibility: 'invisibility',
  speedBurst: 'speedBurst',
  infiniteStamina: 'infiniteStamina',
  doubleBall: 'doubleBall',
  shield: 'shield',
};
type Point = { x: number; z: number };
export function stereo(point: Point, focus: Point) {
  return Math.max(-1, Math.min(1, (point.x - focus.x + point.z - focus.z) / 24));
}
export function goalLine(h: HudState, team: 0 | 1) {
  const [a, b] = h.score;
  if (h.goldenGoal) return "Goal! That's the winner!";
  if (a + b === 1) return "Goal! And there's the opening goal!";
  if (a === b) return "Goal! We're level again!";
  if (h.score[team] === h.score[team === 0 ? 1 : 0] + 1) return "Goal! They've taken the lead!";
  return "Goal!|What a goal!|It's in!|Straight into the net!|They've scored!";
}
export class MatchAudio {
  private hud: HudState | undefined;
  private input = NEUTRAL_COMMAND;
  private nextStep = 0;
  private nextDecoy = 0;
  private now = 0;
  private nextReaction = 0;
  private nextFoot = 0;
  private nextWall = 0;
  private lastShot: number | undefined;
  constructor(private source: MatchSource) {}
  update(before: ViewState, view: ViewState, events: readonly SimEvent[], input: PlayerCommand) {
    const { controlled: id, looks, team } = this.source;
    const h = this.source.hud(),
      old = this.hud;
    this.hud = h;
    const playing = h.phase === 'playing';
    const ball = view.balls[0];
    const me = id === null ? undefined : view.players[id];
    const focus = ball ?? me ?? { x: 0, z: 0 };
    const hidden = (i: number) => view.players[i]?.invisible && looks[i]?.team !== team;
    const pan = (i: number) => stereo(view.players[i] ?? focus, focus);
    const voice = (i: number, line: string, rank = 1) => {
      if (!hidden(i)) audio.say(line, rank, looks[i]?.characterId);
    };
    const crowd = (cue: Cue, level = 1) => audio.play(cue, 'Crowd', level);
    const whistle = (delay = 0) => audio.play('whistle', 'Gameplay', 0.72, 0, delay, 4);
    const now = performance.now();
    const reply = (line: string) => (id === null ? undefined : { line, character: looks[id]?.characterId ?? 'keeper' });
    const refresh = now - this.now > 45 || !old || old.phase !== h.phase;
    if (refresh) {
      this.now = now;
      const danger = ball ? Math.min(1, Math.abs(ball.z) / DEFAULT_ARENA.halfLength) : 0;
      const tension = h.goldenGoal || h.clockSeconds <= 30;
      const intensity = playing ? danger ** 3 + (tension ? 0.4 : 0) + (view.players.some((p, i) => p.charging && !hidden(i)) ? 0.22 : 0) : 0;
      const live = h.phase !== 'ended';
      if (playing && now >= this.nextReaction) {
        this.nextReaction = now + 9000 + Math.random() * 16000;
        audio.play('applause', 'Crowd', 0.28, Math.random() * 1.6 - 0.8);
      }
      audio.bed('stands', 'Crowd', 470 + intensity * 250, live ? 0.095 + intensity * 0.13 : 0, -0.38);
      audio.bed('terrace', 'Crowd', 980 + intensity * 180, live ? 0.047 + intensity * 0.07 : 0, 0.45);
      audio.bed('wind', 'Stadium', 215, live ? 0.055 : 0);
      const speed = ball ? Math.hypot(ball.vx, ball.vz) : 0;
      audio.bed(
        'ball',
        'Gameplay',
        ball?.meteor ? 460 : ball && ball.y > BALL.radius + 0.1 ? 1450 : 310,
        playing && speed > 10 ? (ball?.meteor ? 0.54 : speed * 0.003) : 0,
      );
      audio.bed('charge', 'Gameplay', 320 + 1900 * h.charge, playing && h.charge > 0 ? 0.14 + h.charge * 0.17 : 0);
      audio.bed('shield', 'Powers', 940, playing && me?.shield ? 0.044 : 0);
      audio.bed(
        'boost',
        'Powers',
        h.effects.includes('Speed burst') ? 1800 : 650,
        playing && me && me.speed > 7 && h.effects.some((e) => e === 'Speed burst' || e === 'Infinite stamina') ? 0.11 : 0,
      );
      for (const kind of ['orb', 'star']) {
        const item = view.pickups.find((p) => p.kind === kind && me && Math.hypot(p.x - me.x, p.z - me.z) < 6);
        audio.bed(kind, 'Powers', kind === 'star' ? 3100 : 810, playing && item ? 0.058 : 0, item ? stereo(item, focus) : 0);
      }
    }
    if (h.countdown && h.countdown !== old?.countdown) {
      audio.play('tick');
      audio.say(String(h.countdown), 3);
    }
    if (playing && old && h.clockSeconds !== old.clockSeconds) {
      const seconds = h.clockSeconds;
      if ([60, 30, 10].includes(seconds) && !events.some((e) => e.type === 'goldenGoal')) {
        audio.play('ready');
        audio.say(seconds === 60 ? 'One minute remaining!' : seconds + ' seconds left!', 2);
      } else if (seconds > 0 && seconds < 10) audio.play('tick', 'Gameplay', 0.42);
    }
    if (playing && me && id !== null) {
      if (
        (input.power && !this.input.power && !old?.orb) ||
        (input.signature &&
          !this.input.signature &&
          (!old?.signature?.ready || (looks[id]?.characterId === 'ember' && !before.players[id]?.carrying)))
      )
        audio.play('error', 'Interface');
      if (h.charge >= 1 && (old?.charge ?? 0) < 1) audio.play('snap');
      if (old?.charge && !h.charge && !me.kicking) audio.play('breath');
      if (old && old.sprintLocked !== h.sprintLocked) audio.play(h.sprintLocked ? 'breath' : 'air', 'Players');
      if (me.speed > 1 && !me.down && now >= this.nextStep) {
        this.nextStep = now + Math.max(148, 1100 / me.speed);
        audio.play('foot', 'Gameplay', me.speed > 8 ? 0.94 : 0.62, pan(id));
        if (me.carrying) audio.play('tap', 'Gameplay', 0.27, pan(id), 0.05);
      }
      const prev = before.players[id];
      if (prev && prev.speed < 8 && me.speed >= 8) audio.play('rush', 'Gameplay', 0.43);
      if (prev && prev.speed > 6 && (me.speed < 2 || prev.facingX * me.facingX + prev.facingZ * me.facingZ < 0.5)) audio.play('skid');
      if (old?.effects.some((e) => !h.effects.includes(e))) audio.play('spin', 'Powers', 0.5);
    }
    this.input = input;
    if (playing) {
      view.players.forEach((p, i) => {
        const prev = before.players[i];
        if (!prev || hidden(i)) return;
        const fx = (cue: Cue) => audio.play(cue, 'Gameplay', i === id ? 1 : 0.55, pan(i));
        if (i !== id && p.speed > 3 && !p.down && now >= this.nextFoot && Math.hypot(p.x - focus.x, p.z - focus.z) < 8) {
          audio.play('foot', 'Gameplay', 0.31, pan(i), 0.012);
          this.nextFoot = now + 195;
        }
        if (p.calling && !prev.calling && looks[i]?.team === team) voice(i, "Here!|I'm open!|Pass!|Over here!", i === id ? 2 : 1);
        if (p.action !== prev.action && ['slide', 'standing', 'shoulder'].includes(p.action)) fx(p.action === 'slide' ? 'skid' : 'rush');
        if (p.frozen && !prev.frozen) fx('spin');
        if (prev.down && !p.down) {
          fx('breath');
          if (i === id) voice(i, 'Back up!|Still here!');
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
        for (const d of view.decoys) audio.play('foot', 'Gameplay', 0.54, stereo(d, focus), 0.01 + Math.random() * 0.07);
      }
      for (const item of before.pickups)
        if (!view.pickups.some((p) => p.id === item.id) && !events.some((e) => e.type === 'pickupTaken' && e.kind === item.kind))
          audio.play('air', 'Powers');
    }
    for (const e of events) {
      if ('playerId' in e && hidden(e.playerId)) continue;
      const pos = 'playerId' in e ? pan(e.playerId) : 0;
      switch (e.type) {
        case 'phase':
          if (e.phase === 'playing') {
            whistle();
            audio.say("Let's play!|Game on!", 3);
          }
          break;
        case 'kick': {
          const shot = e.kind === 'shot';
          audio.play(e.kind === 'lob' ? 'rush' : shot ? 'kick' : 'tap', 'Gameplay', Math.min(1.6, e.speed / 16), pos, 0, 3);
          audio.play('snap', 'Gameplay', shot ? 0.77 : 0.37, pos);
          if (shot) {
            this.lastShot = e.playerId;
            if (e.playerId === id) audio.play('breath', 'Players', 1.4, pos);
            if (e.speed >= 24) {
              audio.play('boom', 'Gameplay', e.speed / 35, pos);
              crowd('gasp');
            }
          }
          if (looks[e.playerId]?.keeper) audio.play('glove', 'Gameplay', 0.6, pos);
          break;
        }
        case 'impact': {
          const b = view.balls.find((b) => b.id === e.ballId);
          audio.play(
            e.surface === 'grass' ? 'tap' : e.surface === 'ice' ? 'crack' : e.surface,
            'Gameplay',
            Math.min(1.3, e.speed / 16),
            b ? stereo(b, focus) : 0,
          );
          if (
            this.lastShot !== undefined &&
            e.surface === 'board' &&
            b &&
            Math.abs(b.z) > DEFAULT_ARENA.halfLength - 1 &&
            Math.abs(b.x) < DEFAULT_ARENA.goalHalfWidth + 2
          ) {
            crowd('groan');
            audio.say('So close!|Just wide!');
            this.lastShot = undefined;
          }
          if (e.surface === 'post' || e.surface === 'bar') {
            crowd('groan');
            audio.say(e.surface === 'post' ? 'Off the post!' : 'Off the crossbar!');
          }
          break;
        }
        case 'receive':
          if (looks[e.playerId]?.keeper) {
            audio.play('glove', 'Gameplay', 1, pos);
            if (e.speed > 17) {
              crowd('applause');
              audio.say('What a save!|Denied!');
            } else voice(e.playerId, "I've got it!|Mine!");
          } else audio.play(e.speed > 12 ? 'glove' : 'tap', 'Gameplay', 0.55, pos);
          this.lastShot = undefined;
          break;
        case 'steal':
          audio.play('snap', 'Gameplay', 0.8, pos);
          break;
        case 'tackle':
          if (!hidden(e.loserId)) {
            if (e.loserId === id) voice(id, 'Ouch!|Hey!|Oh!');
            if (e.tacklerId === id) audio.play('breath', 'Players', 1.25);
            audio.play('kick', 'Gameplay', 0.87, pan(e.loserId));
            audio.play('skid', 'Gameplay', 0.8, pan(e.loserId));
          }
          break;
        case 'knockdown':
          audio.play('boom', 'Gameplay', 0.8, pos);
          crowd('gasp', 0.65);
          voice(e.playerId, 'Oof!|Ow!|Whoa!');
          break;
        case 'trick':
          audio.play(e.kind === 'spin' ? 'spin' : 'rush', 'Gameplay', 1, pos);
          if (e.playerId === id) voice(e.playerId, 'Too slow!|See ya!');
          break;
        case 'pickupSpawn':
          audio.play(e.kind, 'Powers', 0.55);
          if (e.kind === 'star') audio.say('A star has appeared!');
          break;
        case 'pickupTaken':
          audio.play(e.kind, 'Powers', 1, pos);
          audio.play('snap', 'Powers', 0.8, pos, 0.09);
          if (e.playerId === id) {
            if (e.kind === 'star') {
              audio.play('ready', 'Powers', 1, 0, 0.18);
              audio.say('Your signature power is ready!', 2);
            } else voice(e.playerId, 'Nice!|Got it!');
          }
          break;
        case 'powerUp':
          audio.play(powers[e.powerUp] ?? 'rush', 'Powers', 1, pos, 0, 3);
          break;
        case 'signature': {
          const spec = signatures[e.signature];
          if (!spec) break;
          audio.play(spec[0], 'Powers', 1, pos, 0, 3);
          audio.play(spec[1], 'Powers', 1, pos, 0.13, 3);
          crowd('gasp');
          if (e.playerId === id) voice(e.playerId, spec[2], 2);
          else audio.say(findSignature(e.signature)?.name ?? '', 2);
          break;
        }
        case 'goal':
          audio.play('net');
          audio.play('boom', 'Gameplay', 1, 0, 0, 4);
          whistle(0.16);
          crowd('cheer', 1.55);
          audio.say(
            goalLine(h, e.team),
            5,
            '',
            h.goldenGoal ? undefined : reply(e.team === team ? 'Yes!|Get in!|Come on!|What a shot!' : 'Oh no!|Come on!'),
          );
          this.lastShot = undefined;
          break;
        case 'goldenGoal':
          whistle();
          audio.play('boom');
          audio.say('Golden goal! Next goal wins!', 4);
          break;
        case 'matchEnd':
          whistle();
          whistle(0.25);
          whistle(0.53);
          if (!h.goldenGoal || e.winner === null) crowd(e.winner === null ? 'applause' : e.winner === team || h.spectating ? 'cheer' : 'groan');
          audio.say(
            e.winner === null
              ? "Full time! It's a draw!"
              : h.spectating
                ? 'Full time! ' + (e.winner === 0 ? 'Home' : 'Away') + ' wins!'
                : e.winner === team
                  ? 'Full time! What a victory!'
                  : 'Full time! Better luck next time!',
            6,
            '',
            reply(
              e.winner === null ? 'That was close.|Good game.' : e.winner === team ? 'We did it!|What a game!|Yes!' : 'Next time.|We will be back.',
            ),
          );
          break;
      }
    }
  }
}
