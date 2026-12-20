import { MATCH_SECONDS, type Settings } from '@spf/protocol';
import { Icon } from './Art';

export function MatchLength({ seconds, onChange }: { seconds: Settings['matchSeconds']; onChange: (settings: Settings) => void }) {
  return (
    <div className="duration">
      <Icon name="clock" /> Match length
      <div className="choices" role="radiogroup" aria-label="Match length">
        {MATCH_SECONDS.map((matchSeconds) => (
          <button
            key={matchSeconds}
            role="radio"
            aria-checked={seconds === matchSeconds}
            className={seconds === matchSeconds ? 'choice selected' : 'choice'}
            onClick={() => onChange({ matchSeconds })}
          >
            {matchSeconds / 60} min
          </button>
        ))}
      </div>
    </div>
  );
}
