# Misfits United match server

Use the **Fly app** selector to choose one environment, then drag over the slow part of a match. The dashboard uses UTC, a shared cursor and 15-second refreshes. The [verification record](verification.md) includes the staging intervals, measurements and remaining release checks. The [implementation plan](../../docs/grafana-plan.md) explains the targets.

| File | Purpose |
|---|---|
| [dashboard.json](dashboard.json) | Importable dashboard, UID `spf-server`. The default view is production. |
| [alerts.json](alerts.json) | Six paused production rules. Rejections and drops have separate notifications. |
| [staging-check.json](staging-check.json) | One paused drill that follows an active staging match. |
| [restore.py](restore.py) | Preview the import offline or create missing resources in an existing Grafana folder. |

<details>
<summary>Preview the match timing panels with staging data</summary>

Local Grafana replay of Fly query results from 19 December 2026. Only the app selector has been updated to show the new staging name. The simulation briefly crossed the 2 ms target near kickoff. Full steps stayed under 16.67 ms.

![Match timing for three connected members on staging](preview.png)

</details>

## Connect Fly

1. Use a private EU Grafana Cloud stack. Restrict access to people authorized to see the Fly organization's metrics. Dashboard selectors only filter what the panels display.
2. Create a dedicated, expiring read-only organization token with `fly tokens create readonly -o <org-slug> --expiry 2160h` in a private terminal. Record its owner, expiry and rotation date in the team's secret manager. Keep the deploy token and emergency shutdown token separate.
3. Add a **Prometheus** data source with server-side access, URL `https://api.fly.io/prometheus/<org-slug>/`, scrape interval `15s`, and the custom HTTP header `Authorization`. Store the entire `FlyV1 …` value as the secure header value. Leave Basic auth off. Save and test. [Fly metrics and authentication](https://fly.io/docs/monitoring/metrics/)
4. In Explore, check `fly_instance_memory_mem_available{app="misfits-united-staging"}` over a known match. Compare the same UTC window and units in Fly's dashboard. Check the custom signal with `spf_server_info{app="misfits-united-staging"}`. A stopped staging Machine has no fresh samples.
5. To rotate, put the new read token in the same secure header, test a query and a rule evaluation, then revoke the old token. Record the next rotation date. Never put tokens, notification addresses or exported data-source settings in Git.

## Import or restore

For just the dashboard, use **Dashboards → New → Import**, upload [dashboard.json](dashboard.json), map **Fly Prometheus** to the source above and keep the UID `spf-server`. If a dashboard already has that UID, compare it before choosing whether to replace it. The alert links depend on the UID and panel IDs.

For the dashboard and rules together, create a folder and note its UID and the data-source UID. Use the stack URL and [namespace](https://grafana.com/docs/grafana-cloud/learn-and-build/developer-resources/api-reference/http-api/apis/) from Grafana. Cloud namespaces are `stacks-<stack ID>`. Local Grafana's first organization uses `default`. The following example previews the targets without making requests.

```sh
python3 ops/grafana/restore.py --url https://example.grafana.net \
  --namespace stacks-123456 --folder game-ops --source fly-prometheus
```

Replace the example values. Run the same command with `--apply` to create missing resources. The script prompts privately for a short-lived **Grafana service account token** or reads `GRAFANA_SERVICE_ACCOUNT_TOKEN`. Give the account permission to read and create dashboards and alert rules in this folder and to query the data source. Use a token separate from Fly and OTLP. Revoke it after verification.

The script skips existing UIDs, preserves contact points and policies, and imports new rules paused. It can resume after a partial import. Check the folder and source of any skipped resources. Rules use the [Grafana alert rules API](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/alert-rules/). If the stack lacks `rules.alerting.grafana.app/v1beta1`, create Grafana-managed rules from the saved expressions in the UI. Use instant query **A**, threshold **B** above zero, and copy the duration, labels, first check and panel link from each file.

### Update an existing stack after the Fly app change

1. Keep the Fly Prometheus data source if both new apps are in the same organization and the read token is valid. In Explore, confirm fresh `spf_server_info` samples for each running app.
2. Export a backup of the dashboard and rules. Update the **Fly app** variable in dashboard `spf-server` to `misfits-united,misfits-united-staging` and save `misfits-united` as the default. Keep the dashboard UID and panel IDs.
3. Edit existing rules in place. The restore script skips them. Copy query **A** and the `app` label from [alerts.json](alerts.json) for all six production rules (`misfits-united`) and from [staging-check.json](staging-check.json) for the staging drill (`misfits-united-staging`). Keep rule UIDs and check any notification policies, silences and saved queries that filter by app.
4. Verify routing for `service=misfits-united-server` and each environment. [Test the staging notification](#route-and-test-alerts) and preview production rules against fresh data before enabling them. Older samples retain their original app label.

## Read a match

| Symptom | First comparison |
|---|---|
| Low rate or uneven motion | Compare **Time between tick starts**, **Full step** and **Event loop and garbage collection**. A long gap with cheap steps points to scheduling. Colyseus may run several fixed steps in one callback. |
| Expensive steps | Compare simulation, snapshot construction, connected members and total outgoing traffic. The full step includes handing messages to sockets. Snapshot construction measures an entire batch or a catch-up snapshot. |
| Memory falling | Compare available Machine memory, process RSS, heap and GC. Check whether RSS falls again after the room closes and look for exits. |
| Can't join | Compare HTTP and upgrade decisions, failed matchmaking requests, room creation and join outcomes. A failed POST can occur before a room exists. A 429 indicates a client limit. A 503 can indicate capacity. Avoid summing overlapping counters. |
| Unexpected exits | Compare drops with successful reconnects and expired reservations. A dropped member leaves the connected count immediately. A later expiry consumes the reservation without adding another drop. |
| Missing logs or traces | Check telemetry losses, the Fly secret and collector health. A zero loss count alone cannot show whether export is enabled. |

Rates and match percentiles use a rolling minute. The first minute includes partial play. Histograms interpolate within buckets, so use the sum divided by the count for a mean and the exact boundary buckets to check the fraction above budget. Match panels go blank when idle. At 60 Hz expect 30 snapshots per connected member per second. Payload bytes exclude framing and other traffic. Use client observations for the 20 kB/s check and measure browser frame rate and round-trip latency separately.

## Enable logs and traces after metrics

Use Node.js 22.15 or later for the OpenTelemetry SDK. The staging tests used the Node 22 Docker image.

| Setting | Value |
|---|---|
| `SPF_METRICS_PORT` | `9091` on Fly, unset for offline development. Only the game service on `2567` is public. |
| `SPF_OTLP_ENABLED` | Unset by default. Set to `1` or `true` for direct export. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | The stack's HTTPS **base** endpoint, usually ending in `/otlp`. The server appends `/v1/logs` and `/v1/traces`. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` |
| `OTEL_EXPORTER_OTLP_HEADERS` | Fly secret with the generated `Authorization=Basic%20…` header. The adapter accepts one authorization header. |

Use the [Cloud OTLP setup](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/) to issue a separate stack-scoped token per environment with only `logs:write` and `traces:write`. Supply the header through a secret manager. With the endpoint and header loaded privately in the shell, stage them for the next staging deployment. Keep shell tracing off.

```sh
(
  set +x
  printf 'OTEL_EXPORTER_OTLP_HEADERS=%s\nOTEL_EXPORTER_OTLP_ENDPOINT=%s\n' \
    "${OTEL_EXPORTER_OTLP_HEADERS:?}" "${OTEL_EXPORTER_OTLP_ENDPOINT:?}"
  printf 'OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf\nSPF_OTLP_ENABLED=1\n'
) | fly secrets import --stage --app misfits-united-staging
```

Check the [Fly secrets workflow](https://fly.io/docs/apps/secrets/) before deploying. Staging secrets take effect on a subsequent Machine update. The service name is `misfits-united-server`. The server sets environment, Fly app and region from the Machine, samples all staging traces and 10% of production traces, and exports no OpenTelemetry metrics. The Fly counters cover all outcomes.

Enable [trace metrics generation](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/application-observability/manual/) for Application Observability. In Loki's [derived fields](https://grafana.com/docs/grafana/latest/datasources/loki/configure/), use **Label**, match `^trace_id$`, select Tempo as the internal link and enter `${__value.raw}` as the query. Keep trace IDs in structured metadata. In Explore, filter the service and check the environment on a failed join.

```logql
{service_name="misfits-united-server"} | deployment_environment_name="staging" |~ "room.join|matchmaking.failed|server.error"
```

Follow the trace link from the rejected join log and check the bounded outcome. An HTTP failure and a WebSocket room rejection have distinct spans. An unsampled log has no trace link. No session identifiers are needed. Check exported fields for nicknames, addresses, client IDs, room codes, headers, raw URLs, request bodies and exception text before enabling production export.

Each signal queues up to 128 records, sends at most 32 per request, and has one request in flight. Normal drains run every two seconds with a two-second request timeout. Selected temporary HTTP failures get at most one retry. Shutdown allows 1.5 seconds to flush. Failed or rejected records increase `spf_telemetry_dropped_total`. There is no durable buffer. A missing secret disables export, and a failed metrics bind disables the private listener. The game continues in either case.

## Route and test alerts

Create an approved [email contact point](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/) in Grafana. Enable resolved messages. Route `service=misfits-united-server` by `environment` and keep test recipients separate. Keep the default dashboard and panel links plus the summary and first check in the notification. If using a custom template, include `DashboardURL`, `PanelURL` and the description for each alert. Route `DatasourceError` separately. Fly query failures need a different investigation from an absent game scrape.

1. Leave production paused. Enable only **Staging notification test**. Start staging explicitly, wait for a fresh scrape, then play a match. Confirm a firing notification. Select the staging app when following the dashboard link.
2. Finish the match and wait for a zero active-match sample and a resolved notification. Verify the step alert stays quiet while idle. Pause the drill and stop staging. The drill has no dependency on a running production Machine.
3. After the metrics release, check the production selector and preview each rule. Enable the production rules only after the new series are visible. All evaluate every 30 seconds. Missing telemetry uses an explicit three-minute absence window. Memory and slow steps have pending periods of five minutes and one minute. Counts use rolling five-minute increases. The [plan](../../docs/grafana-plan.md#4-build-dashboards-and-test-alerts) lists thresholds and first checks.

## Release and rollback

Use the [guarded deployment from main](../../.github/workflows/ci.yml) between matches. A restart loses active rooms. Release private metrics first. After staging acceptance, stage separate production OTLP credentials and enable export in a later release. After each deploy check `/__healthcheck`, a fresh scrape, one join, room disposal and that public `/metrics` does not expose metrics.

For rollback, pause affected alerts, stage `SPF_OTLP_ENABLED=0` and deploy through the same workflow. If metrics are responsible, revert the private listener and both Fly metrics settings together. Verify another match and built-in Fly metrics before restoring relevant alerts. Grafana sends notifications only. The [Fly emergency shutdown](../../docs/fly-emergency-shutdown.md) continues to control incident handling and recovery.
