# Super Power Football — Plan

A fast, arcade-style 5v5 browser football game with stylized characters, super powers and online play. Inspired by the feel of arcade football games such as Mario Strikers, with entirely original characters, branding and assets.

Status: draft for review. Nothing is built yet; the repository is empty apart from this file.

## 1. Goals and non-goals

**Goals**

- A match is fun within 10 seconds of kick-off and finishes in 3–5 minutes.
- Runs in a desktop browser with no install, at 60 fps on a mid-range laptop.
- The same match plays offline against bots and online against people, with no gameplay differences between the two.
- Characters, powers and stadiums are data, so adding one does not require engine changes.

**Non-goals for the first release**

- Realistic football rules (offside, fouls, cards, throw-ins).
- Mobile, touch and gamepad input. The input layer is designed so they can be added later.
- Career mode, in-game purchases, user-generated 3D content.
- Voice or text chat.

## 2. Decisions to confirm

The brief leaves these open. The plan assumes the option in the middle column; each one changes scope if it flips.

| # | Question | Response |
|---|---|---|---|
| A1 | Who controls the five players? | One human controls only one player, if played offline the rest of the team and adversary are AI-controlled. |
| A2 | Online format at launch | 1v1 (one human per team). Input slots are per character, so 2v2 co-op can follow. |
| A3 | How signature powers are triggered | Each character has one fixed signature power, shown at team select. Picking up a **star** charges it for the character who collected it. Generic random power-ups use a different pickup (an **orb**). | 
| A4 | What health does | Tackles, power shots and offensive powers drain health. At zero the character is knocked down for about 3 seconds and returns at half health. Health regenerates slowly. |
| A5 | "Shoot two balls" | Both balls are live. The first goal counts and the other ball disappears. |
| A6 | UI framework | React. |
| A7 | Accounts | Guests can play offline and in unranked online matches. Ranked matches require an account. |
| A8 | Positions | before the game starts the positions are random selected, with a switch feature if both players accept the change. Offline game, the player can choose the position will play |

## 3. Game design

### 3.1 Match rules

- 5v5: four outfield players and one goalkeeper per side.
- Match length is 3, 4 or 5 minutes, chosen before the match. A draw goes to golden goal.
- The pitch is enclosed by boards, so the ball never goes out of play. There are no fouls and no offside.
- After a goal, play restarts from the centre with the conceding team in possession.

### 3.2 Attributes

Each character spends a fixed point budget across five attributes, so no character is best at everything.

| Attribute | Effect |
|---|---|
| Strength | Tackle success, resistance to tackles, shielding the ball |
| Speed | Top speed and acceleration |
| Stamina | Size and regeneration of the pool spent on sprinting, tackles and tricks |
| Power shot | Maximum shot speed, charge rate, chance to knock the keeper back |
| Health | Damage absorbed before a knockdown (see A4) |

### 3.3 Abilities available to every character

- **Shots:** tap shot, charged shot, curved shot (steer while charging), and a full-charge power shot that can knock back the keeper.
- **Passes:** ground pass, lob, through ball.
- **Tackles:** standing tackle (short range, quick recovery), slide tackle (long range, slow recovery), shoulder charge (strength contest, legal off the ball).
- **Dribbling:** sidestep dash, spin and chip. Each costs stamina and gives a brief window of tackle immunity.

### 3.4 Power-ups (orb pickup)

An orb spawns at a random free position every 20–30 seconds and grants one random power-up, held until used.

| Power-up | Effect | In first playable set |
|---|---|---|
| Invisibility | Character is hidden from opponents for a few seconds | Yes |
| Double ball | Next shot fires two live balls | Yes |
| Infinite stamina | Stamina does not drain for a short time | Yes |
| Speed burst | Temporary top-speed increase | Yes |
| Freeze trap | Drops an ice patch that removes traction | Later |
| Magnet | Loose balls curve toward the holder | Later |
| Shield | Absorbs the next tackle or hit | Later |
| Giant | Larger, stronger and slower for a short time | Later |

### 3.5 Signature powers (star pickup)

A star spawns less often than orbs and uses a distinct model, colour and sound. The character who collects it can fire their signature power once.

Starting roster (names and powers are placeholders to be replaced during art direction):

| Character | Archetype | Signature power |
|---|---|---|
| Volt | Speedster | Lightning Dash: instant dash that passes through opponents |
| Brick | Tank | Quake Stomp: radial knockdown |
| Ember | Striker | Meteor Shot: flaming shot that pushes the keeper back |
| Mist | Playmaker | Mirror Images: decoy clones that run with a fake ball |
| Tundra | Defender | Ice Wall: temporary barrier across part of the pitch |
| Gizmo | Trickster | Magnet Glove: pulls the ball from range |

A team is four different outfield characters. The first playable build needs four characters; six is the launch target.

### 3.6 Controls (keyboard, rebindable)

| Action | Default |
|---|---|
| Move | WASD or arrow keys (relative to the camera) |
| Sprint | Shift |
| Pass / switch player (defending) | J |
| Shoot (hold to charge) / tackle (defending) | K |
| Lob or through ball / slide tackle (defending) | L |
| Dribble trick | Space |
| Use power-up | E |
| Use signature power | F |
| Pause (offline only) | Esc |

### 3.7 Stadiums

A stadium is a validated data file, not code. Customizable fields:

- Pitch size, within fixed minimum and maximum bounds.
- Surface (grass, sand, ice), which changes ball friction and player traction.
- Goal size and board height.
- Theme: skybox, lighting, time of day, weather, crowd and banner colours.
- Pickup spawn rates.

Three preset stadiums ship at launch. A stadium editor screen lets players save their own presets to their account.

### 3.8 Camera

- A perspective camera with a narrow field of view, fixed yaw near 45° and an elevated pitch angle, which gives an isometric look while keeping depth cues for ball height.
- It frames a weighted point between the ball and the controlled player, looks ahead in the direction of play, and zooms out as the action spreads.
- Shake and brief zoom on power shots and signature powers. These are cosmetic and never pause the simulation, so they behave the same online.

## 4. Architecture

### 4.1 Technology

| Area | Choice | Notes |
|---|---|---|
| Engine | Babylon.js | WebGPU when available, automatic fallback to WebGL 2 |
| Language | TypeScript, strict mode | Shared across client, server and simulation |
| Physics | Havok (WASM) | Runs in the browser and in Node under Babylon's headless `NullEngine` |
| Build | Vite, pnpm workspaces | |
| UI | React with a small store (Zustand) | DOM overlay on the canvas |
| Multiplayer | Colyseus on Node.js | Server is authoritative |
| Backend | Supabase | Auth, Postgres with row-level security |
| Assets | Blender to glTF (`.glb`), Mixamo animations | One shared skeleton for all characters |
| Tests | Vitest, Playwright | |
| CI | GitHub Actions | Lint, typecheck, unit tests, browser smoke test, build |

### 4.2 Repository layout

```
apps/
  client/      Vite + React + Babylon renderer, input, audio
  server/      Node + Colyseus rooms, matchmaking, Supabase writes
packages/
  sim/         Match simulation: rules, movement, ball, abilities, powers, bots
  protocol/    Message types, snapshot encoding, shared constants
  content/     Characters, powers and stadiums as validated data
assets/        Blender sources (Git LFS) and exported .glb files
supabase/      Migrations and row-level security policies
e2e/           Playwright tests
```

### 4.3 Design rules

These five rules are what make offline, online and bots share one codebase. They apply from the first commit.

1. **The simulation is separate from rendering.** `packages/sim` has no DOM, no rendering and no wall-clock access. It advances with `step(state, inputs)` at a fixed 60 Hz.
2. **All randomness is seeded.** The simulation never calls `Math.random()` or `Date.now()`.
3. **Every actor is driven by the same command type.** Keyboard, bots and network messages all produce the same per-tick command for a character.
4. **The renderer only reads.** It interpolates between the last two simulation states and never writes back.
5. **Content is data.** Characters, powers and stadiums are loaded from `packages/content` and validated against a schema at load time.

### 4.4 Simulation and physics

- Characters are kinematic controllers moved by game code. Havok handles their collisions, but does not drive their movement, so controls stay responsive and tunable.
- Balls are Havok dynamic bodies. The simulation holds a list of balls, not a single ball, so "double ball" needs no special case.
- Boards, goals and stadium obstacles are static Havok bodies generated from the stadium data.
- Powers are implemented as timed effects with `onApply`, `onTick` and `onExpire` hooks, registered by id.
- Havok is accessed through a narrow `PhysicsWorld` interface inside `packages/sim`. If Havok proves hard to snapshot and re-simulate for prediction, the fallback is a small custom solver behind the same interface (see risk R1).

### 4.5 Networking

- **Offline:** the client runs the simulation locally. No server is involved.
- **Online:** the server runs the simulation at 60 Hz and broadcasts snapshots at 30 Hz. Both rates are starting values to tune.
- **Client prediction:** the client predicts only the character it controls, then reconciles against server snapshots by replaying unacknowledged inputs. Other characters and the ball are interpolated about 100 ms in the past. Kick animation and sound play immediately to hide latency.
- **Transport:** Colyseus schema state carries slow-changing data (score, clock, pickups, active effects). Transforms go in a compact binary message, because schema patches are inefficient for values that change every tick.
- **Inputs:** each message carries a sequence number and the last few ticks of input, so a delayed packet does not drop a command.
- **Trust:** the server validates every input and never accepts positions from clients. Invisible opponents are left out of the snapshots sent to the other team, so the power cannot be defeated by reading network traffic.
- **Sessions:** reconnection within a grace period. A disconnected player is replaced by a bot until they return.

### 4.6 Bots

Bots are on the critical path, because even a human-controlled team has three AI teammates and an AI goalkeeper at all times.

- **Team layer:** picks a phase (attack, defend, loose ball) and assigns roles and formation positions.
- **Character layer:** utility scoring over a small action set (move to position, press, pass, shoot, tackle, collect pickup, use power), with steering behaviours for movement.
- **Goalkeeper:** a dedicated controller for positioning, dives and distribution.
- **Difficulty:** reaction delay, aim error and decision noise, not attribute cheating.
- Bots live in `packages/sim` and emit the same commands as humans, so they work unchanged on the server.

### 4.7 Client

- Babylon scene, camera rig, animation blending, particles and audio live in `apps/client`.
- React renders menus, team select, the stadium editor and the HUD. The HUD subscribes to a store updated a few times per second; React is never re-rendered per frame.
- Stylized look through a toon-shaded material with outlines, built once and shared by all characters.
- Assets are loaded per screen with a progress bar. Textures use KTX2 and meshes use meshopt compression.

### 4.8 Backend

- **Auth:** Supabase email and OAuth sign-in, plus anonymous guests.
- **Tables:** `profiles`, `matches`, `match_players`, `ratings`, `stadiums`.
- **Writes:** only the game server writes match results and ratings, using a service key that never reaches the browser. Row-level security lets a user read public data and edit only their own profile and stadium presets.
- **Rankings:** an Elo-style rating updated by the server after each ranked match, exposed through a leaderboard view.
- **Join flow:** the client sends its Supabase token when joining a room and the server verifies it.

### 4.9 Hosting

- Client as static files on a CDN host.
- Game server as a container in one region first, with more regions when player numbers justify it.
- Supabase hosted project with separate development and production instances.

## 5. Milestones

Each milestone ends with something playable. Art runs as a parallel track from M1, so gameplay is never blocked on assets; everything before M7 can use capsules and boxes.

| # | Milestone | Scope | Done when | Size |
|---|---|---|---|---|
| M0 | Foundations | Monorepo, TypeScript, lint, Vitest, Playwright, CI. Babylon boot with WebGPU and WebGL 2 fallback. Fixed-step loop. | CI is green and a deployed page shows an empty pitch. | S |
| M1 | Ball and one player | Pitch, boards, goals, ball physics, one character with move, sprint, pass and shoot. Camera rig. Input mapping. | One player can score. The same simulation runs headless in Node inside a Vitest test. | M |
| M2 | Full offline match | 5v5, player switching, tackles, dribble tricks, stamina, health, goalkeeper, bots, match clock, golden goal, HUD. | A full match against bots is playable from kick-off to result screen. | XL |
| M3 | Characters and powers | Attributes, four characters, effect system, orb and star pickups, four power-ups, four signature powers, team select screen. | Two different teams feel different to play, and every power works against bots. | L |
| M4 | Online multiplayer | Colyseus room, server simulation, prediction and reconciliation, snapshot encoding, quick match, private rooms, reconnection. | Two browsers play a full match at 100 ms simulated latency with no visible rubber-banding of the controlled character. | XL |
| M5 | Accounts and rankings | Supabase auth, profiles, match history, ratings, leaderboard, ranked queue. | A ranked result appears in both players' history and on the leaderboard. | M |
| M6 | Stadiums | Stadium schema, three presets, editor screen, saved presets, surface effects. | A player can create a stadium, save it and host a match in it. | M |
| M7 | Art, audio and polish | Final characters and animations, toon shading, effects, crowd, music and sound, menus, onboarding, settings, key rebinding. | No placeholder assets remain and a new player can finish the tutorial unaided. | XL |
| M8 | Beta and launch | Load and soak testing, balance pass, performance pass, error reporting, production deploy. | Performance and stability targets in section 7 are met. | M |

Sizes are relative effort, not dates. M2 and M4 carry the most technical risk.

## 6. Testing

- **Simulation unit tests (Vitest):** rules, attribute formulas, each ability and each power in isolation.
- **Scenario tests:** scripted inputs with a fixed seed, asserting outcomes such as "a full-charge shot from the centre circle reaches the goal".
- **Replay regression:** recorded input streams are re-run in CI and the final state hash is compared with the stored value.
- **Bot soak:** headless bot-versus-bot matches run in bulk to catch crashes and stuck states and to produce balance statistics per character and power.
- **Network tests:** headless clients against a local server with injected latency, jitter and packet delay, asserting bounded prediction error.
- **Browser tests (Playwright):** boot smoke test, menu flows, starting an offline match, joining an online match with two contexts. CI forces WebGL 2, because WebGPU in headless browsers is unreliable.
- **Manual playtests** at the end of every milestone, with notes turned into issues.

## 7. Targets

These are goals to measure against, not measured results.

| Area | Target |
|---|---|
| Frame rate | 60 fps at 1080p on a laptop with integrated graphics |
| Simulation step | Under 2 ms per tick on the server for one match |
| First load | Playable main menu in under 5 seconds on a 20 Mbps connection |
| Download size | Under 15 MB compressed for the first match |
| Online play | Playable up to 150 ms round-trip latency |
| Bandwidth | Under 20 kB/s per client |
| Stability | No crash or stuck match in 10,000 bot soak matches |

## 8. Risks

| # | Risk | Likelihood | Mitigation |
|---|---|---|---|
| R1 | Havok state is awkward to snapshot and re-simulate for client prediction. | Medium | Only the controlled character is predicted and it is kinematic. The `PhysicsWorld` interface allows swapping in a custom solver. Prove this in M1, before M4 depends on it. |
| R2 | Bot quality decides whether offline play and AI teammates are fun, and it is easy to underestimate. | High | Start bots in M2, not later. Use the soak harness to measure them. Ship three difficulty levels only when the middle one is beatable but not trivial. |
| R3 | WebSocket (TCP) stalls under packet loss. | Medium | Redundant inputs, interpolation buffer, and graceful extrapolation. Revisit WebTransport only if playtests show a problem. |
| R4 | Powers interact in unplanned ways (for example invisibility with double ball). | High | One effect system with explicit stacking rules, plus a pairwise interaction test matrix. |
| R5 | Stylized proportions break Mixamo auto-rigging and retargeting. | Medium | One shared skeleton, tested with a single character end-to-end in M1 before more are modelled. |
| R6 | Art volume exceeds capacity for a small team. | High | Six characters on one skeleton with shared animations. Signature powers are mostly effects, not new animation sets. |
| R7 | Performance differs between WebGPU and WebGL 2. | Medium | Test both paths in every milestone playtest. Keep the shader set small. |
| R8 | The game resembles its inspiration too closely. | Low | Original names, silhouettes, logo, colour palette, sounds and interface. Review before any public release. |
| R9 | Third-party licence terms (Havok plugin, Mixamo animations) restrict distribution. | Low | Read and record the current terms before M7. |
| R10 | Cheating in ranked play. | Medium | Authoritative server, input validation, rate limits, hidden-state filtering, server-only result writes. |

## 9. Next steps

1. Confirm or change the assumptions in section 2.
2. Build M0.
3. In M1, run the two proofs that reduce the most risk: the headless simulation in Node (R1) and one rigged, animated, toon-shaded character in the engine (R5).
