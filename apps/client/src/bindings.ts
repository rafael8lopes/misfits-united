import { create } from 'zustand';

export const defaults = {
  up: ['KeyW', 'ArrowUp'],
  left: ['KeyA', 'ArrowLeft'],
  down: ['KeyS', 'ArrowDown'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  pass: ['KeyJ'],
  shoot: ['KeyK'],
  power: ['KeyE'],
  signature: ['KeyF'],
  pause: ['Escape'],
};
export type Action = keyof typeof defaults;
export const actions = Object.keys(defaults) as Action[];
export type Bindings = Record<Action, readonly string[]>;
const storageKey = 'spf.keys.v1';

export function supported(code: string): boolean {
  return /^(Key[A-Z]|Digit\d|Numpad\d|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Escape|Enter|Backspace|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Minus|Equal|Backslash|Backquote|Home|End|PageUp|PageDown|Delete|Insert)$/.test(
    code,
  );
}

export function keyName(code: string): string {
  return code
    .replace(/^(Key|Digit)/, '')
    .replace('Arrow', '')
    .replace('Escape', 'Esc')
    .replace('ShiftLeft', 'L Shift')
    .replace('ShiftRight', 'R Shift');
}

function load(): Bindings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    const seen = new Set<string>();
    for (const action of actions) {
      const keys: unknown = saved?.[action];
      if (!Array.isArray(keys) || keys.length !== defaults[action].length) return defaults;
      for (const key of keys) {
        if (typeof key !== 'string' || !supported(key) || seen.has(key)) return defaults;
        seen.add(key);
      }
    }
    return Object.fromEntries(actions.map((action) => [action, saved[action]])) as Bindings;
  } catch {
    return defaults;
  }
}

// Swap occupied keys so every action stays reachable.
export function rebind(keys: Bindings, action: Action, slot: number, code: string): Bindings {
  const old = keys[action][slot];
  if (!old || !supported(code)) return keys;
  const next = { ...keys };
  for (const name of actions) {
    next[name] = keys[name].map((key) => (key === old ? code : key === code ? old : key));
  }
  return next;
}

export const useBindings = create<{
  keys: Bindings;
  save(keys: Bindings): void;
}>((set) => ({
  keys: load(),
  save(keys) {
    set({ keys });
    try {
      localStorage.setItem(storageKey, JSON.stringify(keys));
    } catch {
      // Private browsing may only allow settings for this session.
    }
  },
}));
