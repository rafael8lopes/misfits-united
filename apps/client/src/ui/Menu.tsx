import { OUTFIELD_SLOTS, SLOT_NAMES } from '@spf/sim';
import type { Game } from '../game';
import { useGame, type PositionChoice } from '../store';
import { ChoiceGroup } from './ChoiceGroup';
import { useBindings } from '../bindings';
import { controlsText } from './controls';
import { TeamSelect } from './TeamSelect';

const MINUTES = [3, 4, 5] as const;
const POSITIONS: readonly PositionChoice[] = ['random', 1, 2, 3, 4];

function positionLabel(position: PositionChoice): string {
  return position === 'random' ? 'Random' : (SLOT_NAMES[position] ?? 'Unknown');
}

export function Menu({ game }: { game: Game }) {
  const { keys } = useBindings();
  const settings = useGame((state) => state.settings);
  const setSettings = useGame((state) => state.setSettings);
  const setScreen = useGame((state) => state.setScreen);
  const notice = useGame((state) => state.notice);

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
        <ChoiceGroup
          label="Match length"
          options={MINUTES}
          value={settings.minutes}
          format={(minutes) => `${minutes} min`}
          onChange={(minutes) => setSettings({ minutes })}
        />
      </section>

      <section>
        <h2>Your position</h2>
        <ChoiceGroup
          label="Position"
          options={POSITIONS}
          value={settings.position}
          format={positionLabel}
          onChange={(position) => setSettings({ position })}
        />
        <p className="hint">The goalkeeper is always a bot. Bots play the other positions.</p>
      </section>

      <TeamSelect />

      <button className="primary" onClick={start} disabled={settings.team.length !== OUTFIELD_SLOTS}>
        Kick off
      </button>
      <button
        onClick={() => {
          useGame.getState().setNotice(null);
          setScreen('online');
        }}
      >
        Play with friends
      </button>
      {notice && (
        <p className="error" role="alert">
          {notice}
        </p>
      )}

      <p className="hint controls">{controlsText(keys)}</p>
    </div>
  );
}
