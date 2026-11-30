import { SLOT_NAMES } from '@spf/sim';
import type { Game } from '../game';
import { useGame, type PositionChoice } from '../store';
import { TeamSelect } from './TeamSelect';

const MINUTES = [3, 4, 5] as const;
const POSITIONS: readonly PositionChoice[] = ['random', 1, 2, 3, 4];

function positionLabel(position: PositionChoice): string {
  return position === 'random' ? 'Random' : (SLOT_NAMES[position] ?? 'Unknown');
}

export function Menu({ game }: { game: Game }) {
  const settings = useGame((state) => state.settings);
  const setSettings = useGame((state) => state.setSettings);

  const start = (): void => {
    const debugSeconds = Number(new URLSearchParams(window.location.search).get('matchSeconds'));
    const seconds = import.meta.env.DEV && debugSeconds > 0 ? debugSeconds : settings.minutes * 60;
    game.start({ seconds, position: settings.position, team: settings.team, seed: Math.floor(Math.random() * 2 ** 31) });
  };

  return (
    <div className="screen menu">
      <h1>Super Power Football</h1>
      <p className="tagline">5v5 arcade football. You and three bots against five bots.</p>

      <section>
        <h2>Match length</h2>
        <div className="choices" role="radiogroup" aria-label="Match length">
          {MINUTES.map((minutes) => (
            <button
              key={minutes}
              role="radio"
              aria-checked={settings.minutes === minutes}
              className={settings.minutes === minutes ? 'choice selected' : 'choice'}
              onClick={() => setSettings({ minutes })}
            >
              {minutes} min
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>Your position</h2>
        <div className="choices" role="radiogroup" aria-label="Position">
          {POSITIONS.map((position) => (
            <button
              key={position}
              role="radio"
              aria-checked={settings.position === position}
              className={settings.position === position ? 'choice selected' : 'choice'}
              onClick={() => setSettings({ position })}
            >
              {positionLabel(position)}
            </button>
          ))}
        </div>
        <p className="hint">The goalkeeper is always a bot. Bots play the other positions.</p>
      </section>

      <TeamSelect />

      <button className="primary" onClick={start} disabled={settings.team.length !== 4}>
        Kick off
      </button>

      <p className="hint controls">
        WASD / arrows move &middot; Shift sprint &middot; J pass or call for pass &middot; K shoot (hold) or tackle &middot; L lob or slide &middot; Space trick
        or shoulder &middot; E power-up &middot; F signature power &middot; Esc pause
      </p>
    </div>
  );
}
