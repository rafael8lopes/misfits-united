import { useRef, useState } from 'react';
import { audio, defaults, type Settings } from '../audio/mixer';

export function AudioSettings() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings, set] = useState(audio.settings);
  function update(value: Settings) {
    set(value);
    audio.configure(value);
  }
  return (
    <div className="audio-control">
      <button onClick={() => dialog.current?.showModal()}>Sound{settings.muted ? ' · Off' : ''}</button>
      <dialog ref={dialog} aria-label="Sound settings">
        <h2>Sound</h2>
        <label>
          <input type="checkbox" checked={settings.muted} onChange={(e) => update({ ...settings, muted: e.target.checked })} /> Mute all
        </label>
        {Object.keys(defaults).map((k) => {
          const key = k as keyof Settings;
          if (key === 'muted') return null;
          return (
            <label key={key}>
              {key}
              <input
                aria-label={key}
                type="range"
                min="0"
                max="100"
                value={settings[key]}
                onChange={(e) => update({ ...settings, [key]: Number(e.target.value) })}
                onPointerUp={() => {
                  if (key === 'Players' || key === 'Announcer') audio.say('Game on!', 3, key === 'Players' ? 'volt' : '');
                  else
                    audio.play(
                      key === 'Crowd' ? 'cheer' : key === 'Powers' ? 'orb' : key === 'Stadium' ? 'air' : 'kick',
                      key === 'Master' ? 'Gameplay' : key,
                    );
                }}
              />
              <span>{settings[key]}%</span>
            </label>
          );
        })}
        <p>Voices use English speech installed on this device. Set a volume to zero to turn it off.</p>
        <button onClick={() => update({ ...defaults })}>Reset</button>{' '}
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </dialog>
    </div>
  );
}
