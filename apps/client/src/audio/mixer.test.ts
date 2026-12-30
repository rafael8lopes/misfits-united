import { afterEach, expect, it, vi } from 'vitest';
import { defaults, Mixer } from './mixer';
import { Samples, type Bank } from './samples';

vi.unmock('./mixer');

function fixture() {
  const sources: { name: Bank; end: () => void; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const param = () => ({ value: 0, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  class Context {
    currentTime = 0;
    state = 'running';
    node() {
      return { context: this, connect: (node: AudioNode) => node, disconnect() {} };
    }
    createDynamicsCompressor() {
      return { ...this.node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() };
    }
    createGain() {
      return { ...this.node(), gain: param() };
    }
    createWaveShaper() {
      return this.node();
    }
    createStereoPanner() {
      return { ...this.node(), pan: param() };
    }
    createBufferSource() {
      const v = {
        ...this.node(),
        buffer: { name: 'effects' as Bank },
        get name(): Bank {
          return this.buffer.name;
        },
        playbackRate: param(),
        start: vi.fn(),
        stop: vi.fn(),
        end: () => {},
        addEventListener(_type: string, fn: () => void) {
          v.end = fn;
        },
      };
      sources.push(v);
      return v;
    }
  }
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('AudioContext', Context);
  const samples = new Samples();
  for (const name of ['players', 'announcer', 'crowd', 'effects', 'rhythm', 'anthem'] as const) {
    samples.buffers.set(name, { name } as unknown as AudioBuffer);
  }
  const audio = new Mixer(samples);
  audio.unlock();
  return { audio, sources, samples };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('starts with sound on and remembers both muting and unmuting without changing channel levels', () => {
  const saved = new Map<string, string>();
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  const first = new Mixer();
  expect(first.settings.muted).toBe(false);
  first.configure({ ...first.settings, Music: 32, muted: true });
  const reloaded = new Mixer();
  expect(reloaded.settings).toEqual({ ...defaults, Music: 32, muted: true });
  reloaded.configure({ ...reloaded.settings, muted: false });
  expect(new Mixer().settings).toEqual({ ...defaults, Music: 32, muted: false });
});

it('skips downloads and audio context creation while muted', () => {
  const context = vi.fn();
  vi.stubGlobal('AudioContext', context);
  const samples = new Samples();
  const prepare = vi.spyOn(samples, 'prepare');
  const audio = new Mixer(samples);
  audio.configure({ ...defaults, muted: true });
  audio.prepare();
  audio.unlock();
  expect(prepare).not.toHaveBeenCalled();
  expect(context).not.toHaveBeenCalled();
});

it('previews every regular including the bouncer and cancels the last voice on exit', () => {
  const { audio, sources } = fixture();
  for (const id of ['volt', 'brick', 'ember', 'mist', 'tundra']) audio.previewPlayer(id, 'select');
  audio.previewPlayer('keeper', 'claim');
  expect(sources.map((source) => source.name)).toEqual(Array(6).fill('players'));
  expect(sources[5]!.stop).not.toHaveBeenCalled();
  audio.endPreview();
  for (const source of sources) expect(source.stop).toHaveBeenCalledOnce();
});

it('prioritizes goals and ignores stale callbacks from cancelled lines', () => {
  const { audio, sources } = fixture();
  audio.say('call', 2, 'volt');
  audio.say('call', 2, 'mist');
  audio.say('goal', 5, '', { line: 'score', character: 'brick' });
  expect(sources[0]!.stop).toHaveBeenCalledOnce();
  sources[0]!.end();
  audio.say('close');
  expect(sources).toHaveLength(2);
  sources[1]!.end();
  expect(sources.map((v) => v.name)).toEqual(['players', 'announcer', 'players']);
});

it('spaces optional commentary and varies consecutive takes', () => {
  vi.useFakeTimers();
  const { audio, sources } = fixture();
  audio.say('close');
  sources[0]!.end();
  audio.say('close');
  expect(sources).toHaveLength(1);
  vi.advanceTimersByTime(8100);
  audio.say('close');
  expect(sources[1]!.start.mock.calls[0]![1]).not.toEqual(sources[0]!.start.mock.calls[0]![1]);
});

it('plays the player response independently when commentary is off and discards it on stop', () => {
  const { audio, sources } = fixture();
  audio.configure({ ...defaults, Announcer: 0 });
  audio.say('goal', 5, '', { line: 'score', character: 'mist' });
  expect(sources.map((v) => v.name)).toEqual(['players']);
  audio.configure(defaults);
  audio.say('goal', 5, '', { line: 'score', character: 'mist' });
  audio.stop();
  sources[1]!.end();
  expect(sources).toHaveLength(2);
});

it('crossfades in place, silences both layers and starts only the desired loops', () => {
  const { audio, sources, samples } = fixture();
  audio.music('menu');
  audio.music('match');
  audio.music('pressure');
  expect(sources.map((v) => v.name)).toEqual(['rhythm', 'anthem']);
  expect(sources[0]!.start.mock.calls).toEqual(sources[1]!.start.mock.calls);
  audio.configure({ ...defaults, Music: 0 });
  expect(sources.every((v) => v.stop.mock.calls.length === 1)).toBe(true);
  samples.buffers.delete('anthem');
  audio.configure(defaults);
  expect(sources).toHaveLength(3);
  audio.stop();
  audio.configure(defaults);
  expect(sources).toHaveLength(3);
});

it('upgrades preferences from before the music slider existed', () => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ Crowd: 21, muted: true }) });
  expect(new Mixer().settings).toEqual({ ...defaults, Crowd: 21, muted: true });
});

it('clamps saved levels and ignores invalid channels and mute values', () => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ Music: -1, Crowd: 120, Players: '0', muted: 'false' }) });
  expect(new Mixer().settings).toEqual({ ...defaults, Music: 0, Crowd: 100 });
});
