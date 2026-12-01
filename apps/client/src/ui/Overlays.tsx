import type { Game } from '../game';
import type { Online } from '../online';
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

function headline(winner: number | null, team: number, spectating: boolean): string {
  if (winner === null) return 'Draw';
  if (spectating) return winner === 0 ? 'Home wins' : 'Away wins';
  return winner === team ? 'You win!' : 'You lose';
}

export function ResultScreen({ game, online }: { game: Game; online: Online }) {
  const result = useGame((state) => state.result);
  const { team, spectating } = useGame((state) => state.hud);
  const lobby = useGame((state) => state.online.lobby);
  const clientId = useGame((state) => state.online.clientId);
  if (!result) return null;

  const host = lobby?.members.some((member) => member.host && member.clientId === clientId) ?? false;
  return (
    <div className="screen overlay" data-testid="result">
      <h1>{headline(result.winner, team, spectating)}</h1>
      <p className="final-score" data-testid="final-score">
        Home {result.score[0]} : {result.score[1]} Away
      </p>
      {result.goldenGoal && <p className="hint">Decided in golden goal time</p>}
      {lobby === null ? (
        <>
          <button className="primary" onClick={() => game.rematch()}>
            Rematch
          </button>
          <button onClick={() => game.quitToMenu()}>Menu</button>
        </>
      ) : (
        <>
          {host ? (
            <button className="primary" onClick={() => online.rematch()}>
              Back to the lobby
            </button>
          ) : (
            <p className="hint">Waiting for the host to go back to the lobby.</p>
          )}
          <button onClick={() => void online.leave()}>Leave room</button>
        </>
      )}
    </div>
  );
}
