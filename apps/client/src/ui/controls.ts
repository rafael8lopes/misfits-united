/** Key bindings shown on the menu and the in-match help line. Keep in step with `input.ts`. */
export const CONTROLS = [
  'WASD / arrows move',
  'Shift sprint',
  'J pass / call for pass',
  'K shoot (hold) / tackle',
  'L lob / slide',
  'Space trick / shoulder',
  'E power-up',
  'F signature power',
  'Esc pause',
] as const;

export const CONTROLS_TEXT = CONTROLS.join(' · ');
