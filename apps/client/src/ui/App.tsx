import type { Game } from '../game';
import { useGame } from '../store';
import { Hud } from './Hud';
import { Menu } from './Menu';
import { PauseOverlay, ResultScreen } from './Overlays';

export function App({ game }: { game: Game }) {
  const screen = useGame((state) => state.screen);

  return (
    <>
      {screen === 'menu' && <Menu game={game} />}
      {(screen === 'playing' || screen === 'paused') && <Hud />}
      {screen === 'paused' && <PauseOverlay game={game} />}
      {screen === 'result' && <ResultScreen game={game} />}
    </>
  );
}
