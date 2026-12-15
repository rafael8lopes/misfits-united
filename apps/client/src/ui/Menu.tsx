import { OUTFIELD_SLOTS } from '@spf/sim';
import { useState } from 'react';
import type { Game } from '../game';
import type { Launch } from '../runtime';
import { useGame } from '../store';
import { ChoiceGroup } from './ChoiceGroup';
import { TeamSelect } from './TeamSelect';
import { Icon } from './Art';
import { Back } from './Home';
import { Regulars } from './Regulars';

export function Menu({ launch }: { launch: Launch }) {
  const settings = useGame((state) => state.settings);
  const setSettings = useGame((state) => state.setSettings);
  const [preview, setPreview] = useState<Game | null>(null);
  if (preview) return <Regulars game={preview} back={() => setPreview(null)} />;
  const count = settings.team.filter(Boolean).length;
  function start() {
    const debugSeconds = Number(new URLSearchParams(window.location.search).get('matchSeconds'));
    const seconds = import.meta.env.DEV && debugSeconds > 0 ? debugSeconds : settings.minutes * 60;
    launch(({ game }) =>
      game.start({ seconds, position: settings.position, team: settings.team, seed: Math.floor(Math.random() * 2 ** 31) }),
    );
  }

  return (
    <main className="screen yard">
      <Back />
      <div className="sheet">
        <h1>Pick your squad</h1>
        <div className="setup-bar">
          <h2>
            Your team ({count}/{OUTFIELD_SLOTS})
          </h2>
          <p>Drop a regular, then pick a replacement.</p>
          <div className="duration">
            <Icon name="clock" /> Match length
            <ChoiceGroup
              label="Match length"
              options={[3, 4, 5] as const}
              value={settings.minutes}
              format={(minutes) => minutes + ' min'}
              onChange={(minutes) => setSettings({ minutes })}
            />
          </div>
        </div>
        <TeamSelect />
        <div className="kickoff">
          <button className="dark" onClick={() => launch(({ game }) => setPreview(game))}>
            <Icon name="friends" />
            Meet the regulars
          </button>
          <p className="hint">The goalkeeper is always a bot. Bots fill the other positions.</p>
          <button className="primary" onClick={start} disabled={count !== OUTFIELD_SLOTS}>
            <Icon name="ball" /> Kick off <Icon name="next" />
          </button>
        </div>
      </div>
    </main>
  );
}
