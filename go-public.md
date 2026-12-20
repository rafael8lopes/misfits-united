# The Loose Screw public launch plan

**Proposed beta target — 100 simultaneous matches with up to 800 active players.** Spectators add connections and traffic. Validate this target in staging before opening that many rooms to the public.

Keep the existing game engine, Node.js, Colyseus, Cloudflare Pages and Fly.io. Prioritize security and load testing ahead of accounts and rankings in the [game roadmap](./plan.md). Guests should still be able to play without signing up.

## Current setup

| Area | What the game does today | What needs attention |
|---|---|---|
| Simulation | The server runs matches at 60 Hz and sends snapshots at 30 Hz. | Preserve server authority and per-player visibility rules. |
| Networking | Secure WebSockets, binary input validation, Zod schemas and a 4 KiB incoming message limit. | Add server-side origin checks, session authorization and limits on queued data. |
| Capacity | [fly.toml](./fly.toml#L10) sets `SPF_MAX_ROOMS = "1"` on one shared CPU with 256 MB of RAM in Paris. | Measure safe capacity per machine before raising the production cap. |
| Rooms | Up to eight human players and twelve total connections per room. Four-character room codes and live matches are held in memory. | Secure invitations, coordinate room IDs across servers and expire unused rooms. |
| Identity | Guests enter a nickname. | Issue short-lived, signed guest sessions. |
| Deployments | Restarting the server ends its matches. | Let active matches finish before retiring a server. |

## Target architecture

```text
                         Players
                            |
                        Cloudflare
                       /          \
             Cloudflare Pages     Game gateway (HTTPS and WSS)
              Static website          /       |       \
                                Server 1   Server 2   Server 3
                                Matches    Matches    Matches
                                      \       |       /
                                     Shared services
                                     /              \
                               Private Redis     Supabase / PostgreSQL
                               Room directory    Accounts and results
                               Shared limits     (later phase)
```

Each match runs in memory on one game server. Redis coordinates room discovery, seat reservations and limits across servers. The gateway routes players and reconnects to the process that owns their room. A crashed process still loses its live matches. Database writes for accounts and results stay outside the simulation loop.

## Phase 1 — Secure guest play

Complete the critical controls before opening the beta.

- [ ] **Protect the game endpoint.** Put HTTPS matchmaking and WebSocket connections behind Cloudflare. Restrict direct access to the origin and accept client IP information only from trusted proxies. Update [the official server address](./apps/client/src/official-server.ts) and the [production connection policy](./apps/client/public/_headers) together.
- [ ] **Check origins.** Allow only approved production origins for matchmaking and WebSocket upgrades. Apply the same policy to preflight and error responses. Keep development and preview origins separate.
- [ ] **Authenticate guests.** Verify short-lived, signed guest credentials before allocating a room or reserving a seat. Keep host, seat and spectator permissions on the server. Exclude credentials and reconnect tokens from logs.
- [ ] **Protect invitations.** Explicitly mark friends rooms private in [GameRoom](./apps/server/src/game-room.ts). Use longer [room codes](./packages/protocol/src/messages.ts) and a separate expiring invite credential. Validate it for players and spectators. Preserve reconnects for existing members.
- [ ] **Limit abuse.** Extend [admission controls](./apps/server/src/admission.ts) with separate limits for room creation, joins and connection attempts per guest and IP. Share limits across servers before scaling out. Test households and venues where several players share one IP. The current limit is five sockets per IP.
- [ ] **Bound memory use.** Cap [input queues](./apps/server/src/input-queue.ts) when commands arrive. Accept gameplay input only during active matches. Bound outgoing buffers for slow clients and expire abandoned lobbies and finished rooms.

Cloudflare inspects the initial WebSocket handshake. The game server remains responsible for authorization, validation and rate limits on subsequent messages. See [Cloudflare WebSockets](https://developers.cloudflare.com/network/websockets/), [OWASP WebSocket Security](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html) and [Colyseus room visibility](https://docs.colyseus.io/matchmaker/visibility).

Additional high-priority work

- [ ] Add dependency and container image scanning to [CI](./.github/workflows/ci.yml).
- [ ] Centralize security logs and alert on unusual rejection rates, disconnects, resource use and spending.
- [ ] Add player reporting, blocking and moderation before matching strangers.

## Phase 2 — Measure capacity and cost

- [ ] Use [Colyseus load testing](https://docs.colyseus.io/tools/loadtest) against staging. Run clients on separate machines and increase the load through 5, 10, 25, 50 and 100 simultaneous matches as capacity allows.
- [ ] Exercise full rooms, bot-heavy matches, spectators, reconnects, rematches and players leaving. Run a longer soak test to check for memory growth and stuck rooms.
- [ ] Track CPU, memory, event-loop delay, simulation time, snapshot delivery, bandwidth, join failures and disconnects. Check the [existing performance targets](./plan.md#7-targets), including under 2 ms per simulation tick for one match and under 20 kB/s per client.
- [ ] Set a per-machine room cap with spare capacity. When full, pause new room creation and keep active matches and reconnects working.

### Traffic estimates

Four local simulations measured about **6 kB/s of outgoing snapshot data per connected player or spectator**. The projections below assume eight human players per match, no spectators and continuous play. They exclude transport overhead and other traffic.

| Simultaneous matches | Players | Outgoing snapshots | Data per hour |
|---:|---:|---:|---:|
| 10 | 80 | 0.49 MB/s | 1.76 GB |
| 50 | 400 | 2.45 MB/s | 8.81 GB |
| 100 | 800 | 4.90 MB/s | 17.63 GB |
| 500 | 4,000 | 24.48 MB/s | 88.13 GB |
| 1,000 | 8,000 | 48.96 MB/s | 176.26 GB |

At the [Fly.io European outbound rate](https://fly.io/docs/about/pricing/) of $0.02/GB used for this estimate, 100 full matches running continuously for 30 days would cost **about $254 in snapshot traffic alone**. Actual costs depend on occupancy, playing hours, region, compute, Redis, protocol overhead and applicable allowances. Verify pricing before launch. The simulations measured payload sizes only. Server capacity still needs a staging benchmark.

### Spending and emergency shutdown

When enabled, the [existing emergency shutdown](./docs/fly-emergency-shutdown.md) stops all production machines at either $4 in monthly usage or 10,000 completed HTTP responses in five minutes. That traffic counter excludes WebSocket messages.

- [ ] Set a launch budget, spending alerts and a maximum machine count before enabling automatic scaling.
- [ ] Update [the Fly guard](./scripts/fly_guard.py) to limit new admissions first and preserve active games during ordinary traffic spikes. Keep an emergency shutdown for serious incidents.
- [ ] Test shutdown and recovery for multiple machines. The current recovery procedure starts one machine.

## Phase 3 — Run multiple game servers

- [ ] Configure [the server](./apps/server/src/server.ts) with `@colyseus/redis-presence` and `@colyseus/redis-driver` using private Redis. Follow the [Colyseus scaling guide](https://docs.colyseus.io/scalability).
- [ ] Replace the process-local `liveCodes` set with atomic, globally unique room allocation and stale-entry cleanup.
- [ ] Route reservations, WebSocket connections and reconnects through one trusted gateway. Verify that every player reaches the correct match across multiple servers.
- [ ] Scale using active matches, available room slots, CPU and simulation delays. Respect the tested room cap and spending limit.
- [ ] Update deployment automation to stop assigning new rooms to retiring servers. Let matches finish before stopping machines and coordinate compatible client and server releases. See [Colyseus graceful shutdown](https://docs.colyseus.io/server/graceful-shutdown).
- [ ] Validate the 100-match target under sustained load, during a deployment and during a server failure. Record the impact on affected matches and verify other servers keep playing.

## Phase 4 — Public matchmaking

- [ ] Add quick play alongside private friends rooms. Enable reporting, blocking and moderation for public matches.
- [ ] Add optional Supabase accounts, profiles, match history and rankings. Restrict database access with row-level security and allow only the game server to write results and ratings.

## Phase 5 — Regional expansion

- [ ] Add regions as demand grows and choose match locations using player latency.
- [ ] Repeat capacity, cost, deployment and recovery tests in each region before targeting 1,000 or more simultaneous matches.
