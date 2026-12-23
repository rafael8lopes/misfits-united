import type { Launch } from '../runtime';
import { useGame } from '../store';
import { useGamepad } from '../gamepad';
import { Icon } from './Art';
import crest from './art/misfits-united.webp';

export function Home({ launch }: { launch: Launch }) {
  const notice = useGame((s) => s.notice);
  const pad = useGamepad((state) => state.active ? state.connected : null);
  function open(screen: 'online' | 'setup') {
    const store = useGame.getState();
    store.setNotice(null);
    store.setOnline({ error: null });
    store.setScreen(screen);
  }
  return (
    <main className="screen home-screen">
      <div className="pub-scene" aria-hidden="true" />
      <div className="home-content">
        <h1>
          <img src={crest} alt="Misfits United" fetchPriority="high" />
        </h1>
        <p className="league">
          <Icon name="bolt" /> 5v5 Pub Football <Icon name="bolt" />
        </p>
        <nav aria-label="Main menu">
          <button className="primary" onClick={() => open('setup')}>
            <Icon name="ball" />
            Play offline
            <Icon name="next" />
          </button>
          <button onClick={() => open('online')}>
            <Icon name="friends" />
            Play with friends
            <Icon name="next" />
          </button>
          <button className="dark" onClick={() => launch(({ game }) => game.tutorial())}>
            <Icon name="book" />
            How to play
            <Icon name="next" />
          </button>
        </nav>
        {pad && (
          <p className="menu-guide">
            <Icon name="controller" />
            <kbd>{pad.pass}</kbd> Select
            <kbd>{pad.shoot}</kbd> Back
          </p>
        )}
        {notice && (
          <p className="error" role="alert">
            {notice}
          </p>
        )}
      </div>
    </main>
  );
}

export function Back({ disabled = false }: { disabled?: boolean }) {
  return (
    <button className="back dark" data-back disabled={disabled} onClick={() => useGame.getState().setScreen('menu')}>
      <Icon name="back" />
      Back
    </button>
  );
}
