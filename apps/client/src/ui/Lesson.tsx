import { lessons, type Lesson } from '../tutorial';
import { keyName, useBindings } from '../bindings';
import type { Game } from '../game';
import { useGame } from '../store';
import { Icon, portraits } from './Art';

export function Training({ lesson, passed, game }: { lesson: Lesson; passed: boolean; game: Game }) {
  const { keys } = useBindings();
  const move = [keys.up, keys.left, keys.down, keys.right].map((k) => keyName(k[0]!)).join(' ');
  const action = (key: keyof typeof keys) => keyName(keys[key][0]!);
  if (lesson === 'Complete')
    return (
      <div className="screen overlay">
        <div className="paper pause">
          <img src={portraits.ember} alt="" />
          <h1>Ready!</h1>
          <p>Win by scoring more goals. Your team attacks the goal at the top right.</p>
          <p>
            Without the ball, <b>{action('pass')}</b> calls for a pass or tackles. Press <b>{action('shoot')}</b> to slide tackle.
            Dodge the spiky curses!
          </p>
          <button
            className="primary"
            onClick={() => {
              game.stop();
              useGame.getState().setScreen('setup');
            }}
          >
            Play offline
            <Icon name="next" />
          </button>
          <button onClick={() => game.quitToMenu()}>Menu</button>
        </div>
      </div>
    );
  const instructions = {
    Move: [move, 'Move Pepper, the player in the yellow ring.'],
    Sprint: [action('sprint') + ' + ' + move, 'Hold sprint while moving. Watch your stamina.'],
    Pass: [action('pass'), 'Tap to pass to a teammate. Aim with movement in a match.'],
    Shoot: [action('shoot'), 'Hold to charge, then release to shoot. You’re lined up.'],
    'Power-up': [action('power'), 'Blue orbs give you a power-up. Try the shield we gave you.'],
    Signature: [action('signature'), 'Stars charge your special. Fire Pepper’s Hot Sauce with the ball.'],
  } as const;
  const [binding, tip] = instructions[lesson];
  return (
    <section className="lesson" aria-live="polite">
      <h2>
        {lessons.indexOf(lesson) + 1} / {lessons.length - 1} · {lesson}
      </h2>
      {passed ? (
        <strong>
          <Icon name="check" /> Nailed it!
        </strong>
      ) : (
        <>
          <kbd>{binding}</kbd>
          <p>{tip}</p>
        </>
      )}
      <button className="dark" onClick={() => game.quitToMenu()}>
        Exit tutorial
      </button>
    </section>
  );
}
