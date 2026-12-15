import { Icon, portraits } from './Art';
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
    <>
      <button className="dark" onClick={() => dialog.current?.showModal()}>
        <Icon name={settings.muted ? 'mute' : 'sound'} />
        Sound{settings.muted ? ' · Off' : ''}
      </button>
      <dialog ref={dialog} aria-label="Sound settings" onClose={() => audio.endPreview()}>
        <h2>
          Sound
          <img src={portraits.volt} alt="" />
        </h2>
        <label>
          <input type="checkbox" checked={settings.muted} onChange={(e) => update({ ...settings, muted: e.target.checked })} /> Mute
          all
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
                onPointerUp={() => audio.previewChannel(key)}
                onKeyUp={(e) => {
                  if (e.key.startsWith('Arrow')) audio.previewChannel(key);
                }}
              />
              <span>{settings[key]}%</span>
            </label>
          );
        })}
        <p>Voices are in English. Slide any channel to zero to mute it.</p>
        <button onClick={() => update({ ...defaults })}>Reset</button>{' '}
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </dialog>
    </>
  );
}
