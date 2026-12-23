import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ControlsSettings } from './ControlsSettings';
import { AudioSettings } from './AudioSettings';
import type { Launch, Runtime } from '../runtime';
import { useGame } from '../store';
import { Home } from './Home';
import { Hud } from './Hud';
import { Lobby } from './Lobby';
import { Menu } from './Menu';
import { OnlineMenu } from './OnlineMenu';
import { PauseOverlay, ResultScreen } from './Overlays';

function WaitingForPitch({ failed, cancel }: { failed: boolean; cancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={dialog} className="pitch-loading" aria-labelledby="pitch-status" onCancel={cancel}>
      <h2 id="pitch-status">{failed ? 'Floodlights out' : 'Getting the pitch ready'}</h2>
      <p role="status">
        {failed ? 'Check your connection and make sure WebGL 2 is enabled.' : 'The crew’s wiring up the floodlights…'}
      </p>
      {failed && (
        <button className="primary" onClick={() => location.reload()}>
          Reload
        </button>
      )}
      <button data-back onClick={cancel}>Back</button>
    </dialog>
  );
}

export function App({ runtime, failed }: { runtime: Runtime | null; failed: boolean }) {
  const screen = useGame((state) => state.screen);
  const [pending, setPending] = useState<((ready: Runtime) => void) | null>(null);
  const launch: Launch = (run) => {
    if (runtime) run(runtime);
    else setPending(() => run);
  };
  useEffect(() => {
    if (pending && runtime) {
      setPending(null);
      pending(runtime);
    }
  }, [pending, runtime]);

  return (
    <>
      {screen === 'menu' && <Home launch={launch} />}
      {screen === 'setup' && <Menu launch={launch} />}
      {screen === 'online' && <OnlineMenu launch={launch} />}
      {runtime && screen === 'lobby' && <Lobby online={runtime.online} />}
      {runtime && screen === 'playing' && <Hud game={runtime.game} />}
      {runtime && screen === 'paused' && <PauseOverlay game={runtime.game} />}
      {runtime && screen === 'result' && <ResultScreen game={runtime.game} online={runtime.online} />}
      {pending && !runtime && <WaitingForPitch failed={failed} cancel={() => setPending(null)} />}
      {(screen === 'menu' || screen === 'setup' || screen === 'paused' || screen === 'online' || screen === 'lobby') && (
        <div className="audio-control">
          <ControlsSettings />
          <AudioSettings />
        </div>
      )}
    </>
  );
}
