import { CHARACTERS, findCharacter } from '@spf/content';
import { MATCH_SECONDS, type MemberInfo, type SeatInfo } from '@spf/protocol';
import { OUTFIELD_SLOTS, SLOT_NAMES, type TeamId } from '@spf/sim';
import { useState } from 'react';
import type { Online } from '../online';
import { shareLink } from '../server-url';
import { isHost, useGame } from '../store';
import { ChoiceGroup } from './ChoiceGroup';

const TEAM_NAMES = ['Home', 'Away'] as const;
const LENGTHS: number[] = [...MATCH_SECONDS];

function Readiness({ ready }: { ready: boolean }) {
  return <span className="readiness-label">{ready ? 'Ready' : 'Not ready'}</span>;
}

function Seat({
  seat,
  member,
  mine,
  character,
  online,
}: {
  seat: SeatInfo;
  member: MemberInfo | undefined;
  mine: boolean;
  character: string;
  online: Online;
}) {
  const taken = seat.kind === 'human';
  const name = member?.host ? `${seat.nickname} (host)` : seat.nickname;
  return (
    <li className={mine ? 'seat mine' : 'seat'} data-ready={member?.ready} data-testid={`seat-${seat.team}-${seat.slot}`}>
      <span className="seat-slot">{SLOT_NAMES[seat.slot]}</span>
      <span className="seat-who">
        {taken ? (
          <>
            {name} · {findCharacter(seat.character ?? '')?.name}
            {member && <Readiness ready={member.ready} />}
          </>
        ) : (
          'Bot'
        )}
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
  const connection = useGame((state) => state.online);
  const { lobby, error, clientId, reconnecting } = connection;
  const [character, setCharacter] = useState(CHARACTERS[0]?.id ?? '');
  if (!lobby) return null;

  const host = isHost(connection);
  const { url } = online.server();
  const link = url === null ? null : shareLink(window.location, url, lobby.code);
  const membersById = new Map(lobby.members.map((member) => [member.clientId, member]));
  const seatedIds = new Set(lobby.seats.flatMap((seat) => (seat.clientId === null ? [] : [seat.clientId])));
  const unseatedMembers = lobby.members.filter((member) => !seatedIds.has(member.clientId));
  const anyoneSeated = seatedIds.size > 0;
  const everyoneReady = lobby.members.every((member) => member.ready);
  const ready = clientId !== null && membersById.get(clientId)?.ready === true;
  const canAct = lobby.status === 'lobby' && !reconnecting;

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

      {unseatedMembers.length > 0 && (
        <section>
          <h2>In the room</h2>
          <ul className="lobby-members" data-testid="members">
            {unseatedMembers.map((member) => (
              <li key={member.clientId} className="lobby-member" data-ready={member.ready}>
                <span>{member.host ? `${member.nickname} (host)` : member.nickname}</span>
                <Readiness ready={member.ready} />
              </li>
            ))}
          </ul>
        </section>
      )}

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
                    member={seat.clientId === null ? undefined : membersById.get(seat.clientId)}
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
        <>
          <button className="primary" disabled={!canAct || !anyoneSeated || !everyoneReady} onClick={() => online.start()}>
            Kick off
          </button>
          {!everyoneReady && <p className="hint">Waiting for all guests to ready up.</p>}
        </>
      ) : (
        <button className="primary" disabled={!canAct} onClick={() => online.setReady(!ready)}>
          {ready ? 'Unready' : 'Ready'}
        </button>
      )}
      {lobby.you === null && <p className="hint">Take a seat to play. Without one you will watch.</p>}

      <button onClick={() => void online.leave()}>Leave room</button>
    </div>
  );
}
