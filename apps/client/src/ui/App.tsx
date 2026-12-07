import { ControlsSettings } from './ControlsSettings';
import { AudioSettings } from './AudioSettings';
import type { Game } from '../game';
import type { Online } from '../online';
import { useGame } from '../store';
import { Hud } from './Hud';
import { Lobby } from './Lobby';
import { Menu } from './Menu';
import { OnlineMenu } from './OnlineMenu';
import { PauseOverlay, ResultScreen } from './Overlays';

export function App({ game, online }: { game: Game; online: Online }) {
  const screen = useGame((state) => state.screen);

  return (
    <>
      {screen === 'menu' && <Menu game={game} />}
      {screen === 'online' && <OnlineMenu online={online} />}
      {screen === 'lobby' && <Lobby online={online} />}
      {(screen === 'playing' || screen === 'paused') && <Hud />}
      {screen === 'paused' && <PauseOverlay game={game} />}
      {screen === 'result' && <ResultScreen game={game} online={online} />}
      {(screen === 'menu' || screen === 'paused' || screen === 'online' || screen === 'lobby') && (
        <div className="audio-control">
          <ControlsSettings />
          <AudioSettings />
        </div>
      )}
    </>
  );
}
