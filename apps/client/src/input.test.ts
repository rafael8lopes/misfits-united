import { expect, it } from 'vitest';
import { defaults, rebind, useBindings } from './bindings';
import { KeyboardInput } from './input';

it('reads remapped movement and short taps while preserving alternate arrows', () => {
  const target = new EventTarget();
  const input = new KeyboardInput(target as Window);
  input.setEnabled(true);
  const tap = (code: string) => {
    for (const type of ['keydown', 'keyup']) target.dispatchEvent(Object.assign(new Event(type), { code }));
    return input.read();
  };
  expect(tap('KeyJ')).toMatchObject({ pass: true, shoot: false });
  expect(tap('KeyK')).toMatchObject({ pass: false, shoot: true });
  expect(tap('KeyL')).toEqual(input.read());
  expect(tap('Space')).toEqual(input.read());
  const forward = tap('KeyW');
  expect(Math.hypot(forward.moveX, forward.moveZ)).toBeCloseTo(1);
  try {
    useBindings.setState({ keys: rebind(defaults, 'up', 0, 'KeyJ') });
    expect(tap('KeyJ')).toEqual(forward);
    expect(tap('ArrowUp')).toEqual(forward);
    expect(tap('KeyW')).toMatchObject({ moveX: 0, moveZ: 0, pass: true });
    expect(input.read().pass).toBe(false);
  } finally {
    useBindings.setState({ keys: defaults });
  }
});
