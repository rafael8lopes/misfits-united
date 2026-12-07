import { useGame } from '../store';
import { audio } from './mixer';

export function installAudio() {
  for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => audio.unlock(), true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.stop();
  });
  window.addEventListener('pagehide', () => audio.stop());
  document.addEventListener('pointerover', (e) => {
    const button = e.target instanceof Element && e.target.closest('button');
    if (button && !button.disabled && !(e.relatedTarget instanceof Node && button.contains(e.relatedTarget))) audio.play('hover', 'Interface');
  });
  document.addEventListener(
    'click',
    (e) => {
      const button = e.target instanceof Element && e.target.closest('button');
      if (!button) return;
      const picked = button.getAttribute('aria-checked') === 'true';
      const character = button.dataset.testid?.split('character-')[1];
      if (character && !picked) audio.say("Let's do this!|I'm ready!|Game on!", 2, character);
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
