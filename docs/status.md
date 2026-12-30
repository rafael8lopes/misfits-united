# Misfits United — Build log

What was built in each milestone, the choices made while building it, and what was left. Moved out of [plan.md](../plan.md), which stays forward-looking. Section numbers match the old plan (5.1 to 5.3). The M4 and M5 logs follow.

### 5.1 M1 status

M1 is built: pitch, boards, goals, a sticky-possession ball, one character with move, sprint (with stamina), pass and a charged shot, a ball-following camera rig, keyboard input and a plain DOM HUD. The simulation is headless, seeded and snapshot-able, and a replay test pins a state hash.

**Physics spike verdict (A10, R1):** keep the custom solver as the default.

| Question | Result with Havok 1.3.14 in Node |
|---|---|
| Does it run headless in Node? | Yes, when given the WASM binary directly. |
| Are repeated runs identical? | Yes, within one process. Cross-platform determinism is not verified. |
| Can state be restored from a snapshot? | No. Restoring position and velocity drifted by about 2.4 m after 200 steps, because Havok keeps solver state that cannot be read back. |
| Cost per step for one ball | About 0.003 ms. |

Prediction, replay hashes and the bot soak all need exact snapshot and restore, so Havok cannot be the default. It stays available behind `PhysicsWorld` if a feature later needs many-body collisions, such as ball-versus-player contact in M2. The check lives in `packages/sim/spike/`.

**Deliberately left for later:** curved shots (the solver has no spin yet), lobs and through balls, and the off-screen arrow for the controlled character (A19; only the highlight ring exists). R5, the rigged and animated character, is still unproven and moves to the start of M2's art track.

### 5.2 M2 status

M2 is built and playable from the menu: pick 3, 4 or 5 minutes and a position, kick off, play against nine bots, and reach a result screen with a rematch. Esc pauses.

**What is in the simulation (`packages/sim`)**
- Two teams of five (a bot keeper plus four outfield players), a formation (one defender, two midfielders, one striker), kick-off with the ball on the centre spot, and a countdown.
- Match clock, goal celebration with the clock stopped, restart with the conceding team on the ball, golden goal for up to 60 seconds, then a draw (A20).
- Tackles, lobs, health and knockdowns, stamina costs, player spacing, and call for pass (A4, A18).
- Bots as role-based state machines and a keeper controller (A14), driven by `BotDriver`. The driver emits the same commands as a human, so it runs headless.

**What is in the client (`apps/client`)**: a React menu, HUD, pause and result screens on a Zustand store; the `Game` controller that owns the match; ten player meshes with the human's character ringed.

**Verified:** 58 simulation tests, including a 12-match bot soak that checks every tick for invalid state and dead balls, and 8 browser tests covering the menu, kick-off, movement, pause, full time and rematch.

**Choices made while building (change any of these)**
- Key mapping: with the ball, J passes automatically along the ground or over a defender and K shoots. J calls for a pass when a teammate has possession. In defense or on a loose ball, J tackles and K slides.
- Damage per contact: standing 8, slide 14, applied to both players. The weaker side (strength plus a seeded roll) is knocked down for 3 seconds; the other stumbles for 0.5 seconds.
- Keepers do not tackle and stay inside their goal area. They catch within 1.7 m up to 2.4 m high.
- The position choice is made in the menu. The "swap with a bot" flow is that menu choice; there is no mid-match swap.
- Bot matches currently average about 3.6 goals and about 60 tackles in 3 minutes. Roughly 11% of player time is spent knocked down, which is on the high side and is a balance item for M3.

**Not done yet**
- Off-screen arrow for the human's character (A19); only the highlight ring exists.
- Curved shots, through balls and the goalkeeper dive.
- Easy and hard bots (A14): there is one level.
- Real art, animation and sound. R5 (a rigged, animated character) is still unproven.
- A manual playtest of how the bots and the pace feel.

### 5.3 M3 status

M3 is built and playable: pick four of five characters on the menu, play a match against a random opposing team, and collect orbs and stars on the pitch to use power-ups (E) and your signature power (F).

**Content (`packages/content`)**: characters, power-ups, signature powers and pickup timing are plain data in `data.ts`, validated at load with zod (`schema.ts`). The check covers the attribute budget (25 points across five attributes, 1 to 10 each), unique ids, signatures that exist and are enabled, and at least one enabled power-up. Turning a power-up off is a one-word edit.

**Simulation (`packages/sim`)**
- Attributes drive stats (`stats.ts`, tuned in `ATTRIBUTES`): speed scales run, sprint and acceleration; stamina scales the pool and its regeneration; strength is added to the tackle contest; power shot scales top shot speed and charge time; health scales maximum health.
- Pickups (A17): an orb every 10 s and a star every 20 s at a seeded random spot outside the keepers' areas, claimed by the first character to touch them, gone after 15 s. Timers run only while the ball is in play. Orbs replace a held orb; a star charges the signature (A15).
- Five power-ups: invisibility (revealed by damage), double ball (the first goal counts and spare balls vanish, A5), infinite stamina, speed burst, shield (absorbs one tackle, hit or stomp).
- Five signature powers: Disco Dash (Disco Ron, passes through players), Full House (Big Rita), Hot Sauce (Pepper, needs the ball, knocks down whoever it hits including the keeper), Secondhand Smoke (Ash, decoys that bots chase), Last Orders (Frosty, blocks players and the ball).
- Held power-ups and star charge survive a goal reset; timed effects and everything on the pitch do not.
- Bots collect pickups they want and use each power in the situation it suits. Each bot rolls once per pickup when it first comes within 16 m: about 30% go for it, after a random 0.5 to 5 s delay, and the rest ignore it (`pickupInterestChance` and the notice ticks in `bots/settings.ts`). In bot-only matches this lowered the share of pickups taken from about 92% to 62%, so a human gets a fair chance to reach them first. Invisible players are only noticed within 3 m, and bots chase a nearer enemy decoy before the real carrier.
- The replay hash now covers the new state and is re-pinned in `simulation.test.ts`.

**Client (`apps/client`)**: a team select panel (pick four, in slot order), HUD slots for the orb (E), the signature (F) and running effects, a procedurally posed character (`character-model.ts`) with flat colours and black outlines, orb and star meshes, ice walls, decoys, a shield bubble, a star marker over charged characters, and translucent or hidden invisible players (opponents cannot see them). Key presses shorter than one tick are now latched, so quick taps are never lost.

**Verified:** 85 simulation tests (including pairwise checks of each power and a 12-match soak with random lineups that confirms bots collect pickups and use both kinds of power), 8 content tests and 12 browser tests. A 60-match balance run gave every character a win rate (ties excluded from wins) between 44% and 47%, about 4.4 goals per match and about 10% of player time knocked down.

**Choices made while building (change any of these)**
- A ball reaching a keeper faster than 22 m/s may knock them down for 1.5 s instead of being caught: certain at 32 m/s, a seeded chance in between. Speed already scales with the power shot attribute, so strikers like Pepper do it most often (`KEEPER.knockback*`).
- Camera shake and a field-of-view punch play on signature powers, goals and near-full-charge shots (`camera-fx.ts`); they only touch the screen offset and field of view. An arrow on the screen edge points to the controlled character while it is off screen (`offscreen-arrow.ts`).
- A bot with the ball answers a teammate's call for a pass about 90% of the time (`callAnswerChance`), within a fraction of a second. The 10% is rolled once per call, so a bot that ignores one keeps ignoring it until it loses the ball. It lobs when the lane is blocked. Goalkeepers follow the same rule, so a caller gets the ball from the keeper straight away instead of after the usual hold of about 0.7 s.
- A character asking for a pass (J without the ball) raises and waves an arm and shows a bouncing green marker above their head, so teammates and the player can see who is calling.
- A keeper holding the ball cannot be tackled, robbed, damaged or knocked down (including by Full House) until they release it. Bots do not try to tackle a keeper.
- A ball a keeper has just thrown or kicked cannot be picked up or tackled by the other team for 0.4 s (`KEEPER.releaseGraceTicks`). Without this, an attacker standing on the keeper took the ball in the same tick as the release, which looked like a steal (about 1 in 5 bot keeper releases).
- A tackle that touches nothing now recovers 2.5 times slower (`COMBAT.whiffRecoveryFactor`, later cut to 1.75), and bots only commit within 2.7 m, about 70% of the time per decision, with a 70-tick cooldown (`bots/settings.ts`). Bot matches went from about 98 to about 37 tackle attempts and from about 4.5 to about 3.4 goals.
- The attribute budget is 25 points; the scale is 5 = average, and each point moves its stat by the amounts in `ATTRIBUTES`.
- Full House ignores tackle immunity (it is not a tackle). A shield absorbs it.
- Hot Sauce needs the ball: pressing F without it does nothing and keeps the star.
- Characters whose signature is disabled in content fail validation, rather than silently having no signature.
- The look of each character (colour, crest, bulk and height) is derived in the client from the same content, so a new character needs no art code to appear.

**Not done yet**
- Particles and sound.
- Curved shots, through balls, the goalkeeper dive, easy and hard bots.
- R5 is still open. The characters are boxes and spheres posed in code, because no Blender or Mixamo pipeline is available to this build. A skinned `.glb` with shared animations replaces `CharacterModel` behind its `update` call.
- A manual playtest and a balance pass (knockdown share, bot use of powers, Ash's decoys against bots).

### 5.4 M4 status

**M4a is built.** `apps/client/src/match-source.ts` defines `MatchSource` (looks, controlled index, `step(input)`, `view()`, `hud()`, `result()`), and `local-match.ts` implements it with the simulation and bots. `Game` no longer touches the simulation: it steps a source, draws its view and pushes its HUD. The dev hooks `game.simulation` and `game.fastForward` still work for local matches. Offline behaviour is unchanged (13 client tests, 101 simulation tests and 15 browser tests pass).

**M4b is built.** The derivation of what a client sees moved from the client into `packages/sim/src/view.ts` (`captureView`, `captureStatus`, `captureSelf`), so local play and the server share one definition. `packages/protocol` now has:
- `input.ts`: an input packet is a 6-byte header (type, a 32-bit sequence number, a count) plus 3 bytes per command (two movement axes in 1/127 steps and a button bitmask). It carries up to 8 commands, so a packet can repeat the last few ticks.
- `snapshot.ts`: `buildSnapshot(sim, events, viewer)` and a binary codec. Positions are in centimetres, facing is a 16-bit angle, and the snapshot carries the match status, every player, ball, pickup, ice wall and decoy, the receiving player's HUD data, and every event since the previous snapshot. Invisible opponents are withheld entirely (their entry is a single flag), invisible teammates are sent in full.
- `messages.ts`: the room messages. Client messages are validated with zod (seat, leave seat, match length of 180, 240 or 300 seconds, start, rematch), and the lobby, match start and error shapes are typed for the server to send.
- `version.ts`: a protocol version and a content fingerprint, so a page and a host's server built from different commits refuse to play together instead of showing the wrong power.
- All decoding is bounds-checked and rejects truncated, padded and unknown messages with a `ProtocolError`. The largest snapshot over two full bot matches was 171 bytes, about 5 KB/s per player at 30 Hz.

**M4c is built.** `apps/server/src` is split so that everything except the sockets can be tested without a network:
- `input-queue.ts`: one human's commands, ordered by sequence number, duplicates dropped, a lost command skipped, and a 2-tick jitter buffer (it starts once it holds 3 commands, and re-buffers after running dry). When it runs dry it repeats the last command, which is safe because buttons are held states and the simulation finds the edges.
- `lobby.ts`: members, host (the oldest member, passed on when the host leaves), the eight seats, match length and status. A seat holder cannot be displaced, and a team cannot have the same character twice (new error code `characterTaken`).
- `match-session.ts`: the authoritative match (`Simulation` and `BotDriver` from `@spf/sim`). It builds the lineups with the sim's `lineupsFromPicks` (the humans' picks, and different characters drawn from the seed for the other seats), feeds each human seat from its queue, and accumulates events between snapshots. A leaver's seat goes back to the bots on the next tick. A spectator (anyone without a seat) gets snapshots as the first team.
- `room-core.ts`: joins (version and content fingerprint checked, then the zod schemas), lobby messages, start and rematch, one `step()` per 60 Hz tick, a snapshot every second tick (and always on the last one), and the return to the lobby if every player leaves.
- `game-room.ts`, `server.ts`, `index.ts`: the Colyseus shell. The room code is the Colyseus room id (4 characters from the shared alphabet), the loop is `setFixedTimestep` at 60 Hz, lobby messages go through `onMessage`, inputs through `onMessageBytes`, and snapshots through `sendBytes`. Validation is done by `RoomCore`, because Colyseus disconnects a client whose message fails its own schema check. `pnpm dev:server` starts it on port 2567 (`PORT` overrides).
- **Tests (21).** `room-core.test.ts` drives the room through a fake network (`test-network.ts`) in which the uplink has delay, jitter, loss and reordering, and the downlink is ordered and complete like a WebSocket. A whole match on a bad connection (3 ticks delay, up to 4 ticks jitter, 10% loss) ends with the same state hash as an offline simulation replaying the commands the server actually applied, and each client's snapshots contain every goal. On a perfect connection the applied input is exactly 2 ticks behind the client's. Leaving, joining as a spectator, the host rules and the rematch rules are covered. `game-room.test.ts` starts the real Colyseus server and plays through two `@colyseus/sdk` clients over real sockets. I mutation-checked the leaver and the jitter buffer.
- **Client SDK.** The 0.16 `colyseus.js` cannot talk to a 0.18 server, so the client now depends on `@colyseus/sdk` 0.18 instead.
- **Known gap for M4f (skipped for now).** Snapshots do not yet carry the sequence number of the last input the server applied. Prediction needs it, so M4f adds it and bumps `PROTOCOL_VERSION`. The input format already has the sequence numbers.

**M4d is built.** The client can create and join rooms and play a match on a server.
- **Match source.** `MatchSource` gained `team`, `pausable` and a nullable `controlled` (a spectator has no character). `RemoteMatch` (`remote-match.ts`) implements it: it sends one input packet per tick (the last three commands, rising sequence number), keeps the snapshots, and draws the world `INTERPOLATION_TICKS` (6, about 100 ms) behind the newest one, steering gently so the delay stays steady and jumping after a long stall. Events are released when the picture reaches the snapshot that carries them, so the camera shake lines up with what is on screen. After the final whistle the picture plays out to the last snapshot before the result shows. `blend.ts` interpolates players, balls and decoys, and does not slide anything across the pitch after a reset or when a player turns invisible. `hud.ts` is the one place the HUD is built from a match status and the player's own numbers, shared by local and remote matches.
- **Connection.** `online.ts` wraps `@colyseus/sdk`. It creates or joins a room, turns lobby messages and errors into store state, builds the `RemoteMatch` when the first snapshot after `matchStart` arrives, and goes back to the lobby when the host starts a rematch. A lost connection returns to the menu with a message. Online matches cannot be paused, so `Game.pause()` does nothing for them.
- **Which server (A25).** `server-url.ts` decides. The link's `?server=` is accepted only for `wss://*.trycloudflare.com`, for the build-time `VITE_SERVER_URL`, or for a server on this machine when the page itself is on this machine (`ws://localhost:2567` is the default in development). Anything else is refused with a message, so a link cannot send a player's nickname and inputs to any server. `?room=CODE` opens the join form with the code filled in.
- **Screens.** The menu has "Play with friends". The online menu takes a nickname (remembered) and creates or joins. The lobby shows the invite link, the members, a character choice, the two teams' four seats each (taken by humans or left to bots), match length for the host, and Kick off. The result screen online offers the host "Back to the lobby" and everyone "Leave room". The scoreboard marks "(you)", and the result says "You win!" from the viewer's own team.
- **Spectators.** Someone without a seat when the host starts watches from the ball camera, with no HUD bars.
- **Tests.** 22 new client tests (the allow-list, room codes, the share link, interpolation, steady lag, event delivery once and in order, stale snapshots, resync, spectators, the result only at full time). I mutation-checked the interpolation delay and the stale-snapshot rule. A Playwright test starts the real server on port 2568 (`SPF_MATCH_SECONDS=15`, a test-only knob) and plays two browsers through creating a room, joining by the invite link, seating, a match to full time with sprinting spending stamina in the HUD, the same final score on both, and the return to the lobby. Another checks that an untrusted server in the link is refused.
- **To try it by hand.** Run `pnpm dev:server` and `pnpm dev`, open `http://localhost:5173` in two windows, choose Play with friends, create a room in one and join with its code in the other.
- **Known limits.** The camera does not turn for the away team, so they attack toward the camera. A spectator has no marker on any character. 

**Playtest improvements after M4.**
- **Shorter freeze after a missed tackle.** `COMBAT.whiffRecoveryFactor` went from 2.5 to 1.75 (a missed slide now freezes for about 1.3 s instead of 1.9 s).
- **A visible freeze.** The player is drawn inside a translucent ice block that melts as the freeze runs out, and the HUD says "Missed tackle! Frozen" when it happens to you. The simulation records the length of the freeze in `PlayerState.whiffTicks`, and `PlayerView.frozen` carries the fraction left.
- **Random knockdown time.** A tackle knockdown lasts a seeded random 100 to 180 ticks (1.7 to 3 s; `COMBAT.knockdownMinTicks` and `knockdownMaxTicks`). Keeper knock-backs and Hot Sauce keep their fixed lengths. `PlayerState.downTicks` records the length, and `PlayerView.downLeft` carries the fraction left.
- **Better knockdown visuals.** The character falls over in a few frames instead of snapping, lies with arms and legs splayed, and has three dizzy stars circling its head. One star goes out each third of the knockdown, so they count down to getting up, and the character wriggles just before it does.
- **Nicknames.** A nickname may be 20 characters (`NICKNAME_MAX_LENGTH`). Online, each human's nickname floats over their character in the team colour (`nameplate.ts`), raised over the star and pass-call markers and hidden with an invisible opponent. `MatchStartMessage.nicknames` lists them by player index, with null for bots.
- `PROTOCOL_VERSION` is now 2 (the snapshot gained the two fractions and a frozen flag), so the page and the server must be redeployed together. The replay regression hash is now `4359d863`.

**Cleanup after M4.** One roster shuffle in `packages/sim/src/lineup.ts` (`randomLineup` and the new `lineupsFromPicks`, which replaced a copy in the server). `PlayerLook`, `captureLooks` and `playerIndex` live in `packages/sim/src/view.ts` and are used by the local match, the server and the match-start message, which now also carries each look's slot. `DEFAULT_SERVER_PORT` in the protocol replaces three copies of 2567. The client's host check is one `isHost` in the store, and the online browser tests share their room set-up.

**M4e is built, except the try with a friend.**
- **`pnpm share`** (`apps/server/src/share.ts`) starts the game server and a Cloudflare quick tunnel (`cloudflared tunnel --url`), waits for the tunnel to announce its address, and prints the page link with `?server=wss://…trycloudflare.com` for the host. The host opens it, creates a room, and sends friends the lobby's "Copy invite link" (which carries the server and the room code). If `cloudflared` is missing it says so and how to install it. If the tunnel closes it says friends are cut off. `PORT`, `SPF_PAGE_URL` (default `https://misfits-united.pages.dev/`) and `SPF_CLOUDFLARED` override the defaults. The address parsing is a tested pure function in `tunnel.ts`, and I ran the script against a fake `cloudflared` to check the printed link and the error paths.
- **Latency test.** Playwright starts a third server with `COLYSEUS_LATENCY=100` (Colyseus's own round-trip delay). Two browsers play a whole match through it, and pressing sprint and a direction shows in the HUD within 2 s and both see the same final score.
- **How to host a game.** After the first Fly and Pages deployment, open [Misfits United](https://misfits-united.pages.dev), choose **Play with friends**, create a room, select **Copy invite link** and send the link to friends. Pick seats and press **Kick off**.
- **Branch testing and fallback.** Use the [local client and server](../README.md#play-locally) to test roster changes. A tunnel link needs a development client with custom servers enabled. Production pages accept only the official server. See the [hosting configuration](../plan.md#49-hosting).

**Known work inside M4a to M4d.**
- The sim exposes everything the client draws, but the HUD also reads the controlled player's stamina, health, charge, orb and star. These move into the snapshot as a small block for the receiving player.
- The simulation is deterministic and snapshot-able (`snapshot`, `restore`, `hashSnapshot`), which gives a cheap desync check: the server can include a hash occasionally, and a debug build compares it.
- Bots already work from the simulation alone, so the server runs them for free. A human who disconnects is handed to a bot, which creates its memory on its first decision, so it starts clean.
- Pause stays offline-only. Online, a disconnect does not stop the match.
- The single Fly machine stores rooms in memory. A restart ends active matches (A25).

### Match audio

- Open **Sound** on the menu, in the lobby or while paused. The master mute and nine sliders persist under `spf.audio.v1`. Existing settings inherit the new Music slider at 55%.
- The client plays a two-layer score, stadium recordings, ball and player contacts, designed powers and pre-rendered English dialogue for each character, the keeper and the announcer. The [audio notes](../apps/client/src/audio/README.md) list the sources, credits and clip format.
- Audio follows the displayed frame. Stereo positions follow the home or away camera. Sound variation uses no simulation randomness. Sound starts automatically or, if the browser blocks autoplay, on the first click, tap or keypress. Pause and hidden tabs stop playback.
- Run `pnpm --filter @spf/client test` and `pnpm --filter @spf/e2e test audio.spec.ts online.spec.ts`. After a production build, run `node e2e/check-csp.mjs` to check same-origin audio and the external connection policy.
- For listening checks, compare a tap with a charged shot, trigger each signature, check the approach to a pickup and listen for the mix changes during a close finish. Try the voice and music sliders separately.

### Curses

Cursed orbs spawn on the pitch like orbs and stars, but look different (a dark ball with green spines). Whoever touches one first, human or bot, is cursed at once with a random enabled curse. The curse replaces any curse they already had, lasts a few seconds, and is cleared by a goal like every other timed effect.

- **Content.** `curses` in `packages/content/src/data.ts` (id, name, description, `effect`, seconds, enabled) and `pickups.curseIntervalSeconds` (4 s, up to four on the pitch). Turning a curse off is a one-word edit; at least one must stay enabled.
- **The six curses** (`CURSE` in `tuning.ts`): Slowness (half speed), Shrunk (the character is drawn at 55% and counts as half as strong in a body contact), Butterfingers (no pass, shot or Hot Sauce; the ball is kept), Slippery boots (about 9% of normal acceleration, so the player slides and barely steers; ice boots on the model), Nausea (bouts of throwing up at a seeded random 1.2 to 3 s apart, each 1.3 s standing still; a bout waits for a tackle to finish), Fog (the cursed human's screen goes milky; it is a client overlay, so the simulation only reports the curse).
- **Bots** never go looking for a cursed orb, but they get cursed if they run into one. A bot under Butterfingers just keeps the ball until it is tackled or the curse ends.
- **Simulation.** Curse timers live in `PlayerState.effects` next to the power-up timers, plus `retch` and `retchWait` for Nausea. New events: `cursed`, and `pickupTaken` with kind `curse`. The view carries `curse` and `vomiting` for every player and `curse` and `curseLeft` for the HUD.
- **Client.** The HUD shows a purple "Cursed: name" slot with a timer bar, and a banner with the curse's description. Every cursed character gets a spinning diamond overhead (a red no-entry sign for Butterfingers, a cloud for Fog), goo under the feet for Slowness, ice boots for Slippery, green spew and a bent-over pose for Nausea.
- `PROTOCOL_VERSION` is now 8 (pickup kind byte, a curse byte per player and for the HUD block, a vomiting flag, the `cursed` event) and the content fingerprint covers the curse effects, so the page and the server must be redeployed together. The replay regression hash is now `d570c1fc`.
- **Verified.** 19 new simulation tests (`curses.test.ts`) cover spawning, who can be cursed, each effect, expiry, goal reset and replay from a snapshot; the protocol round-trips curses; one browser test picks up a cursed orb and checks the HUD and fog overlay.
- **Balance not yet playtested.** Durations (6 to 9 s) and the 25 s spawn rhythm are first guesses.

### M5 · Misfits United

The illustrated home page opens offline setup, friends rooms and a six-drill tutorial. Room links still go directly to the join form. Removing a card leaves that position open until a replacement is picked. Online players can change their character in their seat. See the [artwork and prompt set](art-direction.md) and [voice credits](../apps/client/src/audio/README.md).

**Meet the regulars** uses the match models, goal animations and player voices. Browsing the cast leaves the squad and match settings intact. The [signature effects](preview/signatures.webp) use the same game state in local and online matches. The controls strip updates when the player changes a key.

The main menu opens while the 3D engine loads. Players can change settings, make a squad or fill in an invite immediately. A pending launch can be cancelled without losing those choices. The [pitch](preview/match.webp) groups fixtures by location, so the camera skips sections of the stands outside its view. Paused matches, results and still portraits stop drawing once the scene is ready and redraw on resize.

In a cold run of the production build on Chromium with SwiftShader, 20 Mbps download and 35 ms latency, **Play offline** appeared at 0.24 s, the pub image finished downloading at 0.84 s and WebGL 2 reported ready at 6.38 s. The home screen, squad, character gallery and first match transferred 9.33 MB in total with gzip and audio enabled. These are local measurements. The frame rate target on integrated graphics still needs a hardware playtest.

The new roster spends 25 points each. Ash has maximum speed and minimum strength. Big Rita wins on strength, Pepper on shot power, and Frosty on health. Disco Ron trades a little straight-line speed for endurance and a signature dash. The balance figures for M3 predate this roster.

In 1,600 three-minute bot matches, the two teams shared three regulars in the same positions. Each pairing contested the fourth place in turn at defender, left midfield, right midfield and striker. Each position used 20 seeds, replayed with sides swapped. The seeds ran from 1215 to 2014 in roster pair and position order. That gave each regular 640 matches as the deciding pick. The table counts draws in the denominator. Human playtesting is still pending.

| Regular | Wins | Losses | Draws | Win rate |
|---|---:|---:|---:|---:|
| Disco Ron | 330 | 296 | 14 | 51.6% |
| Big Rita | 303 | 329 | 8 | 47.3% |
| Pepper | 329 | 301 | 10 | 51.4% |
| Ash | 321 | 309 | 10 | 50.2% |
| Frosty | 292 | 340 | 8 | 45.6% |

Existing deployment addresses, package scope, character IDs and saved settings still work. New official invites include only the room code. Older invites with the server address still work, and development rooms keep their server parameter. The server checks the roster attributes and signature powers on connection. Update the client and server together so that they accept the same roster.
