# Match server verification

The [dashboard and rules](README.md) were tested in local Grafana. The staging data below comes from Fly Prometheus and real Colyseus clients. The staging Machine is stopped with private metrics enabled and OTLP disabled. Production is unchanged. The Cloud import is ready. This verification used three clients on Fly and kept the 12-member test local.

**Timing result.** All 40,231 measured staging steps finished within 16.67 ms. The simulation alone exceeded 2 ms on 91 ticks (0.23%). The [dashboard preview](preview.png) shows the early spike in the metrics-only match. Investigate it before treating the simulation target as met.

## Fly staging

One shared CPU, 256 MB, Paris, one room. Each match had two scripted outfield players, six outfield bots, two goalkeepers and one spectator. The clients sent the same movement pattern at 60 Hz. Live matches use a random seed and wall-clock input delivery. Compare the two protocol 9 runs for the closest match, and use the fixed replay below for identical inputs.

| Server | UTC match window | Client ticks/s | Snapshots/s per client | Message bytes/s per client | Mean busy CPU | Minimum available RAM | Mean eth0 sent |
|---|---|---:|---:|---:|---:|---:|---:|
| Original image, protocol 8 | Dec 18 2026, 20:05:12–20:09:01 | 59.98 | 29.99 | 6,406–6,413 | 5.49% | 87.62 MiB | 29.17 kB/s |
| Current image, monitoring off | Dec 19 2026, 16:15:46–16:19:16 | 59.98 | 29.99 | 6,413–6,416 | 5.94% | 88.19 MiB | 28.70 kB/s |
| Same image, metrics on | Dec 19 2026, 16:20:49–16:25:03 | 59.98 | 29.99 | 6,373–6,374 | 7.83% | 79.98 MiB | 29.24 kB/s |

Fly windows exclude the first minute of play. Samples were taken every 15 seconds at 20:06:15–20:09:00, 16:16:50–16:19:05 and 16:21:55–16:24:55 respectively. CPU and network use one-minute counter rates. Client message bytes include Colyseus messages and exclude WebSocket framing, TLS and IP overhead. The early test client counted readiness traffic too. The current tool starts counting at kickoff. Machine traffic includes other services and scrapes.

**What changed with metrics.** The current image used 1.90 percentage points more of a core and had 8.20 MiB less minimum available memory in the monitored run. These are observations from one pair of matches. The monitored Machine retained at least 38% available memory. RSS peaked at 112.55 MiB over the full scrape window and ended at 109.41 MiB. Both modes returned `OK` from `/__healthcheck` and 404 for public `/metrics`.

**Gameplay and timing.** Fly collected 126 custom series, including a constant `spf_server_info`. The match produced 15,258 steps and 22,887 snapshot sends totaling 4,623,010 payload bytes. Server rates averaged 60.004 steps/s and 30.004 snapshots/s per recipient in steady play. Player, spectator, match and room gauges returned to zero. There were no unexpected errors or drops.

| Check | Observation | Interpretation |
|---|---|---|
| Full step | Mean 0.350 ms in steady play. Peak one-minute p99 3.60 ms including kickoff. No step above 16.67 ms. | The full step stayed within the 60 Hz budget. |
| Simulation | Mean 0.143 ms in steady play. Peak one-minute p99 2.40 ms early, then at most 1.53 ms after the first minute. | 49 of 15,258 ticks exceeded 2 ms (0.32%). The strict target remains open. |
| Snapshot construction | Mean 0.155 ms in steady play. Peak one-minute p99 2.60 ms including kickoff. | Construction excludes sends. The full step includes both. |
| Scheduling | Mean interval 16.67 ms. 587 of 15,257 intervals exceeded 25 ms. None exceeded 50 ms. Event loop p99 peaked at 4.06 ms. | Gaps and catch-up steps can coexist with 60 steps/s. A gap does not establish a slow simulation. |

The first 2,982 ticks account for 27 of the 49 simulation misses (0.91% vs 0.18% thereafter). GC p99 also rose during startup. This is consistent with warm-up but does not establish the cause. Check the first minute and a warm rematch separately. Fly reported no CPU throttling in the observed series. Colyseus uses an accumulator and a timer for fixed steps. [Node truncates fractional timer delays](https://nodejs.org/download/release/v22.16.0/docs/api/timers.html#setintervalcallback-delay-args), so a 16 ms callback may arrive before another 16.67 ms step is due. The estimated 43–44 ms interval p99 falls within a wide 25–50 ms bucket. [Prometheus interpolates classic histogram quantiles](https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile). Use **Ticks over budget** for the measured fractions.

## Staging export and outage

On Dec 20, a loopback OTLP receiver in the staging Node process accepted the first match's records and closed after its completion. This exercises the real SDK, serialization, queues and connection failure. It does not measure internet transit to Grafana Cloud. The same three clients then played a rematch. Each match included one forced disconnect and recovery.

| UTC window | Test receiver | Client ticks/s | Snapshots/s per client | Message bytes/s per client | Peak p99 full step / simulation | Lost logs / spans |
|---|---|---:|---:|---:|---:|---:|
| 09:28:17–09:31:35 | Accepting | 59.98 | 29.14–29.99 | 6,202–6,353 | 3.23 / 1.96 ms | 0 / 0 |
| 09:31:39–09:35:17 | Closed | 59.98 | 29.23–29.99 | 6,185–6,313 | 0.97 / 0.50 ms | 8 / 2 |

- One incompatible join was rejected before kickoff. Fly counted the version mismatch separately from unexpected exceptions. The receiver accepted 1,348 bytes of log bodies and 1,879 bytes of trace bodies. The rejection appeared in both signals. The local SDK test verifies that the sampled log and span share a trace ID. The final Loki-to-Tempo link awaits Cloud import.
- The reconnecting client missed snapshots while offline. Fly recorded two drops, two reconnects, no expiries, two completed matches and zero server errors. Occupancy returned to zero. The public metrics path returned 404 and the game passed its health check after the outage.
- The first match had 30 simulation misses in 11,884 ticks (0.25%). The warm rematch had 12 in 13,089 (0.09%). No full step exceeded 16.67 ms across all 24,973 ticks. Across both matches, available Machine memory stayed above 70.9 MiB. RSS rose from 106.57 to 119.51 MiB and leveled off through the final samples. Heap peaked at 36.75 MiB and fell after GC. Repeat over a longer series of matches before drawing a conclusion about long-term memory use.
- Mean busy CPU and eth0 output were 5.76% and 29.53 kB/s from 09:29:30–09:31:30, and 5.37% and 29.09 kB/s from 09:32:45–09:35:15. These are separate games on shared CPU. The observed difference does not isolate exporter cost.

**Test interruption.** Connectivity to the test driver was lost before the first attempted outage match began. Staging stayed online from Dec 19 16:26 UTC until Dec 20 08:39 UTC. The available scrapes showed zero connected members, rooms, steps and server errors throughout the idle interval. The Machine was stopped and the test environment values removed. The successful retry had a 660-second runtime limit on the Machine itself. At 09:36 UTC, the original startup command and restart settings were restored and the stopped state verified.

## Fixed replay

On Node 22.24.0, macOS arm64, seed 7, each run warms up for one match and records three more. Times below are the median of those three p99 values. The replay has an in-memory outbox. Compare timings on the same host. The state hash, ticks and packet counts are the correctness checks.

| Players + spectators | Final hash | Ticks | Payload B/s per recipient | Simulation p99 before / off / metrics | Full step p99 before / off / metrics |
|---|---|---:|---:|---:|---:|
| 2 + 1 | `cefe5bfc` | 13,396 | 6,069 | 0.019 / 0.017 / 0.017 ms | 0.032 / 0.029 / 0.030 ms |
| 8 + 4 | `098c2d5c` | 14,520 | 6,179 | 0.017 / 0.012 / 0.017 ms | 0.103 / 0.059 / 0.111 ms |

Before instrumentation, with instrumentation disabled and with metrics enabled, all runs gave the same hash, number of ticks, bytes and 30 snapshots/s per recipient for each client mix.

```sh
cd apps/server
node --import tsx tools/replay.ts
node --import tsx tools/replay.ts --metrics
node --import tsx tools/replay.ts --full
node --import tsx tools/replay.ts --full --metrics
```

## Full room on loopback

The Node 22 entry point served eight players and four spectators over real local sockets. Three simulated proxy address groups exercised admission in groups of four. A separate run used three client processes and validated the invitation, readiness, forced reconnect, rematch and disposal flow. There was no change to the deployed five-socket limit.

The table uses short matches of 12 seconds plus kickoff and extra time, 74 seconds per match. RSS was sampled every half second. The OTLP tests each included an incompatible join, a forced drop and recovery per match and a rematch. The receiver accepted HTTP/protobuf or was deliberately unreachable. Loss counts are from the last scrape before shutdown.

| Mode | Matches | Steps/s | Snapshots/s per client | Mean step | Peak observed RSS | Lost logs / spans |
|---|---:|---:|---:|---:|---:|---:|
| Off | 1 | 59.99 | 30.00 | Unmeasured | 128.73 MiB | Unmeasured |
| Metrics | 1 | 60.00 | 30.00 | 0.379 ms | 128.47 MiB | 0 / 0 |
| Metrics and OTLP | 2 | 59.98 | 29.91–29.99 | 0.438 ms | 136.53 MiB | 0 / 0 |
| Receiver unavailable | 2 | 59.99 | 29.93–30.00 | 0.423 ms | 141.14 MiB | 21 / 31 |

Both exporter runs completed all 8,880 ticks, recorded two successful reconnects, and returned occupancy and active matches to zero. The game and scrape sockets closed on shutdown. Five simulation ticks with the receiver and one without it exceeded 2 ms. No full step exceeded 16.67 ms. The two runs reached at most 6.42 kB/s per WebSocket client. Local RSS includes the macOS runtime and should be compared only with other local runs.

## Grafana and regression checks

- Lint, type checking and build passed. All 319 workspace tests, 21 Chromium tests and 15 Python tests passed, including the optional Prometheus checks. The SHA-256 digests of all 94 browser build files matched the pre-instrumentation build.
- Imported the dashboard and all rules into a disposable Grafana OSS 13.4.0 instance. A second restore left all resources unchanged. Tested staging and production selectors with Prometheus 3.17.0, inspected the dashboard in Chromium and checked the staging drill firing and resolving with a loopback webhook. The slow-match rule fired after its pending period and resolved on idle. These tests used synthetic input with a shortened local evaluation interval. Saved rules remain paused at 30 seconds.
- Queried Fly over the recorded staging interval. All 51 panel queries and seven rule expressions parsed and ran. Machine and game series appeared under staging. Production returned no custom server sample. The staging rule followed the active match and cleared at full time. The six other expressions evaluated to zero when pointed at that same staging window for verification.
- From the repository root run `python3 -m unittest discover -s scripts`. With `promtool` on PATH this also parses the saved queries and exercises synthetic alert cases. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` with telemetry variables unset. The tests use isolated registries and local receivers. Check browser output against the baseline. No client or protocol code changed.

## Monthly usage estimate

These are capacity estimates from a short sample. Use the actual Fly and Grafana usage reports after the first week. Check [Grafana Cloud Free allowances](https://grafana.com/pricing/) again before rollout.

| Resource | Projection and assumptions |
|---|---|
| Fly network | A three-member match averaged 29,235 B/s on eth0. That is 6.31 GB over two hours of play daily for 30 days or 75.78 GB continuously. The 12-member replay alone produces 74,148 B/s of payload, or 16.02 GB at two hours daily. Machine counters include traffic with different billing treatment. |
| Logs and traces | Two full-room local matches sent 3,686 B of log bodies and 5,172 B of trace bodies over 148 seconds of play. Continuous repetition for 30 days gives about 65 MB of logs and 91 MB of traces at 100% sampling. Production samples 10% of traces. This excludes transport overhead, other applications and traffic bursts. Compare actual ingested bytes with the 50 GB allowance for each signal. |
| Metrics | Fly holds 126 custom series per server. Grafana queries them directly. The server sends no OTLP metrics. Budget separately for generated span metrics, service graphs and other usage against 10,000 active series. |
| Application Observability | One continuously running host for a 31-day month is 744 hours. Two would be 1,488 hours before other workloads, against 2,232 host hours. Staging normally stays stopped. |

For an illustrative [span metric](https://grafana.com/docs/tempo/latest/metrics-from-traces/span-metrics/span-metrics-metrics-generator/) estimate, five normalized HTTP routes × two statuses × two environments × 21 series per combination gives 420 series. This assumes a classic histogram with 16 finite bounds, infinity, sum, count and two counters. The [Cloud generator](https://grafana.com/docs/grafana-cloud/send-data/traces/configure/metrics-generator/) can use different buckets, dimensions and processors. Check actual active series including any service graph metrics. Restrict additional dimensions and reduce trace sampling or log volume if needed. Keep aggregate match metrics available.

## Repeat the socket tests

From `apps/server`, start the Docker entry point locally. Keep a test server in Fly proxy mode on a trusted network. Synthetic proxy headers are used only for the loopback test. Use a separate terminal for the client and stop the server after each run.

```sh
SPF_MAX_ROOMS=1 SPF_FLY_PROXY=1 SPF_METRICS_PORT=9091 node --import tsx src/index.ts
```

```sh
curl -fsS http://127.0.0.1:2567/__healthcheck
curl -fsS http://127.0.0.1:9091/metrics | promtool check metrics --extended
node --import tsx tools/playtest.ts --full --reject-join --reconnect --rematch
```

Omit `--full` for two players and a spectator. Omit `SPF_METRICS_PORT` for an unmonitored comparison. The receiver tests run without any cloud credentials in `pnpm --filter @spf/server test`. For an unreachable local collector, add the following settings to the server command with an unused loopback port and a dummy authorization value.

```sh
SPF_MAX_ROOMS=1 SPF_FLY_PROXY=1 SPF_METRICS_PORT=9091 SPF_OTLP_ENABLED=1 \
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318/otlp \
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20local-test \
node --import tsx src/index.ts
```

For staging, first confirm the intended Machine is stopped and there is no conflicting test. Bound the runtime on the Machine itself in case the driver loses connectivity. For the retry we saved the original configuration, kept automatic starts off, set the restart policy to `no` and prefixed the test process with `/usr/bin/timeout --signal=TERM --kill-after=10s 660s`.

Start staging explicitly, check health, allow an idle scrape, then run `node --import tsx tools/playtest.ts --staging --reject-join --reconnect --rematch`. Record the UTC interval and leave time for two final scrapes before stopping it. Restore the original startup command, restart policy and environment while stopped. Compare the saved settings with the actual configuration and confirm the state with `fly machine list -a super-power-football-staging`.

For a full staging room use three machines on **three different public IPs**. Run group 1 first. It prints a temporary invitation to standard error. Pass that code privately through `SPF_PLAYTEST_ROOM` to groups 2 and 3 within three minutes. Keep it out of saved reports. Run the same revision in each group.

```sh
# Network 1
node --import tsx tools/playtest.ts --staging --full --group=1 --reject-join --reconnect --rematch
# Network 2, with SPF_PLAYTEST_ROOM set
node --import tsx tools/playtest.ts --staging --full --group=2 --rematch
# Network 3, with SPF_PLAYTEST_ROOM set
node --import tsx tools/playtest.ts --staging --full --group=3 --rematch
```

Each group holds four sockets. Compare the reports with the same Fly interval, including peak RSS, GC, step and simulation p99, exact budget misses, per-member bytes, reconnects and export losses. Preserve the five-socket limit. Repeat with metrics only and with authorized Cloud export. Stop staging between runs.
