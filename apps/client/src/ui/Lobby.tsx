import { CHARACTERS, findCharacter } from '@spf/content';
import { MATCH_SECONDS, type SeatInfo } from '@spf/protocol';
import { OUTFIELD_SLOTS, SLOT_NAMES, type TeamId } from '@spf/sim';
import { useState } from 'react';
import type { Online } from '../online';
import { shareLink } from '../server-url';
import { useGame } from '../store';
import { ChoiceGroup } from './ChoiceGroup';

const TEAM_NAMES = ['Home', 'Away'] as const;
const LENGTHS: number[] = [...MATCH_SECONDS];

function Seat({ seat, mine, character, online }: { seat: SeatInfo; mine: boolean; character: string; online: Online }) {
  const taken = seat.kind === 'human';
  return (
    <li className={mine ? 'seat mine' : 'seat'} data-testid={`seat-${seat.team}-${seat.slot}`}>
      <span className="seat-slot">{SLOT_NAMES[seat.slot]}</span>
      <span className="seat-who">
        {taken ? `${seat.nickname} \u00b7 ${findCharacter(seat.character ?? '')?.name ?? ''}` : 'Bot'}
      </span>
      {mine ? (
        <button onClick={() => online.standUp()}>Stand up</button>
      ) : (
        !taken && <button onClick={() => online.sit({ team: seat.team, slot: seat.slot, character })}>Sit here</button>
      )}
    </li>
  );
}

/** Everyone in the room, who sits where, and the host's controls. */
export function Lobby({ online }: { online: Online }) {
  const { lobby, clientId, error } = useGame((state) => state.online);
  const [character, setCharacter] = useState(CHARACTERS[0]?.id ?? '');
  if (!lobby) return null;

  const host = lobby.members.some((member) => member.host && member.clientId === clientId);
  const { url } = online.server();
  const link = url === null ? null : shareLink(window.location, url, lobby.code);
  const anyoneSeated = lobby.seats.some((seat) => seat.kind === 'human');

  return (
    <div className="screen menu" data-testid="lobby">
      <h1>
        Room <span data-testid="room-code">{lobby.code}</span>
      </h1>
      {link && (
        <button onClick={() => void navigator.clipboard.writeText(link)} title={link}>
          Copy invite link
        </button>
      )}

      <section>
        <h2>In the room</h2>
        <p data-testid="members">{lobby.members.map((member) => (member.host ? `${member.nickname} (host)` : member.nickname)).join(', ')}</p>
      </section>

      <section>
        <h2>Your character</h2>
        <ChoiceGroup
          label="Character"
          options={CHARACTERS.map((c) => c.id)}
          value={character}
          format={(id) => findCharacter(id)?.name ?? id}
          onChange={setCharacter}
        />
      </section>

      <div className="teams">
        {([0, 1] as const).map((team: TeamId) => (
          <section key={team}>
            <h2>{TEAM_NAMES[team]}</h2>
            <ul className="seats">
              {lobby.seats
                .filter((seat) => seat.team === team)
                .map((seat) => (
                  <Seat
                    key={seat.slot}
                    seat={seat}
                    mine={lobby.you?.team === seat.team && lobby.you.slot === seat.slot}
                    character={character}
                    online={online}
                  />
                ))}
            </ul>
            <p className="hint">The goalkeeper is a bot. Empty seats are played by bots ({OUTFIELD_SLOTS} seats a team).</p>
          </section>
        ))}
      </div>

      {host ? (
        <section>
          <h2>Match length</h2>
          <ChoiceGroup
            label="Match length"
            options={LENGTHS}
            value={lobby.matchSeconds}
            format={(seconds) => `${seconds / 60} min`}
            onChange={(seconds) => {
              const matchSeconds = MATCH_SECONDS.find((allowed) => allowed === seconds);
              if (matchSeconds) online.setSettings({ matchSeconds });
            }}
          />
        </section>
      ) : (
        <p className="hint">Match length: {lobby.matchSeconds / 60} min</p>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {host ? (
        <button className="primary" disabled={!anyoneSeated} onClick={() => online.start()}>
          Kick off
        </button>
      ) : (
        <p className="hint">Waiting for the host to start.</p>
      )}
      {lobby.you === null && <p className="hint">Take a seat to play. Without one you will watch.</p>}

      <button onClick={() => void online.leave()}>Leave room</button>
    </div>
  );
}
