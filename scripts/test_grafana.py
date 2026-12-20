"""Verify the import files offline. With promtool installed, exercise their actual PromQL too."""
import json
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
FILES = ROOT / "ops" / "grafana"
PROD = "super-power-football"
STAGE = PROD + "-staging"
DASHBOARD = json.loads((FILES / "dashboard.json").read_text())
PANELS = {p["id"]: p for p in DASHBOARD["panels"] if p["type"] != "row"}
PRODUCTION = json.loads((FILES / "alerts.json").read_text())
DRILL = json.loads((FILES / "staging-check.json").read_text())
RULES = {r["metadata"]["name"]: r["spec"] for r in PRODUCTION + [DRILL]}


class GrafanaTest(unittest.TestCase):
    def check_app(self, expr, app):
        selectors = re.findall(r"\{([^{}]*)\}", expr)
        self.assertTrue(selectors, expr)
        metrics = re.findall(r"\b(?:spf|fly|nodejs|process)_\w+\b", expr)
        self.assertEqual(len(metrics), len(selectors), expr)
        for labels in selectors:
            self.assertIn(f'app="{app}"', labels.split(","), expr)

    def test_dashboard_scopes_every_signal_to_one_app(self):
        variable, = DASHBOARD["templating"]["list"]
        self.assertEqual(variable["name"], "app")
        self.assertEqual(variable["query"].split(","), [PROD, STAGE])
        self.assertFalse(variable["multi"] or variable["includeAll"])
        self.assertEqual(variable["current"]["value"], PROD)
        self.assertEqual(DASHBOARD["__inputs"][0]["name"], "DS_FLY")
        for panel in PANELS.values():
            self.assertEqual(panel["datasource"]["uid"], "${DS_FLY}")
            for target in panel["targets"]:
                expr = target["expr"]
                self.check_app(expr.replace("${app}", "selected"), "selected")
                if "histogram_quantile" in expr and "spf_" in expr:
                    self.assertIn("spf_active_matches", expr)

    def test_rules_are_paused_and_isolate_the_staging_drill(self):
        self.assertEqual(len(PRODUCTION), 6)
        self.assertEqual(len(RULES), len(PRODUCTION) + 1)
        for resource in PRODUCTION + [DRILL]:
            app = STAGE if resource is DRILL else PROD
            self.assertEqual(resource["metadata"]["annotations"]["grafana.app/folder"], "${FOLDER_UID}")
            rule = resource["spec"]
            self.assertTrue(rule["paused"])
            self.assertEqual(rule["execErrState"], "Error")
            self.assertEqual(rule["noDataState"], "Ok")
            self.assertEqual(rule["labels"]["app"], app)
            self.assertTrue(rule["annotations"]["description"])
            self.assertEqual(rule["panelRef"]["dashboardUID"], DASHBOARD["uid"])
            self.assertIn(rule["panelRef"]["panelID"], PANELS)
            query = rule["expressions"]["A"]
            self.assertEqual(query["datasourceUID"], "${DS_FLY}")
            self.assertTrue(query["model"]["instant"])
            self.check_app(query["model"]["expr"], app)
            condition = rule["expressions"]["B"]["model"]
            self.assertEqual(condition["expression"], "A")
            self.assertEqual(condition["conditions"][0]["evaluator"], {"type": "gt", "params": [0]})
        self.assertEqual(RULES["spf-step"]["for"], "1m")
        self.assertEqual(RULES["spf-memory"]["for"], "5m")
        self.assertIn("absent_over_time", RULES["spf-missing"]["expressions"]["A"]["model"]["expr"])

    def test_no_destinations_or_credentials_in_imports(self):
        for path in FILES.glob("*.json"):
            self.assertNotRegex(path.read_text(), r"(?i)https?://|@|authorization|FlyV1 |glc_|glsa_|secureJsonData")

    def test_restore_maps_uids_without_enabling_alerts(self):
        restore = runpy.run_path(str(FILES / "restore.py"))
        dashboard, *alerts = restore["resources"]("folder-1", "fly-1", "stacks-123")
        self.assertEqual(dashboard[0], "/api/dashboards/uid/" + DASHBOARD["uid"])
        self.assertFalse(dashboard[2]["overwrite"])
        self.assertEqual(dashboard[2]["folderUid"], "folder-1")
        self.assertEqual(dashboard[2]["inputs"][0]["value"], "fly-1")
        self.assertEqual(len(alerts), len(RULES))
        for path, endpoint, payload in alerts:
            self.assertEqual(path, endpoint + "/" + payload["metadata"]["name"])
            self.assertIn("/namespaces/stacks-123/alertrules", endpoint)
            self.assertEqual(payload["metadata"]["annotations"]["grafana.app/folder"], "folder-1")
            self.assertEqual(payload["spec"]["expressions"]["A"]["datasourceUID"], "fly-1")
            self.assertTrue(payload["spec"]["paused"])

    def test_scrape_has_no_public_service(self):
        config = (ROOT / "fly.toml").read_text()
        self.assertRegex(config, r'(?m)^\s*SPF_METRICS_PORT\s*=\s*"9091"$')
        self.assertRegex(config, r'\[metrics\]\s+port\s*=\s*9091\s+path\s*=\s*"/metrics"')
        self.assertEqual(re.findall(r"(?m)^\s*internal_port\s*=\s*(\d+)", config), ["2567"])
        self.assertNotIn("OTEL_EXPORTER_OTLP_HEADERS", config)

    @unittest.skipUnless(shutil.which("promtool"), "optional Prometheus CLI")
    def test_promql(self):
        queries = {k: spec["expressions"]["A"]["model"]["expr"] for k, spec in RULES.items()}
        panels = [t["expr"].replace("${app}", PROD) for p in PANELS.values() for t in p["targets"]]
        checks = [{"record": f"check_{i}", "expr": q} for i, q in enumerate(panels + list(queries.values()))]

        def series(metric, values, labels="", app=PROD):
            return {"series": f'{metric}{{app="{app}"{labels}}}', "values": values}

        def expect(name, value, time="5m"):
            return {"expr": queries["spf-" + name], "eval_time": time, "exp_samples": [{"labels": "{}", "value": value}]}

        # 20 ms steps are slow only while playing. Staging plays during production's idle period.
        inputs = [
            series("spf_step_seconds_bucket", "0x20", ',le="0.01667"'),
            series("spf_step_seconds_bucket", "0+900x20", ',le="0.025"'),
            series("spf_step_seconds_bucket", "0+900x20", ',le="+Inf"'),
            series("spf_step_seconds_count", "0+900x20"),
            series("spf_active_matches", "1x15 0x4"),
            series("spf_active_matches", "0x15 1x4", app=STAGE),
            series("spf_server_info", "1x7"),
            series("spf_server_info", "1x20", app=STAGE),
            series("fly_instance_memory_mem_total", "100x20"),
            series("fly_instance_memory_mem_available", "15x15 14x4"),
            series("spf_admission_attempts_total", "0x4 6x15", ',operation="http",outcome="429"'),
            series("spf_admission_attempts_total", "0x15 4x4", ',operation="upgrade",outcome="503"'),
            series("spf_admission_attempts_total", "0+50x20", ',operation="http",outcome="accepted"'),
            series("spf_connection_drops_total", "0x4 2x10 3x4"),
            series("spf_server_errors_total", "0x4 2x10 3x4", ',operation="step"'),
        ]
        tests = []
        for name in ("step", "staging-check", "missing", "memory", "rejections", "drops", "errors"):
            tests.extend([expect(name, int(name == "step"), "3m"), expect(name, int(name != "step"))])
        step_misses = PANELS[29]["targets"][1]["expr"].replace("${app}", PROD)
        tests.extend([
            {"expr": step_misses, "eval_time": "3m", "exp_samples": [{"labels": "{}", "value": 100}]},
            {"expr": step_misses, "eval_time": "5m", "exp_samples": []},
        ])
        suite = {"interval": "15s", "input_series": inputs, "promql_expr_test": tests}
        with tempfile.TemporaryDirectory() as directory:
            def run(args, data):
                path = Path(directory) / "queries.yml"
                path.write_text(json.dumps(data))
                result = subprocess.run(["promtool", *args, str(path)], capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
            run(["check", "rules"], {"groups": [{"name": "grafana", "rules": checks}]})
            run(["test", "rules"], {"tests": [suite]})
