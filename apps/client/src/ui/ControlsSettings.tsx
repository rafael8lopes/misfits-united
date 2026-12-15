import { Icon, portraits } from './Art';
import { useGame } from '../store';
import { useRef, useState } from 'react';
import { actions, defaults, keyName, rebind, supported, useBindings, type Action } from '../bindings';

const labels: Record<Action, string> = {
  up: 'Move up',
  down: 'Move down',
  left: 'Move left',
  right: 'Move right',
  sprint: 'Sprint',
  pass: 'Pass / call / tackle',
  shoot: 'Shoot / slide tackle',
  power: 'Power-up',
  signature: 'Signature',
  pause: 'Pause',
};

export function ControlsSettings() {
  const reducedShake = useGame((state) => state.reducedShake);
  const setReducedShake = useGame((state) => state.setReducedShake);
  const dialog = useRef<HTMLDialogElement>(null);
  const { keys, save } = useBindings();
  const [target, select] = useState<{ action: Action; slot: number } | null>(null);
  const [error, warn] = useState(false);
  return (
    <>
      <button className="dark" onClick={() => dialog.current?.showModal()}>
        <Icon name="keys" />
        Controls
      </button>{' '}
      <dialog
        ref={dialog}
        aria-label="Keyboard controls"
        onClose={() => select(null)}
        onKeyDown={(event) => {
          if (!target || event.code === 'Tab') return;
          event.preventDefault();
          if (event.repeat) return;
          if (!supported(event.code) || event.ctrlKey || event.altKey || event.metaKey) {
            warn(true);
            return;
          }
          save(rebind(keys, target.action, target.slot, event.code));
          select(null);
        }}
      >
        <h2>
          Controls
          <img src={portraits.tundra} alt="" />
        </h2>
        <label>
          <input type="checkbox" checked={reducedShake} onChange={(event) => setReducedShake(event.target.checked)} />
          Reduce camera shake
        </label>
        <p>Turns off impact shake and sudden zooms.</p>
        <h3>Keyboard</h3>
        <p role="status">
          {target
            ? error
              ? 'Unsupported key. Try a letter, number or arrow.'
              : 'Press a key for ' + labels[target.action] + '. Click again to cancel.'
            : 'Select a key to change it. Keys already in use swap places.'}
        </p>
        {actions.map((action) => (
          <div className="binding" key={action}>
            <span>{labels[action]}</span>
            {keys[action].map((code, slot) => {
              const active = target?.action === action && target.slot === slot;
              return (
                <button
                  key={slot}
                  aria-label={labels[action] + ' ' + keyName(code)}
                  aria-pressed={active}
                  onClick={() => {
                    warn(false);
                    select(active ? null : { action, slot });
                  }}
                >
                  {active ? '…' : keyName(code)}
                </button>
              );
            })}
          </div>
        ))}
        <button
          onClick={() => {
            select(null);
            save(defaults);
          }}
        >
          Reset keys
        </button>{' '}
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </dialog>
    </>
  );
}
