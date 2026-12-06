import { CHARACTERS, ATTRIBUTE_MAX, findSignature, type Attributes, type CharacterDef } from '@spf/content';
import { OUTFIELD_SLOTS as TEAM_SIZE, SLOT_NAMES } from '@spf/sim';
import { useGame } from '../store';

const portraits = import.meta.glob<string>('./portraits/*.jpg', { eager: true, import: 'default' });

const ATTRIBUTE_LABELS: readonly (readonly [keyof Attributes, string])[] = [
  ['strength', 'Strength'],
  ['speed', 'Speed'],
  ['stamina', 'Stamina'],
  ['powerShot', 'Power shot'],
  ['health', 'Health'],
];

function Card({ character, slot, full, onToggle }: { character: CharacterDef; slot: number | undefined; full: boolean; onToggle: () => void }) {
  const picked = slot !== undefined;
  const signature = findSignature(character.signature);
  const portrait = portraits[`./portraits/${character.id}.jpg`];

  return (
    <button
      role="checkbox"
      aria-checked={picked}
      data-testid={`character-${character.id}`}
      disabled={!picked && full}
      className={picked ? 'card selected' : 'card'}
      style={{ borderColor: character.color }}
      onClick={onToggle}
    >
      <span className="card-identity">
        {portrait && <img className="card-portrait" src={portrait} width="60" height="60" alt="" />}
        <span>
          <span className="card-name" style={{ color: character.color }}>{character.name}</span>
          <span className="card-archetype">{character.archetype}</span>
        </span>
      </span>
      {picked && <span className="card-slot">{SLOT_NAMES[slot + 1]}</span>}

      <span className="card-stats">
        {ATTRIBUTE_LABELS.map(([key, label]) => (
          <span key={key} className="stat">
            <span className="stat-label">{label}</span>
            <span className="stat-bar">
              <span style={{ width: `${(character.attributes[key] / ATTRIBUTE_MAX) * 100}%`, background: character.color }} />
            </span>
          </span>
        ))}
      </span>

      <span className="card-power">
        <strong>{signature?.name}</strong>
        <span>{signature?.description}</span>
      </span>
    </button>
  );
}

/** Pick four of the roster. The order of the picks is the order of the formation slots. */
export function TeamSelect() {
  const team = useGame((state) => state.settings.team);
  const setSettings = useGame((state) => state.setSettings);

  const toggle = (id: string): void => {
    if (team.includes(id)) setSettings({ team: team.filter((member) => member !== id) });
    else if (team.length < TEAM_SIZE) setSettings({ team: [...team, id] });
  };

  return (
    <section className="team-select">
      <h2>
        Your team ({team.length}/{TEAM_SIZE})
      </h2>
      <div className="cards">
        {CHARACTERS.map((character) => {
          const index = team.indexOf(character.id);
          return (
            <Card
              key={character.id}
              character={character}
              slot={index < 0 ? undefined : index}
              full={team.length >= TEAM_SIZE}
              onToggle={() => toggle(character.id)}
            />
          );
        })}
      </div>
      <p className="hint">Picks fill the defender, left midfield, right midfield and striker slots in order.</p>
    </section>
  );
}
