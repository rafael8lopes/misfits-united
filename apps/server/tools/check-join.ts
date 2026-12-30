/** A temporary empty lobby checks the real admission and version gates without starting a match. */
import { Client } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, joinOptions, LobbyStateSchema, MESSAGE, PROTOCOL_VERSION, ROOM_NAME } from '@spf/protocol';
import { endpointFor, OFFICIAL_SERVER } from '../../client/src/official-server';

const url = process.argv.includes('--official') ? OFFICIAL_SERVER : `ws://127.0.0.1:${DEFAULT_SERVER_PORT}`;
const client = new Client(url, { urlBuilder: endpointFor(url) });
const room = await client.create(ROOM_NAME, joinOptions('Release check'));
try {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for the lobby')), 10_000);
    room.onMessage(MESSAGE.lobby, (message: unknown) => {
      clearTimeout(timeout);
      const lobby = LobbyStateSchema.safeParse(message);
      if (lobby.success && lobby.data.code === room.roomId && lobby.data.members.some((m) => m.clientId === room.sessionId)) resolve();
      else reject(new Error('Incompatible lobby response'));
    });
  });
  console.log(`Server accepted protocol ${PROTOCOL_VERSION}`);
} finally {
  await room.leave();
}
