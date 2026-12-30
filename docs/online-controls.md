# Online controls

The server keeps two input samples in reserve, about 33 ms at 60 Hz. The browser smooths other players and free balls with six ticks of buffering, about 100 ms. Applying both delays to the local player made even a fast connection feel slow. At 100 ms round trip, the median wait for a move or turn in the buffered client view was 250 ms.

## What changes during play

- [The server queue](../apps/server/src/input-queue.ts) retires at most one extra redundant sample per step during normal recovery. It preserves action buttons, turns, stops and sprint transitions. The eight-command hard limit still applies. A gap counter tells the client when it needs a fresh starting point.
- [The match session](../apps/server/src/match-session.ts) acknowledges the last command it actually simulated in play. A repeat, a bot, a countdown or an arriving packet cannot advance that number. Only the controlling human receives the private motion fields in [protocol 11](../packages/protocol/src/snapshot.ts).
- [The client](../apps/client/src/local-prediction.ts) runs the [same movement and aim rules](../packages/sim/src/player-motion.ts) on rounded input. Each newer snapshot replaces its starting state, even when the acknowledgement stays the same. It replays up to 32 unacknowledged commands, independently of the three commands in a network packet. Small position corrections decay over several frames. Large corrections, knockdowns and phase changes take effect immediately. Stalls and disconnects discard stale prediction.
- The player marker, arrow and confirmed carried ball move together. The server's ball ID distinguishes the two balls during Double Ball. Releasing Shoot or pressing Pass holds that ball at the release point until the server responds. An accepted kick blends into the server's trajectory, a rejected kick can resume dribbling, and a steal ends the attachment. The server decides possession, contacts, powers, kicks and scores. The client presents match events once on the buffered timeline.

## Local measurements

[The deterministic test](../apps/client/src/control-latency.test.ts) runs the match session and browser match source through both binary codecs. Each cell below shows **median / 95th percentile in milliseconds** over 100 samples with varied clock offsets and snapshot phases. The clock starts on input sampling and ends when the view changes. Zero means the same simulation step. Rendering and physical display time are additional.

| Simulated round trip | Movement off | Aim off | Movement and aim on | Pass or shot flight, either setting |
| --- | --- | --- | --- | --- |
| 0 ms | 150 / 150 | 150 / 167 | 0 / 0 | 133 / 150 |
| 40 ms | 183 / 200 | 200 / 217 | 0 / 0 | 183 / 200 |
| 100 ms | 250 / 250 | 250 / 267 | 0 / 0 | 233 / 250 |
| 120 ms | 267 / 283 | 283 / 300 | 0 / 0 | 267 / 283 |

Keyboard-style and analog commands produced the same movement and aim percentiles. Pass and shoot were tested separately using the buttons common to both devices. All 4,800 replays responded. Across 240 unobstructed steps per team with eight steps of delay, the largest position error was 4.2 mm or less. A separate six-packet stall test recovered the normal reserve without an extra shot or a faster cooldown.

A full-room replay with eight players and four spectators finished with the same state hash `bb664e48` as revision `9011dab`. The median of three runs' 99th-percentile room step times was about 0.065 ms, up from 0.049 ms. No step exceeded 16.67 ms. Mean snapshot traffic per recipient rose from 6,179 to 6,828 bytes/s. These are local results with monitoring enabled. Production load and real-world network conditions can differ.

## Repeat the checks

```sh
VITE_CONTROL_SAMPLES=100 pnpm --filter @spf/client test control-latency.test.ts local-prediction.test.ts --reporter=verbose --silent=false
pnpm --filter @spf/server exec tsx tools/replay.ts --full --metrics
SPF_E2E_RTT=100 SPF_E2E_REPORT=1 pnpm --filter @spf/e2e test online.spec.ts -g 'first rendered' --workers=1 > controls.log
node e2e/control-report.mjs controls.log
```

[The browser test](../e2e/tests/online.spec.ts) records the first rendered marker movement, arrow turn and confirmed shot separately. Its attachment includes ping, frame and snapshot gaps, outstanding inputs and buffered ticks. Outstanding inputs include network travel. The default browser run uses SwiftShader and a synthetic controller. It checks the response frame, release angle and ball placement. One run per condition is a smoke test.

For the hardware check, use a foreground browser with GPU acceleration, set `SPF_E2E_HARDWARE=1` and add `--headed --repeat-each=100`. Run each delay separately with `SPF_E2E_RTT` set to 0, 40, 100 and 120. Keep the same scene and machine for each offline and online pair. Use separate logs for prediction on and off. Compare each input device and action separately. The target is an online 95th percentile within one 60 Hz frame (16.7 ms) of offline for movement and aim. Confirm the feel with physical controls in a friends match including contested shots, a reconnect and a rematch. That hardware playtest remains open.

## Release and rollback

1. Test the matching client and server from the same revision locally. Start `pnpm dev:server`, then run `pnpm --filter @spf/server exec tsx tools/check-join.ts` in another terminal. Use `VITE_ALLOW_DEV_SERVERS=true pnpm dev` for the playable client. Published previews always use the official server.
2. Schedule the paired update between matches. On a main-branch push, [CI](../.github/workflows/ci.yml) waits for the server deployment and a successful temporary lobby join with the new protocol and roster before publishing the web build. If the [incident guard](fly-emergency-shutdown.md) skips the server or the join fails, the client stays unpublished. Pull request previews remain independent. Old clients receive the existing version message and should refresh after both builds are live.
3. To restore fully buffered rendering on protocol 11, set the build variable `VITE_PREDICTION=false` and rebuild the client. The Pages job reads the matching Actions variable. Remove it and rebuild to enable prediction again. For a server or wire format failure, restore both builds from the previous matching revision. Verify a fresh join, a full match, reconnection, matching final scores and a rematch.
