# Fly emergency shutdown

The **Fly emergency shutdown** workflow checks the production game every five minutes. Either threshold opens a GitHub incident and stops all Machines for `misfits-united`. Players lose active matches. The Cloudflare Pages site deploys independently. GitHub may delay scheduled runs, and Fly billing can lag by hours, so the final charge can exceed $4.

| Signal | Inclusive threshold | Source |
|---|---|---|
| HTTP traffic | 10,000 completed responses per rolling five minutes | Fly edge counter for the production app, all regions and HTTP statuses, evaluated every 30 seconds. Counts include rejections. WebSocket frames and connections closed before an HTTP response fall outside the measurement. |
| Monthly cost | 400 US cents | Fly's month-to-date app usage before credits, scoped to the production app and organization. The monitor compares fractional cents before rounding. |

## Move the guard to the new production app

Before switching, check for an open shutdown issue under the previous app name. Resolve any incident through the existing recovery workflow first. The guard matches exact issue titles and measures traffic and spending per app. Keep the previous checkpoint separate and account for usage from both apps during the transition.

Use a [deploy token](https://docs.fly.io/flyctl/cmd/fly_tokens_create_deploy) scoped to `misfits-united` for the production environment secret `FLY_API_TOKEN`. The organization read token can stay if it is valid for the same organization. Deploy from `main` between matches. Once the guard switches, monitor the previous Machine manually until you stop it.

Follow the checks below to verify the new app and its own checkpoint. [Update Grafana](../ops/grafana/README.md#update-an-existing-stack-after-the-fly-app-change) and confirm a match works before retiring the previous deployment.

## Enable monitoring

1. Deploy the updated production configuration from `main`. Check that every HTTP service has `autostart: false`. Production deployment, monitoring, and recovery share the GitHub Actions concurrency group `fly-production`.
2. Enable GitHub Issues. Set the **repository variable** `FLY_ORG` to the canonical organization slug (`rafael-lopes-521` for this deployment). Set the **production environment secret** `FLY_READ_TOKEN` to a Fly organization token with read access to metrics and billing. Preserve the token's authorization prefix. The existing `FLY_API_TOKEN` production secret provides Machine management and deploy access. For example, generate a read token with `fly tokens create readonly -o rafael-lopes-521 --expiry 2160h` and rotate it before expiry.
3. From Actions, run **Fly emergency shutdown** on `main` with **preflight**. This reads the issue list, Machine configuration, app traffic, and the current UTC billing period. It reports either threshold crossing or unavailable data. The billing response uses USD cents and reports date coverage at day resolution. Fly does not provide an intraday usage timestamp in this response.
4. After a successful preflight, set the **repository variable** `FLY_GUARD_ENABLED` to `true`. Run **monitor** once to verify the first scheduled check and checkpoint. This operation enforces both limits immediately. Keep workflow notifications enabled for monitoring failures.

## During an incident

The open bot-created issue titled `[Fly shutdown] misfits-united` holds the shutdown flag. Leave its title and open state intact. Scheduled runs stop any Machines that are still running, including after a partial shutdown. The production CI job checks the flag before each Fly deploy. Use that job for routine deployments.

The separate `[Fly monitor checkpoint] misfits-united` issue stores the last verified traffic window. Leave it open. Overlapping queries replay delayed windows. Missing, stale, partial, or invalid readings fail the check. A confirmed breach in the available data still triggers shutdown. Fly can omit the edge series for an idle app. Inspect the run and Fly metrics when a gap persists. During recovery, a few requests to the public health endpoint can produce fresh edge responses while the Machine stays stopped.

## Recover

Run **Fly emergency shutdown** manually on `main` and select **recover**. Both the latest five-minute traffic window and current monthly usage must be valid and below threshold. A billing incident usually remains active until the next UTC billing month. Recovery starts one Machine, checks for HTTP 200 and `OK` from `/__healthcheck`, verifies the Machine inventory, and closes the incident. A failed recovery keeps the flag and retries shutdown. Repeat **recover** after resolving the failure.

## Staging

The persistent app `misfits-united-staging` is separate from the production monitor. Start its Machine explicitly for future tests. To repeat the autostart check, confirm `/__healthcheck` returns 200, stop the staging Machine, request the same endpoint again, and verify a 503 and a `stopped` state with `fly machine list -a misfits-united-staging`. Leave the Machine stopped between tests.
