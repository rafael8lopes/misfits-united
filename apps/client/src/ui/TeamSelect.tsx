import { CHARACTERS, ATTRIBUTE_MAX, findSignature, findCharacter, type Attributes } from '@spf/content';
import { SLOT_NAMES } from '@spf/sim';
import { useGame, type PositionChoice } from '../store';
import { Icon, portraits } from './Art';

const ATTRIBUTES: readonly [keyof Attributes, string][] = [
  ['speed', 'Speed'],
  ['strength', 'Strength'],
  ['stamina', 'Stamina'],
  ['powerShot', 'Shot'],
  ['health', 'Health'],
];
const positions: readonly PositionChoice[] = [1, 2, 3, 4, 'random'];

export function TeamSelect() {
  const { team, position } = useGame((state) => state.settings);
  const setSettings = useGame((state) => state.setSettings);
  const vacancy = team.indexOf('');
  // Leave the slot vacant so replacing a defender never moves the striker.
  function toggle(id: string) {
    const slot = team.indexOf(id);
    const next = [...team];
    if (slot !== -1) next[slot] = '';
    else if (vacancy !== -1) next[vacancy] = id;
    setSettings({ team: next });
  }
  return (
    <>
      <div className="cards">
        {CHARACTERS.map((c) => {
          const index = team.indexOf(c.id);
          const picked = index !== -1;
          const signature = findSignature(c.signature);
          const mine = picked && position === index + 1;
          return (
            <button
              key={c.id}
              role="checkbox"
              aria-checked={picked}
              data-character={c.id}
              data-testid={'character-' + c.id}
              className={'card' + (mine ? ' mine' : '')}
              disabled={!picked && vacancy === -1}
              onClick={() => toggle(c.id)}
            >
              <span className="portrait">
                <img src={portraits[c.id]} alt="" />
                <span className="stamp">{picked ? <Icon name="check" /> : '+'}</span>
                <span className="card-name">{c.name}</span>
              </span>
              <span className="card-slot">
                {mine ? 'You · ' : ''}
                {picked ? SLOT_NAMES[index + 1] : vacancy === -1 ? 'Benched' : 'Add to team'}
              </span>
              <span className="stats">
                {ATTRIBUTES.map(([key, label]) => (
                  <span className="stat" key={key}>
                    {label}
                    <span className="meter">
                      <span style={{ width: (c.attributes[key] / ATTRIBUTE_MAX) * 100 + '%' }} />
                    </span>
                    <b>{c.attributes[key]}</b>
                  </span>
                ))}
              </span>
              <span className="card-power">
                <strong>
                  <Icon name="bolt" />
                  {signature?.name}
                </strong>
                {signature?.description}
              </span>
            </button>
          );
        })}
      </div>
      <div className="formation">
        <h2>Your position</h2>
        <div role="radiogroup" className="positions" aria-label="Position">
          {positions.map((slot) => {
            const name = slot === 'random' ? 'Random' : SLOT_NAMES[slot];
            const active = position === slot;
            return (
              <button key={slot} role="radio" aria-label={name} aria-checked={active} onClick={() => setSettings({ position: slot })}>
                <span>{name}</span>
                {slot === 'random' ? 'Surprise me' : (findCharacter(team[slot - 1] ?? '')?.name ?? 'Vacant')}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
