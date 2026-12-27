import { defaults, keyName, useBindings } from '../bindings';
import { useGamepad } from '../gamepad';

export const padMovement = 'Left stick / D-pad';

export function useControls() {
  const keys = useBindings((state) => state.keys);
  const pad = useGamepad((state) => (state.active ? state.connected : null));
  if (pad) return { ...pad, move: padMovement, drillMove: padMovement, aimTip: 'Tilt lightly to aim or tap the D-pad left or right.' };
  const directions = [keys.up, keys.left, keys.down, keys.right];
  const movement = [0, 1].map((i) => {
    const group = directions.map((pair) => pair[i]!);
    if (group.join() === 'ArrowUp,ArrowLeft,ArrowDown,ArrowRight') return 'Arrows';
    const names = group.map(keyName);
    return names.join(names.every((name) => name.length === 1) ? '' : ' ');
  });
  return {
    move: movement.join(' / '),
    drillMove: directions.map((k) => keyName(k[0]!)).join(' '),
    aimTip: `Tap ${keyName(keys.left[0]!)} or ${keyName(keys.right[0]!)} to aim.`,
    sprint: keys.sprint.join() === defaults.sprint.join() ? 'Shift' : keys.sprint.map(keyName).join('/'),
    pass: keyName(keys.pass[0]!),
    shoot: keyName(keys.shoot[0]!),
    power: keyName(keys.power[0]!),
    signature: keyName(keys.signature[0]!),
    pause: keyName(keys.pause[0]!),
  };
}

export function controlHints(controls: ReturnType<typeof useControls>, online: boolean): [string, string][] {
  const hints: [string, string][] = [
    [controls.move, 'move'],
    [controls.sprint, 'sprint'],
    [controls.pass, 'pass / call / tackle'],
    [controls.shoot, 'hold to aim & charge / slide tackle'],
    [controls.power, 'power-up'],
    [controls.signature, 'signature'],
  ];
  if (!online) hints.push([controls.pause, 'pause']);
  return hints;
}
