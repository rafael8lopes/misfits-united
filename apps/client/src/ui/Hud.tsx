import { findPowerUp } from '@spf/content';
import { clamp, SLOT_NAMES, type Phase } from '@spf/sim';
import { PickupIcon, portraits } from './Art';
import { PICKUP_ART } from '../pickup-art';
import { Training } from './Lesson';
import type { Game } from '../game';
import { useGame } from '../store';
import { controlHints, useControls } from './controls';

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function banner(phase: Phase, countdown: number, down: boolean, frozen: boolean): string | null {
  if (phase === 'countdown') return countdown > 0 ? String(countdown) : null;
  if (phase === 'goal') return 'GOAL!';
  if (phase === 'ended') return 'FULL TIME';
  if (down) return 'Knocked down!';
  return frozen ? 'Missed slide! Frozen' : null;
}

const percent = (value: number) => `${Math.round(clamp(value, 0, 1) * 100)}%`;

function Bar({ id, value, className }: { id: string; value: number; className?: string }) {
  return (
    <div className="bar">
      <div id={id} className={className} style={{ width: percent(value) }} />
    </div>
  );
}

interface PowerSlotProps {
  kind: 'star' | 'orb';
  binding: string;
  name: string;
  ready: boolean;
}

function PowerSlot({ kind, binding, name, ready }: PowerSlotProps) {
  const signature = kind === 'star';
  return (
    <div
      className={`slot pickup ${signature ? 'pint' : 'chip'}${ready ? ' ready' : ''}`}
      data-testid={signature ? 'signature-slot' : 'orb-slot'}
    >
      <PickupIcon kind={kind} />
      <span>{name}</span>
      <small>
        <kbd>{binding}</kbd> {ready ? 'READY' : `Find a ${PICKUP_ART[kind].name}`}
      </small>
    </div>
  );
}

export function Hud({ game }: { game: Game }) {
  const controls = useControls();
  const hud = useGame((state) => state.hud);
  const pickupMessages = useGame((state) => state.pickupMessages);
  const pickupMessage = pickupMessages?.map(({ text, action }) => (action ? `${text} Press ${controls[action]}` : text)).join('  /  ');
  const online = useGame((state) => state.online.lobby !== null);
  const reconnecting = useGame((state) => state.online.reconnecting);
  const { impact } = hud;
  const portrait = portraits[hud.characterId];
  const message = reconnecting ? 'Connection lost. Reconnecting…' : banner(hud.phase, hud.countdown, hud.down, hud.frozen);

  return (
    <div className={hud.goal ? 'hud celebrating' : 'hud'}>
      {!hud.goal && !hud.spectating && hud.curse?.effect === 'fog' && <div className="fog" data-testid="fog" aria-hidden="true" />}
      {impact && !hud.goal && !message && (
        <div key={impact.tick} className="impact">
          {impact.word}
        </div>
      )}
      {hud.lesson ? (
        <Training game={game} lesson={hud.lesson} passed={!!hud.passed} />
      ) : (
        <div className="scoreboard" data-testid="scoreboard">
          <span className="team home">Home{online && !hud.spectating && hud.team === 0 ? ' (you)' : ''}</span>
          <span className="score" data-testid="score">
            {hud.score[0]} : {hud.score[1]}
          </span>
          <span className="team away">Away{online && !hud.spectating && hud.team === 1 ? ' (you)' : ''}</span>
          <div className="clock" data-testid="clock">
            {hud.goldenGoal ? 'Golden goal ' : ''}
            {formatClock(hud.clockSeconds)}
          </div>
          {!hud.spectating && (
            <div className="pickup-message" role="status" data-testid="pickup-message">
              {pickupMessage && <span>{pickupMessage}</span>}
            </div>
          )}
        </div>
      )}

      {!hud.lesson &&
        (hud.goal && !reconnecting ? (
          <div className={hud.goal.team === 0 ? 'goal home' : 'goal away'}>
            <strong data-testid="banner">{message}</strong>
            <span>{hud.goal.caption}</span>
          </div>
        ) : (
          message && (
            <div className="banner" data-testid="banner">
              {message}
            </div>
          )
        ))}

      {!hud.spectating && !hud.goal && hud.lesson !== 'Complete' && (
        <div className="hud-footer">
          <div className="bars">
            {portrait && <img className="hud-face" src={portrait} alt="" />}
            <div className="role">
              {hud.characterName} &middot; {SLOT_NAMES[hud.slot] ?? ''}
            </div>
            <label>Health</label>
            <Bar id="hud-health" value={hud.health} className="health" />
            <label>Stamina</label>
            <Bar id="hud-stamina" value={hud.stamina} className={hud.sprintLocked ? 'stamina locked' : 'stamina'} />
            <label>Shot power</label>
            <Bar id="hud-charge" value={hud.charge} className="charge" />
          </div>

          <div className="powers">
            {hud.signature && (
              <PowerSlot kind="star" binding={controls.signature} name={hud.signature.name} ready={hud.signature.ready} />
            )}
            <PowerSlot kind="orb" binding={controls.power} name={hud.orb ?? 'No power-up'} ready={!!hud.orb} />
            {hud.curse && (
              <div className="slot pickup curse" data-testid="curse-slot" data-curse={hud.curse.effect}>
                <PickupIcon kind="curse" />
                <span>{PICKUP_ART.curse.name}</span>
                <small>Cursed: {hud.curse.name}</small>
                <div className="curse-timer">
                  <div style={{ width: percent(hud.curse.left) }} />
                </div>
              </div>
            )}
            {hud.effects.map((effect) => (
              <div key={effect} className="slot effect">
                {findPowerUp(effect)?.name ?? effect}
              </div>
            ))}
          </div>
          {!hud.lesson && (
            <div className="help">
              {controlHints(controls, online).map(([binding, action]) => (
                <span key={action}>
                  <kbd>{binding}</kbd> {action}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
