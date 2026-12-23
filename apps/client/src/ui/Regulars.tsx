import { CHARACTERS, findSignature, KEEPER } from '@spf/content';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { audio } from '../audio/mixer';
import type { Game } from '../game';
import { useGamepad } from '../gamepad';
import type { RegularPreview } from '../regular-preview';
import { Icon, portraits } from './Art';

const roster = [
  ...CHARACTERS.map((person) => ({ ...person, power: findSignature(person.signature) })),
  { ...KEEPER, power: undefined },
];
const regulars: Record<string, { role: string; story: string; tip: string }> = {
  volt: {
    role: 'Retired electrician',
    story: 'Ron wired the floodlights to the jukebox. Every time he scores, the whole street gets disco fever.',
    tip: 'Keep moving. Ron has the most stamina in the pub.',
  },
  brick: {
    role: 'Poker shark',
    story:
      'An escort by night and a card shark by last orders. Rita’s won the pub off the landlord twice. She lets him keep the keys.',
    tip: 'Take the tackle. Nobody hits harder than Rita.',
  },
  ember: {
    role: 'Head chef',
    story: 'Pepper runs the kitchen. The last bloke who asked for mild got a glass of milk and a taxi home.',
    tip: 'Hold your shot for a moment. Pepper charges faster and shoots harder than anyone.',
  },
  mist: {
    role: 'Pizza delivery rider',
    story: 'Ash is 25, permanently stoned and faster than his own delivery bike. He’s been looking for it since Tuesday.',
    tip: 'Run into space. Ash has top speed and the lowest strength.',
  },
  tundra: {
    role: 'Cellar mechanic',
    story: 'Frosty fixed the beer cooler with a spark plug and a cigar tin. Now the pipes freeze every time someone orders a lager.',
    tip: 'Hold your ground. Frosty has the most health.',
  },
  keeper: {
    role: 'Goalkeeper · Bot only',
    story: 'The bouncer has two jobs and one rule. If your name’s not on the list, you’re not getting in.',
    tip: 'Both teams have a bot in goal. Call for a pass when yours has the ball.',
  },
};

export function Regulars({ game, back }: { game: Game; back: () => void }) {
  const controller = useGamepad((state) => state.active);
  const [index, setIndex] = useState(0);
  const [moving, setMoving] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [muted, setMuted] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const view = useRef<RegularPreview | null>(null);
  const character = roster[index]!;
  const profile = regulars[character.id];
  const signature = character.power;

  useEffect(() => {
    if (!muted) return;
    const timer = window.setTimeout(() => setMuted(false), 3500);
    return () => window.clearTimeout(timer);
  }, [muted]);

  useLayoutEffect(() => {
    if (!stage.current) return;
    view.current = game.showRegular(stage.current, character.id, index + 1);
    return () => {
      audio.endPreview();
      game.hideRegular();
      view.current = null;
    };
  }, [game, character.id, index]);

  useLayoutEffect(() => {
    if (view.current) view.current.playing = moving;
  }, [moving, index]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') back();
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (direction) {
        event.preventDefault();
        if (!event.repeat) {
          setIndex((i) => (i + direction + roster.length) % roster.length);
          setMuted(false);
        }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [back]);

  function speak() {
    const { muted, Master, Players } = audio.settings;
    setMuted(muted || Master === 0 || Players === 0);
    audio.previewPlayer(character.id, character.id === KEEPER.id ? 'claim' : 'select');
  }

  return (
    <main className="screen regulars">
      <button className="back dark" data-back aria-label="Back to squad" onClick={back} autoFocus={!controller}>
        <Icon name="back" />
        <span>
          Back<span className="destination"> to squad</span>
        </span>
      </button>
      <h1>Meet the regulars</h1>
      <div className="spread">
        <div className="stage" ref={stage} aria-hidden="true" />
        <section className="bio" aria-live="polite">
          <div className="profile paper" key={character.id}>
            <div className="profile-role">{profile?.role ?? character.archetype}</div>
            <h2>{character.name}</h2>
            <p>{profile?.story}</p>
            <div className="profile-trick">
              <h3>
                <Icon name={signature ? 'bolt' : 'ball'} />
                {signature?.name ?? 'Last line of defence'}
              </h3>
              {signature?.description && <p>{signature.description}</p>}
              {profile && <p>{profile.tip}</p>}
            </div>
            <div className="profile-actions">
              <button onClick={speak} title={muted ? 'Turn on player voices in Sound' : undefined}>
                <Icon name={muted ? 'mute' : 'sound'} />
                <span aria-live="polite">{muted ? 'Voices off' : 'Hear voice'}</span>
              </button>
              <button className="dark" onClick={() => setMoving((state) => !state)}>
                <Icon name={moving ? 'pause' : 'play'} />
                {moving ? 'Pause dance' : 'Play dance'}
              </button>
            </div>
          </div>
        </section>
      </div>
      <nav className="cast" aria-label="Regulars">
        {roster.map((person, i) => (
          <button
            key={person.id}
              autoFocus={controller && i === index}
            aria-pressed={i === index}
            aria-label={person.name}
            onClick={() => {
              setIndex(i);
              setMuted(false);
            }}
          >
            <img src={portraits[person.id]} alt="" />
            <span>{person.name}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
