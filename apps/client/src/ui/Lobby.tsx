import { CHARACTERS, findCharacter, findSignature } from '@spf/content';
import { MATCH_SECONDS, type MemberInfo, type SeatInfo } from '@spf/protocol';
import { SLOT_NAMES, type TeamId } from '@spf/sim';
import { useState } from 'react';
import type { Online } from '../online';
import { pageServer, shareLink } from '../server-url';
import { isHost, useGame } from '../store';
import { Icon, portraits } from './Art';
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
  const [pick, setPick] = useState(CHARACTERS[0]?.id ?? '');
  const [copy, setCopy] = useState<'idle' | 'copied' | 'manual'>('idle');
  if (!lobby)
    return (
      <main className="screen yard">
        <h1 role="status">Opening room…</h1>
      </main>
    );
  const character = lobby.seats.find((seat) => seat.clientId === clientId && clientId !== null)?.character ?? pick;
  const power = findSignature(findCharacter(character)?.signature ?? '');

  const host = isHost(connection);
  const { url } = pageServer();
  const link = url === null ? null : shareLink(window.location, url, lobby.code);
  const membersById = new Map(lobby.members.map((member) => [member.clientId, member]));
  const seatedIds = new Set(lobby.seats.flatMap((seat) => (seat.clientId === null ? [] : [seat.clientId])));
  const unseatedMembers = lobby.members.filter((member) => !seatedIds.has(member.clientId));
  const anyoneSeated = seatedIds.size > 0;
  const everyoneReady = lobby.members.every((member) => member.ready);
  const ready = clientId !== null && membersById.get(clientId)?.ready === true;
  const canAct = lobby.status === 'lobby' && !reconnecting;

  async function copyInvite() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopy('copied');
    } catch {
      setCopy('manual');
    }
  }

  return (
    <main className="screen yard" data-testid="lobby">
      <div className="sheet lobby">
        <header className="invite">
          <h1>
            Room <span data-testid="room-code">{lobby.code}</span>
          </h1>
          {link && (
            <button onClick={() => void copyInvite()}>
              <Icon name="link" />
              {copy === 'copied' ? 'Link copied!' : 'Copy invite link'}
            </button>
          )}
        </header>
        {copy === 'manual' && link && (
          <input className="field" readOnly aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} />
        )}
        <div className="roster" role="radiogroup" aria-label="Character">
          {CHARACTERS.map((c) => (
            <button
              key={c.id}
              data-testid={'character-' + c.id}
              role="radio"
              aria-checked={character === c.id}
              disabled={!canAct}
              onClick={() => {
                setPick(c.id);
                if (lobby.you && c.id !== character) online.sit({ team: lobby.you.team, slot: lobby.you.slot, character: c.id });
              }}
            >
              <img src={portraits[c.id]} alt="" />
              {c.name}
            </button>
          ))}
        </div>
        <p className="power-hint">
          <b>{power?.name}</b> {power?.description}
        </p>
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
            </section>
          ))}
        </div>
        {unseatedMembers.length > 0 && (
          <section className="spectators">
            <h2>Watching</h2>
            <ul className="lobby-members" data-testid="members">
              {unseatedMembers.map((member) => (
                <li key={member.clientId} className="lobby-member" data-ready={member.ready}>
                  <span>{member.host ? member.nickname + ' (host)' : member.nickname}</span>
                  <Readiness ready={member.ready} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <div role="status" className="hint">
          {reconnecting
            ? 'Connection lost. Reconnecting…'
            : lobby.you === null
              ? 'Choose a regular and sit down to play, or stay standing to watch.'
              : 'Bots cover empty seats and both goals.'}
          {host && !everyoneReady && ' Waiting for all guests to ready up.'}
          {!host && ready && ' Waiting for the host to kick off.'}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button className="dark" onClick={() => void online.leave()}>
            Leave room
          </button>
          {host ? (
            <div className="duration">
              <Icon name="clock" /> Match length
              <ChoiceGroup
                label="Match length"
                options={LENGTHS}
                value={lobby.matchSeconds}
                format={(seconds) => seconds / 60 + ' min'}
                onChange={(seconds) => {
                  const matchSeconds = MATCH_SECONDS.find((allowed) => allowed === seconds);
                  if (matchSeconds) online.setSettings({ matchSeconds });
                }}
              />
            </div>
          ) : (
            <span>Match length · {lobby.matchSeconds / 60} min</span>
          )}
          {host ? (
            <button className="primary" disabled={!canAct || !anyoneSeated || !everyoneReady} onClick={() => online.start()}>
              Kick off
            </button>
          ) : (
            <button className="primary" disabled={!canAct} onClick={() => online.setReady(!ready)}>
              {ready ? 'Unready' : 'Ready'}
            </button>
          )}
        </footer>
      </div>
    </main>
  );
}
