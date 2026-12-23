import type { Game } from '../game';
import type { MatchResult } from '../match-source';
import type { Online } from '../online';
import { sponsors } from '../sponsors';
import { isHost, useGame } from '../store';
import { Icon, portraits } from './Art';
import win from './art/win.webp';
import loss from './art/loss.webp';
import draw from './art/draw.webp';

export function PauseOverlay({ game }: { game: Game }) {
  const { lesson, characterId } = useGame((s) => s.hud);
  const ad = sponsors.find((s) => s.character === characterId) ?? sponsors[0];
  return (
    <div className="screen overlay pause-overlay" data-testid="pause">
      <div className="paper pause">
        <img src={portraits.keeper} alt="" />
        <h1>Paused</h1>
        <p>{lesson ? 'Training break' : 'The bouncer’s stopped the clock.'}</p>
        <button className="primary" data-back onClick={() => game.resume()}>
          Resume
          <Icon name="next" />
        </button>
        <button onClick={() => game.quitToMenu()}>Quit to menu</button>
        <aside className="sponsor">
          <b>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={ad.mark} fill="currentColor" fillRule="evenodd" />
            </svg>
            {ad.name}
          </b>
          {ad.line}
        </aside>
      </div>
    </div>
  );
}

function headline(winner: number | null, team: number, spectating: boolean): string {
  if (winner === null) return 'Draw';
  if (spectating) return winner === 0 ? 'Home wins' : 'Away wins';
  return winner === team ? 'You win!' : 'You lose';
}

function verdict({ winner, score, goldenGoal }: MatchResult, team: 0 | 1, spectating: boolean): string {
  if (winner === null) return score[0] === 0 ? 'Both keepers finished the crossword.' : 'All that running for a bloody draw.';
  if (spectating) return 'Someone’s buying a round.';
  if (team === winner) {
    if (goldenGoal) return 'Just in time. Ron had his finger on the light switch.';
    if (score[1 - team] === 0) return 'Clean sheet! First one this pub’s seen in years.';
    return 'You won the keg. The deposit’s on you.';
  }
  if (goldenGoal) return 'That was the last kick. Feel free to stop running.';
  if (score[team] === 0) return 'Their net’s still got the bloody price tag on it.';
  return 'You owe the keeper a bloody pint.';
}

export function ResultScreen({ game, online }: { game: Game; online: Online }) {
  const result = useGame((state) => state.result);
  const { team, spectating } = useGame((state) => state.hud);
  const connection = useGame((state) => state.online);
  if (!result) return null;
  const { lobby } = connection;
  const host = isHost(connection);
  const tied = result.winner === null;
  const won = spectating || team === result.winner;
  return (
    <div className="screen overlay" data-testid="result">
      <div className="paper results">
        <img src={tied ? draw : won ? win : loss} alt="" />
        <h1>{headline(result.winner, team, spectating)}</h1>
        <p className="final-score" data-testid="final-score">
          Home {result.score[0]} : {result.score[1]} Away
        </p>
        {result.goldenGoal && <p>Decided in golden goal time</p>}
        <p>{verdict(result, team, spectating)}</p>
        <div className="row">
          {!lobby ? (
            <>
              <button className="primary" onClick={() => game.rematch()}>
                Rematch
              </button>
              <button data-back onClick={() => game.quitToMenu()}>Menu</button>
            </>
          ) : (
            <>
              {host ? (
                <button className="primary" onClick={() => online.rematch()}>
                  Back to the lobby
                </button>
              ) : (
                <p>Waiting for the host to go back to the lobby.</p>
              )}
              <button onClick={() => void online.leave()}>Leave room</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
