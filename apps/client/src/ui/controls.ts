import { defaults, keyName, type Bindings } from '../bindings';

export function controlsText(keys: Bindings, online = false) {
  const directions = [keys.up, keys.left, keys.down, keys.right];
  const movement = [0, 1].map((i) => directions.map((pair) => keyName(pair[i]!)).join(' ')).join(' / ');
  const sprint = keys.sprint.join() === defaults.sprint.join() ? 'Shift' : keys.sprint.map(keyName).join('/');
  return [
    movement + ' move',
    sprint + ' sprint',
    keyName(keys.pass[0]!) + ' pass / call for pass / tackle',
    keyName(keys.shoot[0]!) + ' shoot (hold) / slide tackle',
    keyName(keys.power[0]!) + ' power-up',
    keyName(keys.signature[0]!) + ' signature power',
    ...(online ? [] : [keyName(keys.pause[0]!) + ' pause']),
  ].join(' · ');
}
