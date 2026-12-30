import { clamp } from '@spf/sim';
import { readSettings, savePreference } from '../preferences';
import { Samples, dialogue, sound, type Bank, type Bed, type Cue, type Line, type PlayerLine } from './samples';

export type { Cue } from './samples';
const levels = {
  Master: 80,
  Music: 55,
  Gameplay: 100,
  Powers: 90,
  Players: 80,
  Announcer: 85,
  Crowd: 55,
  Stadium: 40,
  Interface: 70,
};
type Channel = keyof typeof levels;
type Bus = Exclude<Channel, 'Master'>;
export const channels = Object.keys(levels) as Channel[];
export const defaults = { ...levels, muted: false };
export type Settings = typeof defaults;
const storageKey = 'spf.audio.v1';

function load(): Settings {
  const saved = readSettings(storageKey);
  const result = { ...defaults };
  if (typeof saved.muted === 'boolean') result.muted = saved.muted;
  for (const channel of channels) {
    const value = saved[channel];
    if (typeof value === 'number' && Number.isFinite(value)) result[channel] = clamp(value, 0, 100);
  }
  return result;
}

type Voice = {
  source: AudioBufferSourceNode;
  level: GainNode;
  stereo: StereoPannerNode;
  priority: number;
  bus: Bus;
};
type Reply = { line: PlayerLine; character: string };
const mixes = {
  menu: { rhythm: 0.86, anthem: 0.8 },
  match: { rhythm: 0.36, anthem: 0.09 },
  pressure: { rhythm: 0.47, anthem: 0.39 },
  goal: { rhythm: 0.58, anthem: 0.61 },
  result: { rhythm: 0.72, anthem: 0.72 },
};
type Music = keyof typeof mixes;
const stems = ['rhythm', 'anthem'] as const;
// 32 bars at 128 BPM, with a quarter second of matching audio at either end.
const songLength = 60;
const roll = 0.25;
const duck: Partial<Record<Bus, number>> = { Music: 0.43, Crowd: 0.53, Stadium: 0.58, Powers: 0.72, Gameplay: 0.8 };

// Leave ordinary transients untouched. A pile-up can overshoot the
// compressor during its attack. Soften just those peaks below -1 dBFS.
function limitPeaks(ctx: AudioContext, input: AudioNode) {
  const headroom = ctx.createGain();
  headroom.gain.value = 0.5;
  const limiter = ctx.createWaveShaper();
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = (4 * i) / (curve.length - 1) - 2;
    curve[i] = Math.abs(x) <= 0.68 ? x : Math.sign(x) * (0.68 + 0.2 * Math.tanh((Math.abs(x) - 0.68) / 0.2));
  }
  limiter.curve = curve;
  input.connect(headroom).connect(limiter).connect(ctx.destination);
}

export class Mixer {
  settings = load();
  private ctx?: AudioContext;
  private output?: DynamicsCompressorNode;
  private buses = new Map<Bus, GainNode>();
  private active = new Set<Voice>();
  private beds = new Map<Bed, Voice>();
  private recent = new Map<Cue, number>();
  private last = new Map<number[][], number>();
  private speech: Voice | undefined;
  private rank = 0;
  private nextComment = 0;
  private mode: Music | undefined;
  private song = new Map<(typeof stems)[number], Voice>();
  private songStart = 0;
  private position = 0;
  private preview: Voice | undefined;
  constructor(private samples = new Samples()) {}

  private get enabled() {
    return !this.settings.muted && this.settings.Master > 0;
  }

  prepare() {
    if (!this.enabled) return;
    this.samples.prepare((bank) => {
      if (bank === 'rhythm' || bank === 'anthem') this.syncMusic();
    });
  }

  unlock() {
    if (!this.enabled || typeof AudioContext === 'undefined') return;
    try {
      if (!this.ctx) {
        const c = new AudioContext({ latencyHint: 'interactive' });
        this.output = c.createDynamicsCompressor();
        this.output.threshold.value = -9;
        this.output.knee.value = 10;
        this.output.ratio.value = 6;
        this.output.attack.value = 0.003;
        this.output.release.value = 0.19;
        limitPeaks(c, this.output);
        this.ctx = c;
        c.onstatechange = () => {
          if (c.state === 'running') this.syncMusic();
        };
        this.syncMusic();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      this.prepare();
    } catch {
      /* Audio is optional on restricted devices. */
    }
  }

  private volume(bus: Bus) {
    const s = this.settings;
    return s.muted ? 0 : ((s.Master * s[bus]) / 10000) * (this.speech ? (duck[bus] ?? 1) : 1);
  }
  configure(settings: Settings) {
    this.settings = settings;
    savePreference(storageKey, JSON.stringify(settings));
    if (this.speech && !this.volume(this.speech.bus)) this.silence();
    this.refresh();
    this.syncMusic();
    // The input that unmutes the game arrives while the old settings still apply.
    this.unlock();
  }
  private refresh() {
    for (const [bus, node] of this.buses) {
      const gain = this.volume(bus);
      node.gain.setTargetAtTime(gain, node.context.currentTime, gain && !this.speech ? 0.085 : 0.012);
    }
  }

  private create(bank: Bank, bus: Bus, priority: number, pan = 0) {
    const c = this.ctx;
    const buffer = this.samples.buffers.get(bank);
    // Don't queue hover sounds or other effects while the browser is waiting for input.
    if (c?.state !== 'running' || !this.output || !buffer || document.hidden || !this.volume(bus)) return;
    if (this.active.size >= 40) {
      const victim = [...this.active].find((v) => v.priority < priority && !v.source.loop && v !== this.speech);
      if (!victim) return;
      this.release(victim);
    }
    let channel = this.buses.get(bus);
    if (!channel) {
      channel = c.createGain();
      channel.gain.value = this.volume(bus);
      channel.connect(this.output);
      this.buses.set(bus, channel);
    }
    const source = c.createBufferSource(),
      level = c.createGain(),
      stereo = c.createStereoPanner();
    source.buffer = buffer;
    stereo.pan.value = clamp(pan, -1, 1);
    source.connect(level).connect(stereo).connect(channel);
    const v = { source, bus, priority, level, stereo };
    this.active.add(v);
    source.onended = () => {
      this.active.delete(v);
      source.disconnect();
      level.disconnect();
      stereo.disconnect();
    };
    return v;
  }
  private release(v: Voice, fade = 0.012) {
    const t = v.source.context.currentTime;
    v.level.gain.cancelScheduledValues(t);
    v.level.gain.setTargetAtTime(0, t, fade);
    v.source.stop(t + fade * 5);
    this.active.delete(v);
  }
  private take(takes: number[][]) {
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && this.last.get(takes) === i) i = (i + 1) % takes.length;
    this.last.set(takes, i);
    const [start, duration] = takes[i]!;
    return { start: start! / 1000, duration: duration! / 1000 };
  }

  play(cue: Cue, bus: Bus = 'Gameplay', volume = 1, pan = 0, delay = 0, priority = 1) {
    const now = performance.now();
    const cooldown = bus === 'Crowd' ? 1000 : cue === 'hover' ? 95 : 45;
    if (!delay && now - (this.recent.get(cue) ?? -Infinity) < cooldown) return;
    const { bank, takes } = sound(cue);
    const v = this.create(bank, bus, priority, pan);
    if (!v) return;
    this.recent.set(cue, now);
    const { start, duration } = this.take(takes);
    v.level.gain.value = volume;
    if (bus === 'Gameplay' || cue === 'breath') v.source.playbackRate.value = 0.963 + Math.random() * 0.074;
    v.source.start(v.source.context.currentTime + delay, start, duration);
  }

  bed(id: Bed, bus: Bus, volume: number, rate = 1, pan = 0) {
    let v = this.beds.get(id);
    if (volume <= 0 || !this.volume(bus)) {
      if (v) {
        this.release(v, 0.029);
        this.beds.delete(id);
      }
      return;
    }
    if (!v) {
      const { bank, takes } = sound(id);
      v = this.create(bank, bus, 5, pan);
      if (!v) return;
      this.beds.set(id, v);
      const { start, duration } = this.take(takes);
      v.source.loopStart = start;
      v.source.loopEnd = start + duration;
      v.source.loop = true;
      v.level.gain.value = 0;
      v.source.playbackRate.value = rate;
      v.source.start(0, v.source.loopStart + Math.random() * (v.source.loopEnd - v.source.loopStart));
    }
    const t = v.source.context.currentTime;
    v.level.gain.setTargetAtTime(volume, t, bus === 'Crowd' || bus === 'Stadium' ? 0.33 : 0.04);
    v.source.playbackRate.setTargetAtTime(rate, t, 0.043);
    v.stereo.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
  }

  music(mode: Music) {
    if (this.mode === mode) return;
    this.endPreview();
    this.mode = mode;
    this.syncMusic();
  }
  private syncMusic() {
    if (!this.ctx || !this.mode || document.hidden) return;
    if (!this.volume('Music')) {
      this.stopSong();
      return;
    }
    // Both layers use the audio clock. Even a late decode joins at the
    // current beat instead of starting the melody from the top.
    const t = this.ctx.currentTime + 0.025;
    for (const name of stems) {
      let v = this.song.get(name);
      if (!v) {
        v = this.create(name, 'Music', 6);
        if (!v) continue;
        if (!this.song.size) this.songStart = t - this.position;
        this.song.set(name, v);
        v.level.gain.value = 0;
        v.source.loopStart = roll;
        v.source.loopEnd = roll + songLength;
        v.source.loop = true;
        v.source.start(t, roll + ((t - this.songStart) % songLength));
      }
      v.level.gain.setTargetAtTime(mixes[this.mode][name], t, this.mode === 'goal' ? 0.12 : 0.32);
    }
  }
  private stopSong() {
    if (this.ctx && this.song.size) this.position = Math.max(0, this.ctx.currentTime - this.songStart) % songLength;
    for (const v of this.song.values()) this.release(v);
    this.song.clear();
  }
  endPreview() {
    if (this.preview && this.active.has(this.preview)) {
      if (this.preview === this.speech) {
        this.silence();
        this.refresh();
      } else this.release(this.preview);
    }
    this.preview = undefined;
  }
  previewPlayer(character: string, line: PlayerLine) {
    this.endPreview();
    this.silence();
    this.refresh();
    this.say(line, 3, character);
    this.preview = this.speech;
  }
  previewChannel(bus: Channel) {
    if (bus === 'Players') return this.previewPlayer('volt', 'select');
    this.endPreview();
    if (bus === 'Music' && this.mode) return;
    if (bus === 'Announcer') {
      this.silence();
      this.refresh();
      this.say('play', 3);
      this.preview = this.speech;
      return;
    }
    const cues = { Master: 'kick', Gameplay: 'kick', Powers: 'orb', Stadium: 'distance', Crowd: 'cheer', Interface: 'click' } as const;
    const music = bus === 'Music';
    const sample = music ? undefined : sound(cues[bus]);
    const v = this.create(sample?.bank ?? 'rhythm', bus === 'Master' ? 'Gameplay' : bus, 5);
    if (!v) return;
    this.preview = v;
    const { start, duration } = sample ? this.take(sample.takes) : { start: roll, duration: 2.1 };
    const t = v.source.context.currentTime;
    const length = Math.min(duration, 2.1);
    v.level.gain.setValueAtTime(music ? 0.8 : 1, t);
    if (length === 2.1) v.level.gain.setTargetAtTime(0, t + 1.65, 0.065);
    v.source.start(t, start, length);
  }

  say(line: Line, rank = 1, character = '', reply?: Reply, pan = 0) {
    const now = performance.now();
    if (this.speech && rank <= this.rank && line !== 'select') return;
    if (rank === 1 && now < this.nextComment) return;
    const takes = dialogue(line, character);
    const v = takes && this.create(character ? 'players' : 'announcer', character ? 'Players' : 'Announcer', 7, pan * 0.62);
    if (!v) {
      if (reply) this.say(reply.line, 2, reply.character);
      return;
    }
    this.silence();
    const { start, duration } = this.take(takes);
    this.rank = rank;
    this.speech = v;
    if (rank === 1) this.nextComment = now + 5800;
    this.refresh();
    v.source.addEventListener('ended', () => {
      if (this.speech !== v) return;
      this.speech = undefined;
      this.refresh();
      if (reply) this.say(reply.line, 2, reply.character);
    });
    v.level.gain.value = character ? 1.24 : 1.12;
    v.source.start(v.source.context.currentTime + (rank >= 5 ? 0.17 : 0.01), start, duration);
  }
  private silence() {
    if (this.speech) this.release(this.speech);
    this.speech = undefined;
  }
  stop() {
    this.mode = undefined;
    this.stopSong();
    this.silence();
    this.refresh();
    this.nextComment = 0;
    for (const v of this.active) this.release(v);
    this.beds.clear();
    this.recent.clear();
  }
}
export const audio = new Mixer();
