import json
import os
import tempfile
import unittest
from unittest.mock import Mock, patch

import fly_guard as guard


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.end = 1797022800
        self.rows = [{"id": "game", "state": "started", "config": {"services": [{"autostart": False}]}}]
        self.issues = {}
        self.samples = {}
        self.gaps = set()
        self.cents = 399
        self.patch("time", Mock(time=lambda: self.end, monotonic=lambda: 0, sleep=lambda _: None))
        self.patch("metrics", self.metrics)
        self.patch("run", self.run_cli)
        self.patch("gh", self.github)
        self.patch("machines", lambda: self.rows)
        self.enter_env = patch.dict(os.environ, FLY_ORG="org", FLY_READ_TOKEN="test")
        self.enter_env.start()
        self.addCleanup(self.enter_env.stop)

    def patch(self, name, value):
        patcher = patch.object(guard, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def metrics(self, start, end):
        self.assertIn('app="misfits-united"', guard.QUERY)
        self.assertNotIn("status=", guard.QUERY)
        values = [[t, str(self.samples.get(t, 0))] for t in range(start, end + 1, 30) if t not in self.gaps]
        return {"status": "success", "data": {"resultType": "matrix", "result": [{"values": values}]}}

    def run_cli(self, *args, **kwargs):
        if args[1] == "billing":
            today = guard.utc(self.end).date()
            return json.dumps(dict(organization="org", start_date=str(today.replace(day=1)), end_date=str(today),
                                   group_by="app", filter=dict(app=guard.APP),
                                   usage=[dict(app="unrelated", organization="org", usage_cents=50000),
                                          dict(app=guard.APP, organization="org", usage_cents=self.cents)]))
        if args[1:3] == ("machine", "stop"):
            self.rows[0]["state"] = "stopped"
        elif args[1:3] == ("machine", "start"):
            self.rows[0]["state"] = "started"
        else:
            self.fail(str(args))

    def github(self, method, path, body=None):
        if method == "GET":
            return [r for r in self.issues.values() if r["state"] == "open"]
        if method == "POST":
            n = len(self.issues) + 1
            self.issues[n] = dict(number=n, state="open", **body)
        else:
            n = int(path.split("/")[-1])
            self.issues[n].update(body)
        return self.issues[n]

    def test_only_a_completed_server_deploy_allows_the_web_release(self):
        with tempfile.NamedTemporaryFile() as output, patch.dict(os.environ, GITHUB_OUTPUT=output.name):
            with patch.object(guard.subprocess, "run") as deploy:
                guard.write_issue(guard.INCIDENT, "hold")
                guard.guard("deploy")
                deploy.assert_not_called()
                self.assertEqual(output.read(), b"")
                self.issues.clear()
                deploy.side_effect = RuntimeError("deploy failed")
                with self.assertRaises(RuntimeError):
                    guard.guard("deploy")
                self.assertEqual(output.read(), b"")
                deploy.side_effect = None
                guard.guard("deploy")
                self.assertEqual(output.read(), b"deployed=true\n")

    def test_traffic_boundaries_delayed_check_and_deploy_interlock(self):
        self.samples[self.end] = 9999
        guard.guard("monitor")
        self.assertIsNone(guard.issue(guard.INCIDENT))
        self.samples[self.end + 60] = 10000
        self.end += 3600
        guard.guard("monitor")
        self.assertIn("10000", guard.issue(guard.INCIDENT)["body"])
        with patch.object(guard.subprocess, "run") as deploy:
            guard.guard("deploy")
            deploy.assert_not_called()
        self.rows[0]["state"] = "started"
        guard.guard("monitor")
        self.assertEqual(self.rows[0]["state"], "stopped")
        self.assertEqual(len(self.issues), 2)

    def test_spending_threshold_during_traffic_outage(self):
        self.gaps.add(self.end)
        self.cents = 400
        with self.assertRaisesRegex(RuntimeError, "missing or stale"):
            guard.guard("monitor")
        self.assertIn("4.000000", guard.issue(guard.INCIDENT)["body"])
        self.assertEqual(self.rows[0]["state"], "stopped")
        with self.assertRaises(RuntimeError):
            guard.guard("recover")

    def test_traffic_breach_with_partial_metrics_and_bad_billing(self):
        self.gaps.add(self.end - 30)
        self.samples[self.end] = 10000
        self.cents = "NaN"
        with self.assertRaisesRegex(RuntimeError, "billing"):
            guard.guard("monitor")
        self.assertIsNotNone(guard.issue(guard.INCIDENT))
        self.assertEqual(self.rows[0]["state"], "stopped")

    def test_invalid_billing_period_or_missing_app(self):
        for report in [{"start_date": "2020-01-01"}, {"usage": []}]:
            def stale(*args, **kwargs):
                return json.dumps({**json.loads(self.run_cli(*args, **kwargs)), **report})
            with patch.object(guard, "run", stale), self.assertRaisesRegex(RuntimeError, "billing"):
                guard.guard("monitor")
            self.assertIsNone(guard.issue(guard.INCIDENT))

    def test_failed_health_then_manual_recovery(self):
        self.cents = 400
        guard.guard("monitor")
        self.cents = 399
        with patch.object(guard, "urlopen", side_effect=OSError), self.assertRaisesRegex(RuntimeError, "health"):
            guard.guard("recover")
        self.assertEqual(self.rows[0]["state"], "stopped")
        self.assertIsNotNone(guard.issue(guard.INCIDENT))
        with patch.object(guard, "urlopen") as request:
            response = request.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = b"OK"
            guard.guard("recover")
        self.assertIsNone(guard.issue(guard.INCIDENT))
        self.assertEqual(self.rows[0]["state"], "started")

    def test_recovery_with_stale_traffic(self):
        self.cents = 400
        guard.guard("monitor")
        self.cents = 0
        self.gaps.add(self.end)
        with self.assertRaisesRegex(RuntimeError, "missing or stale"):
            guard.guard("recover")
        self.assertIsNotNone(guard.issue(guard.INCIDENT))

    def test_preflight_has_no_side_effects(self):
        self.rows[0]["config"]["services"][0]["autostart"] = True
        with self.assertRaisesRegex(RuntimeError, "autostart"):
            guard.guard("preflight")
        self.assertEqual(self.issues, {})
        self.assertEqual(self.rows[0]["state"], "started")

    def test_partial_shutdown_retried_before_telemetry(self):
        self.rows.append(dict(self.rows[0], id="second"))
        self.samples[self.end] = 10000
        def stop(*args, **kwargs):
            if args[1:3] == ("machine", "stop") and args[3] == "second":
                raise OSError("temporarily unavailable")
            return self.run_cli(*args, **kwargs)
        with patch.object(guard, "run", stop), self.assertRaisesRegex(RuntimeError, "shutdown incomplete"):
            guard.guard("monitor")
        self.assertIsNotNone(guard.issue(guard.INCIDENT))
        self.assertEqual(self.rows[0]["state"], "stopped")
        def retry(*args, **kwargs):
            if args[1:3] == ("machine", "stop"):
                self.assertEqual(args[3], "second")
                self.rows[1]["state"] = "stopped"
            else:
                return self.run_cli(*args, **kwargs)
        with patch.object(guard, "run", retry):
            guard.guard("monitor")
        self.assertTrue(all(r["state"] == "stopped" for r in self.rows))

    def test_deploy_and_monitor_share_the_same_queue(self):
        from pathlib import Path
        workflows = Path(__file__).resolve().parents[1] / ".github" / "workflows"
        queue = "    concurrency:\n      group: fly-production\n      queue: max"
        ci = (workflows / "ci.yml").read_text()
        self.assertIn(queue, ci.split("  fly-deploy:\n")[1])
        self.assertIn(queue, (workflows / "fly-guard.yml").read_text())
        self.assertNotIn("fly-production", ci.split("  fly-deploy:\n")[0])
