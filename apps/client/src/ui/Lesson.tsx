import { lessons, type Lesson } from '../tutorial';
import { useControls } from './controls';
import type { Game } from '../game';
import { useGame } from '../store';
import { Icon, PickupIcon, portraits } from './Art';
import { PICKUP_ART } from '../pickup-art';

export function Training({ lesson, passed, game }: { lesson: Lesson; passed: boolean; game: Game }) {
  const { drillMove: move, sprint, pass, shoot, signature, power } = useControls();
  if (lesson === 'Complete')
    return (
      <div className="screen overlay">
        <div className="paper pause training-complete">
          <img src={portraits.ember} alt="" />
          <h1>Ready!</h1>
          <p>Win by scoring more goals. Your team attacks the goal at the top right.</p>
          <p>
            Without the ball, <b>{pass}</b> calls for a pass or tackles. Press <b>{shoot}</b> to slide tackle.
          </p>
          <div className="pickup-guide">
            <div className="pint">
              <PickupIcon kind="star" />
              <b>{PICKUP_ART.star.name}</b>
              <small>
                <kbd>{signature}</kbd> Signature
              </small>
            </div>
            <div className="chip">
              <PickupIcon kind="orb" />
              <b>{PICKUP_ART.orb.name}</b>
              <small>
                <kbd>{power}</kbd> Random power‑up
              </small>
            </div>
            <div className="curse">
              <PickupIcon kind="curse" />
              <b>{PICKUP_ART.curse.name}</b>
              <small>Dodge it or get cursed!</small>
            </div>
          </div>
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
          <button data-back onClick={() => game.quitToMenu()}>Menu</button>
        </div>
      </div>
    );
  const instructions = {
    Move: [move, 'Move Pepper, the player in the yellow ring.'],
    Sprint: [sprint + ' + ' + move, 'Hold sprint while moving. Watch your stamina.'],
    Pass: [pass, 'Tap to pass to a teammate. Aim with movement in a match.'],
    Shoot: [shoot, 'Hold to charge, then release to shoot. You’re lined up.'],
    'Power-up': [power, 'A Lucky Chip gives you a random power-up. Try your Shield.'],
    Signature: [signature, 'A Golden Pint charges your signature. Fire Pepper’s Hot Sauce with the ball.'],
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
          {lesson === 'Power-up' && <PickupIcon kind="orb" />}
          {lesson === 'Signature' && <PickupIcon kind="star" />}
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
