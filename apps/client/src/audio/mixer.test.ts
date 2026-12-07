import { afterEach, expect, it, vi } from 'vitest';
import { audio } from './mixer';

function speechDevice() {
  class Context {
    destination = {};
    sampleRate = 8000;
    createDynamicsCompressor() {
      return { connect() {} };
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(8) };
    }
  }
  class Utterance {
    constructor(readonly text: string) {}
  }
  const speech = {
    cancel: vi.fn(),
    speak: vi.fn<(line: SpeechSynthesisUtterance) => void>(),
    getVoices: () => [{ lang: 'en-US', localService: false }, { lang: 'en-GB', localService: true }],
  };
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('AudioContext', Context);
  vi.stubGlobal('speechSynthesis', speech);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  audio.unlock();
  return speech;
}

afterEach(() => {
  audio.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('prioritizes goals and ignores stale callbacks from cancelled lines', () => {
  const device = speechDevice();
  audio.say('Pass!', 2, 'volt');
  audio.say('Another player', 2, 'mist');
  audio.say('Goal!', 5, '', { line: 'Yes!', character: 'brick' });
  expect(device.cancel).toHaveBeenCalledOnce();
  const [first, second] = device.speak.mock.calls;
  expect(first?.[0].voice?.localService).toBe(true);
  first?.[0].onend?.({} as SpeechSynthesisEvent);
  audio.say('Low priority', 1);
  expect(device.speak).toHaveBeenCalledTimes(2);
  second?.[0].onend?.({} as SpeechSynthesisEvent);
  expect(device.speak.mock.calls.map(([line]) => line.text)).toEqual(['Pass!', 'Goal!', 'Yes!']);
});

it('spaces optional commentary, rotates lines and skips unavailable local voices', () => {
  vi.useFakeTimers();
  const device = speechDevice();
  const comment = () => audio.say('Close!|Just wide!');
  comment();
  device.speak.mock.calls[0]?.[0].onend?.({} as SpeechSynthesisEvent);
  comment();
  expect(device.speak).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(8100);
  comment();
  expect(device.speak.mock.calls[1]?.[0].text).toBe('Just wide!');
  device.getVoices = () => [{ lang: 'en-US', localService: false }];
  audio.say('Full time!', 6);
  expect(device.speak).toHaveBeenCalledTimes(2);
});
