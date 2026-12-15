import { NICKNAME_MAX_LENGTH } from '@spf/protocol';
import { useState } from 'react';
import type { Launch } from '../runtime';
import { isRoomCode, pageServer, roomFromSearch } from '../server-url';
import { useGame } from '../store';
import { Back } from './Home';
import { Icon } from './Art';

const NICKNAME_KEY = 'spf.nickname';

function lastNickname() {
  try {
    return window.localStorage.getItem(NICKNAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function OnlineMenu({ launch }: { launch: Launch }) {
  const { connecting, error } = useGame((state) => state.online);
  const [nickname, setNickname] = useState(lastNickname);
  const [code, setCode] = useState(() => roomFromSearch(window.location.search) ?? '');
  const server = pageServer();
  const ready = nickname.trim().length > 0 && !connecting && server.url !== null;
  function connect(join: boolean) {
    if (!ready || (join && !isRoomCode(code))) return;
    try {
      window.localStorage.setItem(NICKNAME_KEY, nickname.trim());
    } catch {
      /* Private sessions can still play. */
    }
    launch(({ online }) => {
      if (join) void online.join(code, nickname);
      else void online.create(nickname);
    });
  }

  return (
    <main className="screen online" data-testid="online-menu">
      <Back disabled={connecting} />
      <div className="ticket">
        <h1>Play with friends</h1>
        <form
          className="paper"
          onSubmit={(event) => {
            event.preventDefault();
            connect(code.length !== 0);
          }}
        >
          <label htmlFor="nickname">Your nickname</label>
          <input
            id="nickname"
            className="field"
            aria-label="Nickname"
            value={nickname}
            maxLength={NICKNAME_MAX_LENGTH}
            placeholder="Name on the guest list"
            disabled={connecting}
            onChange={(event) => setNickname(event.target.value)}
          />
          <button
            className={code ? '' : 'primary'}
            type={code ? 'button' : 'submit'}
            disabled={!ready}
            onClick={code ? () => connect(false) : undefined}
          >
            <Icon name="friends" />
            Create room
          </button>
          <div className="divider">or join a room</div>
          <div className="row">
            <input
              className="field code"
              aria-label="Room code"
              value={code}
              maxLength={4}
              placeholder="CODE"
              autoCapitalize="characters"
              disabled={connecting}
              onChange={(event) => setCode(event.target.value.trim().toUpperCase())}
            />
            <button type={code ? 'submit' : 'button'} className={code ? 'primary' : 'dark'} disabled={!ready || !isRoomCode(code)}>
              Join
              <Icon name="next" />
            </button>
          </div>
          {connecting && <p role="status">Connecting…</p>}
          {(error ?? server.error) && (
            <p className="error" role="alert">
              {error ?? server.error}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
