import { NICKNAME_MAX_LENGTH } from '@spf/protocol';
import { useState } from 'react';
import type { Online } from '../online';
import { isRoomCode, roomFromSearch } from '../server-url';
import { useGame } from '../store';

const NICKNAME_KEY = 'spf.nickname';

/** Create a room, or join a friend's with its code. */
export function OnlineMenu({ online }: { online: Online }) {
  const { connecting, error } = useGame((state) => state.online);
  const setScreen = useGame((state) => state.setScreen);
  const [nickname, setNickname] = useState(() => window.localStorage.getItem(NICKNAME_KEY) ?? '');
  const [code, setCode] = useState(() => roomFromSearch(window.location.search) ?? '');
  const server = online.server();

  const ready = nickname.trim().length > 0 && !connecting && server.url !== null;
  const remember = (): void => window.localStorage.setItem(NICKNAME_KEY, nickname.trim());

  return (
    <div className="screen menu" data-testid="online-menu">
      <h1>Play with friends</h1>
      <p className="tagline">Make a room and share its code, or join one.</p>

      <section>
        <h2>Your nickname</h2>
        <input
          className="field"
          aria-label="Nickname"
          value={nickname}
          maxLength={NICKNAME_MAX_LENGTH}
          placeholder="Nickname"
          onChange={(event) => setNickname(event.target.value)}
        />
      </section>

      <section>
        <h2>Make a room</h2>
        <button
          className="primary"
          disabled={!ready}
          onClick={() => {
            remember();
            void online.create(nickname);
          }}
        >
          Create room
        </button>
      </section>

      <section>
        <h2>Join a room</h2>
        <div className="row">
          <input
            className="field code"
            aria-label="Room code"
            value={code}
            maxLength={4}
            placeholder="CODE"
            autoCapitalize="characters"
            onChange={(event) => setCode(event.target.value.toUpperCase())}
          />
          <button
            disabled={!ready || !isRoomCode(code)}
            onClick={() => {
              remember();
              void online.join(code, nickname);
            }}
          >
            Join
          </button>
        </div>
      </section>

      {(error ?? server.error) && (
        <p className="error" role="alert">
          {error ?? server.error}
        </p>
      )}
      <p className="hint">{server.url ? `Server: ${server.url}` : 'No server'}</p>

      <button onClick={() => setScreen('menu')} disabled={connecting}>
        Back
      </button>
    </div>
  );
}
