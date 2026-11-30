import type { Game } from '../game';
import { useGame } from '../store';

export function PauseOverlay({ game }: { game: Game }) {
  return (
    <div className="screen overlay" data-testid="pause">
      <h1>Paused</h1>
      <button className="primary" onClick={() => game.resume()}>
        Resume
      </button>
      <button onClick={() => game.quitToMenu()}>Quit to menu</button>
    </div>
  );
}

export function ResultScreen({ game }: { game: Game }) {
  const result = useGame((state) => state.result);
  if (!result) return null;

  const headline = result.winner === null ? 'Draw' : result.winner === 0 ? 'You win!' : 'You lose';
  return (
    <div className="screen overlay" data-testid="result">
      <h1>{headline}</h1>
      <p className="final-score" data-testid="final-score">
        Home {result.score[0]} : {result.score[1]} Away
      </p>
      {result.goldenGoal && <p className="hint">Decided in golden goal time</p>}
      <button className="primary" onClick={() => game.rematch()}>
        Rematch
      </button>
      <button onClick={() => game.quitToMenu()}>Menu</button>
    </div>
  );
}
