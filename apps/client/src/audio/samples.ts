import effects from './banks/effects.json';
import crowd from './banks/crowd.json';
import players from './banks/players.json';
import announcer from './banks/announcer.json';
import effectsUrl from './banks/effects.mp3';
import crowdUrl from './banks/crowd.mp3';
import playersUrl from './banks/players.mp3';
import announcerUrl from './banks/announcer.mp3';
import rhythm from './banks/rhythm.mp3';
import anthem from './banks/anthem.mp3';

// Start with the menu music and player previews, leaving connections free for the pitch and its shaders.
const files = { rhythm, anthem, players: playersUrl, effects: effectsUrl, announcer: announcerUrl, crowd: crowdUrl };
const MAX_DOWNLOADS = 3;
export type Bank = keyof typeof files;
export type Cue = keyof typeof effects | keyof typeof crowd;
export type Bed =
  'stands' | 'surge' | 'distance' | 'charge' | 'flight' | 'flame' | 'boost' | 'shieldHum' | 'orbHum' | 'starHum' | 'curseHum';
export type PlayerLine = keyof typeof players.volt | keyof typeof players.keeper;
export type Announcement = keyof typeof announcer;
export type Line = Announcement | PlayerLine;

// Index entries are [start, duration] in milliseconds. Each clip has a silent
// guard interval on both sides. A voice bank can be used without the others.
type Takes = number[][];
export function dialogue(line: Line, character: string): Takes | undefined {
  const cast: Record<string, Partial<Record<PlayerLine, Takes>>> = players;
  return character ? cast[character]?.[line as PlayerLine] : announcer[line as Announcement];
}

export function isEffect(name: string): name is keyof typeof effects {
  return Object.hasOwn(effects, name);
}

export function sound(cue: Cue) {
  return isEffect(cue) ? { bank: 'effects' as const, takes: effects[cue] } : { bank: 'crowd' as const, takes: crowd[cue] };
}

export class Samples {
  readonly buffers = new Map<Bank, AudioBuffer>();
  private loading = new Map<Bank, Promise<void>>();
  private retryAt = new Map<Bank, number>();
  private decoder?: OfflineAudioContext;

  // Prepare independently of autoplay permission. Decoding at 32 kHz limits
  // resident PCM even on devices with 96 kHz output.
  prepare(loaded: (name: Bank) => void) {
    if (typeof OfflineAudioContext === 'undefined') return;
    for (const name of Object.keys(files) as Bank[]) {
      if (this.loading.size >= MAX_DOWNLOADS) break;
      if (this.buffers.has(name) || this.loading.has(name) || performance.now() < (this.retryAt.get(name) ?? 0)) continue;
      const task = this.load(name)
        .then(() => loaded(name))
        .catch(() => {
          this.retryAt.set(name, performance.now() + 15000);
        })
        .finally(() => {
          this.loading.delete(name);
          this.prepare(loaded);
        });
      this.loading.set(name, task);
    }
  }

  private async load(name: Bank) {
    const response = await fetch(files[name], { priority: 'low' });
    if (!response.ok) throw new Error('Audio unavailable');
    this.decoder ??= new OfflineAudioContext(1, 1, 32000);
    this.buffers.set(name, await this.decoder.decodeAudioData(await response.arrayBuffer()));
  }
}
