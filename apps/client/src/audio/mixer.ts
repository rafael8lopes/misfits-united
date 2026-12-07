// Original procedural effects. No recordings or third-party samples.
// Centre frequency, end frequency, duration, resonance, gain, optional attack.
type Shape = [number, number, number, number, number, number?];
export const shapes = {
  click: [1400, 680, 0.055, 3, 0.32],
  back: [680, 220, 0.11, 4, 0.36],
  error: [180, 90, 0.18, 2, 0.6],
  hover: [2400, 1800, 0.035, 2, 0.095],
  ready: [600, 2300, 0.16, 7, 0.6],
  tick: [1200, 850, 0.09, 8, 0.7],
  foot: [350, 125, 0.11, 1, 0.32],
  skid: [2300, 460, 0.32, 0.7, 0.22],
  breath: [520, 210, 0.5, 1, 0.32, 0.07],
  tap: [360, 105, 0.1, 3, 0.75],
  kick: [245, 68, 0.21, 5, 1.65],
  boom: [150, 42, 0.55, 4, 1.8],
  snap: [3400, 640, 0.09, 1, 0.55],
  glove: [770, 130, 0.19, 1.3, 0.85],
  net: [4400, 1250, 0.38, 0.6, 0.24],
  board: [520, 170, 0.24, 6, 1],
  post: [1820, 1750, 0.52, 65, 2],
  bar: [1250, 1190, 0.7, 60, 2],
  rush: [330, 2100, 0.24, 1, 0.3, 0.085],
  spin: [1800, 190, 0.41, 3, 0.57, 0.1],
  whistle: [3050, 3280, 0.39, 95, 1.65, 0.024],
  air: [330, 340, 0.45, 0.7, 0.16, 0.08],
  orb: [420, 1500, 0.31, 6, 0.6, 0.06],
  star: [950, 5200, 0.52, 12, 0.65, 0.11],
  curse: [520, 70, 0.7, 5, 0.7, 0.04],
  invisibility: [2600, 80, 0.52, 3, 0.7, 0.11],
  doubleBall: [250, 2200, 0.34, 9, 0.8],
  infiniteStamina: [280, 880, 0.69, 2, 0.59, 0.25],
  speedBurst: [125, 3600, 0.56, 1, 0.45, 0.16],
  shield: [3200, 640, 0.45, 17, 1.05],
  lightningDash: [6400, 290, 0.27, 0.65, 0.53],
  quakeStomp: [135, 36, 1.28, 3, 2.1],
  meteorShot: [210, 1000, 0.82, 0.55, 0.74, 0.07],
  mirrorImages: [3300, 220, 0.85, 8, 0.8, 0.2],
  iceWall: [590, 7200, 0.64, 5, 0.73, 0.16],
  crack: [5800, 1700, 0.25, 2, 0.48],
  cheer: [520, 840, 2.6, 1.8, 0.76, 0.36],
  gasp: [410, 1180, 0.68, 2, 0.46, 0.18],
  groan: [720, 280, 1.15, 2, 0.55, 0.2],
  applause: [1800, 900, 1.8, 0.55, 0.23, 0.15],
} satisfies Record<string, Shape>;
export type Cue = keyof typeof shapes;
export const defaults = { Master: 80, Gameplay: 100, Powers: 90, Players: 80, Announcer: 85, Crowd: 55, Stadium: 40, Interface: 70, muted: false };
export type Settings = typeof defaults;
type Bus = Exclude<keyof Settings, 'muted' | 'Master'>;
const key = 'spf.audio.v1';
function load() {
  const result = { ...defaults };
  if (typeof window === "undefined") return result;
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const k of Object.keys(result) as (keyof Settings)[]) {
      if (k === 'muted') result.muted = data.muted === true;
      else if (Number.isFinite(data[k])) result[k] = Math.max(0, Math.min(100, data[k]));
    }
  } catch {
    /* Storage may be blocked. */
  }
  return result;
}
type Voice = {
  filter: BiquadFilterNode;
  level: GainNode;
  stereo: StereoPannerNode;
  source: AudioBufferSourceNode;
  gain: GainNode;
  bus: Bus;
  priority: number;
};
class Mixer {
  settings = load();
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  private textures = new Map<string, AudioBuffer>();
  // Generate a short pressure transient for impacts, or many overlapping,
  // independent vocal sounds for the stands. Reuse each buffer.
  private texture(kind: 'crowd' | 'thump' | 'whistle') {
    const cached = this.textures.get(kind);
    if (cached) return cached;
    const c = this.ctx!;
    const rate = kind === 'crowd' ? 8000 : c.sampleRate;
    const buffer = c.createBuffer(1, rate * (kind === 'crowd' ? 6 : 2), rate);
    const data = buffer.getChannelData(0);
    if (kind === 'crowd') {
      for (let n = 0; n < 140; n++) {
        const start = Math.floor(Math.random() * data.length);
        const length = Math.floor((0.25 + Math.random() * 0.86) * rate);
        const hz = 115 + Math.random() * 215;
        const glide = (Math.random() - 0.35) * 0.3;
        for (let i = 0; i < length; i++) {
          const u = i / length;
          const phase = 2 * Math.PI * hz * (i / rate) * (1 + glide * u);
          const vowel = Math.sin(phase) + 0.75 * Math.sin(phase * 2) + 0.4 * Math.sin(phase * 3);
          const index = (start + i) % data.length;
          data[index] = data[index]! + 0.093 * Math.sin(Math.PI * u) * (vowel + Math.random() - 0.5);
        }
      }
    } else {
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        const noise = Math.random() * 2 - 1;
        data[i] =
          kind === 'thump'
            ? 0.85 * Math.sin(2 * Math.PI * (72 * t + 4 * (1 - Math.exp(-45 * t)))) + 0.5 * noise
            : 0.31 * Math.sin(2 * Math.PI * 3150 * t + 0.95 * Math.sin(195 * t)) + 0.17 * noise;
      }
    }
    this.textures.set(kind, buffer);
    return buffer;
  }

  private output?: DynamicsCompressorNode;
  private active = new Set<Voice>();
  private beds = new Map<string, Voice>();
  private recent = new Map<string, number>();
  private speech: SpeechSynthesisUtterance | undefined;
  private speaker: Bus = 'Players';
  private rank = 0;
  private nextComment = 0;
  private last = new Map<string, number>();

  unlock() {
    if (typeof AudioContext === 'undefined') return;
    try {
      if (!this.ctx) {
        const c = new AudioContext();
        this.output = c.createDynamicsCompressor();
        this.output.connect(c.destination);
        this.noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        this.ctx = c;
        if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      /* Audio is optional on restricted devices. */
    }
  }
  private volume(bus: Bus) {
    const s = this.settings;
    return s.muted ? 0 : ((s.Master * s[bus]) / 10000) * (this.speech && bus !== 'Interface' ? 0.48 : 1);
  }
  configure(settings: Settings) {
    this.settings = settings;
    try {
      localStorage.setItem(key, JSON.stringify(settings));
    } catch {
      /* session only */
    }
    if (this.speech && !this.volume(this.speaker)) this.silence();
    this.refresh();
  }
  private refresh() {
    for (const v of this.active) v.gain.gain.setTargetAtTime(this.volume(v.bus), v.source.context.currentTime, 0.015);
  }
  private create(bus: Bus, priority: number, pan: number) {
    const c = this.ctx;
    if (!c || !this.output || !this.noise || document.hidden || !this.volume(bus)) return;
    if (this.active.size >= 32) {
      const victim = [...this.active].find((v) => v.priority < priority);
      if (!victim) return;
      victim.source.stop();
      this.active.delete(victim);
    }
    const source = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      level = c.createGain(),
      gain = c.createGain(),
      stereo = c.createStereoPanner();
    filter.type = 'bandpass';
    stereo.pan.value = Math.max(-1, Math.min(1, pan));
    gain.gain.value = this.volume(bus);
    source.connect(filter).connect(level).connect(stereo).connect(gain).connect(this.output);
    const v = { source, gain, bus, priority, filter, level, stereo };
    this.active.add(v);
    source.onended = () => {
      this.active.delete(v);
      source.disconnect();
    };
    return v;
  }
  play(cue: Cue, bus: Bus = 'Gameplay', volume = 1, pan = 0, delay = 0, priority = 1) {
    const now = performance.now();
    if (!delay && now - (this.recent.get(cue) ?? -Infinity) < (cue === 'hover' ? 95 : 45)) return;
    const v = this.create(bus, priority, pan);
    if (!v) return;
    this.recent.set(cue, now);
    const [from, to, duration, q, level, attack = 0.003]: Shape = shapes[cue];
    const impact = ['tap', 'kick', 'quakeStomp', 'boom', 'board'].includes(cue);
    v.source.buffer = impact ? this.texture('thump') : cue === 'whistle' ? this.texture('whistle') : bus === 'Crowd' ? this.texture('crowd') : this.noise!;
    const t = v.source.context.currentTime + delay,
      variation = 0.94 + Math.random() * 0.12;
    v.filter.Q.value = cue === 'whistle' ? 12 : q;
    if (impact) {
      v.filter.type = 'lowpass';
      v.filter.Q.value = 1;
    }
    v.filter.frequency.setValueAtTime(from * variation, t).exponentialRampToValueAtTime(to * variation, t + duration);
    v.level.gain
      .setValueAtTime(0, t)
      .linearRampToValueAtTime(level * volume * (impact ? 0.48 : 1), t + attack)
      .exponentialRampToValueAtTime(0.0001, t + duration);
    v.source.start(t, impact ? 0 : Math.random() * 0.45);
    v.source.stop(t + duration);
  }
  bed(id: string, bus: Bus, hz: number, volume: number, pan = 0) {
    let v = this.beds.get(id);
    if (volume <= 0 || !this.volume(bus)) {
      if (v) {
        const t = v.source.context.currentTime;
        v.level.gain.setTargetAtTime(0, t, 0.025);
        v.source.stop(t + 0.15);
        this.beds.delete(id);
      }
      return;
    }
    if (!v) {
      v = this.create(bus, 5, pan);
      if (!v) return;
      this.beds.set(id, v);
      v.source.buffer = bus === 'Crowd' ? this.texture('crowd') : this.noise!;
      v.filter.Q.value = bus === 'Powers' ? 4 : 1.3;
      v.filter.frequency.value = hz;
      v.level.gain.value = 0;
      v.source.loop = true;
      v.source.start(0, Math.random() * 3);
    }
    const t = v.source.context.currentTime;
    v.level.gain.setTargetAtTime(volume, t, bus === 'Crowd' ? 0.32 : 0.06);
    v.filter.frequency.setTargetAtTime(hz, t, 0.055);
    v.stereo.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
  }
  say(lines: string, rank = 1, character = '', reply?: { line: string; character: string }) {
    const bus = character ? 'Players' : 'Announcer';
    const now = performance.now();
    if (typeof speechSynthesis === 'undefined' || document.hidden || !this.volume(bus) || !this.ctx) return;
    if ((this.speech && rank <= this.rank) || (rank === 1 && now < this.nextComment)) return;
    const voices = speechSynthesis.getVoices().filter((v) => v.localService && /^en\b/i.test(v.lang));
    if (!voices.length) return;
    const options = lines.split('|');
    const index = ((this.last.get(lines) ?? -1) + 1) % options.length;
    this.last.set(lines, index);
    const utterance = new SpeechSynthesisUtterance(options[index]);
    const profiles: Record<string, number> = { volt: 1.26, brick: 0.69, ember: 1.1, mist: 1.42, tundra: 0.87, keeper: 0.75 };
    utterance.voice = voices[(Object.keys(profiles).indexOf(character) + 1) % voices.length]!;
    utterance.pitch = profiles[character] ?? 0.96;
    utterance.rate = character ? 1.18 : 1.1;
    this.silence();
    this.speaker = bus;
    utterance.volume = this.volume(bus);
    this.rank = rank;
    this.speech = utterance;
    if (rank === 1) this.nextComment = now + 8000;
    utterance.onend = utterance.onerror = () => {
      if (this.speech === utterance) {
        this.speech = undefined;
        this.refresh();
        if (reply) this.say(reply.line, 2, reply.character);
      }
    };
    this.refresh();
    try {
      speechSynthesis.speak(utterance);
    } catch {
      this.speech = undefined;
      this.refresh();
    }
  }
  private silence() {
    if (this.speech) {
      this.speech = undefined;
      speechSynthesis.cancel();
      this.refresh();
    }
  }
  stop() {
    this.silence();
    this.nextComment = 0;
    for (const v of this.active) v.source.stop();
    this.active.clear();
    this.beds.clear();
    this.recent.clear();
  }
}
export const audio = new Mixer();
