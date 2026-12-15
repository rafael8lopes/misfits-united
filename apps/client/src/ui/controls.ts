import { defaults, keyName, type Bindings } from '../bindings';

export function controlHints(keys: Bindings, online: boolean): [string, string][] {
  const directions = [keys.up, keys.left, keys.down, keys.right];
  const movement = [0, 1].map((i) => {
    const group = directions.map((pair) => pair[i]!);
    if (group.join() === 'ArrowUp,ArrowLeft,ArrowDown,ArrowRight') return 'Arrows';
    const names = group.map(keyName);
    return names.join(names.every((name) => name.length === 1) ? '' : ' ');
  });
  const sprint = keys.sprint.join() === defaults.sprint.join() ? 'Shift' : keys.sprint.map(keyName).join('/');
  const hints: [string, string][] = [
    [movement.join(' / '), 'move'],
    [sprint, 'sprint'],
    [keyName(keys.pass[0]!), 'pass / call / tackle'],
    [keyName(keys.shoot[0]!), 'hold to shoot / slide tackle'],
    [keyName(keys.power[0]!), 'power-up'],
    [keyName(keys.signature[0]!), 'signature'],
  ];
  if (!online) hints.push([keyName(keys.pause[0]!), 'pause']);
  return hints;
}
