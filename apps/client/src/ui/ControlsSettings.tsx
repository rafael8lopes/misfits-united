import { Icon, portraits } from './Art';
import { useGame } from '../store';
import { useRef, useState } from 'react';
import { actions, defaults, keyName, rebind, supported, useBindings, type Action } from '../bindings';
import { useGamepad, xbox } from '../gamepad';
import { padMovement } from './controls';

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

function ControllerGuide() {
  const { available, connected } = useGamepad();
  const pad = connected ?? xbox;
  return (
    <div className="controller-guide">
      <p role="status">
        {!available
          ? 'Controller access is unavailable in this browser.'
          : connected
            ? 'Controller connected'
            : 'Press a button on a standard controller to connect.'}
      </p>
      <div>
        Move <kbd>{padMovement}</kbd>
      </div>
      <div>
        Sprint <kbd>{pad.sprint}</kbd>
      </div>
      {(['pass', 'shoot', 'power', 'signature'] as const).map((action) => (
        <div key={action}>
          {labels[action]}
          <span className={'face-buttons ' + action} aria-hidden="true" />
          <kbd>{pad[action]}</kbd>
        </div>
      ))}
      <div>
        Pause / resume offline <kbd>{pad.pause}</kbd>
      </div>
      <p>
        Hold <kbd>{pad.shoot}</kbd> to charge. Tilt lightly to aim in place or push farther to run. Tap left or right on the D-pad for small turns.
      </p>
      <p>
        In menus, use <kbd>{pad.pass}</kbd> to select and <kbd>{pad.shoot}</kbd> to go back.
      </p>
    </div>
  );
}

export function ControlsSettings() {
  const reducedShake = useGame((state) => state.reducedShake);
  const setReducedShake = useGame((state) => state.setReducedShake);
  const dialog = useRef<HTMLDialogElement>(null);
  const { keys, save } = useBindings();
  const [target, select] = useState<{ action: Action; slot: number } | null>(null);
  const [error, warn] = useState(false);
  const active = useGamepad((state) => state.active);
  const [controller, showController] = useState(false);
  return (
    <>
      <button
        className="dark"
        onClick={() => {
          showController(useGamepad.getState().active);
          dialog.current?.showModal();
        }}
      >
        <Icon name={active ? 'controller' : 'keys'} />
        Controls
      </button>{' '}
      <dialog
        ref={dialog}
        aria-label="Controls"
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
        <div className="control-tabs">
          <button aria-pressed={!controller} onClick={() => showController(false)}>
            <Icon name="keys" /> Keyboard
          </button>
          <button
            aria-pressed={controller}
            onClick={() => {
              select(null);
              showController(true);
            }}
          >
            <Icon name="controller" /> Controller
          </button>
        </div>
        {controller ? (
          <ControllerGuide />
        ) : (
          <>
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
            <p>
              Hold <kbd>{keyName(keys.shoot[0]!)}</kbd> to charge. Tap <kbd>{keyName(keys.left[0]!)}</kbd> or <kbd>{keyName(keys.right[0]!)}</kbd> for small turns.
              Release Shoot to fire along the arrow.
            </p>
            <button
              onClick={() => {
                select(null);
                save(defaults);
              }}
            >
              Reset keys
            </button>
          </>
        )}
        <button className="primary" data-back onClick={() => dialog.current?.close()}>
          Done
        </button>
      </dialog>
    </>
  );
}
