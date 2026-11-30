import { SLOT_NAMES, type Phase } from '@spf/sim';
import { useGame } from '../store';

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function banner(phase: Phase, countdown: number, down: boolean): string | null {
  if (phase === 'countdown') return countdown > 0 ? String(countdown) : null;
  if (phase === 'goal') return 'GOAL!';
  if (phase === 'ended') return 'FULL TIME';
  return down ? 'Knocked down!' : null;
}

function Bar({ id, value, className }: { id: string; value: number; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="bar">
      <div id={id} className={className} style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Hud() {
  const hud = useGame((state) => state.hud);
  const message = banner(hud.phase, hud.countdown, hud.down);

  return (
    <div className="hud">
      <div className="scoreboard" data-testid="scoreboard">
        <span className="team home">Home</span>
        <span className="score" data-testid="score">
          {hud.score[0]} : {hud.score[1]}
        </span>
        <span className="team away">Away</span>
        <div className="clock" data-testid="clock">
          {hud.goldenGoal ? 'Golden goal ' : ''}
          {formatClock(hud.clockSeconds)}
        </div>
      </div>

      {message && (
        <div className="banner" data-testid="banner">
          {message}
        </div>
      )}

      <div className="bars">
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
        <div className={hud.orb ? 'slot filled' : 'slot'} data-testid="orb-slot">
          <kbd>E</kbd>
          <span>{hud.orb ?? 'No power-up'}</span>
        </div>
        {hud.signature && (
          <div className={hud.signature.ready ? 'slot star ready' : 'slot star'} data-testid="signature-slot">
            <kbd>F</kbd>
            <span>{hud.signature.name}</span>
            <em>{hud.signature.ready ? 'READY' : 'Find a star'}</em>
          </div>
        )}
        {hud.effects.map((effect) => (
          <div key={effect} className="slot effect">
            {effect}
          </div>
        ))}
      </div>

      <div className="help">
        J pass / call &middot; K shoot / tackle &middot; L lob / slide &middot; Space trick / shoulder &middot; E power-up &middot; F signature &middot;
        Shift sprint &middot; Esc pause
      </div>
    </div>
  );
}
