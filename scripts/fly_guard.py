"""GitHub Actions entry point for the production Fly emergency shutdown."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

APP = "misfits-united"
INCIDENT = f"[Fly shutdown] {APP}"
CHECKPOINT = f"[Fly monitor checkpoint] {APP}"
STEP = 30
REQUEST_LIMIT = 10_000
CENTS_LIMIT = 400
COUNTER = f'fly_edge_http_responses_count{{app="{APP}"}}'
# Include every status. Suppress stale windows when the proxy stops reporting.
QUERY = f"sum(increase({COUNTER}[5m])) and on() (time() - max(timestamp({COUNTER})) <= 120)"


def run(*args, **kwargs):
    return subprocess.check_output(args, text=True, timeout=180, **kwargs)


def utc(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc)


def number(value):
    if isinstance(value, bool):
        raise ValueError("unexpected boolean reading")
    value = float(value)
    if not math.isfinite(value) or value < 0:
        raise ValueError("expected finite nonnegative reading")
    return value


def billing(now):
    today = utc(now).date()
    org = os.environ["FLY_ORG"]
    env = dict(os.environ, FLY_API_TOKEN=os.environ["FLY_READ_TOKEN"])
    report = json.loads(run("flyctl", "billing", "usage", "--by", "app", "--app", APP,
                            "-o", org, "--from", today.replace(day=1).isoformat(),
                            "--to", today.isoformat(), "--json", env=env))
    if (report["start_date"] != today.replace(day=1).isoformat()
            or report["end_date"] != today.isoformat() or report["organization"] != org
            or report["group_by"] != "app" or report["filter"]["app"] != APP
            or report.get("currency", "USD") != "USD"):
        raise ValueError("unexpected billing period, currency or app filter")
    row, = [r for r in report["usage"] if r["app"] == APP and r["organization"] == org]
    return number(row["usage_cents"])


def metrics(start, end):
    org = quote(os.environ["FLY_ORG"], safe="")
    token = os.environ["FLY_READ_TOKEN"]
    auth = token if token.startswith(("FlyV1 ", "Bearer ")) else "Bearer " + token
    params = urlencode(dict(query=QUERY, start=start, end=end, step=STEP))
    req = Request(f"https://api.fly.io/prometheus/{org}/api/v1/query_range?{params}",
                  headers={"Authorization": auth})
    with urlopen(req, timeout=25) as response:
        return json.load(response)


def traffic(start, end):
    peak, when = 0, end
    errors = []
    # Bound each range request, even after a long scheduling delay.
    deadline = time.monotonic() + 150
    for last in range(end, start - 1, -86400):
        if time.monotonic() >= deadline:
            errors.append("traffic backfill timed out")
            break
        first = max(last - 86400 + STEP, start)
        try:
            data = metrics(first, last)
            if data["status"] != "success" or data["data"]["resultType"] != "matrix":
                raise ValueError("unexpected metrics response")
            if data.get("isPartial") or data.get("warnings"):
                errors.append("partial metrics response")
            if len(data["data"]["result"]) != 1:
                raise ValueError("missing or ambiguous app traffic series")
            series, = data["data"]["result"]
            seen = set()
            for stamp, raw in series["values"]:
                if stamp < first or stamp > last or (stamp - first) % STEP or stamp in seen:
                    raise ValueError("invalid metrics timestamp")
                count = number(raw)
                seen.add(stamp)
                if count > peak:
                    peak, when = count, stamp
            if len(seen) != (last - first) // STEP + 1:
                errors.append("missing or stale traffic samples")
        except Exception as exc:
            errors.append(f"traffic: {exc}")
    return peak, when, errors


def gh(method, path, body=None):
    cmd = ["gh", "api", "--method", method, f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}"]
    if body is not None:
        cmd.extend(["--input", "-"])
    return json.loads(run(*cmd, input=json.dumps(body) if body is not None else None))


def issue(title):
    page = 1
    while True:
        rows = gh("GET", f"issues?state=open&creator=github-actions%5Bbot%5D&per_page=100&page={page}")
        for row in rows:
            if row["title"] == title and "pull_request" not in row:
                return row
        if len(rows) < 100:
            return None
        page += 1


def write_issue(title, body, existing=None):
    if existing:
        return gh("PATCH", f"issues/{existing['number']}", {"body": body})
    return gh("POST", "issues", {"title": title, "body": body})


def machines():
    rows = json.loads(run("flyctl", "machine", "list", "--app", APP, "--json"))
    if not isinstance(rows, list) or not rows:
        raise ValueError("expected at least one production Machine")
    for row in rows:
        if not row["id"] or not row["state"]:
            raise ValueError("incomplete Machine inventory")
    return rows


def manual_start_only(rows):
    for row in rows:
        services = row["config"]["services"]
        if not services or any(s.get("autostart") is not False for s in services):
            raise ValueError("deploy fly.toml with proxy autostart disabled")


def stop_all():
    errors = []
    for row in machines():
        if row["state"] != "stopped":
            try:
                run("flyctl", "machine", "stop", row["id"], "--app", APP)
            except Exception as exc:
                errors.append(str(exc))
    rows = machines()
    if any(row["state"] != "stopped" for row in rows):
        raise RuntimeError(f"shutdown incomplete: {errors}")
    manual_start_only(rows)


def start_one():
    rows = machines()
    manual_start_only(rows)
    machine = min(row["id"] for row in rows)
    run("flyctl", "machine", "start", machine, "--app", APP)
    for _ in range(12):
        try:
            with urlopen(f"https://{APP}.fly.dev/__healthcheck", timeout=4) as response:
                if response.status == 200 and response.read(64).strip() == b"OK":
                    active = [(r["id"], r["state"]) for r in machines() if r["state"] != "stopped"]
                    if active == [(machine, "started")]:
                        return
        except OSError:
            pass
        time.sleep(3)
    raise RuntimeError("recovery health check failed")


def guard(mode):
    errors = []
    try:
        incident = issue(INCIDENT)
    except Exception as exc:
        if mode != "preflight":
            raise
        incident = None
        errors.append(f"GitHub issue access: {exc}")
    if mode == "deploy":
        if incident:
            print(f"Skipping Fly deploy during incident #{incident['number']}")
        else:
            subprocess.run(["flyctl", "deploy", "--app", APP, "--remote-only", "--ha=false"], check=True)
            if output := os.getenv("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as stream:
                    print("deployed=true", file=stream)
        return
    if mode == "recover" and not incident:
        raise ValueError("no open incident to recover")

    # Enforce an existing incident even when telemetry or its credentials fail.
    if incident and mode != "preflight":
        stop_all()
    now = int(time.time())
    end = now // STEP * STEP
    checkpoint = None
    start = end if mode == "recover" else end - 300
    floor = start
    if mode == "monitor":
        try:
            checkpoint = issue(CHECKPOINT)
            if checkpoint:
                cursor = json.loads(checkpoint["body"])
                floor, stamp = cursor["since"], cursor["through"]
                if not (0 < floor <= stamp <= end) or floor % STEP or stamp % STEP:
                    raise ValueError("invalid traffic checkpoint")
                start = max(floor, stamp - STEP)
        except Exception as exc:
            errors.append(f"checkpoint: {exc}")

    reasons = []
    with ThreadPoolExecutor() as pool:
        usage = pool.submit(billing, now)
        peak, when, gaps = traffic(start, end)
        errors.extend(gaps)
        if peak >= REQUEST_LIMIT:
            reasons.append(f"{peak:g} edge responses in five minutes (limit {REQUEST_LIMIT}) at {utc(when).isoformat()}")
        try:
            cents = usage.result()
            print(f"Game usage USD {cents / 100:.6f} for {utc(now):%Y-%m}, before credits")
            if cents >= CENTS_LIMIT:
                reasons.append(f"USD {cents / 100:.6f} month-to-date (limit USD 4.00) at {utc(now).isoformat()}")
        except Exception as exc:
            errors.append(f"billing: {exc}")
    if not gaps or peak:
        print(f"Observed traffic peak {peak:g} in windows ending {utc(start)} through {utc(end)}")
    if mode == "preflight":
        try:
            manual_start_only(machines())
        except Exception as exc:
            errors.append(f"machine configuration: {exc}")
    elif mode == "monitor":
        if reasons and not incident:
            try:
                write_issue(INCIDENT, "\n\n".join(reasons))
            finally:
                stop_all()
        if (not gaps or not checkpoint) and not any(e.startswith("checkpoint:") for e in errors):
            write_issue(CHECKPOINT, json.dumps(dict(since=floor, through=start if gaps else end)), checkpoint)
    elif not errors and not reasons:
        try:
            start_one()
            write_issue(CHECKPOINT, json.dumps(dict(since=end, through=end)), issue(CHECKPOINT))
            gh("PATCH", f"issues/{incident['number']}", {"state": "closed"})
        except Exception:
            stop_all()
            raise
    print("\n".join(reasons))
    if errors or (reasons and mode != "monitor"):
        raise RuntimeError("\n".join(errors + reasons))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["monitor", "preflight", "recover", "deploy"])
    try:
        guard(parser.parse_args().mode)
    except Exception as err:
        sys.exit(f"Fly guard failed: {err}")
