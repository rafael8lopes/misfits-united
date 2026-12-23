import type { Game } from '../game';
import { useGamepad, type Direction } from '../gamepad';
import type { GameInput } from '../input';
import { useGame } from '../store';

type Control = HTMLButtonElement | HTMLInputElement;

/** Follow the rendered rows and columns, including when the squad wraps on narrow screens. */
function neighbour(from: Control, controls: Control[], direction: Direction): Control | undefined {
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'left' || direction === 'up' ? -1 : 1;
  const a = from.getBoundingClientRect();
  let best: Control | undefined;
  let distance = Infinity;
  for (const control of controls) {
    if (control === from) continue;
    const b = control.getBoundingClientRect();
    const x = (b.left + b.right - a.left - a.right) / 2;
    const y = (b.top + b.bottom - a.top - a.bottom) / 2;
    const forward = sign * (horizontal ? x : y);
    // Ignore small differences from the tilted buttons and hover animations.
    if (forward < 0.5 * (horizontal ? Math.min(a.width, b.width) : Math.min(a.height, b.height))) continue;
    const across = Math.abs(horizontal ? y : x);
    // Left/right should stay on a row even across a large gap (the two kickoff buttons).
    // Up/down should still reach the next row when its controls are indented (volume sliders).
    const differentRow = across > 0.5 * Math.max(a.height, b.height);
    const score = horizontal ? forward + 2 * across + (differentRow ? innerWidth : 0) : forward + 0.4 * across;
    if (score < distance) {
      best = control;
      distance = score;
    }
  }
  return best;
}

function navigate(action: Direction | 'select' | 'back' | null, dialog: HTMLDialogElement | null) {
  const scope = dialog ?? document;
  const controls = [...scope.querySelectorAll<Control>('button:enabled, input:enabled')].filter(
    (el) => el.getClientRects().length,
  );
  if (action === 'back') {
    controls.find((el) => el.hasAttribute('data-back'))?.click();
    return;
  }
  const current =
    controls.find((el) => el === document.activeElement) ?? controls.find((el) => el.matches('.primary')) ?? controls[0];
  if (!current) return;
  current.focus();
  if (!action) return;
  if (action === 'select') {
    current.click();
  } else if (current instanceof HTMLInputElement && current.type === 'range' && (action === 'left' || action === 'right')) {
    if (action === 'left') current.stepDown(5);
    else current.stepUp(5);
    current.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    neighbour(current, controls, action)?.focus();
  }
}

export function pollGamepad(input: GameInput, now: number, game?: Game) {
  if (document.hidden || !document.hasFocus()) return;
  let pads: (Gamepad | null)[];
  try {
    pads = navigator.getGamepads();
  } catch (error) {
    // Permission policies can block the API even when the method is present.
    if (error instanceof DOMException && error.name === 'SecurityError') useGamepad.setState({ available: false });
    pads = [];
  }
  const action = input.pollGamepad(pads, now);
  if (action === 'disconnect') return game?.pause();
  if (!useGamepad.getState().active) return;
  if (action === 'pause') {
    if (!document.querySelector('dialog[open]')) game?.togglePause();
    return;
  }
  const { screen, hud } = useGame.getState();
  if (screen === 'playing' && hud.lesson !== 'Complete') return;
  if (!action && document.activeElement !== document.body) return;
  navigate(action, document.querySelector('dialog[open]'));
}
