import { useGame } from '../store';
import { audio } from './mixer';

function score() {
  const { screen, hud } = useGame.getState();
  if (document.hidden || screen === 'paused') return;
  if (screen === 'result') audio.music('result');
  else if (screen !== 'playing') audio.music('menu');
  else if (hud.phase === 'goal') audio.music('goal');
  else if (hud.goldenGoal || (hud.clockSeconds <= 30 && Math.abs(hud.score[0] - hud.score[1]) <= 1)) audio.music('pressure');
  else audio.music('match');
}

export function installAudio() {
  audio.prepare();
  score();
  for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => audio.unlock(), true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.stop();
    else score();
  });
  window.addEventListener('pageshow', score);
  window.addEventListener('pagehide', () => audio.stop());
  document.addEventListener('pointerover', (e) => {
    const button = e.target instanceof Element && e.target.closest('button');
    if (button && !button.disabled && !(e.relatedTarget instanceof Node && button.contains(e.relatedTarget)))
      audio.play('hover', 'Interface');
  });
  document.addEventListener(
    'click',
    (e) => {
      const button = e.target instanceof Element && e.target.closest('button');
      if (!button) return;
      const picked = button.getAttribute('aria-checked') === 'true';
      const character = button.dataset.testid?.split('character-')[1];
      if (character && !picked) audio.say('select', 2, character);
      audio.play(picked || /back|cancel|quit|leave/i.test(button.textContent ?? '') ? 'back' : character ? 'ready' : 'click', 'Interface');
    },
    true,
  );
  useGame.subscribe((s, p) => {
    const a = s.online,
      b = p.online;
    if (s.screen !== p.screen) {
      if (s.screen === 'paused' || s.screen === 'menu') audio.stop();
      if (s.screen !== 'playing' || p.screen === 'paused') audio.play(s.screen === 'paused' ? 'back' : 'ready', 'Interface', 0.6);
    }
    if (s.screen !== p.screen || s.hud !== p.hud) score();
    if ((a.error && a.error !== b.error) || (s.notice && s.notice !== p.notice)) audio.play('error', 'Interface');
    if (a.reconnecting !== b.reconnecting) audio.play(a.reconnecting ? 'error' : 'ready', 'Interface');
    const next = a.lobby?.members,
      prev = b.lobby?.members;
    if (!next || next === prev) return;
    if (!prev || next.length !== prev.length) audio.play(!prev || next.length > prev.length ? 'ready' : 'back', 'Interface');
    else if (next.some((m) => m.ready !== prev.find((n) => n.clientId === m.clientId)?.ready))
      audio.play(next.every((m) => m.ready) ? 'star' : 'tick', 'Interface');
  });
}
