from concurrent.futures import ThreadPoolExecutor
import http.client
import json
import os
import shutil
from . import processes
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import UUID, uuid4

import httpx

from .library import ports
from .workspace import RUNTIME, digest, now


class Gateway(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port):
        self.target = None
        super().__init__(("127.0.0.1", port), Proxy)
        threading.Thread(target=self.serve_forever, daemon=True).start()


class Proxy(BaseHTTPRequestHandler):
    def forward(self):
        if not self.server.target:
            self.send_error(503)
            return
        size = int(self.headers.get("content-length", 0))
        if size < 0 or size > 8 * 1024 * 1024:
            self.send_error(413)
            return
        upstream = http.client.HTTPConnection(
            "127.0.0.1", self.server.target, timeout=120
        )
        try:
            upstream.request(
                self.command,
                self.path,
                self.rfile.read(size),
                {"Content-Type": self.headers.get("Content-Type", "application/json")},
            )
            response = upstream.getresponse()
            content = response.read()
            self.send_response(response.status)
            self.send_header(
                "Content-Type", response.getheader("Content-Type", "application/json")
            )
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
        finally:
            upstream.close()

    do_GET = do_POST = forward


def register(app, s, runs):
    gateways, workers = {}, {}
    queue = ThreadPoolExecutor(max_workers=1)
    active = set()
    state_lock = threading.RLock()
    api = runs.prefect
    url = api.removesuffix("/api")
    env = dict(
        os.environ,
        PREFECT_API_URL=api,
        PYTHONUTF8="1",
        PYTHONPATH=os.pathsep.join([str(RUNTIME), os.environ.get("PYTHONPATH", "")]),
    )

    def folder(key):
        return s.path(f"deployments/{UUID(str(key))}")

    def current(key):
        record = s.read(folder(key) / "deployment.json")
        for field, route, identifier in (
            ("prefectDeploymentUrl", "/deployments/deployment/", "registeredId"),
            ("prefectRunUrl", "/runs/flow-run/", "kickoffId"),
        ):
            if record.get(identifier):
                record[field] = url + route + record[identifier]
        return record

    def history(key):
        return sorted(
            (s.read(f) for f in (folder(key) / "history").glob("*.json")),
            key=lambda r: r.get("deployedAt", ""),
            reverse=True,
        )

    def ensure_worker(pool):
        proc = workers.get(pool)
        if not proc or proc.poll() is not None:
            args = [sys.executable, "-m", "prefect", "worker", "start", "--pool", pool]
            if pool == "modelos-process":
                args += ["--type", "process"]
            else:
                args += ["--work-queue", "modelos"]
            workers[pool] = processes.launch(args, env=env)

    def stop_record(r):
        if r.get("registeredId"):
            response = httpx.patch(
                api + "/deployments/" + r["registeredId"], json={"paused": True}
            )
            if response.status_code != 404:
                response.raise_for_status()
        if r["mode"] == "http" and r.get("privatePort"):
            token = s.read(s.path(r["versionRoot"] + "/listener.json"))["token"]
            try:
                response = httpx.post(
                    f"http://127.0.0.1:{r['privatePort']}/_modelos/stop",
                    headers={"Authorization": "Bearer " + token},
                )
            except httpx.ConnectError:
                pass
            else:
                response.raise_for_status()
        if r.get("registeredId"):
            selection = {
                "deployments": {"id": {"any_": [r["registeredId"]]}},
                "flow_runs": {
                    "state": {
                        "type": {
                            "any_": [
                                "RUNNING",
                                "PENDING",
                                "PAUSED",
                                "SCHEDULED",
                                "CANCELLING",
                            ]
                        }
                    }
                },
            }
            result = httpx.post(api + "/flow_runs/filter", json=selection)
            result.raise_for_status()
            for flow in result.json():
                if flow["id"] == r.get("kickoffId") and r.get("privatePort"):
                    continue
                target = (
                    "CANCELLED" if flow["state_type"] == "SCHEDULED" else "CANCELLING"
                )
                changed = httpx.post(
                    api + "/flow_runs/" + flow["id"] + "/set_state",
                    json={"state": {"type": target}},
                )
                changed.raise_for_status()
            deadline = time.monotonic() + 40
            while True:
                remaining = httpx.post(api + "/flow_runs/filter", json=selection)
                remaining.raise_for_status()
                if not remaining.json():
                    break
                if time.monotonic() > deadline:
                    raise ValueError(
                        "Prefect runs are still stopping. Retry after they finish."
                    )
                time.sleep(0.4)

    def close():
        queue.shutdown(wait=True)
        for gate in gateways.values():
            gate.shutdown()
            gate.server_close()
        for proc in workers.values():
            if proc.poll() is None:
                processes.stop(proc)

    def restore():
        for path in s.path("deployments").glob("*/deployment.json"):
            record = s.read(path)
            if record.get("phase") in ("stopped", "failed", "crashed"):
                continue
            if record.get("gateway") and record.get("privatePort"):
                gateway = Gateway(record["port"])
                gateway.target = record["privatePort"]
                gateways[record["port"]] = gateway
            if record.get("kickoffId"):
                ensure_worker(record.get("workPool", "modelos-process"))

    app.state.restore_deployments = restore
    app.state.close_deployments = close

    @app.get("/v1/deployments/work-pools")
    def pools():
        response = httpx.post(api + "/work_pools/filter", json={})
        response.raise_for_status()
        return sorted(
            {
                "modelos-process",
                *(
                    p["name"]
                    for p in response.json()
                    if p["type"] == "process" and not p["is_paused"]
                ),
            }
        )

    @app.get("/v1/deployments")
    def deployments(canvasId: str | None = None):
        ids = {
            f.parent.name
            for pattern in ("*/deployment.json", "*/operation.json")
            for f in s.path("deployments").glob(pattern)
        }
        records = [read(UUID(key)) for key in ids]
        return [
            {**r, "history": history(r["id"])}
            for r in records
            if not canvasId or canvasId == r.get("canvasId")
        ]

    @app.get("/v1/deployments/{key}")
    def read(key: UUID):
        operation = folder(key) / "operation.json"
        record = s.read(operation) if operation.exists() else current(key)
        return {**record, "history": history(key)}

    @app.get("/v1/deployments/{key}/current")
    def live(key: UUID):
        return current(key)

    def publish(draft, key, previous=None, archived=None):
        workflow = draft["workflow"]
        if archived:
            snapshot = s.read(s.path(archived["versionRoot"] + "/snapshot.json"))
            design, resolved, execution, build = (
                snapshot[k] for k in ("workflow", "resolved", "execution", "build")
            )
            code_root = s.path(archived["versionRoot"] + "/code")
        else:
            with s.lock:
                runs.compile(workflow)
                design, resolved, execution, *_ = runs.prepare(workflow)
                build = s.read(s.record("generated/workflow-builds", design["id"]))
            code_root = s.path("generated/builds/" + build["id"])
        base = folder(key)
        version = base / "versions" / str(uuid4())
        version.mkdir(parents=True)
        snapshot = dict(
            workflow=design,
            resolved=resolved,
            execution=execution,
            definitions=resolved["definitions"],
            build=build,
        )
        s.write(version / "snapshot.json", snapshot)
        for artifact in build["files"]:
            target = version / "code" / artifact["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            source = (code_root / artifact["path"]).resolve()
            if (
                not source.is_relative_to(code_root)
                or digest(source.read_bytes()) != artifact["sha256"]
            ):
                raise ValueError("Deployment build artifact changed")
            shutil.copyfile(source, target)
        scope = resolved["root"]
        nodes = {n["id"]: n for n in workflow["nodes"]}
        inputs, outputs = {}, []
        for selected in draft["inputNodeIds"]:
            node = nodes[selected]
            fields = ports(scope, node)
            if (
                not fields
                or node["kind"] == "output"
                or scope["interfaces"].get(selected, {}).get("inputs")
                or any(e["to"]["node"] == selected for e in workflow["edges"])
            ):
                raise ValueError("Select source cards as deployment inputs")
            if selected in scope["children"]:
                graph = execution["graph"]
                projected = next(
                    n
                    for n in graph["root"]["workflow"]["nodes"]
                    if n["id"] == execution["names"][selected]
                )
                fields = next(
                    d["outputs"]
                    for d in graph["definitions"]
                    if d["id"] == projected["definition_id"]
                )
            binding = dict(name=node["name"], sourceId=selected, ports=fields)
            if node["kind"] == "variable":
                binding.update(defaults={node["port"]: node["value"]}, control="dial")
            if node["kind"] == "variables":
                binding.update(defaults=node["values"], control="variables")
            inputs[execution["names"][selected]] = binding
        for selected in draft["outputNodeIds"]:
            node = nodes[selected]
            if node["kind"] != "output" or not ports(scope, node):
                raise ValueError("Select connected Output cards")
            outputs.append(
                dict(
                    id=selected,
                    name=node["name"],
                    shape=ports(scope, node)[node["port"]],
                )
            )
        if not outputs:
            raise ValueError("Select at least one output")
        pool = draft.get("workPool") or "modelos-process"
        record = dict(
            id=str(key),
            name=draft["name"],
            workPool=pool,
            canvasId=design["id"],
            canvasName=design["name"],
            createdAt=now(),
            mode="http" if inputs else "scheduled",
            inputs=inputs,
            outputs=[o["name"] for o in outputs],
            outputBindings=outputs,
            versionRoot=version.relative_to(s.root).as_posix(),
            phase="registering",
            settings={k: v for k, v in draft.items() if k != "workflow"},
            events=[],
        )
        if previous and previous["canvasId"] != design["id"]:
            raise ValueError("Replacement must use the same canvas")
        new_gate = None
        if inputs:
            port = draft["port"]
            if type(port) != int or not 1024 <= port <= 65535:
                raise ValueError("Invalid deployment port")
            if not previous or previous.get("port") != port or port not in gateways:
                new_gate = Gateway(port)
            record.update(port=port, gateway=True)
        else:
            output = s.path(draft["outputPath"] or f"deployments/{key}/results.json")
            if output.suffix != ".json":
                output = output / "results.json"
            record.update(
                intervalSeconds=draft["intervalSeconds"], outputPath=str(output)
            )
        try:
            s.write(version / "deployment.json", record)
            s.write(version / "listener.json", {"token": str(uuid4())})
            result = subprocess.run(
                [
                    sys.executable,
                    str(RUNTIME / "deployment.py"),
                    "register",
                    str(version),
                    pool,
                    "" if pool == "modelos-process" else "modelos",
                ],
                env=env,
                cwd=RUNTIME,
                capture_output=True,
                text=True,
            )
            if result.returncode:
                raise ValueError(result.stderr)
            registered = json.loads(result.stdout)
            record.update(
                registeredId=registered["deployment"],
                kickoffId=registered["kickoff"],
                prefectDeploymentUrl=url
                + "/deployments/deployment/"
                + registered["deployment"],
                prefectRunUrl=url + "/runs/flow-run/" + registered["kickoff"],
            )
            ensure_worker(pool)
            deadline = time.monotonic() + 120
            while not (version / "ready.json").exists():
                state = httpx.get(api + "/flow_runs/" + registered["kickoff"]).json()
                if (
                    state.get("state_type") in ("FAILED", "CRASHED", "CANCELLED")
                    or time.monotonic() > deadline
                ):
                    raise ValueError(
                        "Deployment startup failed. Inspect its Prefect run"
                    )
                time.sleep(0.5)
            if inputs:
                record["privatePort"] = s.read(version / "ready.json")["port"]
                gate = new_gate or gateways[port]
                gate.target = record["privatePort"]
                gateways[port] = gate
                record["docsUrl"] = f"http://127.0.0.1:{port}/docs"
            record.update(phase="ready", deployedAt=now())
            if previous:
                s.write(
                    base / "history" / (Path(previous["versionRoot"]).name + ".json"),
                    previous,
                )
                record["previousVersion"] = Path(previous["versionRoot"]).name
            s.write(base / "deployment.json", record)
        except Exception:
            if new_gate:
                new_gate.shutdown()
                new_gate.server_close()
            if record.get("registeredId"):
                stop_record(record)
            raise
        if previous:
            stop_record(previous)
            if previous.get("port") != record.get("port"):
                old_gate = gateways.pop(previous.get("port"), None)
                if old_gate:
                    old_gate.shutdown()
                    old_gate.server_close()
        return record

    def schedule(draft, key, previous=None, archived=None):
        operation = folder(key) / "operation.json"
        with state_lock:
            if key in active:
                raise ValueError("A deployment operation is in progress")
            pending = dict(
                id=str(key),
                name=draft["name"],
                canvasId=draft["workflow"]["id"],
                mode="http" if draft["inputNodeIds"] else "scheduled",
                phase="registering",
                inputs={},
                outputs=[],
                events=[],
            )
            s.write(operation, pending)
            active.add(key)

        def perform():
            try:
                publish(draft, key, previous, archived)
                operation.unlink(missing_ok=True)
            except Exception as exc:
                failure = {**pending, "phase": "failed", "error": str(exc)}
                s.write(operation, failure)
                if previous is None:
                    s.write(folder(key) / "deployment.json", failure)
            finally:
                with state_lock:
                    active.discard(key)

        queue.submit(perform)
        return pending

    @app.post("/v1/deployments")
    def create(body: dict):
        return schedule(body, uuid4())

    @app.put("/v1/deployments/{key}")
    def replace(key: UUID, body: dict):
        with s.lock:
            return schedule(body, key, current(key))

    @app.post("/v1/deployments/{key}/rollback")
    def rollback(key: UUID):
        with s.lock:
            old = current(key)
            if not old.get("previousVersion"):
                stop_record(old)
                gate = gateways.pop(old.get("port"), None)
                if gate:
                    gate.shutdown()
                    gate.server_close()
                old.pop("docsUrl", None)
                return s.write(
                    folder(key) / "deployment.json", {**old, "phase": "stopped"}
                )
            archived = s.read(
                folder(key) / "history" / (old["previousVersion"] + ".json")
            )
            saved = s.read(s.path(archived["versionRoot"] + "/snapshot.json"))
            return schedule(
                {**archived["settings"], "workflow": saved["workflow"]},
                key,
                old,
                archived,
            )

    @app.delete("/v1/deployments/{key}")
    def remove(key: UUID):
        with state_lock, s.lock:
            if key in active:
                raise ValueError("A deployment operation is in progress")
            old = current(key)
            stop_record(old)
            gate = gateways.pop(old.get("port"), None)
            if gate:
                gate.shutdown()
                gate.server_close()
            if old.get("registeredId"):
                response = httpx.delete(api + "/deployments/" + old["registeredId"])
                if response.status_code != 404:
                    response.raise_for_status()
            (folder(key) / "deployment.json").replace(folder(key) / "removed.json")
            for item in s.records("apps"):
                if item["deploymentId"] == str(key):
                    s.record("apps", item["id"]).unlink()
            (folder(key) / "operation.json").unlink(missing_ok=True)
            return {"deleted": True}

    @app.get("/v1/deployments/{key}/data")
    def data(key: UUID):
        r = current(key)
        if r["mode"] == "http":
            p = s.path(r["versionRoot"] + "/latest.json")
            return {"latest": s.read(p)} if p.exists() else {}
        p = s.path(r["outputPath"])
        return (
            {"history": {k: v[-60:] for k, v in s.read(p).items()}}
            if p.exists()
            else {}
        )

    @app.post("/v1/deployments/{key}/run")
    def invoke(key: UUID, body: dict):
        r = current(key)
        response = httpx.post(
            f"http://127.0.0.1:{r['privatePort']}/run", json=body, timeout=120
        )
        response.raise_for_status()
        return data(key)

    @app.get("/v1/apps")
    def apps():
        return sorted(s.records("apps"), key=lambda a: a["name"])

    @app.get("/v1/apps/{key}")
    def get_app(key: UUID):
        return s.read(s.record("apps", str(key)))

    @app.post("/v1/apps")
    def create_app(body: dict):
        r = current(body["deploymentId"])
        controls = [
            dict(
                sourceId=d["sourceId"],
                port=p,
                label=p,
                shape=shape,
                hidden=False,
                **({"value": d["defaults"][p]} if p in d.get("defaults", {}) else {}),
            )
            for d in r["inputs"].values()
            for p, shape in d["ports"].items()
        ]
        item = dict(
            id=str(uuid4()),
            name=body["name"],
            deploymentId=r["id"],
            layout={},
            controls=controls,
            plots=[
                dict(
                    id=str(uuid4()),
                    name="Results",
                    type="bar" if r["mode"] == "http" else "area",
                    traces=[],
                    xLabel="",
                    yLabel="",
                    xScale="linear",
                    yScale="linear",
                )
            ],
        )
        return s.write(s.record("apps", item["id"]), item)

    @app.put("/v1/apps/{key}")
    def save_app(key: UUID, body: dict):
        with s.lock:
            previous = get_app(key)
            if (
                body["id"] != str(key)
                or body["deploymentId"] != previous["deploymentId"]
            ):
                raise ValueError("App identity must match")
            return s.write(s.record("apps", str(key)), s.contract("parseApp", body))

    @app.delete("/v1/apps/{key}")
    def delete_app(key: UUID):
        s.record("apps", str(key)).unlink()
        return {"deleted": True}
