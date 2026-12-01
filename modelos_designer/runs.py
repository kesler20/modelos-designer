import json
import os
from . import processes
import sys
from uuid import uuid4

import httpx

from .compiler import emit, resolve, scoped_id, scopes
from .workspace import RUNTIME, atomic, digest, now


class CompilationRequired(ValueError):
    pass


class Runs:
    def __init__(self, store, prefect):
        self.store = store
        self.prefect = prefect.rstrip("/")
        self.children = {}

    def prepare(self, value):
        s = self.store
        design = s.contract("parseWorkflow", value)
        design["src"] = s.contract("workflowSource", design)
        resolved = resolve(s, design)
        execution = s.contract("nameExecution", resolved)
        code = emit(execution["graph"])
        source, symbol = design["src"].rsplit(":", 1)
        if (
            symbol != "execute"
            or not source.startswith("generated/")
            or not source.endswith(".py")
            or s.path(source).relative_to(s.root).as_posix() != source
            or source.startswith(
                (
                    "generated/builds/",
                    "generated/workflow-builds/",
                    "generated/nodes/",
                    "generated/utilities/",
                )
            )
        ):
            raise ValueError("Use a Python workflow script under generated/workflows")
        s.path(source)
        artifacts = {source: code.encode()}
        for definition in resolved["definitions"]:
            if definition["category"] != "package":
                file = definition["src"].rsplit(":", 1)[0]
                data = s.path(file).read_bytes()
                if file == source or digest(data) != definition["source_sha256"]:
                    raise ValueError("Source changed during compilation")
                artifacts[file] = data
        interfaces = {}
        for scope in scopes(execution["graph"]["root"]):
            for node in scope["workflow"]["nodes"]:
                if node["kind"] == "node":
                    definition = next(
                        d
                        for d in execution["graph"]["definitions"]
                        if d["id"] == node["definition_id"]
                    )
                    interfaces[node["id"]] = s.contract(
                        "effectiveInterface", node, definition
                    )
        files = [
            dict(path=file, sha256=digest(data))
            for file, data in sorted(artifacts.items())
        ]
        hashes = {
            n["id"]: n.get("source_sha256", "package") for n in resolved["definitions"]
        }
        structures = [
            dict(
                graph=s.contract(
                    "buildStructure", sc["workflow"], resolved["definitions"], hashes
                ),
                inputs=sc["inputs"],
                outputs=sc["outputs"],
            )
            for sc in scopes(resolved["root"])
        ]
        fingerprint = digest(
            json.dumps([files, interfaces, structures], sort_keys=True).encode()
        )
        return design, resolved, execution, artifacts, files, interfaces, fingerprint

    def compile(self, value):
        s = self.store
        design, resolved, execution, artifacts, files, interfaces, fingerprint = (
            self.prepare(value)
        )
        for other in s.records("workflows"):
            if (
                other["id"] != design["id"]
                and s.contract("workflowSource", other).casefold()
                == design["src"].casefold()
            ):
                raise ValueError("Another workflow uses this script path")
        key = str(uuid4())
        source = design["src"].split(":")[0]
        if any(n["src"].split(":")[0] == source for n in s.records("nodes")):
            raise ValueError("Workflow source collides with a node module")
        build = dict(
            version=1,
            id=key,
            workflow_id=design["id"],
            fingerprint=fingerprint,
            entrypoint=design["src"],
            interfaces=interfaces,
            files=files,
            created_at=now(),
        )
        for file, data in artifacts.items():
            atomic(s.path(f"generated/builds/{key}/{file}"), data)
        atomic(s.path(source), artifacts[source])
        s.write(s.record("workflows", design["id"]), design)
        s.write(s.path(f"generated/builds/{key}/build.json"), build)
        s.write(s.record("generated/workflow-builds", design["id"]), build)
        request = dict(
            version=1,
            id=key,
            kind="workflow",
            status="ready",
            workflow=design,
            created_at=now(),
            fingerprint=fingerprint,
        )
        return s.write(s.request_file(key), request)

    def start(self, value):
        s = self.store
        manifest = s.record("generated/workflow-builds", value["id"])
        if not manifest.exists():
            raise CompilationRequired("Workflow compilation is required")
        design, resolved, execution, artifacts, files, interfaces, fingerprint = (
            self.prepare(value)
        )
        build = s.read(manifest)
        if build["fingerprint"] != fingerprint:
            raise CompilationRequired("Workflow compilation is outdated")
        key = str(uuid4())
        for file in files:
            path = file["path"]
            for candidate in (
                s.path(path),
                s.path(f"generated/builds/{build['id']}/{path}"),
            ):
                if (
                    not candidate.is_file()
                    or digest(candidate.read_bytes()) != file["sha256"]
                ):
                    raise CompilationRequired("Generated artifact changed")
            atomic(s.path(f"runs/{key}/code/{path}"), artifacts[path])
        folder = s.path(f"runs/{key}")
        state = dict(
            version=1,
            id=key,
            workflow_id=design["id"],
            status="pending",
            created_at=now(),
            node_results={},
            results={},
            snapshot=dict(
                workflow=design,
                definitions=resolved["definitions"],
                resolved=resolved,
                execution=execution,
                build=build,
            ),
        )
        s.write(folder / "state.json", state)
        s.write(
            folder / "control.json",
            {
                "breakpoints": {
                    n["id"]: n["breakpoint"]
                    for scope in scopes(execution["graph"]["root"])
                    for n in scope["workflow"]["nodes"]
                }
            },
        )
        with (folder / "execution.log").open("ab") as log:
            self.children[key] = processes.launch(
                [sys.executable, str(RUNTIME / "runner.py"), str(folder)],
                stdout=log,
                stderr=log,
                env=dict(
                    os.environ,
                    PREFECT_API_URL=self.prefect,
                    PREFECT_SERVER_ALLOW_EPHEMERAL_MODE="false",
                    PYTHONUTF8="1",
                ),
            )
        return state

    def state(self, key):
        self.store.record("runs", key)
        path = self.store.path(f"runs/{key}/state.json")
        state = self.store.read(path)
        marker = path.with_name("stop.json")
        state["pending_cancellation"] = (
            marker.is_file() and self.store.read(marker)["pending"]
        )
        process = self.children.get(key)
        if process is None or process.poll() is not None:
            self.children.pop(key, None)
            if not state["pending_cancellation"] and state["status"] in (
                "pending",
                "running",
                "paused",
            ):
                state = self.store.write(
                    path,
                    {
                        **state,
                        "status": "failed",
                        "error": "Workflow process stopped. See execution.log",
                    },
                )
        return state

    def stop(self, key):
        state = self.state(key)
        if not state["pending_cancellation"] and state["status"] not in (
            "running",
            "paused",
            "pending",
        ):
            return state
        folder = self.store.path(f"runs/{key}")
        self.store.write(folder / "stop.json", {"pending": True})
        process = self.children.pop(key, None)
        if process:
            processes.stop(process)
        state = self.store.read(folder / "state.json")
        for flow_id in [
            *reversed(state.get("prefect_children", {}).values()),
            state.get("prefect_flow_run_id"),
        ]:
            if not flow_id:
                continue
            endpoint = self.prefect + "/flow_runs/" + flow_id
            try:
                response = httpx.get(endpoint)
                response.raise_for_status()
                if response.json()["state_type"] in (
                    "CANCELLED",
                    "FAILED",
                    "CRASHED",
                    "COMPLETED",
                ):
                    continue
                response = httpx.post(
                    endpoint + "/set_state",
                    json={"state": {"type": "CANCELLED"}, "force": True},
                )
                response.raise_for_status()
            except httpx.HTTPError as exc:
                raise ValueError(
                    "Could not cancel Prefect flow. Use Stop to retry"
                ) from exc
        if state["status"] != "completed":
            state["status"] = "cancelled"
        self.store.write(folder / "state.json", state)
        self.store.write(folder / "stop.json", {"pending": False})
        return state

    def resume(self, key, control):
        state = self.state(key)
        if state["status"] != "paused":
            raise ValueError("The simulation is not paused")
        path = self.store.path(f"runs/{key}/control.json")
        previous = self.store.read(path)["breakpoints"]
        names = state["snapshot"]["execution"]["names"]
        if state["pending_cancellation"]:
            raise ValueError("Use Stop to finish cancellation")
        changes = control.get("breakpoints")
        if not isinstance(changes, dict) or any(
            k not in names or type(v) is not bool for k, v in changes.items()
        ):
            raise ValueError("Breakpoint controls must refer to the original run")
        changes = changes.copy()
        warnings = []
        for scope in scopes(state["snapshot"]["resolved"]["root"]):
            if package := scope.get("packageId"):
                try:
                    definition = self.store.locations(
                        self.store.read(self.store.record("nodes", package))
                    )
                    source = self.store.read(self.store.path(definition["src"]))
                except (ValueError, FileNotFoundError) as exc:
                    warnings.append(f"Could not refresh {package} breakpoints: {exc}")
                    continue
                for node in source["workflow"]["nodes"]:
                    key_in_scope = scoped_id(scope["path"], node["id"])
                    if key_in_scope in names:
                        changes.setdefault(key_in_scope, node["breakpoint"])
        previous.update({names[k]: v for k, v in changes.items()})
        if previous.get(state["paused_at"]) is not False:
            raise ValueError("Release the paused node first")
        self.store.write(path, {"breakpoints": previous})
        flow = state.get("paused_flow_run_id") or state["prefect_flow_run_id"]
        response = httpx.post(
            self.prefect + f"/flow_runs/{flow}/resume", json={"run_input": None}
        )
        response.raise_for_status()
        if response.json().get("status") != "ACCEPT":
            raise ValueError("Prefect declined resume")
        return {**self.state(key), "breakpoint_warnings": warnings}
