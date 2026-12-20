"""Create a dashboard and paused Grafana rules. Never replace existing resources or contact points."""
import argparse
from getpass import getpass
from http.client import HTTPConnection, HTTPSConnection
import json
import os
from pathlib import Path
from urllib.parse import quote, urlsplit


FILES = Path(__file__).resolve().parent


def resources(folder, source, namespace):
    dashboard = json.loads((FILES / "dashboard.json").read_text())
    yield "/api/dashboards/uid/" + dashboard["uid"], "/api/dashboards/import", {
        "dashboard": dashboard,
        "folderUid": folder,
        "overwrite": False,
        "inputs": [{"name": "DS_FLY", "type": "datasource", "pluginId": "prometheus", "value": source}],
    }
    rules = json.loads((FILES / "alerts.json").read_text())
    rules.append(json.loads((FILES / "staging-check.json").read_text()))
    collection = "/apis/rules.alerting.grafana.app/v1beta1/namespaces/" + quote(namespace, safe="") + "/alertrules"
    for rule in rules:
        rule["metadata"]["annotations"]["grafana.app/folder"] = folder
        rule["spec"]["expressions"]["A"]["datasourceUID"] = source
        rule["spec"]["paused"] = True
        yield collection + "/" + rule["metadata"]["name"], collection, rule


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Grafana stack origin, such as https://example.grafana.net")
    parser.add_argument("--namespace", required=True, help="stacks-<stack ID> on Grafana Cloud or default on local Grafana")
    parser.add_argument("--folder", required=True, help="UID of an existing dashboard and alerts folder")
    parser.add_argument("--source", required=True, help="UID of the Fly Prometheus data source")
    parser.add_argument("--apply", action="store_true", help="Create missing resources. Default is an offline preview.")
    args = parser.parse_args()
    url = urlsplit(args.url)
    if not url.hostname or url.username or url.password or url.path not in ("", "/") or url.query or url.fragment:
        parser.error("Provide the Grafana origin without a path, credentials or query string")
    if url.scheme == "https":
        connect = HTTPSConnection
    elif url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1"):
        connect = HTTPConnection
    else:
        parser.error("Use HTTPS for Grafana Cloud")
    items = list(resources(args.folder, args.source, args.namespace))
    print(f"Target {url.netloc}   Namespace {args.namespace}   Folder {args.folder}   Source {args.source}")
    if not args.apply:
        print("Offline preview. Add --apply to create missing resources.")
        for path, _, _ in items:
            print(path)
        return

    token = os.environ.get("GRAFANA_SERVICE_ACCOUNT_TOKEN") or getpass("Grafana service account token: ")
    if not token:
        parser.error("A Grafana service account token is required")

    def request(method, path, body=None):
        # A redirect must never forward the token to another host.
        connection = connect(url.hostname, port=url.port, timeout=20)
        try:
            headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
            connection.request(method, path, body=json.dumps(body) if body else None, headers=headers)
            response = connection.getresponse()
            if method == "GET" and response.status == 404:
                return False
            if not 200 <= response.status < 300:
                raise SystemExit(f"{method} {path} returned HTTP {response.status}. Check the target, UIDs and permissions.")
            return True
        finally:
            connection.close()

    for path, endpoint, payload in items:
        if request("GET", path):
            print("Already exists, left unchanged", path)
            continue
        request("POST", endpoint, payload)
        print("Created", path)


if __name__ == "__main__":
    main()
