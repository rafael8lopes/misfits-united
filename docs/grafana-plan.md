# Misfits United — Grafana implementation plan

Use one Grafana Cloud dashboard to find out why a match slowed down. Check whether the machine ran low on resources, the simulation started late, a step or snapshot took too long, or players lost their connections. For failed joins, follow the error to the relevant logs and any sampled trace.

**Estimated effort** — Allow 5–10 hours of hands-on work for the first version, plus time to observe staging matches. Steps 1 and 2 provide a useful dashboard for the next playtest. Steps 3 and 4 add diagnostics and notifications. Apply the checks in step 5 before each production release.

Start with a [single Fly Machine](../fly.toml) in Paris, 256 MB of RAM and one room. Keep those limits, the game protocol and the browser build unchanged. Server measurements alone cannot establish player round-trip latency or frame rate. Measure those separately during the [friends playtest](../plan.md#55-v1-finish-line).

## Implementation status · 20 December 2026

[Setup and restore instructions](../ops/grafana/README.md) · [Test results and repeatable commands](../ops/grafana/verification.md) · [Dashboard](../ops/grafana/dashboard.json) · [Production rules](../ops/grafana/alerts.json)

The server has private metrics and opt-in OTLP. Fly collected 126 custom series from staging. The metrics-only match averaged 60.00 server steps and 30.00 snapshots per connected member per second. Across three instrumented staging matches, no full step exceeded 16.67 ms. The strict 2 ms simulation target remains open after 91 misses in 40,231 ticks. The staging rematch finished with the collector offline. Grafana OSS import, rule evaluation and a local notification drill passed.

Production is unchanged. Staging is stopped with private metrics enabled and OTLP off. This pass leaves Grafana Cloud ready for import and keeps the 12-member test local. Before release, complete the EU Cloud connection, staged log-to-trace and email checks, and the 12-member run from three real networks. Keep the saved alert rules paused until their data and routing are verified.

## What goes where

| Signal | Collection path | Use in Grafana Cloud |
|---|---|---|
| CPU, memory, restarts, network and HTTP | Existing Fly metrics → Fly Prometheus | Machine dashboard and alerts |
| Node.js and match metrics | Private server endpoint → Fly Prometheus | Game dashboard and alerts |
| Selected server logs and traces | OpenTelemetry SDK → Grafana Cloud over HTTPS | Loki, Tempo and Application Observability |

Query metrics in place. Fly can scrape a private endpoint every 15 seconds and supports external Grafana dashboards and alert rules. [Fly metrics guide](https://fly.io/docs/monitoring/metrics/)

Use direct export for logs and traces to keep another process off the game Machine. This can lose records during an outage. Revisit Grafana Alloy on separate infrastructure if buffering, centralized filtering or multiple game servers justify it. [Grafana Cloud export options](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/)

## 1. Connect Fly and establish a baseline

- [ ] Create or reuse a Grafana Cloud Free stack in the EU. Add a Prometheus data source at `https://api.fly.io/prometheus/<org-slug>/`. Store a dedicated, expiring, read-only Fly organization token in the secure `Authorization` header, preserving its `FlyV1` prefix. Keep deployment and shutdown credentials separate. Record the rotation date.
- [ ] Import the Fly dashboard. Filter every panel by the exact `app` value, either `misfits-united` or `misfits-united-staging`. Give production alerts a fixed selector independent of dashboard variables. Restrict stack access to people authorized to read the organization's metrics.
- [x] Record the [staging baseline](../ops/grafana/verification.md#fly-staging) before the app rename.
- [ ] Repeat the match on `misfits-united-staging`. Record Machine memory, CPU, outgoing traffic, client-observed snapshot rate and the client mix. Use the same input replay to benchmark simulation time locally before and after each change. Stop staging between tests.

**Done when** the machine panels agree with Fly's own dashboard over the same interval and staging traffic is absent from the production view. This step needs no game deployment.

## 2. Measure matches and connections

- [x] Add a server-only metrics module under `apps/server/src/observability/` using the [Prometheus Node.js client](https://github.com/prometheus/client_js). Start it from [index.ts](../apps/server/src/index.ts) when `SPF_METRICS_PORT` is set. Use a separate registry per server, close the listener on shutdown and keep local development and tests offline by default.
- [x] In [fly.toml](../fly.toml), set `SPF_METRICS_PORT = "9091"` under `[env]` and configure `[metrics]` for `/metrics` on port `9091`. Bind the listener to `0.0.0.0:9091` inside the Machine. Keep the public service on `2567` only. Expose a constant `spf_server_info` gauge even when idle, plus process RSS, heap, garbage collection and event-loop delay.
- [x] Add the measurements below and a basic dashboard for staging. Use fixed label values such as operation, outcome and role. Update counters and histograms in memory. Keep telemetry network calls, log writes and trace creation out of the 60 Hz input and simulation paths.

| Where | Measurements | Counting rule |
|---|---|---|
| [AdmissionServer](../apps/server/src/admission.ts) | Attempts and rejections by HTTP or upgrade, with 429 and 503 separated | Count at the admission decision, before the one-minute log totals reset. |
| [GameRoom](../apps/server/src/game-room.ts) | Open rooms, connected players and spectators, join outcomes, drops, successful reconnects and expired seats | Exclude reserved seats from connected counts. Count a drop once even if it later becomes a leave. |
| [RoomCore](../apps/server/src/room-core.ts) | Active matches, starts, completions, abandonments, time between ticks and `spf_step_seconds` for the whole step | Measure only while playing. Reset timing on rematch. Separate a late callback from a slow step. |
| [MatchSession](../apps/server/src/match-session.ts) and `GameRoom` outbox | `spf_simulation_seconds` around `session.tick()`, snapshot build time, payload bytes and send count | Time snapshot work separately. Count bytes handed to connected recipients, including spectators. |

Use seconds for duration histograms, with buckets at 0.5, 1, 2, 4, 8, 12, 16.67, 25, 50 and 100 ms. The [project target](../plan.md#7-targets) is under 2 ms for simulation. The full 60 Hz step has about 16.67 ms between ticks. Track snapshot bytes per connected recipient per second as a lower bound on bandwidth. Check the 20 kB/s per-client target with actual staging client traffic.

**Done when** a match shows about 60 steps per second and each connected recipient gets about 30 snapshots per second. Reconnecting restores the connected count, disposal returns room and connection gauges to zero, and public requests cannot read the metrics.

## 3. Add logs and traces

- [x] Add a separate `SPF_OTLP_ENABLED` switch. Initialize the OpenTelemetry SDK before the server loads, test the [Node 22 ESM and tsx startup](../Dockerfile), and disable duplicate metric export.
- [ ] Configure `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`. Store `OTEL_EXPORTER_OTLP_HEADERS` as a Fly secret with a separate [stack token](https://grafana.com/docs/grafana-cloud/platform/security-and-account-management/security-and-access/authentication-and-permissions/access-policies/) per environment scoped to `logs:write` and `traces:write`.
- [x] Set `service.name=misfits-united-server`, environment, Fly app and region. Trace matchmaking HTTP requests with normalized routes and add short, explicitly named spans for room creation, joins, match starts and reconnect handling. Exclude health checks and scrapes. Start with all traces in staging and 10% in production. Count every outcome in metrics regardless of [trace sampling](https://opentelemetry.io/docs/concepts/sampling/).
- [x] Count unexpected exceptions once in `spf_server_errors_total` by operation. Forward structured admission summaries, lifecycle events and server errors. Keep local console output for troubleshooting. Isolate the [JavaScript logs SDK](https://opentelemetry.io/docs/languages/js/#status-and-releases) behind a small adapter while it is in development.
- [x] Allow only known fields and bounded error categories across all signals. Omit IPs, nicknames, room codes, IDs from game sessions, tokens, headers, raw URLs, payloads and unsanitized exception text. Keep trace IDs in log metadata only.
- [x] Bound queue size, retries and shutdown time. Drop excess records and count losses. A missing secret, exporter failure or failed metrics bind must leave the game playable and produce a rate-limited local warning.
- [ ] Enable [trace metrics generation](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/application-observability/manual/) and link Loki logs to Tempo by trace ID.

**Done when** a staged join failure can be followed from log to trace, a test containing fake sensitive values leaves none in exported data, and a match completes with the exporter unreachable.

## 4. Build dashboards and test alerts

- [x] Save sanitized dashboard JSON, alert definitions and import instructions under `ops/grafana/`. Keep destination addresses and credentials in Grafana. Show machine pressure, event-loop delay, p50/p95/p99 step and simulation time, snapshot cost, bandwidth, room occupancy, rejections and reconnect outcomes on a shared time axis.
- [x] Verify dashboard restoration, idle suppression, and the [staging drill](../ops/grafana/staging-check.json) firing and resolving against local Grafana with a private test webhook.
- [ ] Configure an [email contact point](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/). Begin with the following proposed rules and tune them after playtesting. Include a dashboard link and first check in each notification.

| Signal | Initial condition | First check |
|---|---|---|
| Missing production telemetry | No fresh `spf_server_info` for 3 minutes | Check the Fly incident flag, Machine state, scrape endpoint and token expiry. |
| Memory pressure | Under 15% available for 5 minutes | Compare process RSS with heap and GC activity. |
| Slow match | During play, p99 full step above 16.67 ms for 1 minute | Compare simulation, snapshots and event-loop delay. |
| Admission or connection spike | At least 10 rejections or 3 unexpected drops in 5 minutes | Separate rate limits, full rooms, reconnects and expired seats. |
| Server errors | At least 3 unexpected exceptions in 5 minutes | Group errors by operation and check logs and any linked traces. |

Use this [histogram query](https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile) for the production p99 step time in milliseconds. Gate the lag rule on an active match.

```promql
1000 * histogram_quantile(0.99,
  sum by (le) (rate(spf_step_seconds_bucket{app="misfits-united"}[1m]))
)
```

Use the full population of measurements for alerts. Hide idle match percentiles, handle [data source errors](https://grafana.com/docs/grafana/latest/alerting/fundamentals/alert-rule-evaluation/nodata-and-error-states/) separately and keep the intentionally stopped staging Machine out of production alerts. Grafana only sends notifications. The [Fly emergency shutdown](fly-emergency-shutdown.md) retains its own traffic and spending checks, incident handling and recovery.

**Done when** a staging-only test rule fires and resolves, an idle room produces no lag alert and the dashboard can be restored from the saved files.

## 5. Verify, release and roll back

- [x] Extend the [room tests](../apps/server/src/game-room.test.ts) and [admission tests](../apps/server/src/admission.test.ts) with a fake clock, isolated registry and local export receiver. Cover drops, expiry, rematches, shutdown, rejected joins, redaction and exporter failure. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` with no cloud credentials.
- [x] Compare the baseline, private metrics and OTLP with a loopback collector on the same staging Machine. Verify a rejected join, reconnects, a rematch with the collector unavailable and cleanup. Check a full room, bots, reconnects and rematches locally.
- [ ] Repeat with Grafana Cloud export on the same staging Machine. Test a [12-member room](../packages/protocol/src/messages.ts) with eight players and four spectators across at least three client IPs to respect the [five-socket limit](../apps/server/src/admission.ts). Repeat with bots, a forced reconnect and rematches. Record peak memory, tick timings, bandwidth and export losses. Investigate missed targets, increasing memory or changed gameplay before release. Stop staging afterward.
- [x] [Project monthly usage](../ops/grafana/verification.md#monthly-usage-estimate) from the test.
- [ ] Review actual usage after the first week. Check Fly outbound usage and the [Grafana Free limits](https://grafana.com/pricing/) of 50 GB each for logs and traces, 10,000 active metric series and 2,232 Application Observability host hours per month. Include series generated from traces. Lower sampling or log volume if needed. Keep aggregate game metrics available.
- [ ] Release metrics first, then logs and traces after staging verification. [Stage Fly secrets](https://fly.io/docs/apps/secrets/) and use the [guarded deployment from main](../.github/workflows/ci.yml) between matches. A restart loses active rooms. Verify `/__healthcheck`, fresh metrics and one test join after each release.
- [ ] **Rollback** — Disable OTLP first and deploy through the same workflow. If metrics cause the regression, revert the metrics listener and Fly scrape configuration together. Pause affected alerts during rollback, keep Fly's built-in metrics available and verify a fresh match before restoring alerts.
