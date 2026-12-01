"""Run the local modelOS deployment through a Prefect Process worker."""

import contextvars
from contextlib import contextmanager
import datetime
import hmac
import http.server
import json
import os
import pathlib
import re
import shutil
import sys
import tempfile
import threading
import uuid
from urllib.parse import urlsplit

from fastapi.openapi.docs import get_swagger_ui_html
from prefect import flow
from prefect.client.orchestration import get_client
from prefect.client.schemas.actions import WorkPoolCreate
from prefect.exceptions import ObjectAlreadyExists, ObjectNotFound
from prefect.workers.process import ProcessWorker

from runner import PrefectWorkflowAdapter


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
        temporary = pathlib.Path(file.name)
        try:
            json.dump(value, file, ensure_ascii=False, allow_nan=False)
        except Exception:
            file.close()
            temporary.unlink()
            raise
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


@contextmanager
def lock_results(destination):
    """Serialize updates across worker processes writing the same results file."""
    with destination.with_suffix(destination.suffix + ".lock").open("a+b") as lock:
        lock.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def run_workflow(folder, deployment, inputs=None):
    """Run the captured workflow with optional named HTTP inputs."""
    snapshot = read_json(folder / "snapshot.json")
    run_id = str(uuid.uuid4())
    workspace = next(parent for parent in folder.parents if parent.name == ".modelos")
    run_folder = workspace / "runs" / run_id
    run_folder.mkdir(parents=True)
    shutil.copytree(folder / "code", run_folder / "code")
    created = datetime.datetime.now(datetime.timezone.utc).isoformat()
    write_json(run_folder / "state.json", {
        "version": 1, "id": run_id, "workflow_id": snapshot["workflow"]["id"],
        "status": "pending", "created_at": created, "snapshot": snapshot, "node_results": {}, "results": {},
    })
    write_json(run_folder / "control.json", {"breakpoints": {}})
    state = PrefectWorkflowAdapter(run_folder, inputs).execute()
    outputs = {name: state["results"][name] for name in deployment["outputs"]}
    if deployment["mode"] == "http":
        write_json(folder / "latest.json", {
            "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "outputs": outputs, "prefectRunId": state.get("prefect_flow_run_id"),
        })
    return outputs


def openapi_schema(shape):
    if shape == "json":
        return {}
    if isinstance(shape, list):
        return {"type": "array", "items": openapi_schema(shape[0])}
    if isinstance(shape, dict):
        return {
            "type": "object",
            "properties": {name: openapi_schema(field) for name, field in shape.items()},
            "required": list(shape),
            "additionalProperties": False,
        }
    return {"type": shape}


def deployment_openapi(deployment):
    paths = {
        "/health": {"get": {"summary": "Check deployment health", "responses": {"200": {"description": "Deployment is ready"}}}},
    }
    for key, source in deployment["inputs"].items():
        paths["/inputs/" + key] = {"post": {
            "summary": "Run with " + source["name"],
            "requestBody": {
                "required": True,
                "content": {"application/json": {"schema": source_openapi(source)}},
            },
            "responses": {
                "200": {"description": "Selected workflow outputs", "content": {
                    "application/json": {"schema": openapi_schema(dict.fromkeys(deployment["outputs"], "json"))},
                }},
                "400": {"description": "Invalid input"},
                "409": {"description": "A workflow request is already running"},
                "415": {"description": "Expected application/json"},
                "500": {"description": "Workflow execution failed"},
            },
        }}
    paths["/run"] = {"post": {
        "summary": "Run with all exposed sources",
        "requestBody": {"required": True, "content": {"application/json": {
            "schema": {"type": "object", "properties": {key: source_openapi(source) for key, source in deployment["inputs"].items()},
                       "required": list(deployment["inputs"]), "additionalProperties": False},
        }}},
        "responses": {"200": {"description": "Selected workflow outputs"}, "400": {"description": "Invalid inputs"}},
    }}
    return {"openapi": "3.1.0", "info": {"title": deployment["name"], "version": "1.0.0"}, "paths": paths}


def source_openapi(source):
    schema = openapi_schema(source["ports"])
    if source.get("control") == "dial":
        schema["properties"] = {
            key: {"anyOf": [field, {"type": "null"}]} for key, field in schema["properties"].items()
        }
    return schema


def deployment_input_schema(source, values):
    if source.get("control") == "dial" and isinstance(values, dict):
        return {port: "null" if port in values and values[port] is None else shape for port, shape in source["ports"].items()}
    return source["ports"]


def serve(folder, deployment):
    context = contextvars.copy_context()
    workflow_lock = threading.Lock()
    inputs = deployment["inputs"]
    specification = deployment_openapi(deployment)
    docs = get_swagger_ui_html(openapi_url="/openapi.json", title="modelOS deployment API").body
    listener = folder / "listener.json"
    stop_token = read_json(listener)["token"] if listener.exists() else None

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            # The listener can outlive its worker's stderr pipe.
            with (folder / "http.log").open("a", encoding="utf-8") as log:
                log.write(f"{self.log_date_time_string()} {format % args}\n")

        def respond(self, status, value):
            data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
            self.send_content(status, "application/json; charset=utf-8", data)

        def send_content(self, status, content_type, data):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            route = urlsplit(self.path).path
            if route == "/health":
                self.respond(200, {"status": "ok", "id": deployment["id"], "version": folder.name})
            elif route == "/":
                self.send_response(302)
                self.send_header("Location", "/docs")
                self.send_header("Content-Length", "0")
                self.end_headers()
            elif route == "/docs":
                self.send_content(200, "text/html; charset=utf-8", docs)
            elif route == "/openapi.json":
                self.respond(200, specification)
            else:
                self.respond(404, {"error": "Endpoint not found"})

        def do_POST(self):
            path = urlsplit(self.path).path
            if path == "/_modelos/stop":
                authorization = self.headers.get("Authorization", "")
                if stop_token and hmac.compare_digest(authorization.encode(), ("Bearer " + stop_token).encode()):
                    if workflow_lock.acquire(blocking=False):
                        try:
                            self.respond(200, {"status": "stopping"})
                            self.server.shutdown()
                        finally:
                            workflow_lock.release()
                    else:
                        self.respond(409, {"error": "A workflow request is still running"})
                else:
                    self.respond(403, {"error": "Listener ownership could not be verified"})
                return
            batch = path == "/run"
            route = path.removeprefix("/inputs/")
            if not batch and (not path.startswith("/inputs/") or route not in inputs):
                self.respond(404, {"error": "Input endpoint not found"})
                return
            try:
                if self.headers.get_content_type() != "application/json":
                    self.respond(415, {"error": "Use Content-Type: application/json"})
                    return
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 8 * 1024 * 1024:
                    raise ValueError("Supply a JSON body up to 8 MB")
                value = json.loads(self.rfile.read(length))
                schema = ({key: deployment_input_schema(source, value.get(key) if isinstance(value, dict) else None)
                           for key, source in inputs.items()} if batch else deployment_input_schema(inputs[route], value))
                values = PrefectWorkflowAdapter.prepare_deployment_input(schema, value)
            except (ValueError, TypeError) as error:
                self.respond(400, {"error": str(error)})
                return
            if not workflow_lock.acquire(blocking=False):
                self.respond(409, {"error": "A workflow request is already running"})
                return
            try:
                result = context.copy().run(run_workflow, folder, deployment, values if batch else {route: values})
            except Exception as error:
                self.respond(500, {"error": str(error)})
            else:
                self.respond(200, result)
            finally:
                workflow_lock.release()

    with http.server.ThreadingHTTPServer(("127.0.0.1", 0 if deployment.get("gateway") else deployment["port"]), Handler) as server:
        if deployment.get("gateway"):
            write_json(folder / "bound.json", {"port": server.server_port})
        run_workflow(folder, deployment)
        if deployment.get("gateway"):
            write_json(folder / "ready.json", {"port": server.server_port})
        server.serve_forever()


@flow(name="modelOS Deployment", persist_result=False, log_prints=True)
def deployment_flow(folder: str, probe: bool = False):
    """Serve interactive inputs or run the selected workflow on its Prefect schedule."""
    root = pathlib.Path(folder)
    deployment = read_json(root / "deployment.json")
    os.chdir(next(parent for parent in root.parents if parent.name == ".modelos").parent)
    if deployment["mode"] == "http":
        serve(root, deployment)
        return

    destination = pathlib.Path(deployment["outputPath"]).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    if probe:
        with tempfile.TemporaryFile(dir=destination.parent):
            pass
        if destination.exists():
            history = read_json(destination)
            if not isinstance(history, dict) or any(not isinstance(entries, list) for entries in history.values()):
                raise ValueError("The output file must contain a JSON object of output histories")
        run_workflow(root, deployment)
        write_json(root / "ready.json", {"status": "ok"})
        return

    if deployment.get("versionRoot"):
        published = root.parent.parent / "deployment.json"
        if not deployment_is_published(published, deployment):
            return
    results = run_workflow(root, deployment)
    timestamp = datetime.datetime.now(datetime.timezone.utc).isoformat()
    with lock_results(destination):
        if deployment.get("versionRoot") and not deployment_is_published(published, deployment):
            return
        history = read_json(destination) if destination.exists() else {}
        for name, value in results.items():
            history.setdefault(name, []).append({timestamp: value})
        write_json(destination, history)


def deployment_is_published(published, deployment):
    if not published.exists():
        return False
    current = read_json(published)
    return current.get("versionRoot") == deployment["versionRoot"] and current["phase"] == "ready"


def register(folder, pool_name, queue_name):
    """Register the local flow and queue its first worker run."""
    root = pathlib.Path(folder).resolve()
    deployment = read_json(root / "deployment.json")
    os.chdir(pathlib.Path(__file__).resolve().parent.parent)
    with get_client(sync_client=True) as client:
        try:
            pool = client.read_work_pool(pool_name)
        except ObjectNotFound:
            if queue_name:
                raise ValueError(f"Prefect work pool {pool_name} no longer exists") from None
            try:
                pool = client.create_work_pool(WorkPoolCreate(
                    name=pool_name, type="process", base_job_template=ProcessWorker.get_default_base_job_template()
                ))
            except ObjectAlreadyExists:
                pool = client.read_work_pool(pool_name)
        if pool.type != "process":
            raise ValueError(f"Prefect pool {pool_name} must be a Process pool")
        if pool.is_paused:
            raise ValueError(f"Prefect work pool {pool_name} is paused")
        if queue_name:
            try:
                queue = client.read_work_queue_by_name(queue_name, work_pool_name=pool_name)
            except ObjectNotFound:
                try:
                    queue = client.create_work_queue(queue_name, work_pool_name=pool_name)
                except ObjectAlreadyExists:
                    queue = client.read_work_queue_by_name(queue_name, work_pool_name=pool_name)
            if queue.is_paused:
                raise ValueError(f"Prefect queue {queue_name} in {pool_name} is paused")
        name = re.sub(r"[^a-z0-9]+", "-", deployment["name"].lower()).strip("-") or "deployment"
        config = deployment_flow.to_deployment(
            name=f"{name}-{root.name[:8]}",
            work_pool_name=pool_name,
            work_queue_name=queue_name or None,
            job_variables={"working_dir": str(pathlib.Path.cwd())},
            parameters={"folder": str(root)},
            paused=False,
            interval=deployment.get("intervalSeconds"),
            concurrency_limit=1,
        )
        deployment_id = config.apply()
        kickoff = client.create_flow_run_from_deployment(
            deployment_id, parameters={"probe": deployment["mode"] == "scheduled"}
        )
    print(json.dumps({"deployment": str(deployment_id), "kickoff": str(kickoff.id)}))


if __name__ == "__main__":
    _, operation, folder, pool, queue = sys.argv
    if operation == "register":
        register(folder, pool, queue)
